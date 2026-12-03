import { sql } from '../db';
export async function logActivity(userId: string | null, action: string, detail = '') {
  try {
    await sql`insert into activity_log (user_id, action, detail) values (${userId}, ${action}, ${detail.slice(0, 500)})`;
  } catch {
    /* never break the caller */
  }
}
export const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
/** Empty strings → null, so optional text columns stay clean. */
export function clean<T extends Record<string, unknown>>(o: T): T {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) r[k] = typeof v === 'string' && v.trim() === '' ? null : typeof v === 'string' ? v.trim() : v;
  return r as T;
}
