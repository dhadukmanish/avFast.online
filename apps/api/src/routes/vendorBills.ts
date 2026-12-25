import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { inList, sql } from '../db';
import { parse } from '../lib/validate';
import { assertSite, requireAdmin, siteScope } from '../lib/auth';
import { badRequest, notFound } from '../lib/errors';
import { logActivity } from '../lib/util';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const r2 = (n: number) => Math.round(n * 100) / 100;
const txt = (n: number) => z.string().trim().max(n).nullable().optional().transform((v) => (v ? v : null));
const lineSchema = z.object({
  description: z.string().trim().min(1).max(300),
  qty: z.coerce.number().min(0).max(1e9).nullable().optional(),
  unit: txt(30),
  qty2: z.coerce.number().min(0).max(1e9).nullable().optional(),
  unit2: txt(30),
  rate: z.coerce.number().min(0).max(1e9).nullable().optional(),
  amount: z.coerce.number().min(0).max(1e9).nullable().optional(),
});
const billSchema = z.object({
  agency_id: z.string().uuid(), site_id: z.string().uuid().nullable().optional(), bill_date: date,
  ref_no: txt(60), note: txt(300), lines: z.array(lineSchema).min(1).max(200),
  bill_kind: z.enum(['parent', 'child']).default('parent'), parent_id: z.string().uuid().nullable().optional(),
});
const payModes = z.enum(['cash', 'bank', 'upi', 'cheque']);

/** Amount of a line: qty × qty2 × rate when qty and rate are given (qty2 blank = 1), else the typed amount. */
function lineAmount(l: z.infer<typeof lineSchema>) {
  if (l.qty != null && l.rate != null && (l.amount == null || l.amount === 0)) return r2(l.qty * (l.qty2 ?? 1) * l.rate);
  return r2(l.amount ?? 0);
}

/** Agency bills (invoices) with part payments, for agencies that are neither Depart nor Salaried. Admin only. */
export default async function vendorBillRoutes(app: FastifyInstance) {
  app.addHook('preHandler', async (req) => {
    if (req.url.startsWith('/api/vendor-bill')) requireAdmin(req);
  });

  const eligible = async (agencyId: string) => {
    const [a] = await sql`select id, name, is_depart, is_salaried from agencies where id = ${agencyId}`;
    if (!a) throw notFound('Agency not found');
    if (a.is_depart || a.is_salaried) throw badRequest('Bills are for agencies that are not Depart and not Salaried');
    return a;
  };

  /** A child bill must point to a parent bill (not a child) of the same agency. */
  const checkParent = async (b: z.infer<typeof billSchema>, selfId?: string) => {
    if (b.bill_kind !== 'child') return null;
    if (!b.parent_id) throw badRequest('Choose the parent bill');
    if (b.parent_id === selfId) throw badRequest('A bill cannot be its own parent');
    const [p] = await sql`select agency_id, bill_kind from vendor_bills where id = ${b.parent_id} and not is_deleted`;
    if (!p) throw notFound('Parent bill not found');
    if (p.agency_id !== b.agency_id) throw badRequest('The parent bill is of another agency');
    if (p.bill_kind === 'child') throw badRequest('Choose a parent bill, not a child bill');
    return b.parent_id;
  };

  /** Every bill (with lines and payments) and per-agency totals. */
  app.get('/api/vendor-bills', async (req: FastifyRequest<{ Querystring: { site_id?: string; agency_id?: string } }>) => {
    const sites = siteScope(req, req.query.site_id);
    const ag = req.query.agency_id ? sql`and vb.agency_id = ${parse(z.string().uuid(), req.query.agency_id)}` : sql``;
    const bills = await sql`
      select vb.id, vb.bill_no, vb.agency_id, a.name as agency_name, a.mobile as agency_mobile, vb.site_id, vb.bill_date, vb.ref_no, vb.note,
             vb.total::float as total, vb.bill_kind, vb.parent_id, (select pb.bill_no from vendor_bills pb where pb.id = vb.parent_id) as parent_no, vb.created_at, vb.edited_at, u.name as created_by_name
        from vendor_bills vb join agencies a on a.id = vb.agency_id left join users u on u.id = vb.created_by
       where not vb.is_deleted ${ag} ${inList('vb.site_id', sites)}
       order by vb.bill_date desc, vb.bill_no desc`;
    const ids = bills.map((b) => b.id);
    const lines = ids.length ? await sql`select bill_id, sort, description, qty::float as qty, unit, qty2::float as qty2, unit2, rate::float as rate, amount::float as amount from vendor_bill_lines where bill_id in ${sql(ids)} order by bill_id, sort, id` : [];
    const pays = ids.length ? await sql`select p.id, p.bill_id, p.receipt, p.pay_date, p.amount::float as amount, p.mode, p.reference, p.note, p.created_at, u.name as created_by_name
        from vendor_bill_payments p left join users u on u.id = p.created_by where not p.is_deleted and p.bill_id in ${sql(ids)} order by p.pay_date, p.created_at` : [];
    const out = bills.map((b) => {
      const ps = pays.filter((p) => p.bill_id === b.id);
      const paid = r2(ps.reduce((s, p) => s + p.amount, 0));
      return { ...b, lines: lines.filter((l) => l.bill_id === b.id), payments: ps, paid, balance: r2(b.total - paid) };
    });
    return { bills: out };
  });

  app.post('/api/vendor-bills', async (req) => {
    const b = parse(billSchema, req.body);
    assertSite(req, b.site_id);
    const a = await eligible(b.agency_id);
    const parentId = await checkParent(b);
    const lines = b.lines.map((l, i) => ({ ...l, amount: lineAmount(l), sort: i }));
    const total = r2(lines.reduce((s, l) => s + l.amount, 0));
    if (total <= 0) throw badRequest('Bill total must be more than 0');
    const bill = await sql.begin(async (tx) => {
      const [r] = await tx`insert into vendor_bills ${tx({ agency_id: b.agency_id, site_id: b.site_id ?? null, bill_date: b.bill_date, ref_no: b.ref_no, note: b.note, total, bill_kind: b.bill_kind, parent_id: parentId, created_by: req.auth.id ?? null })} returning id, bill_no`;
      for (const l of lines) await tx`insert into vendor_bill_lines ${tx({ bill_id: r.id, sort: l.sort, description: l.description, qty: l.qty ?? null, unit: l.unit, qty2: l.qty2 ?? null, unit2: l.unit2, rate: l.rate ?? null, amount: l.amount })}`;
      return r;
    });
    await logActivity(req.auth.id ?? null, 'bill.add', `${a.name} #${bill.bill_no}: ${total}`);
    return { id: bill.id, bill_no: Number(bill.bill_no), total, message: `Bill #${bill.bill_no} saved: ₹${total}` };
  });

  app.put('/api/vendor-bills/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const id = parse(z.string().uuid(), req.params.id);
    const b = parse(billSchema, req.body);
    assertSite(req, b.site_id);
    const [old] = await sql`select id, agency_id, bill_no from vendor_bills where id = ${id} and not is_deleted`;
    if (!old) throw notFound('Bill not found');
    await eligible(b.agency_id);
    const [{ paid }] = await sql`select coalesce(sum(amount), 0)::float as paid from vendor_bill_payments where bill_id = ${id} and not is_deleted`;
    if (paid > 0 && b.agency_id !== old.agency_id) throw badRequest('This bill has payments — the agency cannot be changed');
    const parentId = await checkParent(b, id);
    if (b.bill_kind === 'child' || b.agency_id !== old.agency_id) {
      const [{ kids }] = await sql`select count(*)::int as kids from vendor_bills where parent_id = ${id} and not is_deleted`;
      if (kids) throw badRequest('This bill has child bills — it must stay a parent bill of the same agency');
    }
    const lines = b.lines.map((l, i) => ({ ...l, amount: lineAmount(l), sort: i }));
    const total = r2(lines.reduce((s, l) => s + l.amount, 0));
    if (total <= 0) throw badRequest('Bill total must be more than 0');
    if (total < paid) throw badRequest(`Already paid ₹${paid} on this bill — the total cannot be less`);
    await sql.begin(async (tx) => {
      await tx`update vendor_bills set agency_id = ${b.agency_id}, site_id = ${b.site_id ?? null}, bill_date = ${b.bill_date}, ref_no = ${b.ref_no}, note = ${b.note}, total = ${total}, bill_kind = ${b.bill_kind}, parent_id = ${parentId}, edited_at = now() where id = ${id}`;
      await tx`delete from vendor_bill_lines where bill_id = ${id}`;
      for (const l of lines) await tx`insert into vendor_bill_lines ${tx({ bill_id: id, sort: l.sort, description: l.description, qty: l.qty ?? null, unit: l.unit, qty2: l.qty2 ?? null, unit2: l.unit2, rate: l.rate ?? null, amount: l.amount })}`;
    });
    await logActivity(req.auth.id ?? null, 'bill.edit', `#${old.bill_no}: ${total}`);
    return { id, total, message: `Bill #${old.bill_no} saved: ₹${total}` };
  });

  app.delete('/api/vendor-bills/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const id = parse(z.string().uuid(), req.params.id);
    const [{ n }] = await sql`select count(*)::int as n from vendor_bill_payments where bill_id = ${id} and not is_deleted`;
    if (n) throw badRequest('This bill has payments — delete the payments first');
    const [{ kids }] = await sql`select count(*)::int as kids from vendor_bills where parent_id = ${id} and not is_deleted`;
    if (kids) throw badRequest('This bill has child bills — delete them first');
    const r = await sql`update vendor_bills set is_deleted = true where id = ${id} and not is_deleted returning bill_no`;
    if (!r.length) throw notFound('Bill not found');
    await logActivity(req.auth.id ?? null, 'bill.delete', `#${r[0].bill_no}`);
    return { message: 'Bill deleted' };
  });

  /** One payment, split over one or more bills of the same agency (each part is kept against its bill). */
  app.post('/api/vendor-bills/pay', async (req) => {
    const b = parse(z.object({
      agency_id: z.string().uuid(), pay_date: date, mode: payModes.default('cash'), reference: txt(100), note: txt(300),
      alloc: z.array(z.object({ bill_id: z.string().uuid(), amount: z.coerce.number().positive().max(1e9) })).min(1).max(500),
    }), req.body);
    const a = await eligible(b.agency_id);
    const ids = [...new Set(b.alloc.map((x) => x.bill_id))];
    if (ids.length !== b.alloc.length) throw badRequest('A bill is given twice');
    const bills = await sql`select vb.id, vb.bill_no, vb.agency_id, vb.site_id, vb.total::float as total,
        coalesce((select sum(amount) from vendor_bill_payments p where p.bill_id = vb.id and not p.is_deleted), 0)::float as paid
      from vendor_bills vb where vb.id in ${sql(ids)} and not vb.is_deleted`;
    for (const x of b.alloc) {
      const bill = bills.find((y) => y.id === x.bill_id);
      if (!bill) throw notFound('Bill not found');
      if (bill.agency_id !== b.agency_id) throw badRequest(`Bill #${bill.bill_no} is of another agency`);
      assertSite(req, bill.site_id);
      const left = r2(bill.total - bill.paid);
      if (r2(x.amount) > left + 0.001) throw badRequest(`Bill #${bill.bill_no}: only ₹${left} is left to pay`);
    }
    const receipt = randomUUID();
    await sql.begin(async (tx) => {
      for (const x of b.alloc) await tx`insert into vendor_bill_payments ${tx({ bill_id: x.bill_id, agency_id: b.agency_id, receipt, pay_date: b.pay_date, amount: r2(x.amount), mode: b.mode, reference: b.reference, note: b.note, created_by: req.auth.id ?? null })}`;
    });
    const total = r2(b.alloc.reduce((s, x) => s + x.amount, 0));
    await logActivity(req.auth.id ?? null, 'bill.pay', `${a.name}: ${total} over ${b.alloc.length} bill(s)`);
    return { receipt, total, message: `Paid ₹${total} to ${a.name}` };
  });

  app.delete('/api/vendor-bill-payments/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const id = parse(z.string().uuid(), req.params.id);
    const r = await sql`update vendor_bill_payments set is_deleted = true where id = ${id} and not is_deleted returning amount::float as amount`;
    if (!r.length) throw notFound('Payment not found');
    await logActivity(req.auth.id ?? null, 'bill.pay.delete', `${id}: ${r[0].amount}`);
    return { message: 'Payment deleted' };
  });
}
