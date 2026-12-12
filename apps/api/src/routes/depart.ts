import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { round2 } from '@afb/shared';
import { attendanceSettings, sql } from '../db';
import { parse } from '../lib/validate';
import { requireAdmin, siteScope } from '../lib/auth';
import { badRequest } from '../lib/errors';
import { logActivity } from '../lib/util';
import { computeRange } from '../services/compute';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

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
    // The agency's first per-day / hours rate line sets the worker's day rate; otherwise the worker's own rate.
    const rates = await sql`select distinct on (agency_id) agency_id, basis, rate::float as rate from agency_rates
      where is_active and agency_id in ${sql(ids)} and basis in ('headcount','hours') ${sites ? sql`and (site_id is null or site_id in ${sql(sites)})` : sql``} order by agency_id, sort`;
    const people = (await Promise.all(ids.map((agencyId) => computeRange({ from, to, sites, agencyId })))).flat();
    const wids = people.map((p) => p.worker.id);
    const paid = wids.length ? await sql`select l.worker_id, sum(l.amount)::float as amt, max(p.pay_date) as last from payment_lines l join payments p on p.id = l.payment_id
      where not p.is_deleted and l.worker_id in ${sql(wids)} and p.period_from <= ${to} and p.period_to >= ${from} group by l.worker_id` : [];
    const rows = people.filter((p) => p.days.length || paid.some((x) => x.worker_id === p.worker.id)).map((p) => {
      const r = rates.find((x) => x.agency_id === p.worker.agency_id);
      const present = p.days.filter((d) => d.punches > 0 || d.hours > 0).length;
      const days = round2(p.total.hours / dayHours);
      const basis = r ? r.basis : p.worker.rate_type === 'day' ? 'headcount' : 'hour';
      const rate = r ? Number(r.rate) : Number(p.worker.rate) || 0;
      const earned = r ? round2((r.basis === 'hours' ? days : present) * rate) : p.total.amount;
      const pd = paid.find((x) => x.worker_id === p.worker.id);
      const paidAmt = round2(Number(pd?.amt ?? 0));
      return {
        id: p.worker.id, code: p.worker.code, device_pin: p.worker.device_pin, name: p.worker.name, agency_id: p.worker.agency_id, agency_name: p.worker.agency_name,
        present, hours: p.total.hours, days, basis, rate, earned, paid: paidAmt, last_paid: pd?.last ?? null, balance: round2(earned - paidAmt),
      };
    });
    return { day_hours: dayHours, agencies, rows };
  });

  app.post('/api/depart/pay', async (req) => {
    requireAdmin(req);
    const b = parse(z.object({
      from: date, to: date, pay_date: date, site_id: z.string().uuid().nullable().optional(),
      mode: z.enum(['cash', 'bank', 'upi', 'cheque']).default('cash'), reference: z.string().max(100).optional(), note: z.string().max(300).optional(),
      lines: z.array(z.object({ worker_id: z.string().uuid(), amount: z.coerce.number().positive().max(1e7) })).min(1).max(1000),
    }), req.body);
    const ws = await sql`select w.id, w.name, w.agency_id, a.name as agency_name from workers w left join agencies a on a.id = w.agency_id where w.id in ${sql(b.lines.map((l) => l.worker_id))}`;
    if (ws.some((w) => !w.agency_id)) throw badRequest('Every selected worker must belong to an agency');
    const byAgency = new Map<string, { name: string; lines: typeof b.lines }>();
    for (const l of b.lines) {
      const w = ws.find((x) => x.id === l.worker_id);
      if (!w) throw badRequest('Worker not found');
      const g = byAgency.get(w.agency_id) ?? { name: w.agency_name, lines: [] };
      g.lines.push(l);
      byAgency.set(w.agency_id, g);
    }
    const done: string[] = [];
    await sql.begin(async (tx) => {
      for (const [agencyId, g] of byAgency) {
        const amount = round2(g.lines.reduce((s, l) => s + l.amount, 0));
        const [p] = await tx`insert into payments ${tx({
          pay_date: b.pay_date, agency_id: agencyId, site_id: b.site_id ?? null, period_from: b.from, period_to: b.to, amount, mode: b.mode,
          reference: b.reference || null, note: [b.note, `${g.lines.length} worker(s)`].filter(Boolean).join(' · '), created_by: req.auth.id,
        })} returning id`;
        for (const l of g.lines) await tx`insert into payment_lines ${tx({ payment_id: p.id, worker_id: l.worker_id, amount: round2(l.amount) })}`;
        done.push(`${g.name}: ₹${amount} (${g.lines.length})`);
      }
    });
    await logActivity(req.auth.id, 'depart.pay', `${b.from}..${b.to} ${done.join('; ')}`.slice(0, 480));
    return { message: `Payment saved — ${done.join('; ')}` };
  });
}
