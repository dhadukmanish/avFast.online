import { addDays, calcDays, payFor, round2, type DayCalc, type RateType } from '@afb/shared';
import { attendanceSettings, inList, sql } from '../db';

export interface Filters {
  from: string;
  to: string;
  sites: string[] | null; // null = all
  agencyId?: string | null;
  workerId?: string | null;
}
export interface WorkerDays {
  worker: { id: string; code: string; name: string; photo_file: string | null; agency_id: string | null; agency_name: string | null; site_id: string | null; site_name: string | null; work_type: string | null; rate_type: RateType; rate: number; pay_to: 'agency' | 'worker'; device_pin: string | null; status: string; mobile?: string | null; gender?: string | null; group_name?: string | null };
  days: (DayCalc & { overridden?: boolean; note?: string | null })[];
  total: { hours: number; days: number; amount: number };
}

/**
 * Worked hours per worker per day for a date range. Punches are filtered by the site they were made at;
 * workers are those currently at the sites plus anyone who punched there in the range.
 * A manual override for a worker-day replaces the computed hours.
 */
export async function computeRange(f: Filters): Promise<WorkerDays[]> {
  const opt = await attendanceSettings();
  // Punch instants that can fall on the range's work dates (cutoff shifts by a few hours).
  const fromTs = `${addDays(f.from, -1)}T00:00:00+05:30`;
  const toTs = `${addDays(f.to, 2)}T00:00:00+05:30`;
  const punches = await sql`
    select p.worker_id, p.punch_at from punches p
    where not p.is_deleted and p.worker_id is not null and p.punch_at >= ${fromTs} and p.punch_at < ${toTs}
    ${inList('p.site_id', f.sites)}
    ${f.workerId ? sql`and p.worker_id = ${f.workerId}` : sql``}`;
  const overrides = await sql`select worker_id, work_date, hours, note, to_char(in_time, 'HH24:MI') as in_t, to_char(out_time, 'HH24:MI') as out_t from attendance_overrides where work_date between ${f.from} and ${f.to} ${f.workerId ? sql`and worker_id = ${f.workerId}` : sql``}`;
  const punchedIds = [...new Set(punches.map((p) => p.worker_id as string))];
  const workers = await sql`
    select w.id, w.code, w.name, w.photo_file, w.agency_id, a.name as agency_name, w.site_id, s.name as site_name, t.name as work_type, w.rate_type, w.rate::float as rate, w.pay_to, w.device_pin, w.status, w.mobile, w.gender, w.group_name
    from workers w left join agencies a on a.id = w.agency_id left join sites s on s.id = w.site_id left join work_types t on t.id = w.work_type_id
    where ((w.status = 'active' ${inList('w.site_id', f.sites)}) ${punchedIds.length ? sql`or w.id in ${sql(punchedIds)}` : sql``})
    ${f.agencyId === 'none' ? sql`and w.agency_id is null` : f.agencyId ? sql`and w.agency_id = ${f.agencyId}` : sql``}
    ${f.workerId ? sql`and w.id = ${f.workerId}` : sql``}
    order by a.name nulls first, w.name`;
  const byWorker = new Map<string, { at: Date }[]>();
  for (const p of punches) {
    const list = byWorker.get(p.worker_id) ?? [];
    list.push({ at: p.punch_at });
    byWorker.set(p.worker_id, list);
  }
  const ovByWorker = new Map<string, { work_date: string; hours: string; note: string | null }[]>();
  for (const o of overrides) ovByWorker.set(o.worker_id, [...(ovByWorker.get(o.worker_id) ?? []), o as any]);

  return workers.map((w) => {
    const days: WorkerDays['days'] = calcDays(byWorker.get(w.id) ?? [], opt).filter((d) => d.date >= f.from && d.date <= f.to);
    for (const o of ovByWorker.get(w.id) ?? []) {
      const d = days.find((x) => x.date === o.work_date);
      // A correction of 0 h means absent: the day must not count as present even though the machine has punches (they stay saved).
      const times = o.in_t ? { first: o.in_t, last: o.out_t } : {}; // shown IN / OUT when the correction was set with times
      if (d) Object.assign(d, { hours: Number(o.hours), overridden: true, note: o.note, missingOut: false, ...times, ...(Number(o.hours) > 0 ? {} : { punches: 0 }) });
      else days.push({ date: o.work_date, first: null, last: null, punches: 0, hours: Number(o.hours), missingOut: false, overridden: true, note: o.note, ...times });
    }
    days.sort((a, b) => (a.date < b.date ? -1 : 1));
    const total = payFor(days, w.rate_type, Number(w.rate));
    return { worker: w as any, days, total };
  });
}

/** Money side of a period: earned (attendance + lumpsum bills) − advances − payments, per payee. */
export async function payoutSummary(f: Filters) {
  const rows = await computeRange(f);
  // Agencies with a payout setting (rate lines) are paid through their bills (Agency hisab), not per-worker rates.
  // Agencies paid as one (payout setting, and not a Depart agency set to pay each person).
  const rated = new Set((await sql`select distinct r.agency_id from agency_rates r join agencies a on a.id = r.agency_id where r.is_active and not (a.is_depart and a.depart_pay = 'person') and not a.is_salaried`).map((r) => r.agency_id as string));
  const agencies = new Map<string, { id: string; name: string; workers: number; hours: number; days: number; earned: number }>();
  const direct: { id: string; name: string; code: string; agency_name: string | null; hours: number; days: number; earned: number }[] = [];
  for (const r of rows) {
    if (!r.days.length) continue;
    // An agency with a payout setting is paid as one for all its workers, whatever each worker's "Paid to" says.
    if (!r.worker.agency_id || (r.worker.pay_to === 'worker' && !rated.has(r.worker.agency_id))) {
      direct.push({ id: r.worker.id, name: r.worker.name, code: r.worker.code, agency_name: r.worker.agency_name, hours: r.total.hours, days: r.total.days, earned: r.total.amount });
    } else {
      const a = agencies.get(r.worker.agency_id) ?? { id: r.worker.agency_id, name: r.worker.agency_name ?? '', workers: 0, hours: 0, days: 0, earned: 0 };
      a.workers += 1;
      a.hours = round2(a.hours + r.total.hours);
      a.days += r.total.days;
      if (!rated.has(a.id)) a.earned = round2(a.earned + r.total.amount);
      agencies.set(a.id, a);
    }
  }
  const scope = inList('site_id', f.sites);
  const bills = await sql`select agency_id, sum(amount)::float as amt from work_bills where not is_deleted and bill_date between ${f.from} and ${f.to} ${scope} group by agency_id`;
  const adv = await sql`select agency_id, worker_id, sum(amount)::float as amt from advances where not is_deleted and entry_date between ${f.from} and ${f.to} ${scope} group by agency_id, worker_id`;
  const paid = await sql`select agency_id, worker_id, sum(amount)::float as amt from payments where not is_deleted
      and ((period_from is not null and period_from >= ${f.from} and period_to <= ${f.to}) or (period_from is null and pay_date between ${f.from} and ${f.to})) ${scope}
      group by agency_id, worker_id`;
  const billIds = bills.map((b) => b.agency_id as string).filter((id) => !agencies.has(id));
  if (billIds.length) for (const a of await sql`select id, name from agencies where id in ${sql(billIds)}`) agencies.set(a.id, { id: a.id, name: a.name, workers: 0, hours: 0, days: 0, earned: 0 });
  // A worker advance of an agency-paid worker is stored with that agency too, so it reduces the agency bill.
  const sum = (list: typeof adv, key: 'agency_id' | 'worker_id', id: string) => round2(list.filter((x) => x[key] === id).reduce((s, x) => s + Number(x.amt), 0));
  const out = [
    ...[...agencies.values()].map((a) => {
      const billed = round2(bills.filter((b) => b.agency_id === a.id).reduce((s, b) => s + Number(b.amt), 0));
      const advances = sum(adv, 'agency_id', a.id);
      const paidAmt = sum(paid, 'agency_id', a.id);
      return { payee_type: 'agency' as const, ...a, code: '', agency_name: null, bills: billed, advances, paid: paidAmt, balance: round2(a.earned + billed - advances - paidAmt) };
    }),
    ...direct.map((w) => {
      const advances = sum(adv, 'worker_id', w.id);
      const paidAmt = sum(paid, 'worker_id', w.id);
      return { payee_type: 'worker' as const, ...w, workers: 1, bills: 0, advances, paid: paidAmt, balance: round2(w.earned - advances - paidAmt) };
    }),
  ];
  return out;
}
