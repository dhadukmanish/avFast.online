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
};
