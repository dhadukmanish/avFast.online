import https from 'node:https';
import http from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from '../lib/env';
import { getSetting, sql } from '../db';
import { badRequest } from '../lib/errors';

/** WhatsApp through the Mital Infosys gateway — same service and token handling as AskForBooking. */
export const DEFAULT_API_URL = 'https://surat.mitalinfosys.info/api/v1';
export interface WaStored { enabled?: boolean; apiUrl?: string; tokenEnc?: string; device?: string }
interface Reply { ok: boolean; error?: string; [k: string]: unknown }

// Token is stored encrypted (AES-256-GCM) with a key from the server secret, so a DB copy alone does not reveal it.
const key = () => createHash('sha256').update(`wa-token:${env.JWT_SECRET}`).digest();
export const encryptSecret = (plain: string) => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
};
export const decryptSecret = (packed?: string | null): string | null => {
  if (!packed) return null;
  try {
    const [iv, tag, data] = packed.split('.').map((p) => Buffer.from(p, 'base64'));
    const d = createDecipheriv('aes-256-gcm', key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString('utf8');
  } catch {
    return null;
  }
};
export const maskToken = (t: string) => (t.length > 4 ? `••••••••${t.slice(-4)}` : '••••');

/** 10-digit Indian mobile → 91XXXXXXXXXX; anything else that looks like a full number is kept. */
export function waNumber(raw: string): string | null {
  const d = String(raw ?? '').replace(/[^0-9]/g, '').replace(/^0+/, '');
  if (d.length === 10) return `91${d}`;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
}

const call = (method: 'GET' | 'POST', url: string, params: Record<string, string | undefined>): Promise<Reply> =>
  new Promise((resolve) => {
    const body = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
    const target = new URL(method === 'GET' && body ? `${url}?${body}` : url);
    const client = target.protocol === 'http:' ? http : https;
    const req = client.request(target, { method, timeout: 20000, headers: method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } : undefined }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          resolve({ ok: false, error: `WhatsApp service answered with something unexpected (HTTP ${res.statusCode})` });
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ ok: false, error: `Could not reach the WhatsApp service (${e.message})` }));
    if (method === 'POST') req.write(body);
    req.end();
  });

/** The service's base address: people often paste the full …/send link, so drop a trailing /send, /balance or /status. */
export const baseUrl = (u?: string) => (u || DEFAULT_API_URL).trim().replace(/\/+$/, '').replace(/\/(send|balance|status)$/i, '');

export async function sender(ignoreEnabled = false) {
  const s = await getSetting<WaStored>('whatsapp');
  const token = (s.enabled || ignoreEnabled) ? decryptSecret(s.tokenEnc) : null;
  return token ? { apiUrl: baseUrl(s.apiUrl), token, device: s.device || undefined } : null;
}

export async function connectionInfo() {
  const s = await sender(true);
  if (!s) return { configured: false };
  const auth = { token: s.token, device: s.device };
  const [bal, dev] = await Promise.all([call('GET', `${s.apiUrl}/balance`, auth), call('GET', `${s.apiUrl}/status`, auth)]);
  return {
    configured: true,
    balance: bal.ok ? { credits: bal.credits, validTill: bal.valid_till, sentToday: bal.sent_today, dailyLimit: bal.daily_limit } : null,
    balanceError: bal.ok ? null : bal.error,
    device: dev.ok ? { state: dev.state ?? 'unknown' } : null,
    deviceError: dev.ok ? null : dev.error,
  };
}

/** Sends now and keeps a record. Returns ok / error for the screen. */
export async function sendWhatsapp(input: { to: string; message: string; event: string; ref?: string | null; userId?: string | null; ignoreEnabled?: boolean }) {
  const s = await sender(input.ignoreEnabled);
  if (!s) throw badRequest('WhatsApp is not set up. Go to Settings → WhatsApp, or use "Open WhatsApp".');
  const to = waNumber(input.to);
  if (!to) throw badRequest('Mobile number is not valid for WhatsApp');
  const r = await call('POST', `${s.apiUrl}/send`, { token: s.token, device: s.device, to, message: input.message });
  const error = r.ok ? null : String(r.error ?? 'Could not send');
  await sql`insert into whatsapp_messages ${sql({ event_type: input.event, ref_id: input.ref ?? null, to_number: to, message: input.message, status: r.ok ? 'SENT' : 'FAILED', error, provider_message_id: r.ok && r.message_id !== undefined ? String(r.message_id) : null, created_by: input.userId ?? null })}`;
  return { ok: r.ok, error };
}

/** multipart/form-data POST (file upload), no extra packages. */
const callMultipart = (url: string, fields: Record<string, string | undefined>, file: { field: string; name: string; type: string; data: Buffer }): Promise<Reply> =>
  new Promise((resolve) => {
    const b = `----avfast${Date.now().toString(16)}`;
    const parts: Buffer[] = [];
    for (const [k, v] of Object.entries(fields)) if (v) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8'));
    parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`, 'utf8'), file.data, Buffer.from(`\r\n--${b}--\r\n`, 'utf8'));
    const body = Buffer.concat(parts);
    const target = new URL(url);
    const client = target.protocol === 'http:' ? http : https;
    const req = client.request(target, { method: 'POST', timeout: 60000, headers: { 'Content-Type': `multipart/form-data; boundary=${b}`, 'Content-Length': body.length } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { resolve({ ok: false, error: `WhatsApp service answered with something unexpected (HTTP ${res.statusCode})` }); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ ok: false, error: `Could not reach the WhatsApp service (${e.message})` }));
    req.write(body);
    req.end();
  });

/** Sends a picture (or PDF) with a caption: the file is uploaded with the message ("file" field of /send). */
export async function sendWhatsappFile(input: { to: string; message: string; file: Buffer; fileName: string; mime: string; event: string; ref?: string | null; userId?: string | null }) {
  const s = await sender();
  if (!s) throw badRequest('WhatsApp is not set up. Go to Settings → WhatsApp.');
  const to = waNumber(input.to);
  if (!to) throw badRequest('Mobile number is not valid for WhatsApp');
  const r = await callMultipart(`${s.apiUrl}/send`, { token: s.token, device: s.device, to, message: input.message }, { field: 'file', name: input.fileName, type: input.mime, data: input.file });
  const error = r.ok ? null : String(r.error ?? 'Could not send');
  await sql`insert into whatsapp_messages ${sql({ event_type: input.event, ref_id: input.ref ?? null, to_number: to, message: `[${input.fileName}] ${input.message}`, status: r.ok ? 'SENT' : 'FAILED', error, provider_message_id: r.ok && r.message_id !== undefined ? String(r.message_id) : null, created_by: input.userId ?? null })}`;
  return { ok: r.ok, error };
}
