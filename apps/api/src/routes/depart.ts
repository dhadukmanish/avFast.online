import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { addDays, addMonths, applyRules, round2, ruleDayHours, todayIST, withRules, type AttRules } from '@afb/shared';
import { attendanceSettings, sql } from '../db';
import { parse } from '../lib/validate';
import { requireAdmin, siteScope } from '../lib/auth';
import { badRequest } from '../lib/errors';
import { logActivity } from '../lib/util';
import { computeRange } from '../services/compute';
import { sendWhatsappFile, waNumber } from '../services/whatsapp';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * Depart pay: workers of "Depart" agencies (work type Depart) with what each earned in a period from attendance,
 * what was already paid for them, and a worker-wise payment that is booked as one payment to their agency.
 */
export default async function departRoutes(app: FastifyInstance) {
  const departAgencies = () => sql`select a.id, a.name, a.mobile, a.contact_person, a.depart_pay, a.att_rules, a.is_salaried, a.salary_basis from agencies a where a.is_active and (a.is_depart or a.is_salaried) order by a.name`;

  app.get('/api/depart/agencies', async (req) => { requireAdmin(req); return departAgencies(); });

  /** Bulk per-person day rate from an effective date (same date again = replaced). rate = null removes that date's rate. */
  app.post('/api/depart/rates', async (req) => {
    requireAdmin(req);
    const b = parse(z.object({ worker_ids: z.array(z.string().uuid()).min(1).max(1000), rate: z.coerce.number().min(0).max(100000).nullable(), effective_from: date }), req.body);
    await sql.begin(async (tx) => {
      for (const w of b.worker_ids) {
        if (b.rate === null) await tx`delete from worker_rates where worker_id = ${w} and effective_from = ${b.effective_from}`;
        else await tx`insert into worker_rates (worker_id, rate, effective_from, created_by) values (${w}, ${b.rate}, ${b.effective_from}, ${req.auth.id})
          on conflict (worker_id, effective_from) do update set rate = excluded.rate, created_by = excluded.created_by, created_at = now()`;
      }
    });
    await logActivity(req.auth.id, 'depart.rates', `${b.worker_ids.length} worker(s): ${b.rate === null ? 'removed rate' : `₹${b.rate}/day`} from ${b.effective_from}`);
    return { message: b.rate === null ? `Rate from ${b.effective_from} removed for ${b.worker_ids.length} worker(s)` : `₹${b.rate}/day from ${b.effective_from} set for ${b.worker_ids.length} worker(s)` };
  });

  /** Attendance rules of one agency (client sets them; nothing is hard coded). */
  app.put('/api/agencies/:id/att-rules', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const t = z.string().regex(/^\d{2}:\d{2}$/);
    const n = (max: number) => z.coerce.number().min(0).max(max);
    const b = parse(z.object({
      enabled: z.boolean(), shift_start: t, shift_end: t, lunch_min: n(240),
      late_grace_min: n(240), late_mode: z.enum(['fixed', 'actual']), late_cut_min: n(240),
      early_grace_min: n(240), early_mode: z.enum(['fixed', 'actual']), early_cut_min: n(240),
      half_day_before: t, half_day_min_hours: n(12), miss_allowed: n(31), miss_count: z.enum(['full', 'to_end']),
      ot_enabled: z.boolean(), ot_start: t, ot_end: t, ot_rate: z.coerce.number().min(0).max(5), ot_min_min: n(240),
    }), req.body);
    const [a] = await sql`update agencies set att_rules = ${sql.json(b as any)} where id = ${req.params.id} returning name`;
    if (!a) throw badRequest('Agency not found');
    await logActivity(req.auth.id, 'agency.att_rules', `${a.name}: ${JSON.stringify(b)}`.slice(0, 480));
    return { message: `Rules saved for ${a.name}` };
  });

  /**
   * Every worker of the Depart agencies, month by month: earned (from attendance) − paid for that month = balance.
   * month = 'all' (default): every month from the first attendance (max 12 months back) up to this month,
   * so the screen opens on everything still to pay. month = 'YYYY-MM': only that month.
   */
  app.get('/api/depart', async (req: FastifyRequest<{ Querystring: { month?: string; site_id?: string; agency_id?: string } }>) => {
    requireAdmin(req);
    const sites = siteScope(req, req.query.site_id);
    const { dayHours } = await attendanceSettings();
    const agencies = (await departAgencies()).filter((a) => !req.query.agency_id || a.id === req.query.agency_id);
    const today = todayIST();
    const thisMonth = `${today.slice(0, 7)}-01`;
    if (!agencies.length) return { day_hours: dayHours, agencies: [], months: [], rows: [] };
    const ids = agencies.map((a) => a.id as string);
    let first: string;
    if (req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)) first = `${req.query.month}-01`;
    else {
      const [x] = await sql`select min(p.work_date) as d from punches p join workers w on w.id = p.worker_id where not p.is_deleted and w.agency_id in ${sql(ids)}`;
      const d = x?.d ? (x.d instanceof Date ? x.d.toISOString().slice(0, 10) : String(x.d)) : today;
      first = `${d.slice(0, 7)}-01`;
      const limit = addMonths(thisMonth, -12);
      if (first < limit) first = limit;
    }
    const lastMonth = req.query.month ? first : thisMonth;
    const months: { from: string; to: string; label: string }[] = [];
    for (let m = first; m <= lastMonth; m = addMonths(m, 1)) {
      const end = addDays(addMonths(m, 1), -1);
      months.push({ from: m, to: end < today ? end : today, label: new Date(`${m}T00:00:00Z`).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }) });
    }
    const from = months[0].from;
    const to = months[months.length - 1].to;
    // The agency's first per-day / hours rate line sets the worker's day rate; otherwise the worker's own rate.
    const rates = await sql`select distinct on (agency_id) agency_id, basis, rate::float as rate from agency_rates
      where is_active and agency_id in ${sql(ids)} and basis in ('headcount','hours') ${sites ? sql`and (site_id is null or site_id in ${sql(sites)})` : sql``} order by agency_id, sort`;
    const people = (await Promise.all(ids.map((agencyId) => computeRange({ from, to, sites, agencyId })))).flat();
    const wids = people.map((p) => p.worker.id);
    // A payment line counts for the month its period starts in.
    const lines = wids.length ? await sql`select l.worker_id, l.amount::float as amount, to_char(p.period_from, 'YYYY-MM') as m, to_char(p.pay_date, 'YYYY-MM-DD') as pay_date
      from payment_lines l join payments p on p.id = l.payment_id where not p.is_deleted and l.worker_id in ${sql(wids)} and p.period_from between ${from} and ${to}` : [];
    // Per-person rates with effective dates (newest first per worker).
    const wrates = wids.length ? await sql`select worker_id, rate::float as rate, to_char(effective_from, 'YYYY-MM-DD') as eff from worker_rates where worker_id in ${sql(wids)} order by effective_from desc` : [];
    const ruleOf = new Map<string, AttRules>(agencies.filter((a) => a.att_rules?.enabled).map((a) => [a.id as string, withRules(a.att_rules)]));
    // Salaried agencies: day rate of a month = monthly salary ÷ (days in that month | 30 | 26).
    const salaried = new Map<string, string>(agencies.filter((a) => a.is_salaried).map((a) => [a.id as string, String(a.salary_basis ?? 'month')]));
    const salaries = wids.length ? new Map<string, number>((await sql`select id, salary::float as salary from workers where id in ${sql(wids)} and salary is not null`).map((x) => [x.id as string, Number(x.salary)])) : new Map<string, number>();
    const monthDays = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate();
    const rows = people.map((p) => {
      const r = rates.find((x) => x.agency_id === p.worker.agency_id);
      const rule = ruleOf.get(p.worker.agency_id ?? '');
      const mine = lines.filter((l) => l.worker_id === p.worker.id);
      const attx: Record<string, { h: number; ot: number; st: string; n: string[] }> = {};
      const hist = wrates.filter((x) => x.worker_id === p.worker.id);
      const fullH = rule ? ruleDayHours(rule) || dayHours : dayHours;
      const baseDay = r ? Number(r.rate) : p.worker.rate_type === 'day' ? Number(p.worker.rate) || 0 : (Number(p.worker.rate) || 0) * fullH;
      // Day rate on a date: the person's own rate from its effective date, else the agency rate, else the worker's rate.
      const basis = salaried.get(p.worker.agency_id ?? '');
      const salary = basis ? salaries.get(p.worker.id) ?? null : null;
      const rateOn = (d: string) => (salary != null ? salary / (basis === '30' ? 30 : basis === '26' ? 26 : monthDays(d)) : hist.find((x) => x.eff <= d)?.rate ?? baseDay);
      const hourlyOnly = !r && p.worker.rate_type !== 'day' && salary == null;
      const ms = months.map((m) => {
        const days = p.days.filter((d) => d.date >= m.from && d.date <= m.to);
        const paid = round2(mine.filter((l) => l.m === m.from.slice(0, 7)).reduce((s, l) => s + Number(l.amount), 0));
        if (rule) {
          // Agency rules: every day counted in hours (shift, grace, miss punch, OT); a day's pay = hours ÷ full-day hours × day rate.
          const full = ruleDayHours(rule) || dayHours;
          let miss = 0;
          let hours = 0, ot = 0, present = 0, short = 0, missOk = 0, missAbsent = 0, earnedSum = 0;
          for (const d of days) {
            const x = applyRules(rule, d, miss);
            if (x.status === 'miss_ok' || x.status === 'miss_absent') miss++;
            if (x.status === 'miss_ok') missOk++;
            if (x.status === 'miss_absent') missAbsent++;
            attx[d.date] = { h: x.hours, ot: x.ot, st: x.status, n: x.notes };
            hours += x.hours; ot += x.ot;
            if (x.hours > 0) { present++; if (x.hours < full) short += full - x.hours; }
            earnedSum += ((x.hours + x.ot * (Number(rule.ot_rate) || 1)) / full) * rateOn(d.date);
          }
          const earned = round2(earnedSum);
          return { ...m, present, hours: round2(hours), days: round2(hours / full), ot: round2(ot), short: round2(short), miss_ok: missOk, miss_absent: missAbsent, earned, paid, balance: round2(earned - paid) };
        }
        const present = days.filter((d) => d.punches > 0 || d.hours > 0).length;
        const hours = round2(days.reduce((s, d) => s + d.hours, 0));
        const dd = round2(hours / dayHours);
        const earned = round2(days.reduce((sum, d) => {
          const own = salary != null || hist.find((x) => x.eff <= d.date);
          if (!own && hourlyOnly) return sum + d.hours * (Number(p.worker.rate) || 0);
          if (r?.basis === 'hours') return sum + (d.hours / dayHours) * rateOn(d.date);
          return sum + (d.punches > 0 || d.hours > 0 ? rateOn(d.date) : 0);
        }, 0));
        return { ...m, present, hours, days: dd, ot: 0, short: 0, miss_ok: 0, miss_absent: 0, earned, paid, balance: round2(earned - paid) };
      }).filter((m) => m.earned > 0 || m.paid > 0 || (!!basis && m.present > 0)); // salaried: shown even before a salary is set
      const sum = (k: 'present' | 'hours' | 'days' | 'earned' | 'paid' | 'balance' | 'ot' | 'short' | 'miss_ok' | 'miss_absent') => round2(ms.reduce((s, m) => s + m[k], 0));
      return {
        id: p.worker.id, code: p.worker.code, device_pin: p.worker.device_pin, name: p.worker.name, agency_id: p.worker.agency_id, agency_name: p.worker.agency_name,
        basis: salary != null || hist.length || r || p.worker.rate_type === 'day' ? (r?.basis ?? 'headcount') : 'hour', rate: salary != null ? round2(rateOn(todayIST())) : hist.length ? rateOn(todayIST()) : r ? Number(r.rate) : Number(p.worker.rate) || 0,
        base_rate: baseDay, rate_hist: hist.map((x) => ({ rate: x.rate, from: x.eff })), salary, salary_basis: basis ?? null,
        present: sum('present'), hours: sum('hours'), days: sum('days'), earned: sum('earned'), paid: sum('paid'), balance: sum('balance'),
        ot: sum('ot'), short: sum('short'), miss_ok: sum('miss_ok'), miss_absent: sum('miss_absent'), ruled: !!rule,
        due_months: ms.filter((m) => m.balance > 0).map((m) => m.label),
        last_paid: mine.reduce((x: string | null, l) => (!x || l.pay_date > x ? l.pay_date : x), null),
        months: ms,
        att: rule ? Object.fromEntries(Object.entries(attx).map(([k, v]) => [k, round2(v.h + v.ot)])) : Object.fromEntries(p.days.map((d) => [d.date, d.hours])),
        attx: rule ? attx : undefined,
        raw: Object.fromEntries(p.days.filter((d) => d.first).map((d) => [d.date, `${d.first}${d.last ? `–${d.last}` : ' (no OUT)'}`])),
        mobile: p.worker.mobile ?? null, gender: p.worker.gender ?? null, group_name: p.worker.group_name ?? null,
        last_punch: p.days.reduce((x: string | null, d) => (d.first && (!x || d.date > x) ? d.date : x), null),
        today: (() => { const d = p.days.find((x) => x.date === today); return d?.first ? { in: d.first, out: d.last ?? null } : null; })(),
      };
    }).filter((w) => w.months.length);
    return { day_hours: dayHours, agencies, months, from, to, rows };
  });

  /** Monthly salary for many people at once (salaried agencies). null clears it. */
  app.post('/api/depart/salary', async (req) => {
    requireAdmin(req);
    const b = parse(z.object({ worker_ids: z.array(z.string().uuid()).min(1).max(1000), salary: z.coerce.number().min(0).max(10_000_000).nullable() }), req.body);
    await sql`update workers set salary = ${b.salary} where id in ${sql(b.worker_ids)}`;
    await logActivity(req.auth.id ?? null, 'depart.salary', `${b.worker_ids.length} worker(s) → ${b.salary ?? 'none'}`);
    return { message: `Salary saved for ${b.worker_ids.length} worker(s)` };
  });

  /** Payments of many workers at once (for printing many slips). */
  app.post('/api/depart/workers/payments', async (req) => {
    requireAdmin(req);
    const b = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }), req.body);
    return sql`select l.worker_id, to_char(p.pay_date, 'YYYY-MM-DD') as pay_date, to_char(p.period_from, 'YYYY-MM-DD') as period_from, p.mode, l.amount::float as amount
      from payment_lines l join payments p on p.id = l.payment_id where not p.is_deleted and l.worker_id in ${sql(b.ids)}
      union all
      select p.worker_id, to_char(p.pay_date, 'YYYY-MM-DD'), to_char(p.period_from, 'YYYY-MM-DD'), p.mode, p.amount::float
      from payments p where not p.is_deleted and p.worker_id in ${sql(b.ids)} and not exists (select 1 from payment_lines x where x.payment_id = p.id)
      order by 2 desc`;
  });

  /** One worker's payments: his share of every Depart payment, plus direct payments to him, newest first. */
  app.get('/api/depart/worker/:id/payments', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const id = parse(z.string().uuid(), req.params.id);
    return sql`select * from (
        select p.id, to_char(p.pay_date, 'YYYY-MM-DD') as pay_date, to_char(p.period_from, 'YYYY-MM-DD') as period_from, to_char(p.period_to, 'YYYY-MM-DD') as period_to,
          p.mode, p.reference, p.note, l.amount::float as amount, p.amount::float as total, (select count(*)::int from payment_lines x where x.payment_id = p.id) as people, u.name as by_name, p.created_at
        from payment_lines l join payments p on p.id = l.payment_id left join users u on u.id = p.created_by
        where l.worker_id = ${id} and not p.is_deleted
        union all
        select p.id, to_char(p.pay_date, 'YYYY-MM-DD'), to_char(p.period_from, 'YYYY-MM-DD'), to_char(p.period_to, 'YYYY-MM-DD'),
          p.mode, p.reference, p.note, p.amount::float, p.amount::float, 1, u.name, p.created_at
        from payments p left join users u on u.id = p.created_by
        where p.worker_id = ${id} and not p.is_deleted and not exists (select 1 from payment_lines x where x.payment_id = p.id)
      ) t order by pay_date desc, created_at desc limit 500`;
  });

  /** Pay slip picture (made on screen) sent to the worker on WhatsApp; a number typed here can be saved to the worker. */
  app.post('/api/depart/worker/:id/whatsapp-slip', { bodyLimit: 8 * 1024 * 1024 }, async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const id = parse(z.string().uuid(), req.params.id);
    const b = parse(z.object({ image: z.string().min(100).max(8_000_000), mobile: z.string().min(10).max(20), save_mobile: z.boolean().optional(), message: z.string().max(1000).optional(), month: z.string().max(40).optional() }), req.body);
    const [w] = await sql`select id, name, mobile from workers where id = ${id}`;
    if (!w) throw badRequest('Worker not found');
    if (!waNumber(b.mobile)) throw badRequest('Mobile number is not valid');
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(b.image);
    if (!m) throw badRequest('Picture is not valid');
    const file = Buffer.from(m[2], 'base64');
    if (b.save_mobile) await sql`update workers set mobile = ${b.mobile.replace(/[^0-9+]/g, '')} where id = ${id}`;
    const r = await sendWhatsappFile({ to: b.mobile, message: b.message || `${w.name} — hisab ${b.month ?? ''}`.trim(), file, fileName: `hisab-${String(w.name).replace(/[^A-Za-z0-9]+/g, '-')}.${m[1] === 'png' ? 'png' : 'jpg'}`, mime: `image/${m[1]}`, event: 'worker_slip', ref: id, userId: req.auth.id ?? null });
    await logActivity(req.auth.id ?? null, 'whatsapp.slip', `${w.name} → ${b.mobile}: ${r.ok ? 'sent' : r.error}`);
    if (!r.ok) throw badRequest(`WhatsApp: ${r.error}`);
    return { message: `Sent to ${b.mobile} on WhatsApp`, saved: !!b.save_mobile };
  });

  // ---------- Agencies paid as a whole ("Direct pay to agency"): the account is kept only at agency level ----------

  /** Every payment made to this agency (lump sums and older worker-wise ones), newest first. */
  app.get('/api/depart/agency/:id/payments', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const id = parse(z.string().uuid(), req.params.id);
    return sql`select p.id, to_char(p.pay_date, 'YYYY-MM-DD') as pay_date, to_char(p.period_from, 'YYYY-MM-DD') as period_from, to_char(p.period_to, 'YYYY-MM-DD') as period_to,
        p.mode, p.reference, p.note, p.amount::float as amount, (select count(*)::int from payment_lines l where l.payment_id = p.id) as people, u.name as by_name
      from payments p left join users u on u.id = p.created_by
      where p.agency_id = ${id} and not p.is_deleted order by p.pay_date desc, p.created_at desc limit 500`;
  });

  /** Pay the agency one amount, split by the months it is for (oldest first on screen); no worker-wise split. */
  app.post('/api/depart/agency/:id/pay', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const id = parse(z.string().uuid(), req.params.id);
    const b = parse(z.object({
      pay_date: date, site_id: z.string().uuid().nullable().optional(),
      mode: z.enum(['cash', 'bank', 'upi', 'cheque']).default('cash'), reference: z.string().max(100).optional(), note: z.string().max(300).optional(),
      months: z.array(z.object({ from: date, to: date, amount: z.coerce.number().positive().max(1e8) })).min(1).max(24),
    }), req.body);
    const [a] = await sql`select id, name from agencies where id = ${id} and is_depart`;
    if (!a) throw badRequest('Depart agency not found');
    const done: string[] = [];
    await sql.begin(async (tx) => {
      for (const m of b.months) {
        await tx`insert into payments ${tx({ pay_date: b.pay_date, agency_id: id, site_id: b.site_id ?? null, period_from: m.from, period_to: m.to, amount: round2(m.amount), mode: b.mode, reference: b.reference || null, note: b.note || null, created_by: req.auth.id ?? null })}`;
        done.push(`${m.from.slice(0, 7)}: ₹${round2(m.amount)}`);
      }
    });
    await logActivity(req.auth.id ?? null, 'depart.agency_pay', `${a.name} ${done.join(', ')}`);
    return { message: `Paid to ${a.name} — ${done.join('; ')}` };
  });

  /** Send the agency its report (picture or PDF made on screen) on WhatsApp; a typed number can be saved to the agency. */
  app.post('/api/depart/agency/:id/whatsapp', { bodyLimit: 25 * 1024 * 1024 }, async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const id = parse(z.string().uuid(), req.params.id);
    const b = parse(z.object({ file: z.string().min(100).max(24_000_000), kind: z.enum(['image', 'pdf']), mobile: z.string().min(10).max(20), save_mobile: z.boolean().optional(), message: z.string().max(1500).optional(), name: z.string().max(80).optional() }), req.body);
    const [a] = await sql`select id, name from agencies where id = ${id}`;
    if (!a) throw badRequest('Agency not found');
    if (!waNumber(b.mobile)) throw badRequest('Mobile number is not valid');
    const m = /^data:(image\/jpeg|image\/png|application\/pdf);base64,(.+)$/.exec(b.file);
    if (!m) throw badRequest('File is not valid');
    if (b.save_mobile) await sql`update agencies set mobile = ${b.mobile.replace(/[^0-9+]/g, '')} where id = ${id}`;
    const ext = m[1] === 'application/pdf' ? 'pdf' : m[1] === 'image/png' ? 'png' : 'jpg';
    const safe = (b.name || a.name).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const r = await sendWhatsappFile({ to: b.mobile, message: b.message || a.name, file: Buffer.from(m[2], 'base64'), fileName: `${safe || 'agency'}.${ext}`, mime: m[1], event: 'agency_report', ref: id, userId: req.auth.id ?? null });
    await logActivity(req.auth.id ?? null, 'whatsapp.agency', `${a.name} → ${b.mobile} (${b.kind}): ${r.ok ? 'sent' : r.error}`);
    if (!r.ok) throw badRequest(`WhatsApp: ${r.error}`);
    return { message: `Sent to ${b.mobile} on WhatsApp` };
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
