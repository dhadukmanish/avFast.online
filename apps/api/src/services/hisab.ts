import { dateRange, round2 } from '@afb/shared';
import { attendanceSettings, inList, sql } from '../db';
import { computeRange } from './compute';

export type Basis = 'headcount' | 'hours' | 'machine' | 'measure';
export interface Rate { id: string; agency_id: string; site_id: string | null; name: string; basis: Basis; unit: string; rate: number; total_qty: number | null; source: 'machine' | 'supervisor'; sort: number }

export const ratesFor = (agencyId: string, sites: string[] | null) => sql<Rate[]>`
  select id, agency_id, site_id, name, basis, unit, rate::float as rate, total_qty::float as total_qty, source, sort from agency_rates
  where agency_id = ${agencyId} and is_active ${sites ? sql`and (site_id is null or site_id in ${sql(sites)})` : sql``} order by sort, created_at`;

/**
 * One agency's hisab for a period: every rate line = quantity × rate. Quantity per day comes from the machines
 * (people present / hours ÷ day-hours) or from the supervisor's diary; a diary entry for a day overrides the machine.
 */
export async function computeHisab(agencyId: string, from: string, to: string, sites: string[] | null) {
  const { dayHours } = await attendanceSettings();
  const [agency] = await sql`select id, name, mobile, contact_person, address, bank_name, account_no, ifsc_code from agencies where id = ${agencyId}`;
  const rates = await ratesFor(agencyId, sites);
  const people = (await computeRange({ from, to, sites, agencyId })).filter((r) => r.days.length) // all the agency's workers: the agency is paid for them;
  const dates = dateRange(from, to);
  const present = new Map<string, number>();
  const hours = new Map<string, number>();
  for (const p of people) for (const d of p.days) {
    if (d.punches > 0 || d.hours > 0) present.set(d.date, (present.get(d.date) ?? 0) + 1);
    hours.set(d.date, round2((hours.get(d.date) ?? 0) + d.hours));
  }
  const diary = await sql`select to_char(entry_date, 'YYYY-MM-DD') as d, rate_id, qty::float as qty, note, photo_file, s.name as site_name
    from site_diary x join sites s on s.id = x.site_id where agency_id = ${agencyId} and entry_date between ${from} and ${to} ${inList('x.site_id', sites)}`;
  const dq = new Map<string, number>(); // `${rate}|${date}` → qty (sum over sites)
  for (const e of diary) if (e.rate_id && e.qty != null) dq.set(`${e.rate_id}|${e.d}`, round2((dq.get(`${e.rate_id}|${e.d}`) ?? 0) + Number(e.qty)));

  const perDay = (r: Rate, d: string): number | null => {
    const own = dq.get(`${r.id}|${d}`);
    if (r.basis === 'headcount') return own ?? (r.source === 'machine' ? present.get(d) ?? null : null);
    if (r.basis === 'hours') {
      const h = own ?? (r.source === 'machine' ? hours.get(d) ?? null : null);
      return h == null ? null : round2(h / dayHours);
    }
    return own ?? null;
  };

  const ids = rates.map((r) => r.id);
  const prev = ids.length ? await sql`select rate_id, sum(quantity)::float as qty, sum(amount)::float as amt from work_bills where not is_deleted and rate_id in ${sql(ids)} and period_to < ${from} group by rate_id` : [];
  const billed = ids.length ? await sql`select id, rate_id, bill_date, period_from, period_to, quantity::float as quantity, amount::float as amount from work_bills where not is_deleted and rate_id in ${sql(ids)} and period_from <= ${to} and period_to >= ${from}` : [];

  const lines = rates.map((r) => {
    const qty = round2(dates.reduce((s, d) => s + (perDay(r, d) ?? 0), 0));
    const p = prev.find((x) => x.rate_id === r.id);
    const prevQty = round2(Number(p?.qty ?? 0));
    return {
      ...r, qty, amount: round2(qty * r.rate), prev_qty: prevQty, prev_amount: round2(Number(p?.amt ?? 0)),
      upto_qty: round2(prevQty + qty), balance_qty: r.total_qty != null ? round2(r.total_qty - prevQty - qty) : null,
      billed: billed.filter((b) => b.rate_id === r.id),
    };
  });

  const days = dates.map((d) => {
    const notes = diary.filter((e) => e.d === d && !e.rate_id && (e.note || e.photo_file));
    return { date: d, present: present.get(d) ?? 0, hours: hours.get(d) ?? 0, qty: Object.fromEntries(rates.map((r) => [r.id, perDay(r, d)])), notes: notes.map((n) => ({ note: n.note, photo_file: n.photo_file, site_name: n.site_name })) };
  });

  const workers = people.map((p) => {
    const presentDays = p.days.filter((d) => d.punches > 0 || d.hours > 0).length;
    return { id: p.worker.id, code: p.worker.code, device_pin: p.worker.device_pin, name: p.worker.name, work_type: p.worker.work_type, site_name: p.worker.site_name, present: presentDays, hours: p.total.hours, days: round2(p.total.hours / dayHours), missing_out: p.days.filter((d) => d.missingOut).length };
  });

  const total = round2(lines.reduce((s, l) => s + l.amount, 0));
  return {
    agency, from, to, day_hours: dayHours, lines, days, workers, total,
    summary: {
      people: workers.length, man_days: dates.reduce((s, d) => s + (present.get(d) ?? 0), 0), hours: round2(dates.reduce((s, d) => s + (hours.get(d) ?? 0), 0)),
      peak: Math.max(0, ...dates.map((d) => present.get(d) ?? 0)), working_days: dates.filter((d) => (present.get(d) ?? 0) > 0).length,
    },
    khata: await khataTotals(agencyId, sites),
  };
}

/** All-time money of one agency: bills (to pay) − advances − payments = balance. */
export async function khataTotals(agencyId: string, sites: string[] | null) {
  const scope = inList('site_id', sites);
  const [r] = await sql`select
    coalesce((select sum(amount) from work_bills where not is_deleted and agency_id = ${agencyId} ${scope}), 0)::float as billed,
    coalesce((select sum(amount) from advances where not is_deleted and agency_id = ${agencyId} ${scope}), 0)::float as advances,
    coalesce((select sum(amount) from payments where not is_deleted and agency_id = ${agencyId} ${scope}), 0)::float as paid`;
  return { ...r, balance: round2(r.billed - r.advances - r.paid) } as { billed: number; advances: number; paid: number; balance: number };
}
