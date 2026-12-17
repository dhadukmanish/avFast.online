import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { admsCmd, istLocalToIso, parseAttLog, parseUsers, workDate } from '@afb/shared';
import { env } from '../lib/env';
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
  for (const u of users) await sql`insert into device_users (device_id, pin, name, pri) values (${d.id}, ${u.pin}, ${u.name}, ${u.pri})
    on conflict (device_id, pin) do update set name = excluded.name, pri = coalesce(excluded.pri, device_users.pri), seen_at = now()`;
  if (users.length) await sql`update devices set users_read_at = now() where id = ${d.id}`;
  return users.length;
}

/** After the admin assigns a site: give earlier punches of this device the site and link them to workers. */
export async function adoptDevicePunches(deviceId: string, siteId: string) {
  await sql`update punches set site_id = ${siteId} where device_id = ${deviceId} and site_id is null`;
  await sql`update punches p set worker_id = w.id from workers w
    where p.device_id = ${deviceId} and p.worker_id is null and w.device_pin = p.device_pin and w.status = 'active'`;
}

/**
 * Queue a name update for one ID on one machine, never touching an admin:
 * - the machine's user list must have been read once (otherwise we cannot know who is admin) -> skipped;
 * - ID is an admin there (pri > 0) or its privilege is unknown -> skipped;
 * - ID is a normal user there, or not on the machine yet -> sent as a normal user.
 * Returns true when queued.
 */
export async function queueSetUser(deviceId: string, pin: string, name: string): Promise<boolean> {
  return (await trySetUser(deviceId, pin, name)) === 'sent';
}

/** Same as queueSetUser, but says why it was not sent: 'sent' | 'list_not_read' | 'admin'. */
export async function trySetUser(deviceId: string, pin: string, name: string): Promise<'sent' | 'list_not_read' | 'admin'> {
  const [dev] = await sql`select users_read_at from devices where id = ${deviceId}`;
  if (!dev?.users_read_at) return 'list_not_read';
  const [u] = await sql`select pri from device_users where device_id = ${deviceId} and pin = ${pin}`;
  if (u && (u.pri === null || Number(u.pri) > 0)) return 'admin';
  await sql`insert into device_commands (device_id, command) values (${deviceId}, ${admsCmd.setUser(pin, name, 0)})`;
  return 'sent';
}

/** Queue "delete user" for an ID on one machine unless it is (or may be) an admin there. Returns true when queued. */
export async function queueDeleteUser(deviceId: string, pin: string): Promise<boolean> {
  const [u] = await sql`select pri from device_users where device_id = ${deviceId} and pin = ${pin}`;
  if (u && Number(u.pri ?? 0) > 0) return false;
  await sql`insert into device_commands (device_id, command) values (${deviceId}, ${admsCmd.deleteUser(pin)})`;
  return true;
}

/**
 * ATTPHOTO upload: text header ("PIN=20261217093015-212.jpg\nSN=..\nsize=..\nCMD=uploadphoto") then the JPEG.
 * The JPEG comes raw after a \0, or (some firmware) base64. File name = punch time + "-" + user ID (no ID = face not recognised).
 */
export function parsePunchPhoto(buf: Buffer): { name: string; pin: string | null; at: string | null; jpeg: Buffer } | null {
  let start = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
  const headEnd = (() => { const z = buf.indexOf(0); return z >= 0 && (start < 0 || z < start) ? z : start >= 0 ? start : Math.min(buf.length, 400); })();
  const head = buf.subarray(0, headEnd).toString('latin1');
  const name = (/PIN=([^\r\n\0]+)/.exec(head)?.[1] ?? '').trim();
  let jpeg: Buffer | null = start >= 0 ? buf.subarray(start) : null;
  if (!jpeg) {
    const b64 = /(\/9j\/[A-Za-z0-9+/=\r\n]+)/.exec(buf.toString('latin1'))?.[1];
    if (b64) jpeg = Buffer.from(b64.replace(/\s/g, ''), 'base64');
  }
  if (!jpeg || jpeg.length < 200 || !name) return null;
  const end = jpeg.lastIndexOf(Buffer.from([0xff, 0xd9]));
  if (end > 0) jpeg = jpeg.subarray(0, end + 2);
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:-([^.]+))?/.exec(name.split('/').pop()!);
  const at = m ? istLocalToIso(`${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`) : null;
  return { name: name.slice(0, 120), pin: m?.[7] ?? null, at, jpeg };
}

export async function savePunchPhoto(d: Device, buf: Buffer, stamp?: string) {
  const p = parsePunchPhoto(buf);
  if (stamp) await sql`update devices set photo_stamp = ${stamp} where id = ${d.id}`;
  if (!p) {
    await sql`insert into device_uploads (device_id, table_name, query, bytes, sample) values (${d.id}, 'ATTPHOTO?', '', ${buf.length}, ${buf.subarray(0, 300).toString('latin1').replace(/[^\x20-\x7e\n\t]/g, '.')})`;
    return false;
  }
  const [dup] = await sql`select id from punch_photos where device_id = ${d.id} and name = ${p.name}`;
  if (dup) return true;
  const at = new Date(p.at ?? Date.now());
  const dir = `${at.getUTCFullYear()}/${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
  mkdirSync(path.join(env.UPLOAD_DIR, dir), { recursive: true });
  const key = `${dir}/${randomUUID()}.jpg`;
  writeFileSync(path.join(env.UPLOAD_DIR, key), p.jpeg);
  await sql`insert into punch_photos (device_id, pin, taken_at, name, file_key, bytes) values (${d.id}, ${p.pin}, ${p.at}, ${p.name}, ${key}, ${p.jpeg.length})
    on conflict (device_id, name) do nothing`;
  return true;
}
