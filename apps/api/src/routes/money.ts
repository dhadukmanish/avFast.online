import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { inList, sql } from '../db';
import { parse } from '../lib/validate';
import { assertSite, requireAdmin, siteScope } from '../lib/auth';
import { badRequest, notFound } from '../lib/errors';
import { clean, logActivity } from '../lib/util';
import { computeRange, payoutSummary } from '../services/compute';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
type Q = { from?: string; to?: string; site_id?: string; agency_id?: string; worker_id?: string };

const advanceSchema = z.object({ entry_date: date, agency_id: z.string().uuid().nullable().optional(), worker_id: z.string().uuid().nullable().optional(), site_id: z.string().uuid().nullable().optional(), amount: z.coerce.number().positive(), note: z.string().max(300).nullable().optional() });
const billSchema = z.object({ bill_date: date, agency_id: z.string().uuid(), site_id: z.string().uuid().nullable().optional(), description: z.string().min(1).max(500), quantity: z.coerce.number().nullable().optional(), unit: z.string().max(30).nullable().optional(), rate: z.coerce.number().nullable().optional(), amount: z.coerce.number().positive() });
const paymentSchema = z.object({ pay_date: date, agency_id: z.string().uuid().nullable().optional(), worker_id: z.string().uuid().nullable().optional(), site_id: z.string().uuid().nullable().optional(), period_from: date.nullable().optional(), period_to: date.nullable().optional(), amount: z.coerce.number().positive(), mode: z.string().max(30).optional(), reference: z.string().max(100).nullable().optional(), note: z.string().max(300).nullable().optional() });

/** Money: payout summary, agency bill, advances, lumpsum work bills, payments. Admin only. */
export default async function moneyRoutes(app: FastifyInstance) {
  app.addHook('preHandler', async (req) => {
    if (req.url.startsWith('/api/payouts') || req.url.startsWith('/api/advances') || req.url.startsWith('/api/work-bills') || req.url.startsWith('/api/payments')) requireAdmin(req);
  });

  app.get('/api/payouts/summary', async (req: FastifyRequest<{ Querystring: Q }>) => {
    const from = parse(date, req.query.from);
    const to = parse(date, req.query.to);
    return payoutSummary({ from, to, sites: siteScope(req, req.query.site_id) });
  });

  /** Bill of one agency (or statement of one direct-paid worker) for a period. */
  app.get('/api/payouts/statement', async (req: FastifyRequest<{ Querystring: Q }>) => {
    const from = parse(date, req.query.from);
    const to = parse(date, req.query.to);
    const sites = siteScope(req, req.query.site_id);
    const { agency_id, worker_id } = req.query;
    if (!agency_id && !worker_id) throw badRequest('agency_id or worker_id');
    const rows = (await computeRange({ from, to, sites, agencyId: agency_id, workerId: worker_id })).filter((r) => r.days.length && (worker_id || r.worker.pay_to === 'agency'));
    const scope = inList('site_id', sites);
    const who = agency_id ? sql`agency_id = ${agency_id}` : sql`worker_id = ${worker_id!}`;
    const bills = agency_id ? await sql`select * from work_bills where not is_deleted and agency_id = ${agency_id} and bill_date between ${from} and ${to} ${scope} order by bill_date` : [];
    const advances = await sql`select * from advances where not is_deleted and ${who} and entry_date between ${from} and ${to} ${scope} order by entry_date`;
    const payments = await sql`select * from payments where not is_deleted and ${who}
      and ((period_from is not null and period_from >= ${from} and period_to <= ${to}) or (period_from is null and pay_date between ${from} and ${to})) ${scope} order by pay_date`;
    const [payee] = agency_id ? await sql`select id, name, mobile, address, gst_no, contract_type, bank_name, account_no, ifsc_code from agencies where id = ${agency_id}` : await sql`select id, name, code, mobile, bank_name, account_no, ifsc_code, upi_id from workers where id = ${worker_id!}`;
    if (!payee) throw notFound();
    return { payee, from, to, workers: rows.map((r) => ({ ...r.worker, ...r.total })), bills, advances, payments };
  });

  const list = (table: string, dateCol: string) =>
    app.get(`/api/${table.replace('_', '-')}`, async (req: FastifyRequest<{ Querystring: Q }>) => sql`
      select x.*, a.name as agency_name, w.name as worker_name, w.code as worker_code, s.name as site_name from ${sql(table)} x
      left join agencies a on a.id = x.agency_id ${table === 'work_bills' ? sql`left join workers w on false` : sql`left join workers w on w.id = x.worker_id`} left join sites s on s.id = x.site_id
      where not x.is_deleted ${req.query.from ? sql`and ${sql('x.' + dateCol)} >= ${req.query.from}` : sql``} ${req.query.to ? sql`and ${sql('x.' + dateCol)} <= ${req.query.to}` : sql``}
      ${req.query.agency_id ? sql`and x.agency_id = ${req.query.agency_id}` : sql``} ${req.query.worker_id && table !== 'work_bills' ? sql`and x.worker_id = ${req.query.worker_id}` : sql``}
      ${inList('x.site_id', siteScope(req, req.query.site_id))}
      order by ${sql('x.' + dateCol)} desc, x.created_at desc limit 1000`);
  /** Payment history: every payment with its worker-wise split (Depart pay keeps one line per worker). */
  app.get('/api/payments/history', async (req: FastifyRequest<{ Querystring: Q & { mode?: string } }>) => {
    const from = parse(date, req.query.from);
    const to = parse(date, req.query.to);
    const pays = await sql`select x.id, to_char(x.pay_date, 'YYYY-MM-DD') as pay_date, to_char(x.period_from, 'YYYY-MM-DD') as period_from, to_char(x.period_to, 'YYYY-MM-DD') as period_to,
        x.amount::float as amount, x.mode, x.reference, x.note, x.created_at, x.agency_id, x.worker_id,
        coalesce(a.name, wa.name) as agency_name, a.is_depart, w.name as worker_name, w.device_pin as worker_pin, u.name as by_name, x.edited_at, eu.name as edited_by_name
      from payments x left join agencies a on a.id = x.agency_id left join workers w on w.id = x.worker_id left join agencies wa on wa.id = w.agency_id left join users u on u.id = x.created_by left join users eu on eu.id = x.edited_by
      where not x.is_deleted and x.pay_date between ${from} and ${to}
        ${req.query.agency_id ? sql`and (x.agency_id = ${req.query.agency_id} or w.agency_id = ${req.query.agency_id})` : sql``}
        ${req.query.mode ? sql`and x.mode = ${req.query.mode}` : sql``}
        ${inList('x.site_id', siteScope(req, req.query.site_id))}
      order by x.pay_date desc, x.created_at desc limit 3000`;
    const ids = pays.map((p) => p.id);
    const lines = ids.length ? await sql`select l.payment_id, l.worker_id, l.amount::float as amount, w.name, w.device_pin, w.code
      from payment_lines l join workers w on w.id = l.worker_id where l.payment_id in ${sql(ids)} order by nullif(regexp_replace(w.device_pin, '\D', '', 'g'), '')::int nulls last, w.name` : [];
    const by = new Map<string, any[]>();
    for (const l of lines) { const x = by.get(l.payment_id) ?? []; x.push(l); by.set(l.payment_id, x); }
    return pays.map((p) => ({ ...p, lines: by.get(p.id) ?? [] }));
  });

  /** Correct a payment: date / mode / reference / note, and the amount — or, for a split payment, each worker's amount (0 = remove). */
  app.put('/api/payments/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const b = parse(z.object({
      pay_date: date, mode: z.string().max(30), reference: z.string().max(100).nullable().optional(), note: z.string().max(300).nullable().optional(),
      amount: z.coerce.number().positive().optional(),
      lines: z.array(z.object({ worker_id: z.string().uuid(), amount: z.coerce.number().min(0) })).optional(),
    }), req.body);
    const [p] = await sql`select * from payments where id = ${req.params.id} and not is_deleted`;
    if (!p) throw notFound('Payment not found');
    const old = await sql`select worker_id, amount::float as amount from payment_lines where payment_id = ${p.id}`;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    let amount = r2(Number(p.amount));
    let keep: { worker_id: string; amount: number }[] | null = null;
    if (old.length) {
      if (!b.lines) throw badRequest('Give the amount of each worker');
      const known = new Set(old.map((l) => l.worker_id as string));
      if (b.lines.some((l) => !known.has(l.worker_id))) throw badRequest('Only workers already in this payment can be changed');
      keep = b.lines.filter((l) => l.amount > 0).map((l) => ({ worker_id: l.worker_id, amount: r2(l.amount) }));
      if (!keep.length) throw badRequest('Nothing left in this payment — delete it instead');
      amount = r2(keep.reduce((s, l) => s + l.amount, 0));
    } else if (b.amount) amount = r2(b.amount);
    await sql.begin(async (tx) => {
      await tx`update payments set pay_date = ${b.pay_date}, mode = ${b.mode}, reference = ${b.reference ?? null}, note = ${b.note ?? null}, amount = ${amount}, edited_at = now(), edited_by = ${req.auth.id ?? null} where id = ${p.id}`;
      if (keep) {
        await tx`delete from payment_lines where payment_id = ${p.id}`;
        for (const l of keep) await tx`insert into payment_lines ${tx({ payment_id: p.id, worker_id: l.worker_id, amount: l.amount })}`;
      }
    });
    await logActivity(req.auth.id ?? null, 'payment.edit', `${p.id}: ${Number(p.amount)} → ${amount}, date ${b.pay_date}`);
    return { message: `Payment saved: ${amount.toFixed(2)}`, amount };
  });

  list('advances', 'entry_date');
  list('work_bills', 'bill_date');
  list('payments', 'pay_date');

  app.post('/api/advances', async (req) => {
    const b = clean(parse(advanceSchema, req.body)) as Record<string, any>;
    if (!b.agency_id && !b.worker_id) throw badRequest('Select an agency or a worker');
    if (b.worker_id) {
      const [w] = await sql`select agency_id, pay_to, site_id from workers where id = ${b.worker_id}`;
      if (!w) throw notFound('Worker not found');
      b.agency_id = w.pay_to === 'agency' ? w.agency_id : null; // agency-paid worker: comes off the agency bill
      b.site_id = b.site_id ?? w.site_id;
    }
    assertSite(req, b.site_id);
    const [r] = await sql`insert into advances ${sql({ ...b, created_by: req.auth.id })} returning *`;
    return r;
  });
  app.post('/api/work-bills', async (req) => {
    const b = clean(parse(billSchema, req.body));
    const [r] = await sql`insert into work_bills ${sql({ ...b, created_by: req.auth.id } as any)} returning *`;
    return r;
  });
  app.post('/api/payments', async (req) => {
    const b = clean(parse(paymentSchema, req.body)) as Record<string, any>;
    if (!b.agency_id === !b.worker_id) throw badRequest('Payment is either to an agency or to a worker');
    if ((b.period_from && !b.period_to) || (!b.period_from && b.period_to)) throw badRequest('Give both period dates');
    const [r] = await sql`insert into payments ${sql({ ...b, created_by: req.auth.id })} returning *`;
    return r;
  });
  for (const t of ['advances', 'work_bills', 'payments']) {
    app.delete(`/api/${t.replace('_', '-')}/:id`, async (req: FastifyRequest<{ Params: { id: string } }>) => {
      const r = await sql`update ${sql(t)} set is_deleted = true where id = ${req.params.id} returning id`;
      if (!r.length) throw notFound();
      return { message: 'Deleted' };
    });
  }
}
