import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { addDays, round2, todayIST } from '@afb/shared';
import { getSetting, inList, sql } from '../db';
import { parse } from '../lib/validate';
import { assertSite, requireAdmin, siteScope } from '../lib/auth';
import { badRequest, notFound } from '../lib/errors';
import { fileField } from '../lib/files';
import { logActivity } from '../lib/util';
import { computeRange } from '../services/compute';
import { computeHisab, khataTotals, ratesFor } from '../services/hisab';
import { DEFAULT_API_URL, connectionInfo, encryptSecret, decryptSecret, maskToken, sendWhatsapp, type WaStored } from '../services/whatsapp';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();
const rateSchema = z.object({
  id: uuid.optional(), site_id: uuid.nullable().optional(), name: z.string().trim().min(1).max(120),
  basis: z.enum(['headcount', 'hours', 'machine', 'measure']), unit: z.string().trim().min(1).max(30),
  rate: z.coerce.number().min(0), total_qty: z.coerce.number().min(0).nullable().optional(), source: z.enum(['machine', 'supervisor']),
});

/** Agency payout setting (rate lines), supervisor site diary, agency hisab → bill, khata, WhatsApp. */
export default async function hisabRoutes(app: FastifyInstance) {
  // ---------- Rate lines of an agency
  app.get('/api/agencies/:id/rates', async (req: FastifyRequest<{ Params: { id: string } }>) => ratesFor(req.params.id, null));
  app.put('/api/agencies/:id/rates', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const { rates } = parse(z.object({ rates: z.array(rateSchema).max(50) }), req.body);
    const agencyId = req.params.id;
    await sql.begin(async (tx) => {
      const keep: string[] = [];
      for (const [i, r] of rates.entries()) {
        const row = { agency_id: agencyId, site_id: r.site_id ?? null, name: r.name, basis: r.basis, unit: r.unit, rate: r.rate, total_qty: r.total_qty ?? null, source: r.basis === 'headcount' || r.basis === 'hours' ? r.source : 'supervisor', sort: i, is_active: true };
        const [x] = r.id ? await tx`update agency_rates set ${tx(row)} where id = ${r.id} and agency_id = ${agencyId} returning id` : await tx`insert into agency_rates ${tx(row)} returning id`;
        if (x) keep.push(x.id);
      }
      const gone = await tx`select id from agency_rates where agency_id = ${agencyId} ${keep.length ? tx`and id not in ${tx(keep)}` : tx``}`;
      for (const g of gone) {
        const [used] = await tx`select 1 from site_diary where rate_id = ${g.id} union all select 1 from work_bills where rate_id = ${g.id} limit 1`;
        if (used) await tx`update agency_rates set is_active = false where id = ${g.id}`;
        else await tx`delete from agency_rates where id = ${g.id}`;
      }
    });
    await logActivity(req.auth.id, 'agency.rates', `${agencyId}: ${rates.map((r) => `${r.name} ${r.rate}/${r.unit}`).join(', ')}`.slice(0, 480));
    return { message: 'Payout setting saved' };
  });

  // ---------- Supervisor site diary
  app.get('/api/diary', async (req: FastifyRequest<{ Querystring: { date?: string; site_id?: string } }>) => {
    const d = parse(date, req.query.date ?? todayIST());
    const siteId = parse(uuid, req.query.site_id);
    assertSite(req, siteId);
    const rates = await sql`select r.id, r.agency_id, r.name, r.basis, r.unit, r.source, a.name as agency_name from agency_rates r join agencies a on a.id = r.agency_id
      where r.is_active and a.is_active and (r.site_id is null or r.site_id = ${siteId}) order by a.name, r.sort`;
    const entries = await sql`select agency_id, rate_id, qty::float as qty, note, photo_file, updated_at from site_diary where entry_date = ${d} and site_id = ${siteId}`;
    const people = await computeRange({ from: d, to: d, sites: [siteId] });
    const machine: Record<string, { present: number; hours: number; own: number }> = {};
    for (const p of people) {
      if (!p.worker.agency_id || !p.days.length) continue;
      const m = (machine[p.worker.agency_id] ??= { present: 0, hours: 0, own: 0 });
      if (p.worker.pay_to !== 'agency') { m.own += 1; continue; } // paid to the worker directly: not in the agency's count
      m.present += 1;
      m.hours = round2(m.hours + p.total.hours);
    }
    const agencies = [...new Map(rates.map((r) => [r.agency_id, { id: r.agency_id, name: r.agency_name }])).values()].map((a) => ({
      ...a, machine: machine[a.id] ?? { present: 0, hours: 0, own: 0 }, rates: rates.filter((r) => r.agency_id === a.id).map(({ agency_id, agency_name, ...r }) => r),
    }));
    return { date: d, site_id: siteId, agencies, entries };
  });

  app.put('/api/diary', async (req) => {
    if (req.auth.role === 'viewer') throw badRequest('View-only access');
    const b = parse(z.object({
      date, site_id: uuid,
      items: z.array(z.object({ agency_id: uuid, rate_id: uuid.nullable(), qty: z.coerce.number().min(0).max(1e9).nullable().optional(), note: z.string().max(500).nullable().optional(), photo: z.string().nullable().optional() })).max(500),
    }), req.body);
    assertSite(req, b.site_id);
    if (req.auth.role !== 'admin' && b.date < addDays(todayIST(), -3)) throw badRequest('Only the last 3 days can be changed. Ask admin for older days.');
    let saved = 0;
    await sql.begin(async (tx) => {
      for (const it of b.items) {
        const where = tx`entry_date = ${b.date} and site_id = ${b.site_id} and agency_id = ${it.agency_id} and rate_id is not distinct from ${it.rate_id}`;
        const photo = fileField(it.photo); // undefined = keep as is
        const [cur] = await tx`select photo_file from site_diary where ${where}`;
        const nextPhoto = photo === undefined ? cur?.photo_file ?? null : photo;
        if (it.qty == null && !it.note && !nextPhoto) {
          if (cur) await tx`delete from site_diary where ${where}`;
          continue;
        }
        const row = { qty: it.qty ?? null, note: it.note || null, photo_file: nextPhoto, updated_by: req.auth.id, updated_at: new Date() };
        if (cur) await tx`update site_diary set ${tx(row)} where ${where}`;
        else await tx`insert into site_diary ${tx({ ...row, entry_date: b.date, site_id: b.site_id, agency_id: it.agency_id, rate_id: it.rate_id, created_by: req.auth.id })}`;
        saved++;
      }
    });
    await logActivity(req.auth.id, 'diary.save', `${b.date} ${b.site_id}: ${saved} entries`);
    return { message: `Diary saved (${saved})` };
  });

  // ---------- Agency hisab (admin)
  app.get('/api/hisab', async (req: FastifyRequest<{ Querystring: { agency_id?: string; from?: string; to?: string; site_id?: string } }>) => {
    requireAdmin(req);
    const agencyId = parse(uuid, req.query.agency_id);
    const r = await computeHisab(agencyId, parse(date, req.query.from), parse(date, req.query.to), siteScope(req, req.query.site_id));
    if (!r.agency) throw notFound('Agency not found');
    return r;
  });

  app.post('/api/hisab/bill', async (req) => {
    requireAdmin(req);
    const b = parse(z.object({
      agency_id: uuid, from: date, to: date, bill_date: date, site_id: uuid.nullable().optional(), bill_file: z.string().nullable().optional(),
      lines: z.array(z.object({ rate_id: uuid, description: z.string().min(1).max(300), quantity: z.coerce.number().min(0), unit: z.string().max(30), rate: z.coerce.number().min(0), amount: z.coerce.number().min(0) })).min(1),
    }), req.body);
    const lines = b.lines.filter((l) => l.amount > 0);
    if (!lines.length) throw badRequest('Nothing to bill — all amounts are 0');
    const file = b.bill_file ? fileField(b.bill_file) : null;
    const made = await sql.begin(async (tx) => {
      const clash = await tx`select r.name from work_bills w join agency_rates r on r.id = w.rate_id where not w.is_deleted and w.rate_id in ${tx(lines.map((l) => l.rate_id))} and w.period_from <= ${b.to} and w.period_to >= ${b.from} limit 1`;
      if (clash.length) throw badRequest(`"${clash[0].name}" is already billed for part of this period. Delete that bill first (Advances / Bills / Paid).`);
      for (const l of lines) await tx`insert into work_bills ${tx({ bill_date: b.bill_date, agency_id: b.agency_id, site_id: b.site_id ?? null, description: l.description, quantity: l.quantity, unit: l.unit, rate: l.rate, amount: round2(l.amount), rate_id: l.rate_id, period_from: b.from, period_to: b.to, bill_file: file ?? null, created_by: req.auth.id })}`;
      return lines.length;
    });
    const total = round2(lines.reduce((s, l) => s + l.amount, 0));
    await logActivity(req.auth.id, 'hisab.bill', `${b.agency_id} ${b.from}..${b.to}: ₹${total}`);
    return { message: `Bill saved: ${made} line(s), ₹${total}`, total };
  });

  // ---------- Khata
  app.get('/api/khata/summary', async (req: FastifyRequest<{ Querystring: { site_id?: string } }>) => {
    requireAdmin(req);
    const sites = siteScope(req, req.query.site_id);
    const scope = inList('site_id', sites);
    return sql`select a.id, a.name, a.mobile,
        (select count(*)::int from agency_rates r where r.agency_id = a.id and r.is_active) as rate_lines,
        (select string_agg(distinct r.basis, ',') from agency_rates r where r.agency_id = a.id and r.is_active) as bases,
        coalesce((select sum(amount) from work_bills where not is_deleted and agency_id = a.id ${scope}), 0)::float as billed,
        coalesce((select sum(amount) from advances where not is_deleted and agency_id = a.id ${scope}), 0)::float as advances,
        coalesce((select sum(amount) from payments where not is_deleted and agency_id = a.id ${scope}), 0)::float as paid,
        (select max(pay_date) from payments where not is_deleted and agency_id = a.id ${scope}) as last_paid,
        (select max(period_to) from work_bills where not is_deleted and agency_id = a.id ${scope}) as billed_upto
      from agencies a where a.is_active order by a.name`;
  });

  app.get('/api/khata', async (req: FastifyRequest<{ Querystring: { agency_id?: string; site_id?: string } }>) => {
    requireAdmin(req);
    const agencyId = parse(uuid, req.query.agency_id);
    const sites = siteScope(req, req.query.site_id);
    const scope = inList('site_id', sites);
    const rows = await sql`
      select id, 'bill' as kind, bill_date as d, description as text, amount::float as credit, 0::float as debit, period_from, period_to, created_at from work_bills where not is_deleted and agency_id = ${agencyId} ${scope}
      union all select id, 'advance', entry_date, coalesce(note, 'Advance'), 0, amount::float, null, null, created_at from advances where not is_deleted and agency_id = ${agencyId} ${scope}
      union all select id, 'payment', pay_date, concat_ws(' · ', mode, reference, note), 0, amount::float, period_from, period_to, created_at from payments where not is_deleted and agency_id = ${agencyId} ${scope}
      order by d, created_at`;
    let bal = 0;
    const list = rows.map((r) => ({ ...r, balance: (bal = round2(bal + r.credit - r.debit)) }));
    return { rows: list, totals: await khataTotals(agencyId, sites) };
  });

  // ---------- WhatsApp (settings + send)
  app.get('/api/settings/whatsapp', async (req) => {
    requireAdmin(req);
    const s = await getSetting<WaStored>('whatsapp');
    const t = decryptSecret(s.tokenEnc);
    return { enabled: !!s.enabled, apiUrl: s.apiUrl || DEFAULT_API_URL, device: s.device ?? '', tokenSet: !!t, tokenMasked: t ? maskToken(t) : '' };
  });
  app.put('/api/settings/whatsapp', async (req) => {
    requireAdmin(req);
    const b = parse(z.object({ enabled: z.boolean(), apiUrl: z.string().url().max(200).optional(), device: z.string().max(100).optional(), token: z.string().max(500).optional() }), req.body);
    const cur = await getSetting<WaStored>('whatsapp');
    const tokenEnc = b.token ? encryptSecret(b.token.trim()) : cur.tokenEnc;
    if (b.enabled && !tokenEnc) throw badRequest('Enter the WhatsApp API token first');
    const v = { enabled: b.enabled, apiUrl: b.apiUrl || DEFAULT_API_URL, device: b.device ?? '', tokenEnc };
    await sql`insert into settings (key, value) values ('whatsapp', ${sql.json(v as any)}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
    return { message: 'WhatsApp saved' };
  });
  app.get('/api/settings/whatsapp/status', async (req) => {
    requireAdmin(req);
    return connectionInfo();
  });
  app.post('/api/settings/whatsapp/test', async (req) => {
    requireAdmin(req);
    const { to } = parse(z.object({ to: z.string().min(10) }), req.body);
    return sendWhatsapp({ to, message: 'Test message from AvFast Labour — WhatsApp is connected.', event: 'TEST', userId: req.auth.id, ignoreEnabled: true });
  });
  app.post('/api/whatsapp/send', async (req) => {
    if (req.auth.role === 'viewer') throw badRequest('View-only access');
    const b = parse(z.object({ to: z.string().min(10).max(20), message: z.string().min(1).max(4000), event: z.string().max(40), ref: z.string().max(100).nullable().optional() }), req.body);
    const r = await sendWhatsapp({ ...b, userId: req.auth.id });
    if (!r.ok) throw badRequest(r.error ?? 'Could not send');
    return { message: 'Sent on WhatsApp' };
  });
  app.get('/api/whatsapp/messages', async (req) => {
    requireAdmin(req);
    return sql`select * from whatsapp_messages order by created_at desc limit 200`;
  });
}
