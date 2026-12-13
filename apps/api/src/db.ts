import postgres from 'postgres';
import { env } from './lib/env';

/** Raw SQL with postgres.js. Columns come back snake_case; dates as 'yyyy-mm-dd' strings; numeric as strings. */
export const sql = postgres(env.DATABASE_URL, {
  max: 10,
  onnotice: () => {},
  transform: { undefined: null },
  types: { date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x } },
});
export type Sql = typeof sql;

/** `and col in (...)` for an optional id list; null = no filter, [] = nothing. */
export function inList(col: string, ids: string[] | null) {
  if (ids === null) return sql``;
  if (!ids.length) return sql`and false`;
  return sql`and ${sql(col)} in ${sql(ids)}`;
}

export async function getSetting<T = Record<string, unknown>>(key: string): Promise<T> {
  const [r] = await sql`select value from settings where key = ${key}`;
  return (r?.value ?? {}) as T;
}
export async function attendanceSettings() {
  const s = await getSetting<{ cutoffHour?: number; dedupeMinutes?: number; faceThreshold?: number; dayHours?: number }>('attendance');
  return { cutoffHour: Number(s.cutoffHour ?? 4), dedupeMinutes: Number(s.dedupeMinutes ?? 2), faceThreshold: Number(s.faceThreshold ?? 0.5), dayHours: Number(s.dayHours) > 0 ? Number(s.dayHours) : 10 };
}

/**
 * The one site this installation runs for (GUJARAT JHM HOTEL today). Settings → Site can rename it; when no site is saved
 * there, it is the site the attendance machines are on, else the one with most workers.
 */
export async function mainSite(): Promise<{ id: string; name: string } | null> {
  const s = await getSetting<{ site_id?: string }>('site');
  if (s.site_id) {
    const [x] = await sql`select id, name from sites where id = ${s.site_id}`;
    if (x) return x as any;
  }
  const [x] = await sql`select s.id, s.name from sites s where s.is_active order by
    (select count(*) from devices d where d.site_id = s.id) desc, (select count(*) from workers w where w.site_id = s.id and w.status = 'active') desc, s.name limit 1`;
  return (x as any) ?? null;
}
