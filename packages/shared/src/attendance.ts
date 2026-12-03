/**
 * Attendance → worked hours. Pure functions shared by the API and the web app.
 *
 * Rules (settings can change cutoff / dedupe):
 * - A punch belongs to the work date of (IST time − cutoffHour). Default cutoff 4 → a 02:30 punch counts for the previous day (night shift).
 * - Punches of the same worker closer than `dedupeMinutes` to the previous kept punch are double-scans and ignored.
 * - Kept punches are paired in order: 1st = IN, 2nd = OUT, 3rd = IN, ... Worked hours = sum of (OUT − IN).
 * - An odd last punch has no OUT: it is shown as "missing out" and adds 0 hours (supervisor can correct the day).
 */
export interface PunchLike {
  at: string | Date;
}
export interface DayCalc {
  date: string;
  first: string | null;
  last: string | null;
  punches: number;
  hours: number;
  missingOut: boolean;
}
export interface CalcOptions {
  cutoffHour?: number;
  dedupeMinutes?: number;
}

const IST_MS = 5.5 * 3600 * 1000;
const ms = (p: string | Date) => (p instanceof Date ? p.getTime() : Date.parse(p));

/** Work date (yyyy-mm-dd) of an instant. */
export function workDate(at: string | Date, cutoffHour = 4): string {
  return new Date(ms(at) + IST_MS - cutoffHour * 3600 * 1000).toISOString().slice(0, 10);
}
/** "HH:MM" in IST. */
export function istTime(at: string | Date): string {
  return new Date(ms(at) + IST_MS).toISOString().slice(11, 16);
}
export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Groups one worker's punches by work date and computes hours per day. */
export function calcDays(punches: PunchLike[], opts: CalcOptions = {}): DayCalc[] {
  const cutoff = opts.cutoffHour ?? 4;
  const gap = (opts.dedupeMinutes ?? 2) * 60 * 1000;
  const sorted = punches.map((p) => ms(p.at)).filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
  const byDay = new Map<string, number[]>();
  for (const t of sorted) {
    const d = workDate(new Date(t), cutoff);
    const list = byDay.get(d) ?? [];
    if (!list.length || t - list[list.length - 1] >= gap) list.push(t);
    byDay.set(d, list);
  }
  const out: DayCalc[] = [];
  for (const [date, list] of [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    let worked = 0;
    for (let i = 0; i + 1 < list.length; i += 2) worked += list[i + 1] - list[i];
    out.push({
      date,
      first: istTime(new Date(list[0])),
      last: list.length > 1 ? istTime(new Date(list[list.length - 1])) : null,
      punches: list.length,
      hours: round2(worked / 3600000),
      missingOut: list.length % 2 === 1,
    });
  }
  return out;
}

export type RateType = 'hour' | 'day';
/** Pay for a period: hours × rate, or present days × rate. A day counts as present when it has any punch or a manual hours entry > 0. */
export function payFor(days: { hours: number; punches: number }[], rateType: RateType, rate: number): { hours: number; days: number; amount: number } {
  const hours = round2(days.reduce((s, d) => s + d.hours, 0));
  const present = days.filter((d) => d.punches > 0 || d.hours > 0).length;
  const amount = round2(rateType === 'day' ? present * rate : hours * rate);
  return { hours, days: present, amount };
}

/** Hours as "8h 30m". */
export function fmtHours(h: number): string {
  const total = Math.round((Number(h) || 0) * 60);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return mm ? `${hh}h ${mm}m` : `${hh}h`;
}

/** Distance in metres between two GPS points. */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toR = (x: number) => (x * Math.PI) / 180;
  const dLat = toR(lat2 - lat1);
  const dLng = toR(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}
