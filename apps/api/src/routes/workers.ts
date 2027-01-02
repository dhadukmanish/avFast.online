import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { admsCmd } from '@afb/shared';
import { sql, inList } from '../db';
import { parse } from '../lib/validate';
import { assertSite, requireAdmin, siteScope } from '../lib/auth';
import { badRequest, notFound } from '../lib/errors';
import { clean, like, logActivity } from '../lib/util';
import { fileField, saveDataUrl } from '../lib/files';
import { queueDeleteUser, queueSetUser, trySetUser } from '../services/adms';

const s = () => z.string().max(1000).optional().nullable();
const d = () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal(''));
export const workerSchema = z.object({
  name: z.string().min(1, 'Name is required').max(150),
  device_pin: z.string().regex(/^\d{1,9}$/, 'Device ID: numbers only').optional().nullable().or(z.literal('')),
  father_name: s(), gender: s(), dob: d(), mobile: s(), photo_file: z.string().nullable().optional(),
  agency_id: z.string().uuid().nullable().optional(), site_id: z.string().uuid().nullable().optional(), work_type_id: z.coerce.number().int().nullable().optional(),
  work_division: s(), employment_type: z.enum(['contract', 'permanent']).optional(), pay_to: z.enum(['agency', 'worker']).optional(),
  rate_type: z.enum(['hour', 'day']).optional(), rate: z.coerce.number().min(0).max(100000).optional(), pay_scale: s(),
  surat_address: s(), native_address: s(), native_village: s(), native_district: s(), native_state: s(), native_police_station: s(), native_police_phone: s(),
  sarpanch_name: s(), sarpanch_mobile: s(), relative1_name: s(), relative1_mobile: s(), relative2_name: s(), relative2_mobile: s(),
  landlord_name: s(), landlord_mobile: s(), acquaintance1_name: s(), acquaintance1_mobile: s(), acquaintance2_name: s(), acquaintance2_mobile: s(),
  aadhaar_no: z.string().regex(/^[\d ]{0,14}$/, 'Aadhaar: 12 digits').optional().nullable(), pan_no: s(), driving_license_no: s(), election_card_no: s(),
  bank_name: s(), account_no: s(), ifsc_code: s(), upi_id: s(), joined_on: d(), left_on: d(), status: z.enum(['active', 'left']).optional(),
  police_status: z.enum(['pending', 'submitted', 'approved', 'rejected']).optional(), police_submitted_on: d(), notes: s(),
});

/** Supervisors only touch workers of their own sites. */
async function loadWorker(req: FastifyRequest, id: string) {
  const [w] = await sql`select * from workers where id = ${id}`;
  if (!w) throw notFound('Worker not found');
  if (req.auth.sites !== null && !(w.site_id && req.auth.sites.includes(w.site_id))) throw notFound('Worker not found');
  return w;
}

/** When a worker gets a device ID: link earlier device punches with that ID, and send the name to the site's devices. */
async function afterPinChange(workerId: string, pin: string | null, name: string, siteId: string | null) {
  if (!pin) return;
  await sql`update punches set worker_id = ${workerId} where worker_id is null and device_pin = ${pin} and site_id is not null`;
  // Names are no longer sent to the machines automatically — admin uses "Send name to machines" per worker.
}

/** Queue "delete user" on every active machine (both machines carry the same IDs). Face/finger data on the machine is removed too. */
async function removeFromDevices(pins: (string | null)[]) {
  const list = pins.filter((p): p is string => !!p);
  if (!list.length) return 0;
  const devices = await sql`select id from devices where is_active`;
  for (const d of devices) for (const pin of list) await queueDeleteUser(d.id, pin); // admins on a machine are never deleted
  // Forget them in the machine user list too, so they do not show up again under Unlinked IDs.
  await sql`delete from device_users where pin in ${sql(list)}`;
  return devices.length;
}

export default async function workerRoutes(app: FastifyInstance) {
  app.get('/api/workers', async (req: FastifyRequest<{ Querystring: { q?: string; site_id?: string; agency_id?: string; status?: string; police_status?: string } }>) => {
    const { q, site_id, agency_id, status = 'active', police_status } = req.query;
    const scope = siteScope(req, site_id);
    return sql`select w.id, w.code, w.name, w.mobile, w.gender, w.group_name, w.device_pin, w.photo_file, w.status, w.police_status, w.rate_type, w.rate, w.pay_to, w.site_id, w.agency_id, w.work_type_id, w.joined_on,
        (w.face_descriptor is not null) as has_face,
        (select count(distinct du.device_id)::int from device_users du join devices d on d.id = du.device_id where d.is_active and du.pin = w.device_pin) as on_machines,
        s.name as site_name, a.name as agency_name, t.name as work_type
      from workers w left join sites s on s.id = w.site_id left join agencies a on a.id = w.agency_id left join work_types t on t.id = w.work_type_id
      where true ${status !== 'all' ? sql`and w.status = ${status}` : sql``}
      ${inList('w.site_id', scope)}
      ${agency_id === 'none' ? sql`and w.agency_id is null` : agency_id ? sql`and w.agency_id = ${agency_id}` : sql``}
      ${police_status ? sql`and w.police_status = ${police_status}` : sql``}
      ${q?.trim() ? sql`and (w.name ilike ${like(q.trim())} or w.code ilike ${like(q.trim())} or w.mobile ilike ${like(q.trim())} or w.device_pin = ${q.trim()})` : sql``}
      order by nullif(regexp_replace(coalesce(w.device_pin, ''), '[^0-9]', '', 'g'), '')::bigint nulls last, w.name limit 3000`;
  });

  app.get('/api/workers/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const w = await loadWorker(req, req.params.id);
    const docs = await sql`select id, kind, label, file_key, created_at from worker_documents where worker_id = ${w.id} order by created_at`;
    const [site] = w.site_id ? await sql`select s.*, c.name as company_name, c.address as company_address, c.phone as company_phone from sites s left join companies c on c.id = s.company_id where s.id = ${w.site_id}` : [null];
    const [agency] = w.agency_id ? await sql`select * from agencies where id = ${w.agency_id}` : [null];
    const [wt] = w.work_type_id ? await sql`select name from work_types where id = ${w.work_type_id}` : [null];
    const { face_descriptor, ...rest } = w;
    return { ...rest, has_face: !!face_descriptor, work_type: wt?.name ?? null, documents: docs, site, agency };
  });

  const save = async (req: FastifyRequest, id?: string) => {
    const b = clean(parse(id ? workerSchema.partial() : workerSchema, req.body)) as Record<string, any>;
    if (req.auth.sites !== null && !id && !b.site_id) throw badRequest('Select the site');
    assertSite(req, b.site_id);
    if ('photo_file' in b) b.photo_file = fileField(b.photo_file);
    if (b.aadhaar_no) b.aadhaar_no = String(b.aadhaar_no).replace(/\D/g, '');
    if (b.aadhaar_no && b.aadhaar_no.length !== 12) throw badRequest('Aadhaar number must be 12 digits');
    if (b.status === 'left' && !b.left_on) b.left_on = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
    const old = id ? await loadWorker(req, id) : null;
    if (b.device_pin) {
      const [dup] = await sql`select code, name from workers where device_pin = ${b.device_pin} and status = 'active' ${id ? sql`and id <> ${id}` : sql``}`;
      if (dup) throw badRequest(`Device ID ${b.device_pin} is already given to ${dup.name} (${dup.code})`);
    }
    if (!id) b.created_by = req.auth.id;
    else b.updated_at = new Date();
    const [r] = id ? await sql`update workers set ${sql(b)} where id = ${id} returning id, code, name, device_pin, site_id` : await sql`insert into workers ${sql(b)} returning id, code, name, device_pin, site_id`;
    if (!old || old.device_pin !== r.device_pin || old.name !== r.name || old.site_id !== r.site_id) await afterPinChange(r.id, r.device_pin, r.name, r.site_id);
    await logActivity(req.auth.id, id ? 'worker.update' : 'worker.create', `${r.code} ${r.name}`);
    return r;
  };
  app.post('/api/workers', async (req) => save(req));
  app.put('/api/workers/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => save(req, req.params.id));

  /**
   * Delete workers. mode "device": only remove their IDs (face / finger) from the attendance machines; the worker stays.
   * mode "both": also from the app. A worker with attendance or payments is not erased (the hisab must stay):
   * they become "Left" (hidden from active lists) — everyone else is deleted.
   */
  const deleteWorkers = async (req: FastifyRequest, ids: string[], mode: 'device' | 'both') => {
    requireAdmin(req);
    const ws = await sql`select id, code, name, device_pin from workers where id in ${sql(ids)} ${inList('site_id', req.auth.sites)}`;
    if (!ws.length) throw notFound('Worker not found');
    const machines = await removeFromDevices(ws.map((w) => w.device_pin));
    let deleted = 0;
    let left = 0;
    if (mode === 'both') {
      const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
      for (const w of ws) {
        const [used] = await sql`select 1 from punches where worker_id = ${w.id} union all select 1 from payments where worker_id = ${w.id} union all select 1 from advances where worker_id = ${w.id} limit 1`;
        if (used) {
          await sql`update workers set status = 'left', left_on = coalesce(left_on, ${today}), updated_at = now() where id = ${w.id}`;
          left++;
        } else {
          await sql`delete from workers where id = ${w.id}`;
          deleted++;
        }
      }
    }
    await logActivity(req.auth.id, mode === 'both' ? 'worker.delete' : 'worker.remove_from_devices', ws.map((w) => `${w.code} ${w.name}`).join(', ').slice(0, 450));
    const parts: string[] = [];
    if (machines) parts.push(`removed from ${machines} machine(s) (within a minute)`);
    if (deleted) parts.push(`${deleted} deleted from the app`);
    if (left) parts.push(`${left} kept as "Left" because they have attendance / payments`);
    return { message: `${ws.length} worker(s): ${parts.join('; ') || 'nothing to remove'}`, deleted, left };
  };

  app.delete('/api/workers/:id', async (req: FastifyRequest<{ Params: { id: string }; Querystring: { mode?: string; device?: string } }>) =>
    deleteWorkers(req, [req.params.id], req.query.mode === 'device' ? 'device' : 'both'));

  app.post('/api/workers/bulk-delete', async (req) => {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(1000), mode: z.enum(['device', 'both']) }), req.body);
    return deleteWorkers(req, b.ids, b.mode);
  });

  /** Admin: send this worker's name to the machines of their site (never touches an admin ID on a machine). */
  app.post('/api/workers/:id/send-to-machines', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const w = await loadWorker(req, req.params.id);
    if (!w.device_pin) throw badRequest('This worker has no device ID');
    if (!w.site_id) throw badRequest('This worker has no site');
    const devs = await sql`select id, serial_no, users_read_at from devices where site_id = ${w.site_id} and is_active`;
    if (!devs.length) throw badRequest('No attendance machine is set for this site');
    const sent: string[] = [];
    const skipped: string[] = [];
    for (const d of devs) (await queueSetUser(d.id, w.device_pin, w.name) ? sent : skipped).push(d.serial_no);
    if (!sent.length) throw badRequest(`Not sent: ID ${w.device_pin} is an admin on the machine, or "Read user list" was not done yet (Devices page)`);
    return { message: `Name sent to ${sent.length} machine(s)${skipped.length ? ` · skipped ${skipped.join(', ')} (admin there or user list not read)` : ''}` };
  });

  /** Next Device ID that no worker (not left), machine user or punch uses (preview for spot registration). */
  app.get('/api/workers/next-device-id', async () => ({ next: (await maxPin(sql)) + 1 }));

  /**
   * Spot registration: many new workers of one agency at once — only name (+ mobile). Device IDs are the next free
   * numbers; work type / pay settings follow the agency's existing workers. send = also put ID + name on the site's machines.
   */
  app.post('/api/workers/spot', { bodyLimit: 80 * 1024 * 1024 }, async (req) => {
    if (req.auth.role === 'viewer') throw badRequest('View-only access');
    const b = parse(z.object({
      agency_id: z.string().uuid(), site_id: z.string().uuid(), send: z.boolean().default(false),
      rows: z.array(z.object({ name: z.string().trim().min(1).max(120), mobile: z.string().trim().max(20).optional().nullable(), gender: z.enum(['male', 'female']).optional().nullable(),
        photo: z.string().max(8_000_000).optional().nullable(), aadhaar: z.string().max(8_000_000).optional().nullable(), pan: z.string().max(8_000_000).optional().nullable() })).min(1).max(300),
    }), req.body);
    assertSite(req, b.site_id);
    const [ag] = await sql`select id, name, is_depart, depart_pay, is_salaried from agencies where id = ${b.agency_id}`;
    if (!ag) throw notFound('Agency not found');
    for (const r of b.rows) {
      const m = (r.mobile ?? '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
      if (m && m.length !== 10) throw badRequest(`Mobile of ${r.name} must be 10 digits`);
      r.mobile = m || null;
    }
    // Defaults copied from how this agency's workers are set up today (most common).
    const [def] = await sql`select work_type_id, pay_to, rate_type, rate from workers where agency_id = ${b.agency_id} and status = 'active'
      group by 1, 2, 3, 4 order by count(*) desc limit 1`;
    const [awt] = def ? [def] : await sql`select work_type_id from agency_work_types where agency_id = ${b.agency_id} limit 1`;
    const made = await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(424242)`;
      let next = (await maxPin(tx)) + 1;
      const out: { id: string; code: string; name: string; mobile: string | null; gender: string | null; device_pin: string }[] = [];
      for (const r of b.rows) {
        const row = {
          photo_file: r.photo?.startsWith('data:') ? saveDataUrl(r.photo) : null,
          name: r.name, mobile: r.mobile, gender: r.gender ?? null, agency_id: b.agency_id, site_id: b.site_id, device_pin: String(next++), status: 'active',
          work_type_id: awt?.work_type_id ?? null, pay_to: ag.is_salaried ? 'worker' : ag.is_depart ? (ag.depart_pay === 'person' ? 'worker' : 'agency') : def?.pay_to ?? 'agency', rate_type: def?.rate_type ?? 'day', rate: def?.rate ?? 0,
          joined_on: new Date(Date.now() + 19800000).toISOString().slice(0, 10), created_by: req.auth.id,
        };
        const [w] = await tx`insert into workers ${tx(row)} returning id, code, name, mobile, gender, device_pin`;
        // Proofs (optional): Aadhaar and PAN pictures from camera or gallery.
        if (r.aadhaar?.startsWith('data:')) await tx`insert into worker_documents (worker_id, kind, file_key) values (${w.id}, 'aadhaar_front', ${saveDataUrl(r.aadhaar)})`;
        if (r.pan?.startsWith('data:')) await tx`insert into worker_documents (worker_id, kind, file_key) values (${w.id}, 'pan', ${saveDataUrl(r.pan)})`;
        out.push(w as any);
      }
      return out;
    });
    let sent = 0;
    const skipped: string[] = [];
    if (b.send) {
      const devs = await sql`select id, serial_no from devices where site_id = ${b.site_id} and is_active`;
      if (!devs.length) skipped.push('No attendance machine is set for this site');
      for (const w of made) {
        let ok = 0;
        for (const d of devs) {
          const r = await trySetUser(d.id, w.device_pin, w.name);
          if (r === 'sent') ok++;
          else skipped.push(`${w.name} (ID ${w.device_pin}) on ${d.serial_no}: ${r === 'admin' ? 'admin ID there' : 'Read user list first'}`);
        }
        if (ok) sent++;
      }
    }
    await logActivity(req.auth.id, 'worker.spot_register', `${ag.name}: ${made.map((w) => `${w.device_pin} ${w.name}`).join(', ')}`.slice(0, 480));
    return {
      message: `${made.length} worker(s) registered for ${ag.name}${b.send ? ` · ${sent} sent to the machines` : ''}${skipped.length ? ` · ${skipped.length} not sent` : ''}`,
      agency: ag.name, workers: made, sent, skipped,
    };
  });

  /**
   * Give the next free Device IDs to selected workers that have none: higher than every ID used by a worker (not left)
   * or present on any machine, so nobody's punches get mixed. Workers that already have an ID are left alone.
   */
  app.post('/api/workers/assign-device-ids', async (req) => {
    if (req.auth.role === 'viewer') throw badRequest('View-only access');
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }), req.body);
    return sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(424242)`; // two people clicking at once must not get the same numbers
      const ws = await tx`select id, name, code from workers where id in ${tx(b.ids)} and device_pin is null ${inList('site_id', req.auth.sites)} order by code`;
      let next = (await maxPin(tx)) + 1;
      const given: string[] = [];
      for (const w of ws) {
        await tx`update workers set device_pin = ${String(next)}, updated_at = now() where id = ${w.id}`;
        given.push(`${w.name} → ${next}`);
        next++;
      }
      await logActivity(req.auth.id, 'worker.assign_device_ids', given.join(', ').slice(0, 480));
      return { message: ws.length ? `${ws.length} Device ID(s) given: ${given.join(', ')}` : 'All selected workers already have a Device ID' };
    });
  });

  /**
   * Admin: send many workers (ID + name) to the machines of their site — new IDs become normal users there,
   * the face is then enrolled on the machine. Admin IDs on a machine are never touched. Returns what happened per worker.
   */
  app.post('/api/workers/send-to-machines', async (req) => {
    requireAdmin(req);
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }), req.body);
    const ws = await sql`select id, code, name, device_pin, site_id from workers where id in ${sql(b.ids)} and status <> 'left' ${inList('site_id', req.auth.sites)} order by name`;
    const devsBySite = new Map<string, any[]>();
    let commands = 0;
    const done: string[] = [];
    const skipped: { name: string; reason: string }[] = [];
    for (const w of ws) {
      if (!w.device_pin) { skipped.push({ name: `${w.name} (${w.code})`, reason: 'no Device ID' }); continue; }
      if (!w.site_id) { skipped.push({ name: `${w.name} (${w.code})`, reason: 'no site' }); continue; }
      if (!devsBySite.has(w.site_id)) devsBySite.set(w.site_id, await sql`select id, serial_no from devices where site_id = ${w.site_id} and is_active`);
      const devs = devsBySite.get(w.site_id)!;
      if (!devs.length) { skipped.push({ name: `${w.name} (ID ${w.device_pin})`, reason: 'no machine for this site' }); continue; }
      const bad: string[] = [];
      let ok = 0;
      for (const d of devs) {
        const r = await trySetUser(d.id, w.device_pin, w.name);
        if (r === 'sent') ok++;
        else bad.push(`${d.serial_no}: ${r === 'admin' ? 'admin ID there' : 'Read user list first'}`);
      }
      commands += ok;
      if (ok) done.push(`${w.name} (ID ${w.device_pin})`);
      if (bad.length) skipped.push({ name: `${w.name} (ID ${w.device_pin})`, reason: bad.join('; ') });
    }
    await logActivity(req.auth.id, 'worker.send_to_machines', `${done.length} sent, ${skipped.length} skipped: ${done.join(', ')}`.slice(0, 480));
    return { message: `${done.length} worker(s) sent to the machines (${commands} command(s))${skipped.length ? ` · ${skipped.length} skipped` : ''}`, sent: done, skipped };
  });

  /** Remove the worker's ID (and face) from the attendance machines; the worker stays in the app. */
  app.post('/api/workers/:id/remove-from-devices', async (req: FastifyRequest<{ Params: { id: string } }>) => deleteWorkers(req, [req.params.id], 'device'));

  // Documents: Aadhaar front/back, election card, licence, extra photos.
  app.post('/api/workers/:id/documents', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const w = await loadWorker(req, req.params.id);
    const b = parse(z.object({ kind: z.enum(['aadhaar_front', 'aadhaar_back', 'pan', 'election', 'license', 'police_stamp', 'photo', 'other']), label: s(), file: z.string().min(10) }), req.body);
    const key = saveDataUrl(b.file);
    if (['aadhaar_front', 'aadhaar_back', 'pan', 'election', 'license'].includes(b.kind)) await sql`delete from worker_documents where worker_id = ${w.id} and kind = ${b.kind}`;
    const [r] = await sql`insert into worker_documents (worker_id, kind, label, file_key) values (${w.id}, ${b.kind}, ${b.label ?? null}, ${key}) returning *`;
    // The police stamp on the form is the confirmation: its photo marks the worker verified.
    if (b.kind === 'police_stamp') await sql`update workers set police_status = 'approved', police_submitted_on = coalesce(police_submitted_on, ${new Date(Date.now() + 19800000).toISOString().slice(0, 10)}) where id = ${w.id}`;
    return r;
  });
  app.delete('/api/workers/:id/documents/:docId', async (req: FastifyRequest<{ Params: { id: string; docId: string } }>) => {
    const w = await loadWorker(req, req.params.id);
    await sql`delete from worker_documents where id = ${req.params.docId} and worker_id = ${w.id}`;
    return { message: 'Deleted' };
  });

  // Face registration for mobile attendance: descriptor computed in the browser (face-api), photo kept as proof.
  app.put('/api/workers/:id/face', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const w = await loadWorker(req, req.params.id);
    const b = parse(z.object({ descriptor: z.array(z.number()).length(128).nullable(), photo: z.string().optional() }), req.body);
    const photo = b.photo ? saveDataUrl(b.photo) : null;
    await sql`update workers set face_descriptor = ${b.descriptor ? sql.json(b.descriptor) : null}, photo_file = coalesce(${photo}, photo_file), updated_at = now() where id = ${w.id}`;
    return { message: b.descriptor ? 'Face registered' : 'Face removed' };
  });

  /** Change many workers at once: agency, work type, site, pay settings. Rate only for admin. */
  app.post('/api/workers/bulk', async (req) => {
    const b = parse(z.object({
      ids: z.array(z.string().uuid()).min(1).max(1000),
      set: z.object({
        agency_id: z.string().uuid().nullable().optional(), work_type_id: z.coerce.number().int().nullable().optional(), site_id: z.string().uuid().optional(),
        pay_to: z.enum(['agency', 'worker']).optional(), rate_type: z.enum(['hour', 'day']).optional(), rate: z.coerce.number().min(0).max(100000).optional(),
        employment_type: z.enum(['contract', 'permanent']).optional(), status: z.enum(['active', 'left']).optional(),
        gender: z.enum(['male', 'female', 'other']).optional(),
        group_name: z.string().trim().max(60).nullable().optional(),
      }),
      remove_from_devices: z.boolean().optional(),
    }), req.body);
    const set: Record<string, unknown> = { ...b.set };
    if ('group_name' in set) set.group_name = (set.group_name as string | null)?.trim() || null;
    if ('rate' in set && req.auth.role !== 'admin') delete set.rate;
    if (set.site_id) assertSite(req, set.site_id as string);
    // Giving an agency means the agency bills for them, unless told otherwise.
    if (set.agency_id && !set.pay_to) set.pay_to = 'agency';
    if (set.agency_id === null) set.pay_to = 'worker';
    if (set.status === 'left') set.left_on = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
    if (!Object.keys(set).length) throw badRequest('Nothing to change');
    set.updated_at = new Date();
    const r = await sql`update workers set ${sql(set)} where id in ${sql(b.ids)} ${inList('site_id', req.auth.sites)} returning id, device_pin`;
    const n = b.remove_from_devices && req.auth.role === 'admin' ? await removeFromDevices(r.map((x) => x.device_pin)) : 0;
    await logActivity(req.auth.id, 'worker.bulk', `${r.length} workers: ${Object.keys(b.set).join(', ')}${n ? ' + removed from machines' : ''}`);
    return { message: `${r.length} worker(s) updated${n ? ` · their IDs will be removed from ${n} machine(s)` : ''}` };
  });

  /** Police form details common to an agency's workers (rows 2–5, E, F) + the agency's rows 6–7. Shown on every form of its workers. */
  const POLICE_KEYS = ['police_company', 'work_text', 'employment_type', 'pay_scale', 'landlord_name', 'landlord_mobile', 'acquaintance1_name', 'acquaintance1_mobile', 'acquaintance2_name', 'acquaintance2_mobile'] as const;
  const WORKER_COL: Record<string, string> = { police_company: 'police_company', work_text: 'work_division', pay_scale: 'pay_scale', landlord_name: 'landlord_name', landlord_mobile: 'landlord_mobile', acquaintance1_name: 'acquaintance1_name', acquaintance1_mobile: 'acquaintance1_mobile', acquaintance2_name: 'acquaintance2_name', acquaintance2_mobile: 'acquaintance2_mobile' };
  app.put('/api/agencies/:id/police', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    if (req.auth.role === 'viewer') throw badRequest('View-only access');
    const id = parse(z.string().uuid(), req.params.id);
    const t = (n: number) => z.string().trim().max(n).nullable().optional();
    const b = parse(z.object({
      defaults: z.object({
        police_company: t(200), work_text: t(200), employment_type: z.enum(['', 'contract', 'permanent']).nullable().optional(), pay_scale: t(200),
        landlord_name: t(120), landlord_mobile: t(40), acquaintance1_name: t(120), acquaintance1_mobile: t(40), acquaintance2_name: t(120), acquaintance2_mobile: t(40),
      }),
      agency: z.object({ contact_person: t(120), mobile: t(40), address: t(400), license_no: t(120) }).optional(),
      clear_workers: z.boolean().optional(),
    }), req.body);
    const [a] = await sql`select id, name from agencies where id = ${id}`;
    if (!a) throw badRequest('Agency not found');
    const defaults = Object.fromEntries(POLICE_KEYS.map((k) => [k, (b.defaults[k] ?? '').trim()]).filter(([, v]) => v));
    await sql`update agencies set police_defaults = ${sql.json(defaults)} where id = ${id}`;
    let extra = '';
    if (b.agency) {
      if (req.auth.role !== 'admin' && !req.auth.grant) extra = ' · contact / licence need admin';
      else { await sql`update agencies set ${sql({ contact_person: b.agency.contact_person || null, mobile: b.agency.mobile || null, address: b.agency.address || null, license_no: b.agency.license_no || null })} where id = ${id}`; }
    }
    // Let the agency value show for everyone: clear the workers' own values of the rows filled here.
    if (b.clear_workers) {
      const cols = Object.keys(defaults).map((k) => WORKER_COL[k]).filter(Boolean);
      if (cols.length) {
        const r = await sql`update workers set ${sql(Object.fromEntries(cols.map((c) => [c, null])))}, updated_at = now() where agency_id = ${id} ${inList('site_id', req.auth.sites)} returning id`;
        extra += ` · own values cleared on ${r.length} worker(s)`;
      }
    }
    await logActivity(req.auth.id, 'agency.police', `${a.name}: ${Object.keys(defaults).join(', ')}${extra}`);
    return { message: `Saved for all workers of ${a.name}${extra}` };
  });

  // Police verification status in bulk.
  app.post('/api/workers/police-status', async (req) => {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1), police_status: z.enum(['pending', 'submitted', 'approved', 'rejected']), date: d() }), req.body);
    const r = await sql`update workers set police_status = ${b.police_status}, police_submitted_on = coalesce(${b.date || null}, police_submitted_on)
      where id in ${sql(b.ids)} ${inList('site_id', req.auth.sites)} returning id`;
    return { message: `${r.length} updated` };
  });
}

/** Highest numeric Device ID in use by a worker (not left), on any machine, or in any punch. */
async function maxPin(q: any): Promise<number> {
  const [{ max }] = await q`select greatest(
      coalesce((select max(device_pin::bigint) from workers where device_pin ~ '^[0-9]{1,9}$' and status <> 'left'), 0),
      coalesce((select max(pin::bigint) from device_users where pin ~ '^[0-9]{1,9}$'), 0),
      coalesce((select max(device_pin::bigint) from punches where device_pin ~ '^[0-9]{1,9}$'), 0)) as max`;
  return Number(max);
}
