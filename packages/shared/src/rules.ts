/**
 * Per-agency attendance rules (set by the client, Depart pay → ⚙️ Rules). Everything is counted in hours:
 *  - shift start / end, e.g. 08:00 – 18:00 (a full day = shift length − lunch)
 *  - late grace: IN up to start + grace counts from the shift start; a little later ('fixed') loses exactly the cut; later = from the real IN
 *  - early grace: OUT from end − grace counts to the shift end; a little earlier ('fixed') loses exactly the cut; earlier = to the real OUT
 *  - leaving before the half-day time still gets at least the half-day minimum hours
 *  - miss punch (IN only, no OUT): the first N in a month count (full day, or IN → shift end); the rest are absent
 *  - OT: time after the OT start up to the OT end (may pass midnight) is OT hours, paid × the OT rate factor
 * Machine punches never change; these rules only decide how many hours a day is paid.
 */
export interface AttRules {
  enabled: boolean;
  shift_start: string; // "08:00"
  shift_end: string; // "18:00"
  lunch_min: number; // minutes taken off a day that passes the half-day time
  late_grace_min: number;
  late_mode: 'fixed' | 'actual';
  late_cut_min: number; // with 'fixed'
  early_grace_min: number;
  early_mode: 'fixed' | 'actual';
  early_cut_min: number;
  half_day_before: string; // "14:00"
  half_day_min_hours: number; // 0 = no minimum
  miss_allowed: number; // per month
  miss_count: 'full' | 'to_end';
  ot_enabled: boolean;
  ot_start: string; // "18:00"
  ot_end: string; // "06:00" (next morning)
  ot_rate: number; // 1 = same as a normal hour
  ot_min_min: number; // OT shorter than this is not counted
}

export const DEFAULT_RULES: AttRules = {
  enabled: false, shift_start: '08:00', shift_end: '18:00', lunch_min: 0,
  late_grace_min: 30, late_mode: 'fixed', late_cut_min: 30,
  early_grace_min: 30, early_mode: 'actual', early_cut_min: 30,
  half_day_before: '14:00', half_day_min_hours: 4,
  miss_allowed: 1, miss_count: 'full',
  ot_enabled: true, ot_start: '18:00', ot_end: '06:00', ot_rate: 1, ot_min_min: 30,
};

export const withRules = (r?: Partial<AttRules> | null): AttRules => ({ ...DEFAULT_RULES, ...(r ?? {}) });

const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Hours of a full day under these rules (shift length − lunch). */
export const ruleDayHours = (r: AttRules) => r2(Math.max(0, ((mins(r.shift_end) - mins(r.shift_start) + 1440) % 1440 || 1440) - r.lunch_min) / 60);

export interface RuledDay {
  hours: number; // regular hours paid
  ot: number; // OT hours
  status: 'present' | 'absent' | 'miss_ok' | 'miss_absent' | 'set';
  notes: string[]; // why: "late 08:42 −0:30", "OT 2:15" …
}

/**
 * One day under the rules. first / last are "HH:MM" (IST) of the day's first and last punch; last = null means no OUT.
 * missIndex = how many miss-punch days this worker already had earlier in the month.
 */
export function applyRules(r: AttRules, d: { first: string | null; last: string | null; punches: number; overridden?: boolean; hours: number }, missIndex: number): RuledDay {
  if (d.overridden) return { hours: d.hours, ot: 0, status: d.hours > 0 ? 'set' : 'absent', notes: ['set by hand'] };
  if (!d.first) return { hours: 0, ot: 0, status: 'absent', notes: [] };
  const S = mins(r.shift_start);
  let E = mins(r.shift_end);
  if (E <= S) E += 1440;
  const full = ruleDayHours(r);
  let inT = mins(d.first);
  if (inT < S - 12 * 60) inT += 1440; // after midnight but same work day
  // Miss punch: IN only
  if (!d.last || d.punches < 2) {
    if (missIndex < r.miss_allowed) {
      const h = r.miss_count === 'full' ? full : r2(Math.max(0, E - Math.max(inT, S)) / 60);
      return { hours: h, ot: 0, status: 'miss_ok', notes: [`miss punch ${missIndex + 1}/${r.miss_allowed} counted`] };
    }
    return { hours: 0, ot: 0, status: 'miss_absent', notes: [`miss punch over ${r.miss_allowed} → absent`] };
  }
  let outT = mins(d.last);
  while (outT <= inT) outT += 1440;
  const notes: string[] = [];
  // start: on time (up to grace) = from shift start; late = real IN, and with 'fixed' at least the cut is lost
  let start = S;
  if (inT > S + r.late_grace_min) {
    // 'fixed': a little late (up to grace + cut) loses exactly the cut; later than that counts from the real IN
    start = r.late_mode === 'fixed' && inT <= S + r.late_grace_min + r.late_cut_min ? S + r.late_cut_min : inT;
    notes.push(`late ${d.first} −${fmt(start - S)}`);
  }
  // end: from end − grace = to shift end; earlier = real OUT, and with 'fixed' at least the cut is lost
  let end = E;
  if (outT < E - r.early_grace_min) {
    end = r.early_mode === 'fixed' && outT >= E - r.early_grace_min - r.early_cut_min ? E - r.early_cut_min : outT;
    notes.push(`early ${d.last} −${fmt(E - end)}`);
  }
  let reg = Math.max(0, Math.min(end, E) - start);
  const hd = mins(r.half_day_before) + (mins(r.half_day_before) < S ? 1440 : 0);
  if (outT > hd && reg > 0) reg = Math.max(0, reg - r.lunch_min);
  if (outT <= hd && r.half_day_min_hours > 0 && reg > 0 && reg < r.half_day_min_hours * 60) {
    reg = r.half_day_min_hours * 60;
    notes.push(`half day min ${r.half_day_min_hours} h`);
  }
  // OT
  let ot = 0;
  if (r.ot_enabled) {
    let os = mins(r.ot_start);
    if (os < S) os += 1440;
    let oe = mins(r.ot_end);
    while (oe <= os) oe += 1440;
    ot = Math.max(0, Math.min(outT, oe) - os);
    if (ot < r.ot_min_min) ot = 0;
    if (ot > 0) notes.push(`OT ${fmt(ot)}`);
  }
  return { hours: r2(reg / 60), ot: r2(ot / 60), status: reg > 0 || ot > 0 ? 'present' : 'absent', notes };
}

const fmt = (m: number) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;
