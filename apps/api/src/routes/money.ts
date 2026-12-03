import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { inList, sql } from '../db';
import { parse } from '../lib/validate';
import { assertSite, requireAdmin, siteScope } from '../lib/auth';
import { badRequest, notFound } from '../lib/errors';
import { clean } from '../lib/util';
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
