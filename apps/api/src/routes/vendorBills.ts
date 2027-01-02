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
  hold_pct: z.coerce.number().min(0).max(100).nullable().optional().transform((v) => v ?? 0),
  amount: z.coerce.number().min(0).max(1e9).nullable().optional(),
});
const billSchema = z.object({
  agency_id: z.string().uuid(), site_id: z.string().uuid().nullable().optional(), bill_date: date,
  ref_no: txt(60), note: txt(300), lines: z.array(lineSchema).min(1).max(200),
  bill_kind: z.enum(['parent', 'child']).default('parent'), parent_id: z.string().uuid().nullable().optional(),
  hold_pct: z.coerce.number().min(0).max(100).nullable().optional().transform((v) => v ?? 0),
});

/** Total, line holds, bill hold (on what is left after line holds) and the total held. */
function totals(lines: { amount: number; hold_pct: number }[], billPct: number) {
  const total = r2(lines.reduce((s, l) => s + l.amount, 0));
  const lineHold = r2(lines.reduce((s, l) => s + (l.amount * l.hold_pct) / 100, 0));
  const billHold = r2(((total - lineHold) * billPct) / 100);
  return { total, hold: r2(lineHold + billHold) };
}
/** Paid, released and the amount that may be paid now for one bill. */
async function state(db: typeof sql, id: string) {
  const [x] = await db`select vb.total::float as total, vb.hold_amount::float as hold,
      coalesce((select sum(amount) from vendor_bill_payments p where p.bill_id = vb.id and not p.is_deleted), 0)::float as paid,
      coalesce((select sum(amount) from vendor_bill_releases r where r.bill_id = vb.id and not r.is_deleted), 0)::float as released
    from vendor_bills vb where vb.id = ${id}`;
  return { ...x, due_now: r2(x.total - x.hold + x.released - x.paid), hold_left: r2(x.hold - x.released) };
}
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

  /** A child bill may wait without a parent (linked later); when given, the parent is a parent bill of the same agency. */
  const checkParent = async (b: { bill_kind: string; parent_id?: string | null; agency_id: string }, selfId?: string) => {
    if (b.bill_kind !== 'child' || !b.parent_id) return null;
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
             vb.total::float as total, vb.hold_pct::float as hold_pct, vb.hold_amount::float as hold, vb.bill_kind, vb.parent_id, (select pb.bill_no from vendor_bills pb where pb.id = vb.parent_id) as parent_no, vb.created_at, vb.edited_at, u.name as created_by_name
        from vendor_bills vb join agencies a on a.id = vb.agency_id left join users u on u.id = vb.created_by
       where not vb.is_deleted ${ag} ${inList('vb.site_id', sites)}
       order by vb.bill_date desc, vb.bill_no desc`;
    const ids = bills.map((b) => b.id);
    const lines = ids.length ? await sql`select bill_id, sort, description, qty::float as qty, unit, qty2::float as qty2, unit2, rate::float as rate, hold_pct::float as hold_pct, amount::float as amount from vendor_bill_lines where bill_id in ${sql(ids)} order by bill_id, sort, id` : [];
    const pays = ids.length ? await sql`select p.id, p.bill_id, p.receipt, p.pay_date, p.amount::float as amount, p.mode, p.reference, p.note, p.created_at, u.name as created_by_name
        from vendor_bill_payments p left join users u on u.id = p.created_by where not p.is_deleted and p.bill_id in ${sql(ids)} order by p.pay_date, p.created_at` : [];
    const rels = ids.length ? await sql`select r.id, r.bill_id, r.release_date, r.amount::float as amount, r.pct::float as pct, r.note, u.name as created_by_name
        from vendor_bill_releases r left join users u on u.id = r.created_by where not r.is_deleted and r.bill_id in ${sql(ids)} order by r.release_date, r.created_at` : [];
    const out = bills.map((b) => {
      const ps = pays.filter((p) => p.bill_id === b.id);
      const rs = rels.filter((r) => r.bill_id === b.id);
      const paid = r2(ps.reduce((s, p) => s + p.amount, 0));
      const released = r2(rs.reduce((s, r) => s + r.amount, 0));
      return { ...b, lines: lines.filter((l) => l.bill_id === b.id), payments: ps, releases: rs, paid, released,
        hold_left: r2(b.hold - released), due_now: r2(b.total - b.hold + released - paid), balance: r2(b.total - paid) };
    });
    return { bills: out };
  });

  app.post('/api/vendor-bills', async (req) => {
    const b = parse(billSchema, req.body);
    assertSite(req, b.site_id);
    const a = await eligible(b.agency_id);
    const parentId = await checkParent(b);
    const lines = b.lines.map((l, i) => ({ ...l, amount: lineAmount(l), sort: i }));
    const { total, hold } = totals(lines, b.hold_pct);
    if (total <= 0) throw badRequest('Bill total must be more than 0');
    const bill = await sql.begin(async (tx) => {
      const [r] = await tx`insert into vendor_bills ${tx({ agency_id: b.agency_id, site_id: b.site_id ?? null, bill_date: b.bill_date, ref_no: b.ref_no, note: b.note, total, hold_pct: b.hold_pct, hold_amount: hold, bill_kind: b.bill_kind, parent_id: parentId, created_by: req.auth.id ?? null })} returning id, bill_no`;
      for (const l of lines) await tx`insert into vendor_bill_lines ${tx({ bill_id: r.id, sort: l.sort, description: l.description, qty: l.qty ?? null, unit: l.unit, qty2: l.qty2 ?? null, unit2: l.unit2, rate: l.rate ?? null, hold_pct: l.hold_pct, amount: l.amount })}`;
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
    const { total, hold } = totals(lines, b.hold_pct);
    if (total <= 0) throw badRequest('Bill total must be more than 0');
    const st = await state(sql, id);
    if (hold < st.released - 0.001) throw badRequest(`₹${st.released} of the hold is already released — the hold cannot be less`);
    if (r2(total - hold + st.released) < paid - 0.001) throw badRequest(`Already paid ₹${paid} on this bill — the payable amount cannot be less`);
    await sql.begin(async (tx) => {
      await tx`update vendor_bills set agency_id = ${b.agency_id}, site_id = ${b.site_id ?? null}, bill_date = ${b.bill_date}, ref_no = ${b.ref_no}, note = ${b.note}, total = ${total}, hold_pct = ${b.hold_pct}, hold_amount = ${hold}, bill_kind = ${b.bill_kind}, parent_id = ${parentId}, edited_at = now() where id = ${id}`;
      await tx`delete from vendor_bill_lines where bill_id = ${id}`;
      for (const l of lines) await tx`insert into vendor_bill_lines ${tx({ bill_id: id, sort: l.sort, description: l.description, qty: l.qty ?? null, unit: l.unit, qty2: l.qty2 ?? null, unit2: l.unit2, rate: l.rate ?? null, hold_pct: l.hold_pct, amount: l.amount })}`;
    });
    await logActivity(req.auth.id ?? null, 'bill.edit', `#${old.bill_no}: ${total}`);
    return { id, total, message: `Bill #${old.bill_no} saved: ₹${total}` };
  });

  /** Link child bills to a parent bill (or unlink them: parent_id null). */
  app.put('/api/vendor-bills/link', async (req) => {
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(500), parent_id: z.string().uuid().nullable() }), req.body);
    const bills = await sql`select id, bill_no, agency_id, bill_kind, site_id from vendor_bills where id in ${sql(b.ids)} and not is_deleted`;
    if (bills.length !== b.ids.length) throw notFound('Bill not found');
    for (const x of bills) {
      assertSite(req, x.site_id);
      if (x.bill_kind !== 'child') throw badRequest(`Bill #${x.bill_no} is a parent bill`);
      await checkParent({ bill_kind: 'child', parent_id: b.parent_id, agency_id: x.agency_id }, x.id);
    }
    await sql`update vendor_bills set parent_id = ${b.parent_id}, edited_at = now() where id in ${sql(b.ids)}`;
    const [p] = b.parent_id ? await sql`select bill_no from vendor_bills where id = ${b.parent_id}` : [null];
    await logActivity(req.auth.id ?? null, 'bill.link', `${bills.map((x) => `#${x.bill_no}`).join(', ')} → ${p ? `#${p.bill_no}` : 'none'}`);
    return { message: p ? `${bills.length} child bill(s) linked to #${p.bill_no}` : `${bills.length} bill(s) unlinked` };
  });

  app.delete('/api/vendor-bills/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const id = parse(z.string().uuid(), req.params.id);
    const [{ n }] = await sql`select count(*)::int as n from vendor_bill_payments where bill_id = ${id} and not is_deleted`;
    if (n) throw badRequest('This bill has payments — delete the payments first');
    const [{ kids }] = await sql`select count(*)::int as kids from vendor_bills where parent_id = ${id} and not is_deleted`;
    if (kids) throw badRequest('This bill has child bills — delete them first');
    await sql`update vendor_bill_releases set is_deleted = true where bill_id = ${id}`;
    const r = await sql`update vendor_bills set is_deleted = true where id = ${id} and not is_deleted returning bill_no`;
    if (!r.length) throw notFound('Bill not found');
    await logActivity(req.auth.id ?? null, 'bill.delete', `#${r[0].bill_no}`);
    return { message: 'Bill deleted' };
  });

  /**
   * Payments to one agency, each split over one or more of its bills (each part is kept against its bill).
   * Body: one payment { pay_date, mode, reference, note, alloc } or many { payments: [...] } — all saved together or none.
   */
  app.post('/api/vendor-bills/pay', async (req) => {
    const alloc = z.array(z.object({ bill_id: z.string().uuid(), amount: z.coerce.number().positive().max(1e9) })).min(1).max(500);
    const one = z.object({ pay_date: date, mode: payModes.default('cash'), reference: txt(100), note: txt(300), alloc });
    const raw = (req.body ?? {}) as Record<string, unknown>;
    const b = parse(z.object({ agency_id: z.string().uuid(), payments: z.array(one).min(1).max(200) }),
      Array.isArray(raw.payments) ? raw : { agency_id: raw.agency_id, payments: [raw] });
    const a = await eligible(b.agency_id);
    for (const p of b.payments) if (new Set(p.alloc.map((x) => x.bill_id)).size !== p.alloc.length) throw badRequest('A bill is given twice in one entry');
    const ids = [...new Set(b.payments.flatMap((p) => p.alloc.map((x) => x.bill_id)))];
    const bills = await sql`select vb.id, vb.bill_no, vb.agency_id, vb.site_id, vb.total::float as total, vb.hold_amount::float as hold,
        coalesce((select sum(amount) from vendor_bill_payments p where p.bill_id = vb.id and not p.is_deleted), 0)::float as paid,
        coalesce((select sum(amount) from vendor_bill_releases r where r.bill_id = vb.id and not r.is_deleted), 0)::float as released
      from vendor_bills vb where vb.id in ${sql(ids)} and not vb.is_deleted`;
    // Check every bill against the sum of all entries for it.
    const want = new Map<string, number>();
    for (const p of b.payments) for (const x of p.alloc) want.set(x.bill_id, r2((want.get(x.bill_id) ?? 0) + x.amount));
    for (const [id, amt] of want) {
      const bill = bills.find((y) => y.id === id);
      if (!bill) throw notFound('Bill not found');
      if (bill.agency_id !== b.agency_id) throw badRequest(`Bill #${bill.bill_no} is of another agency`);
      assertSite(req, bill.site_id);
      const left = r2(bill.total - bill.hold + bill.released - bill.paid);
      if (amt > left + 0.001) throw badRequest(`Bill #${bill.bill_no}: only ₹${left} can be paid now${bill.hold - bill.released > 0.001 ? ` (₹${r2(bill.hold - bill.released)} is on hold)` : ''}`);
    }
    await sql.begin(async (tx) => {
      for (const p of b.payments) {
        const receipt = randomUUID();
        for (const x of p.alloc) await tx`insert into vendor_bill_payments ${tx({ bill_id: x.bill_id, agency_id: b.agency_id, receipt, pay_date: p.pay_date, amount: r2(x.amount), mode: p.mode, reference: p.reference, note: p.note, created_by: req.auth.id ?? null })}`;
      }
    });
    const total = r2([...want.values()].reduce((s, x) => s + x, 0));
    await logActivity(req.auth.id ?? null, 'bill.pay', `${a.name}: ${total} in ${b.payments.length} entr${b.payments.length > 1 ? 'ies' : 'y'} over ${want.size} bill(s)`);
    return { total, entries: b.payments.length, message: `Paid ₹${total} to ${a.name}${b.payments.length > 1 ? ` (${b.payments.length} entries)` : ''}` };
  });

  /** Release held money (work complete): a % of the hold or a ₹ amount; optionally also on all child bills (by %). */
  app.post('/api/vendor-bills/:id/release', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const id = parse(z.string().uuid(), req.params.id);
    const b = parse(z.object({
      release_date: date, by: z.enum(['pct', 'amount']), value: z.coerce.number().positive().max(1e9), note: txt(300), with_children: z.boolean().optional(),
    }), req.body);
    if (b.by === 'pct' && b.value > 100) throw badRequest('% cannot be more than 100');
    if (b.by === 'amount' && b.with_children) throw badRequest('With child bills, give the release as a %');
    const [bill] = await sql`select id, bill_no, site_id, bill_kind from vendor_bills where id = ${id} and not is_deleted`;
    if (!bill) throw notFound('Bill not found');
    assertSite(req, bill.site_id);
    const targets = [bill, ...(b.with_children ? await sql`select id, bill_no, site_id from vendor_bills where parent_id = ${id} and not is_deleted order by bill_no` : [])];
    const rows: { bill_id: string; amount: number; pct: number | null }[] = [];
    for (const t of targets) {
      const st = await state(sql, t.id);
      if (st.hold_left <= 0.001) continue;
      const amt = b.by === 'pct' ? r2(Math.min(st.hold_left, (st.hold * b.value) / 100)) : r2(b.value);
      if (b.by === 'amount' && amt > st.hold_left + 0.001) throw badRequest(`Bill #${t.bill_no}: only ₹${st.hold_left} is on hold`);
      if (amt > 0) rows.push({ bill_id: t.id, amount: amt, pct: b.by === 'pct' ? b.value : null });
    }
    if (!rows.length) throw badRequest('Nothing is on hold');
    await sql.begin(async (tx) => {
      for (const r of rows) await tx`insert into vendor_bill_releases ${tx({ ...r, release_date: b.release_date, note: b.note, created_by: req.auth.id ?? null })}`;
    });
    const total = r2(rows.reduce((s, r) => s + r.amount, 0));
    await logActivity(req.auth.id ?? null, 'bill.release', `#${bill.bill_no}: ${total} over ${rows.length} bill(s)`);
    return { total, bills: rows.length, message: `Released ₹${total} of hold${rows.length > 1 ? ` on ${rows.length} bills` : ''} — it can be paid now` };
  });

  app.delete('/api/vendor-bill-releases/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const id = parse(z.string().uuid(), req.params.id);
    const [r] = await sql`select bill_id, amount::float as amount from vendor_bill_releases where id = ${id} and not is_deleted`;
    if (!r) throw notFound('Release not found');
    const st = await state(sql, r.bill_id);
    if (st.due_now - r.amount < -0.001) throw badRequest('This released money is already paid — delete that payment first');
    await sql`update vendor_bill_releases set is_deleted = true where id = ${id}`;
    await logActivity(req.auth.id ?? null, 'bill.release.delete', `${id}: ${r.amount}`);
    return { message: 'Release deleted' };
  });

  app.delete('/api/vendor-bill-payments/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const id = parse(z.string().uuid(), req.params.id);
    const r = await sql`update vendor_bill_payments set is_deleted = true where id = ${id} and not is_deleted returning amount::float as amount`;
    if (!r.length) throw notFound('Payment not found');
    await logActivity(req.auth.id ?? null, 'bill.pay.delete', `${id}: ${r[0].amount}`);
    return { message: 'Payment deleted' };
  });
}
