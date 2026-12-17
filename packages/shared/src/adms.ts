/**
 * eSSL / ZKTeco "ADMS" (push SDK) text parsing. The device POSTs tab-separated lines to /iclock/cdata.
 * ATTLOG line: PIN \t yyyy-mm-dd HH:MM:SS \t status \t verify \t workcode ...
 * OPERLOG user line: "USER PIN=12\tName=Ramesh\tPri=0\t..."
 * Device time has no zone: the device clock is set to India time, so it is read as IST.
 */
export interface AttLog {
  pin: string;
  at: string; // ISO UTC
  status: number;
  verify: number;
}

export function istLocalToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim());
  if (!m) return null;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) - 5.5 * 3600 * 1000;
  return new Date(utc).toISOString();
}

export function parseAttLog(body: string): AttLog[] {
  const out: AttLog[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const f = line.split('\t');
    if (f.length < 2) continue;
    const pin = f[0].trim();
    const at = istLocalToIso(f[1]);
    if (!pin || !at) continue;
    out.push({ pin, at, status: Number(f[2]) || 0, verify: Number(f[3]) || 0 });
  }
  return out;
}

/** "USER PIN=12\tName=Ramesh..." lines → users. Other OPERLOG lines are ignored. */
export function parseUsers(body: string): { pin: string; name: string; pri: number | null }[] {
  const out: { pin: string; name: string; pri: number | null }[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('USER ')) continue;
    const kv: Record<string, string> = {};
    for (const part of line.slice(5).split('\t')) {
      const i = part.indexOf('=');
      if (i > 0) kv[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    if (kv.PIN) out.push({ pin: kv.PIN, name: kv.Name ?? '', pri: kv.Pri !== undefined && kv.Pri !== '' ? Number(kv.Pri) : null });
  }
  return out;
}

/** Result lines the device posts to /iclock/devicecmd: "ID=5&Return=0&CMD=DATA". */
export function parseCmdResults(body: string): { id: number; ret: number }[] {
  const out: { id: number; ret: number }[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const p = new URLSearchParams(raw.trim());
    const id = Number(p.get('ID'));
    if (id) out.push({ id, ret: Number(p.get('Return') ?? 0) });
  }
  return out;
}

/** Commands we queue for a device. */
export const admsCmd = {
  queryAttLog: (from: string, to: string) => `DATA QUERY ATTLOG StartTime=${from} 00:00:00\tEndTime=${to} 23:59:59`,
  queryUsers: () => 'DATA QUERY USERINFO',
  /** pri must be the user's current privilege on that machine (0 = normal). Sending 0 for an admin removes the admin. */
  setUser: (pin: string, name: string, pri = 0) => `DATA UPDATE USERINFO PIN=${pin}\tName=${name.replace(/[\t\r\n]/g, ' ').slice(0, 24)}\tPri=${pri}`,
  deleteUser: (pin: string) => `DATA DELETE USERINFO PIN=${pin}`,
  /** One face template, exactly as another machine of the same model sent it. */
  setFace: (pin: string, fid: string, size: string, valid: string, tmp: string) => `DATA UPDATE FACE PIN=${pin}\tFID=${fid}\tSIZE=${size}\tVALID=${valid}\tTMP=${tmp}`,
  queryFaces: () => 'DATA QUERY FACE',
};

export const BIO_KINDS = ['FACE', 'BIODATA', 'USERPIC', 'BIOPHOTO', 'FP', 'FINGERTMP'] as const;
export interface BioLine { kind: string; pin: string; idx: string; fields: Record<string, string>; data: string | null }

/**
 * Template / photo lines a machine posts: "FACE PIN=5\tFID=0\tSIZE=..\tVALID=1\tTMP=...",
 * "BIODATA Pin=5\tNo=0\tIndex=0\tValid=1\tType=9\t...\tTmp=...", "USERPIC PIN=5\tFileName=5.jpg\tSize=..\tContent=...",
 * "BIOPHOTO PIN=5\tFileName=..\tType=9\tSize=..\tContent=...". Field names differ in case between firmwares.
 */
export function parseBio(body: string): BioLine[] {
  const out: BioLine[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    const sp = line.indexOf(' ');
    if (sp < 2) continue;
    const kind = line.slice(0, sp).toUpperCase();
    if (!(BIO_KINDS as readonly string[]).includes(kind)) continue;
    const kv: Record<string, string> = {};
    for (const part of line.slice(sp + 1).split('\t')) {
      const i = part.indexOf('=');
      if (i > 0) kv[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    const get = (...names: string[]) => { for (const n of names) for (const k of Object.keys(kv)) if (k.toLowerCase() === n.toLowerCase()) return kv[k]; return undefined; };
    const pin = get('PIN', 'Pin');
    if (!pin) continue;
    const dataKey = Object.keys(kv).find((k) => ['tmp', 'content'].includes(k.toLowerCase()));
    const data = dataKey ? kv[dataKey] : null;
    if (dataKey) delete kv[dataKey];
    const idx = [get('Type'), get('FID', 'No', 'FingerID'), get('Index')].filter((x) => x !== undefined).join('.') || '0';
    out.push({ kind, pin, idx, fields: kv, data });
  }
  return out;
}
