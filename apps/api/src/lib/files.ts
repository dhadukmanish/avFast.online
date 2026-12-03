import { mkdirSync, writeFileSync, existsSync, createReadStream, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { env } from './env';
import { badRequest } from './errors';

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
export const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
const KEY_RE = /^\d{4}\/\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;

/** Saves a "data:<mime>;base64,..." string under UPLOAD_DIR/yyyy/mm/ and returns its key. */
export function saveDataUrl(dataUrl: string, maxBytes = 6 * 1024 * 1024): string {
  const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(dataUrl ?? '');
  if (!m || !TYPES[m[1]]) throw badRequest('Only JPG, PNG, WEBP images or PDF can be uploaded');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > maxBytes) throw badRequest('File is empty or too large (max 6 MB)');
  const now = new Date();
  const dir = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  mkdirSync(path.join(env.UPLOAD_DIR, dir), { recursive: true });
  const key = `${dir}/${randomUUID()}.${TYPES[m[1]]}`;
  writeFileSync(path.join(env.UPLOAD_DIR, key), buf);
  return key;
}

export function openFile(key: string) {
  if (!KEY_RE.test(key)) return null;
  const full = path.join(env.UPLOAD_DIR, key);
  if (!existsSync(full)) return null;
  return { stream: createReadStream(full), size: statSync(full).size, mime: MIME[key.split('.').pop()!] };
}

/** Value from a form: keep an existing key, save a new data URL, or clear. */
export function fileField(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v === 'string' && v.startsWith('data:')) return saveDataUrl(v);
  if (typeof v === 'string' && KEY_RE.test(v)) return v;
  throw badRequest('Invalid file');
}
