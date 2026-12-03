import { parseAttLog, parseUsers, workDate } from '@afb/shared';
import { attendanceSettings, sql } from '../db';

export interface Device { id: string; serial_no: string; site_id: string | null }

/**
 * Saves ATTLOG lines from a device. Repeats (same device + ID + time) are ignored. Returns [received, inserted].
 * Punches are linked to workers only once the admin has given the device a site (that is the approval:
 * an unknown serial number posting to /iclock cannot add hours to anyone).
 */
export async function ingestAttLog(d: Device, body: string, stamp?: string): Promise<[number, number]> {
  const logs = parseAttLog(body);
  const opt = await attendanceSettings();
  let n = 0;
  for (const l of logs) {
    const r = await sql`insert into punches (worker_id, device_pin, device_id, site_id, punch_at, work_date, source, verify_mode)
      values (${d.site_id ? sql`(select id from workers where device_pin = ${l.pin} and status = 'active' limit 1)` : null}, ${l.pin}, ${d.id}, ${d.site_id}, ${l.at}, ${workDate(l.at, opt.cutoffHour)}, 'device', ${l.verify})
      on conflict (device_id, device_pin, punch_at) where device_id is not null do nothing returning id`;
    n += r.length;
  }
  if (stamp) await sql`update devices set att_stamp = ${stamp} where id = ${d.id}`;
  return [logs.length, n];
}

export async function ingestUsers(d: Device, body: string) {
  const users = parseUsers(body);
  for (const u of users) await sql`insert into device_users (device_id, pin, name) values (${d.id}, ${u.pin}, ${u.name}) on conflict (device_id, pin) do update set name = excluded.name, seen_at = now()`;
  return users.length;
}

/** After the admin assigns a site: give earlier punches of this device the site and link them to workers. */
export async function adoptDevicePunches(deviceId: string, siteId: string) {
  await sql`update punches set site_id = ${siteId} where device_id = ${deviceId} and site_id is null`;
  await sql`update punches p set worker_id = w.id from workers w
    where p.device_id = ${deviceId} and p.worker_id is null and w.device_pin = p.device_pin and w.status = 'active'`;
}
