import type { FastifyInstance, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { mainSite, sql, inList } from '../db';
import { parse } from '../lib/validate';
import { requireAdmin } from '../lib/auth';
import { badRequest, notFound } from '../lib/errors';
import { clean, like, logActivity } from '../lib/util';
import { fileField } from '../lib/files';

const s = () => z.string().max(500).optional().nullable();
const num = () => z.union([z.number(), z.string()]).optional().nullable().transform((v) => (v === undefined ? undefined : v === '' || v === null ? null : Number(v)));

const companySchema = z.object({ name: z.string().min(1).max(200), address: s(), gst_no: s(), phone: s(), is_active: z.boolean().optional() });
const clientSchema = z.object({ name: z.string().min(1).max(200), mobile: s(), address: s(), gst_no: s(), is_active: z.boolean().optional() });
const siteSchema = z.object({
  name: z.string().min(1).max(200), company_id: z.string().uuid().nullable().optional(), client_id: z.string().uuid().nullable().optional(),
  address: s(), city: s(), police_station: s(), contact_person: s(), contact_mobile: s(),
  latitude: num(), longitude: num(), geofence_m: z.coerce.number().int().min(20).max(5000).optional(), is_active: z.boolean().optional(),
});
const agencySchema = z.object({
  name: z.string().min(1).max(200), contact_person: s(), mobile: s(), address: s(), gst_no: s(), pan_no: s(), license_no: s(), license_file: z.string().nullable().optional(),
  contract_type: z.enum(['attendance', 'lumpsum']).optional(), bank_name: s(), account_no: s(), ifsc_code: s(), is_active: z.boolean().optional(),
  work_type_ids: z.array(z.coerce.number().int()).optional(),
  is_depart: z.boolean().optional(), depart_pay: z.enum(['agency', 'person']).optional(),
  is_salaried: z.boolean().optional(), salary_basis: z.enum(['month', '30', '26']).optional(),
});

/** List / create / update / delete for a simple master table. Delete is refused while the row is in use. */
function crud(app: FastifyInstance, path: string, table: string, schema: z.ZodObject<any>, opts: { order?: string; inUse?: (id: string) => Promise<boolean>; scoped?: boolean } = {}) {
  app.get(`/api/${path}`, async (req: FastifyRequest<{ Querystring: { q?: string; all?: string } }>) => {
    const q = req.query.q?.trim();
    return sql`select * from ${sql(table)} where true
      ${q ? sql`and name ilike ${like(q)}` : sql``}
      ${req.query.all ? sql`` : sql`and is_active`}
      ${opts.scoped ? inList('id', req.auth.sites) : sql``}
      order by ${sql(opts.order ?? 'name')}`;
  });
  app.post(`/api/${path}`, async (req) => {
    requireAdmin(req);
    const b = clean(parse(schema, req.body));
    const [r] = await sql`insert into ${sql(table)} ${sql(b)} returning *`;
    await logActivity(req.auth.id, `${path}.create`, b.name);
    return r;
  });
  app.put(`/api/${path}/:id`, async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const b = clean(parse(schema.partial(), req.body));
    if (!Object.keys(b).length) throw badRequest('Nothing to save');
    const [r] = await sql`update ${sql(table)} set ${sql(b)} where id = ${req.params.id} returning *`;
    if (!r) throw notFound();
    return r;
  });
  app.delete(`/api/${path}/:id`, async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    if (opts.inUse && (await opts.inUse(req.params.id))) {
      await sql`update ${sql(table)} set is_active = false where id = ${req.params.id}`;
      return { message: 'In use, so it was made inactive instead of deleted' };
    }
    await sql`delete from ${sql(table)} where id = ${req.params.id}`;
    return { message: 'Deleted' };
  });
}

const used = (q: (id: string) => Promise<unknown[]>) => async (id: string) => (await q(id)).length > 0;

export default async function masterRoutes(app: FastifyInstance) {
  crud(app, 'companies', 'companies', companySchema, { inUse: used((id) => sql`select 1 from sites where company_id = ${id} limit 1`) });
  crud(app, 'clients', 'clients', clientSchema, { inUse: used((id) => sql`select 1 from sites where client_id = ${id} limit 1`) });
  crud(app, 'sites', 'sites', siteSchema, { scoped: true, inUse: used((id) => sql`select 1 from workers where site_id = ${id} union all select 1 from punches where site_id = ${id} limit 1`) });

  // Sites list with company / client names (for pickers and the police form).
  app.get('/api/sites-full', async (req) => sql`
    select s.*, c.name as company_name, c.address as company_address, cl.name as client_name,
      (select count(*)::int from workers w where w.site_id = s.id and w.status = 'active') as workers
    from sites s left join companies c on c.id = s.company_id left join clients cl on cl.id = s.client_id
    where true ${inList('s.id', req.auth.sites)} order by s.is_active desc, s.name`);

  // Work types
  app.get('/api/work-types', async () => sql`select * from work_types order by name`);
  app.post('/api/work-types', async (req) => {
    const b = parse(z.object({ name: z.string().min(1).max(100) }), req.body);
    const [r] = await sql`insert into work_types (name) values (${b.name.trim()}) on conflict (lower(name)) do update set name = excluded.name returning *`;
    return r;
  });
  app.delete('/api/work-types/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const [u] = await sql`select 1 from workers where work_type_id = ${req.params.id} limit 1`;
    if (u) throw badRequest('Workers use this work type');
    await sql`delete from work_types where id = ${req.params.id}`;
    return { message: 'Deleted' };
  });

  // Agencies (with work types and worker count)
  app.get('/api/agencies', async (req: FastifyRequest<{ Querystring: { q?: string; all?: string } }>) => {
    const q = req.query.q?.trim();
    return sql`select a.*,
        coalesce((select json_agg(json_build_object('id', t.id, 'name', t.name) order by t.name) from agency_work_types awt join work_types t on t.id = awt.work_type_id where awt.agency_id = a.id), '[]') as work_types,
        (select count(*)::int from workers w where w.agency_id = a.id and w.status = 'active' ${inList('w.site_id', req.auth.sites)}) as workers,
        coalesce((select json_agg(json_build_object('id', r.id, 'site_id', r.site_id, 'name', r.name, 'basis', r.basis, 'unit', r.unit, 'rate', r.rate::float, 'total_qty', r.total_qty::float, 'source', r.source) order by r.sort) from agency_rates r where r.agency_id = a.id and r.is_active), '[]') as rates
      from agencies a where true ${q ? sql`and a.name ilike ${like(q)}` : sql``} ${req.query.all ? sql`` : sql`and a.is_active`}
      order by a.name`;
  });
  const saveAgency = async (req: FastifyRequest, id?: string) => {
    requireAdmin(req);
    const { work_type_ids, ...rest } = parse(id ? agencySchema.partial() : agencySchema, req.body);
    const b = clean(rest) as Record<string, unknown>;
    if ('license_file' in b) b.license_file = fileField(b.license_file);
    return sql.begin(async (tx) => {
      const [r] = id ? await tx`update agencies set ${tx(b)} where id = ${id} returning *` : await tx`insert into agencies ${tx(b)} returning *`;
      if (!r) throw notFound();
      if (work_type_ids) {
        await tx`delete from agency_work_types where agency_id = ${r.id}`;
        for (const t of work_type_ids) await tx`insert into agency_work_types values (${r.id}, ${t}) on conflict do nothing`;
      }
      // Depart agency: its pay mode decides how all its active workers are paid.
      if (r.is_salaried && 'is_salaried' in b) await tx`update workers set pay_to = 'worker', updated_at = now() where agency_id = ${r.id} and status = 'active'`;
      if (r.is_salaried && r.depart_pay !== 'person') await tx`update agencies set depart_pay = 'person' where id = ${r.id}`;
      if (r.is_depart && ('depart_pay' in b || 'is_depart' in b)) {
        await tx`update workers set pay_to = ${r.depart_pay === 'person' ? 'worker' : 'agency'}, updated_at = now() where agency_id = ${r.id} and status = 'active'`;
      }
      return r;
    });
  };
  app.post('/api/agencies', async (req) => saveAgency(req));
  app.put('/api/agencies/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => saveAgency(req, req.params.id));
  app.delete('/api/agencies/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const [u] = await sql`select 1 from workers where agency_id = ${req.params.id} union all select 1 from work_bills where agency_id = ${req.params.id} union all select 1 from payments where agency_id = ${req.params.id} limit 1`;
    if (u) {
      await sql`update agencies set is_active = false where id = ${req.params.id}`;
      return { message: 'In use, so it was made inactive instead of deleted' };
    }
    await sql`delete from agencies where id = ${req.params.id}`;
    return { message: 'Deleted' };
  });

  // Users (admin only)
  app.get('/api/users', async (req) => {
    requireAdmin(req);
    return sql`select u.id, u.username, u.name, u.mobile, u.role, u.perms, u.all_sites, u.is_active, u.created_at,
      coalesce((select json_agg(site_id) from user_sites where user_id = u.id), '[]') as site_ids from users u order by u.name`;
  });
  const userSchema = z.object({
    username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/, 'Username: letters, numbers, . _ - only'), name: z.string().min(1).max(100), mobile: s(),
    role: z.enum(['admin', 'supervisor', 'viewer', 'custom']), perms: z.array(z.string().max(60)).max(300).optional(), all_sites: z.boolean().optional(), is_active: z.boolean().optional(),
    password: z.string().min(6).optional(), site_ids: z.array(z.string().uuid()).optional(),
  });
  const saveUser = async (req: FastifyRequest, id?: string) => {
    requireAdmin(req);
    const { password, site_ids, ...rest } = parse(id ? userSchema.partial() : userSchema.extend({ password: z.string().min(6, 'Password: at least 6 characters') }), req.body);
    const b: Record<string, unknown> = clean(rest);
    if (password) b.password_hash = await bcrypt.hash(password, 10);
    if (id === req.auth.id && (b.role && b.role !== 'admin' || b.is_active === false)) throw badRequest('You cannot remove your own admin access');
    return sql.begin(async (tx) => {
      const [r] = id ? await tx`update users set ${tx(b as any)} where id = ${id} returning id, username` : await tx`insert into users ${tx(b as any)} returning id, username`;
      if (!r) throw notFound();
      // Changed password / role / disabled: sign the user out everywhere.
      if (id && (password || b.is_active === false || b.role || b.perms)) await tx`update users set token_version = token_version + 1 where id = ${id}`;
      if (site_ids) {
        await tx`delete from user_sites where user_id = ${r.id}`;
        for (const sid of site_ids) await tx`insert into user_sites values (${r.id}, ${sid})`;
      }
      return r;
    });
  };
  app.post('/api/users', async (req) => saveUser(req));
  app.put('/api/users/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => saveUser(req, req.params.id));

  // Settings
  app.get('/api/settings', async () => Object.fromEntries((await sql`select key, value from settings`).map((r) => [r.key, r.value])));
  /** Settings → Site: the one site of this installation, and its name. */
  app.get('/api/settings/site', async () => mainSite());
  app.put('/api/settings/site', async (req) => {
    requireAdmin(req);
    const b = parse(z.object({ name: z.string().trim().min(2).max(120) }), req.body);
    const cur = await mainSite();
    if (!cur) throw badRequest('No site yet: add one under Sites');
    await sql`update sites set name = ${b.name} where id = ${cur.id}`;
    await sql`insert into settings (key, value) values ('site', ${sql.json({ site_id: cur.id })}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
    return { message: 'Site name saved', id: cur.id, name: b.name };
  });
  app.put('/api/settings/:key', async (req: FastifyRequest<{ Params: { key: string } }>) => {
    requireAdmin(req);
    if (!['org', 'attendance', 'menu'].includes(req.params.key)) throw badRequest('Unknown setting');
    const v = parse(z.record(z.unknown()), req.body);
    await sql`insert into settings (key, value) values (${req.params.key}, ${sql.json(v as any)}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
    return v;
  });
}
