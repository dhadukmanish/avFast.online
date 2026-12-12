import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { addDays, addMonths, payFor, round2 } from '@afb/shared';
import { attendanceSettings, sql } from '../db';
import { parse } from '../lib/validate';
import { requireAdmin, siteScope } from '../lib/auth';
import { badRequest } from '../lib/errors';
import { logActivity } from '../lib/util';
import { computeRange } from '../services/compute';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const OLD_MONTHS = 6;

/**
 * Depart pay: workers of "Depart" agencies (work type Depart) with what each earned in a period from attendance,
 * what was already paid for them, and a worker-wise payment that is booked as one payment to their agency.
 */
export default async function departRoutes(app: FastifyInstance) {
  const departAgencies = () => sql`select a.id, a.name, a.mobile from agencies a where a.is_active and exists (
      select 1 from agency_work_types x join work_types t on t.id = x.work_type_id where x.agency_id = a.id and lower(t.name) like 'depart%') order by a.name`;

  app.get('/api/depart/agencies', async (req) => { requireAdmin(req); return departAgencies(); });

  app.get('/api/depart', async (req: FastifyRequest<{ Querystring: { from?: string; to?: string; site_id?: string; agency_id?: string } }>) => {
    requireAdmin(req);
    const from = parse(date, req.query.from);
    const to = parse(date, req.query.to);
    const sites = siteScope(req, req.query.site_id);
    const { dayHours } = await attendanceSettings();
    const agencies = (await departAgencies()).filter((a) => !req.query.agency_id || a.id === req.query.agency_id);
    if (!agencies.length) return { day_hours: dayHours, agencies: [], rows: [] };
    const ids = agencies.map((a) => a.id as string);
    // Earlier calendar months (up to 6) before the period, to show what is still due from them.
    const firstOfMonth = `${from.slice(0, 8)}01`;
    const months: { from: string; to: string; label: string }[] = [];
    for (let i = OLD_MONTHS; i >= 1; i--) {
      const mFrom = addMonths(firstOfMonth, -i);
      const mEnd = addDays(addMonths(mFrom, 1), -1);
      const mTo = mEnd < from ? mEnd : addDays(from, -1);
      if (mFrom <= mTo) months.push({ from: mFrom, to: mTo, label: new Date(`${mFrom}T00:00:00Z`).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }) });
    }
    if (firstOfMonth < from) months.push({ from: firstOfMonth, to: addDays(from, -1), label: `${firstOfMonth.slice(8)}–${addDays(from, -1).slice(8)} ${from.slice(5, 7)}` });
    const oldFrom = months[0]?.from ?? from;
    // The agency's first per-day / hours rate line sets the worker's day rate; otherwise the worker's own rate.
    const rates = await sql`select distinct on (agency_id) agency_id, basis, rate::float as rate from agency_rates
      where is_active and agency_id in ${sql(ids)} and basis in ('headcount','hours') ${sites ? sql`and (site_id is null or site_id in ${sql(sites)})` : sql``} order by agency_id, sort`;
    const people = (await Promise.all(ids.map((agencyId) => computeRange({ from: oldFrom, to, sites, agencyId })))).flat();
    const wids = people.map((p) => p.worker.id);
    const lines = wids.length ? await sql`select l.worker_id, l.amount::float as amount, to_char(p.period_from, 'YYYY-MM-DD') as pf, to_char(p.period_to, 'YYYY-MM-DD') as pt, p.pay_date
      from payment_lines l join payments p on p.id = l.payment_id where not p.is_deleted and l.worker_id in ${sql(wids)} and p.period_to >= ${oldFrom} and p.period_from <= ${to}` : [];
    const rows = people.map((p) => {
      const r = rates.find((x) => x.agency_id === p.worker.agency_id);
      const calc = (days: typeof p.days) => {
        const present = days.filter((d) => d.punches > 0 || d.hours > 0).length;
        const hours = round2(days.reduce((s, d) => s + d.hours, 0));
        const dd = round2(hours / dayHours);
        const earned = r ? round2((r.basis === 'hours' ? dd : present) * Number(r.rate)) : payFor(days, p.worker.rate_type, Number(p.worker.rate) || 0).amount;
        return { present, hours, days: dd, earned };
      };
      const mine = lines.filter((l) => l.worker_id === p.worker.id);
      const cur = calc(p.days.filter((d) => d.date >= from && d.date <= to));
      const paidCur = round2(mine.filter((l) => l.pt >= from && l.pf <= to).reduce((s, l) => s + Number(l.amount), 0));
      const old = months.map((m) => {
        const c = calc(p.days.filter((d) => d.date >= m.from && d.date <= m.to));
        const paid = round2(mine.filter((l) => l.pt < from && l.pf >= m.from && l.pf <= m.to).reduce((s, l) => s + Number(l.amount), 0));
        return { ...m, present: c.present, earned: c.earned, paid, balance: round2(c.earned - paid) };
      }).filter((m) => m.earned > 0 || m.paid > 0);
      const basis = r ? r.basis : p.worker.rate_type === 'day' ? 'headcount' : 'hour';
      const last = mine.reduce((m: string | null, l) => { const d = String(l.pay_date instanceof Date ? l.pay_date.toISOString().slice(0, 10) : l.pay_date); return !m || d > m ? d : m; }, null);
      return {
        id: p.worker.id, code: p.worker.code, device_pin: p.worker.device_pin, name: p.worker.name, agency_id: p.worker.agency_id, agency_name: p.worker.agency_name,
        present: cur.present, hours: cur.hours, days: cur.days, basis, rate: r ? Number(r.rate) : Number(p.worker.rate) || 0, earned: cur.earned, paid: paidCur, last_paid: last,
        balance: round2(cur.earned - paidCur), old, old_due: round2(old.reduce((s, m) => s + Math.max(0, m.balance), 0)),
        att: Object.fromEntries(p.days.filter((d) => d.date >= from && d.date <= to).map((d) => [d.date, d.hours])),
      };
    }).filter((w) => w.present || w.paid || w.old_due);
    return { day_hours: dayHours, agencies, rows };
  });

  app.post('/api/depart/pay', async (req) => {
    requireAdmin(req);
    const b = parse(z.object({
      from: date, to: date, pay_date: date, site_id: z.string().uuid().nullable().optional(),
      mode: z.enum(['cash', 'bank', 'upi', 'cheque']).default('cash'), reference: z.string().max(100).optional(), note: z.string().max(300).optional(),
      lines: z.array(z.object({ worker_id: z.string().uuid(), amount: z.coerce.number().positive().max(1e7), from: date.optional(), to: date.optional() })).min(1).max(3000),
    }), req.body);
    const ws = await sql`select w.id, w.name, w.agency_id, a.name as agency_name from workers w left join agencies a on a.id = w.agency_id where w.id in ${sql(b.lines.map((l) => l.worker_id))}`;
    if (ws.some((w) => !w.agency_id)) throw badRequest('Every selected worker must belong to an agency');
    // One payment per agency and per month paid for (old dues are booked against their own month).
    const byAgency = new Map<string, { agencyId: string; name: string; from: string; to: string; lines: typeof b.lines }>();
    for (const l of b.lines) {
      const w = ws.find((x) => x.id === l.worker_id);
      if (!w) throw badRequest('Worker not found');
      const pf = l.from ?? b.from;
      const pt = l.to ?? b.to;
      const key = `${w.agency_id}|${pf}|${pt}`;
      const g = byAgency.get(key) ?? { agencyId: w.agency_id, name: w.agency_name, from: pf, to: pt, lines: [] };
      g.lines.push(l);
      byAgency.set(key, g);
    }
    const done: string[] = [];
    await sql.begin(async (tx) => {
      for (const g of byAgency.values()) {
        const amount = round2(g.lines.reduce((s, l) => s + l.amount, 0));
        const [p] = await tx`insert into payments ${tx({
          pay_date: b.pay_date, agency_id: g.agencyId, site_id: b.site_id ?? null, period_from: g.from, period_to: g.to, amount, mode: b.mode,
          reference: b.reference || null, note: [b.note, `${g.lines.length} worker(s)`].filter(Boolean).join(' · '), created_by: req.auth.id,
        })} returning id`;
        for (const l of g.lines) await tx`insert into payment_lines ${tx({ payment_id: p.id, worker_id: l.worker_id, amount: round2(l.amount) })}`;
        done.push(`${g.name} ${g.from.slice(5)}–${g.to.slice(5)}: ₹${amount} (${g.lines.length})`);
      }
    });
    await logActivity(req.auth.id, 'depart.pay', `${b.from}..${b.to} ${done.join('; ')}`.slice(0, 480));
    return { message: `Payment saved — ${done.join('; ')}` };
  });
}
