import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { admsCmd, parseBio, parseCmdResults } from '@afb/shared';
import { sql } from '../db';
import { adoptDevicePunches, ingestAttLog, ingestUsers, queueSetUser, savePunchPhoto } from '../services/adms';
import { parse } from '../lib/validate';
import { requireAdmin } from '../lib/auth';
import { logActivity } from '../lib/util';
import { badRequest, notFound } from '../lib/errors';

/** Admin screens for the eSSL devices. */
export async function deviceRoutes(app: FastifyInstance) {
  app.get('/api/devices', async () => sql`
    select d.*, s.name as site_name,
      (select count(*)::int from punches p where p.device_id = d.id) as punches,
      (select max(punch_at) from punches p where p.device_id = d.id) as last_punch_at,
      (select count(*)::int from device_commands c where c.device_id = d.id and c.status in ('pending','sent')) as pending_commands,
      (select count(distinct b.pin)::int from device_biodata b where b.device_id = d.id and b.kind in ('FACE','BIODATA')) as faces,
      (select count(distinct b.pin)::int from device_biodata b where b.device_id = d.id and b.kind in ('USERPIC','BIOPHOTO')) as photos,
      (select count(*)::int from punch_photos x where x.device_id = d.id) as punch_photos,
      (select max(taken_at) from punch_photos x where x.device_id = d.id) as last_photo_at
    from devices d left join sites s on s.id = d.site_id order by d.created_at`);

  /** Punch photos of one day (IST), newest first, with the worker the ID belongs to. */
  app.get('/api/punch-photos', async (req) => {
    const q = parse(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), pin: z.string().max(20).optional(), device_id: z.string().uuid().optional() }), req.query);
    return sql`select x.id, x.pin, x.taken_at, x.file_key, x.bytes, d.serial_no, d.name as device_name, w.name as worker_name, a.name as agency_name
      from punch_photos x join devices d on d.id = x.device_id
      left join workers w on w.device_pin = x.pin and w.status = 'active'
      left join agencies a on a.id = w.agency_id
      where (coalesce(x.taken_at, x.received_at) at time zone 'Asia/Kolkata')::date = ${q.date}
        ${q.pin ? sql`and x.pin = ${q.pin}` : sql``} ${q.device_id ? sql`and x.device_id = ${q.device_id}` : sql``}
      order by coalesce(x.taken_at, x.received_at) desc limit 500`;
  });

  const body = z.object({ serial_no: z.string().min(3).max(50).optional(), name: z.string().max(100).optional(), site_id: z.string().uuid().nullable().optional(), is_active: z.boolean().optional() });
  app.post('/api/devices', async (req) => {
    requireAdmin(req);
    const b = parse(body.required({ serial_no: true }), req.body);
    const [r] = await sql`insert into devices ${sql({ ...b, serial_no: b.serial_no.trim().toUpperCase() })} on conflict (serial_no) do update set name = excluded.name, site_id = excluded.site_id returning *`;
    return r;
  });
  app.put('/api/devices/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const b = parse(body, req.body);
    const [r] = await sql`update devices set ${sql(b)} where id = ${req.params.id} returning *`;
    if (!r) throw notFound();
    // Punches that came in before the device had a site get it now (and get linked to workers).
    if (r.site_id) await adoptDevicePunches(r.id, r.site_id);
    return r;
  });

  app.get('/api/devices/:id/commands', async (req: FastifyRequest<{ Params: { id: string } }>) => sql`select * from device_commands where device_id = ${req.params.id} order by id desc limit 50`);
  app.get('/api/devices/:id/users', async (req: FastifyRequest<{ Params: { id: string } }>) => sql`
    select du.pin, du.name, du.pri, du.seen_at, w.id as worker_id, w.name as worker_name, w.code as worker_code
    from device_users du left join workers w on w.device_pin = du.pin and w.status = 'active' where du.device_id = ${req.params.id} order by length(du.pin), du.pin`);

  /**
   * Copy faces enrolled on another machine (same site, same model) to this machine, for people who are on this machine
   * but have no face here yet. pins = only these IDs (test with one first). Admin IDs on this machine are skipped.
   */
  app.post('/api/devices/:id/copy-faces', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const b = parse(z.object({ pins: z.array(z.string().min(1).max(20)).max(2000).optional(), replace: z.boolean().optional() }), req.body);
    const [to] = await sql`select * from devices where id = ${req.params.id}`;
    if (!to) throw notFound();
    const r = await copyFacesTo(to, b.pins ?? null, !!b.replace);
    await logActivity(req.auth.id, 'device.copy_faces', `${to.serial_no}: ${r.people} people, ${r.templates} templates${b.pins ? ` (${b.pins.join(',')})` : ''}`);
    return { ...r, message: r.people ? `${r.people} face(s) (${r.templates} templates) queued for ${to.serial_no}. It takes about ${Math.max(1, Math.ceil(r.templates / 180))} minute(s).` : `Nothing to copy: ${r.skipped.length ? r.skipped.slice(0, 5).join('; ') : 'everyone already has a face there, or no other machine sent faces yet'}` };
  });

  /** Make a machine user admin (Super Admin) or a normal user. Keeps the name the machine has. */
  app.post('/api/devices/:id/users/:pin/role', async (req: FastifyRequest<{ Params: { id: string; pin: string } }>) => {
    requireAdmin(req);
    const b = parse(z.object({ admin: z.boolean() }), req.body);
    const [u] = await sql`select du.pin, du.name, d.serial_no from device_users du join devices d on d.id = du.device_id where du.device_id = ${req.params.id} and du.pin = ${req.params.pin}`;
    if (!u) throw notFound('This ID is not in the machine user list. Tap "Read user list" first.');
    const pri = b.admin ? 14 : 0;
    await sql`insert into device_commands (device_id, command) values (${req.params.id}, ${admsCmd.setUser(u.pin, u.name ?? '', pri)})`;
    await sql`update device_users set pri = ${pri} where device_id = ${req.params.id} and pin = ${u.pin}`;
    await logActivity(req.auth.id, 'device.user_role', `${u.serial_no} ID ${u.pin} -> ${b.admin ? 'admin' : 'normal'}`);
    return { message: `ID ${u.pin} will become ${b.admin ? 'Super Admin' : 'a normal user'} on ${u.serial_no} within a minute` };
  });

  /** Queue: pull old logs, read user list, or send all worker names of the site to the device. */
  app.post('/api/devices/:id/command', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const b = parse(z.object({ kind: z.enum(['pull_logs', 'pull_users', 'reload', 'pull_faces', 'pull_photos']), from: z.string().optional(), to: z.string().optional() }), req.body);
    const [d] = await sql`select * from devices where id = ${req.params.id}`;
    if (!d) throw notFound();
    const cmds: string[] = [];
    if (b.kind === 'pull_logs') cmds.push(admsCmd.queryAttLog(b.from ?? '2020-01-01', b.to ?? '2099-12-31'));
    if (b.kind === 'pull_users') cmds.push(admsCmd.queryUsers());
    // Machine reads the server options again (needed once so it starts sending faces / photos).
    if (b.kind === 'reload') cmds.push('CHECK');
    // Ask the machine for the faces already on it (read only; an older firmware may answer "unknown command").
    if (b.kind === 'pull_faces') cmds.push(admsCmd.queryFaces());
    if (b.kind === 'pull_photos') cmds.push(`DATA QUERY ATTPHOTO StartTime=${b.from ?? '2020-01-01'} 00:00:00\tEndTime=${b.to ?? '2099-12-31'} 23:59:59`);
    for (const c of cmds) await sql`insert into device_commands (device_id, command) values (${d.id}, ${c})`;
    return { message: `${cmds.length} command(s) queued. The device picks them up within a minute.` };
  });
}

/**
 * eSSL / ZKTeco ADMS push protocol (device menu: Cloud Server Settings → Server Mode ADMS, domain avfast.online, port 80, HTTPS off).
 * Public (devices cannot sign in): an unknown serial number is registered automatically and shows up under Devices,
 * where the admin gives it a site. Must be served over plain HTTP.
 */
export async function iclockRoutes(app: FastifyInstance) {
  // Devices send text bodies with odd content types.
  app.removeAllContentTypeParsers();
  // Kept as bytes: punch photos are binary JPEG; everything else is read as text.
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: 20 * 1024 * 1024 }, (_req, body, done) => done(null, body));
  const text = (req: FastifyRequest) => (Buffer.isBuffer(req.body) ? req.body.toString('utf8') : typeof req.body === 'string' ? req.body : '');

  const device = async (req: FastifyRequest) => {
    const sn = String((req.query as Record<string, string>).SN ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{3,40}$/.test(sn)) return null;
    const [d] = await sql`insert into devices (serial_no, name, last_seen_at, last_ip) values (${sn}, ${sn}, now(), ${req.ip})
      on conflict (serial_no) do update set last_seen_at = now(), last_ip = excluded.last_ip returning *`;
    return d;
  };

  const handshake = async (req: FastifyRequest) => {
    const d = await device(req);
    if (!d) return 'ERROR';
    const q = req.query as Record<string, string>;
    if (q.options !== 'all') return 'OK';
    return (
      [
        `GET OPTION FROM: ${d.serial_no}`,
        `ATTLOGStamp=${d.att_stamp ?? 'None'}`,
        `OPERLOGStamp=${d.op_stamp ?? '9999'}`,
        `ATTPHOTOStamp=${d.photo_stamp ?? 'None'}`,
        'ErrorDelay=30',
        'Delay=10',
        'TransTimes=00:00;14:05',
        'TransInterval=1',
        // Also faces / fingers / user photos, so a face enrolled on one machine can be copied to the other.
        'TransFlag=TransData AttLog\tOpLog\tEnrollUser\tChgUser\tEnrollFP\tChgFP\tFACE\tUserPic\tBioPhoto\tAttPhoto',
        'Realtime=1',
        'Encrypt=None',
      ].join('\n'),
    );
  };

  const upload = async (req: FastifyRequest, photo = false) => {
    const d = await device(req);
    if (!d) return 'ERROR';
    const q = req.query as Record<string, string>;
    const table = (q.table ?? '').toUpperCase();
    if (table === 'ATTPHOTO' || photo) {
      const ok = await savePunchPhoto(d, Buffer.isBuffer(req.body) ? req.body : Buffer.from(text(req), 'latin1'), q.Stamp);
      req.log.info({ sn: d.serial_no, ok, bytes: Buffer.isBuffer(req.body) ? req.body.length : 0 }, 'ADMS attphoto');
      return 'OK';
    }
    const body = text(req);
    if (table !== 'ATTLOG') await keepBio(d.id, table, req.url, body);
    if (table === 'ATTLOG') {
      const [got, inserted] = await ingestAttLog(d, body, q.Stamp);
      req.log.info({ sn: d.serial_no, got, inserted }, 'ADMS attlog');
      return `OK: ${got}`;
    }
    if (table === 'OPERLOG' || table === 'USERINFO') {
      await ingestUsers(d, body);
      if (q.Stamp && table === 'OPERLOG') await sql`update devices set op_stamp = ${q.Stamp} where id = ${d.id}`;
      return 'OK';
    }
    if (table === 'OPTIONS' || q.type === 'options') {
      await sql`update devices set info = ${body.slice(0, 2000)} where id = ${d.id}`;
      return 'OK';
    }
    return 'OK';
  };

  /** Device asks for work every few seconds: hand out queued commands as "C:<id>:<command>". */
  const getRequest = async (req: FastifyRequest) => {
    const d = await device(req);
    if (!d) return 'OK';
    const q = req.query as Record<string, string>;
    if (q.INFO) await sql`update devices set info = ${q.INFO.slice(0, 500)} where id = ${d.id}`;
    const cmds = await sql`update device_commands set status = 'sent', sent_at = now() where id in (
        select id from device_commands where device_id = ${d.id} and status = 'pending' order by id limit 30) returning id, command`;
    if (!cmds.length) return 'OK';
    return cmds.sort((a, b) => a.id - b.id).map((c) => `C:${c.id}:${c.command}`).join('\n') + '\n';
  };

  const cmdResult = async (req: FastifyRequest) => {
    const d = await device(req);
    if (!d) return 'OK';
    for (const r of parseCmdResults(text(req))) {
      const [c] = await sql`update device_commands set status = ${r.ret >= 0 ? 'done' : 'failed'}, result = ${r.ret}, done_at = now() where id = ${r.id} and device_id = ${d.id} returning command`;
      if (c && r.ret >= 0) { await rememberUserChange(d.id, c.command); await rememberFace(d.id, c.command); }
    }
    return 'OK';
  };

  for (const ext of ['', '.aspx']) {
    app.get(`/iclock/cdata${ext}`, async (req, reply) => reply.type('text/plain').send(await handshake(req)));
    app.post(`/iclock/cdata${ext}`, async (req, reply) => reply.type('text/plain').send(await upload(req)));
    app.get(`/iclock/getrequest${ext}`, async (req, reply) => reply.type('text/plain').send(await getRequest(req)));
    app.post(`/iclock/fdata${ext}`, async (req, reply) => reply.type('text/plain').send(await upload(req, true)));
    app.post(`/iclock/devicecmd${ext}`, async (req, reply) => reply.type('text/plain').send(await cmdResult(req)));
  }
  app.get('/iclock/ping', async (req, reply) => reply.type('text/plain').send('OK'));
}

/** The machine accepted "add/update user" or "delete user": keep our copy of its user list in step (so "On 2" is right at once). */
async function rememberUserChange(deviceId: string, command: string) {
  const up = /^DATA UPDATE USERINFO PIN=([^\t]+)\tName=([^\t]*)\tPri=(\d+)/.exec(command);
  if (up) {
    await sql`insert into device_users (device_id, pin, name, pri) values (${deviceId}, ${up[1]}, ${up[2]}, ${Number(up[3])})
      on conflict (device_id, pin) do update set name = excluded.name, pri = excluded.pri, seen_at = now()`;
    return;
  }
  const del = /^DATA DELETE USERINFO PIN=(\S+)/.exec(command);
  if (del) await sql`delete from device_users where device_id = ${deviceId} and pin = ${del[1]}`;
}

/** Save face / finger templates and user photos from any upload; log the first part of non-punch uploads (format check). */
async function keepBio(deviceId: string, table: string, url: string, body: string) {
  const bio = parseBio(body);
  for (const b of bio) {
    await sql`insert into device_biodata (device_id, pin, kind, idx, fields, data) values (${deviceId}, ${b.pin}, ${b.kind}, ${b.idx}, ${sql.json(b.fields)}, ${b.data})
      on conflict (device_id, pin, kind, idx) do update set fields = excluded.fields, data = excluded.data, received_at = now()`;
  }
  const plainUsers = !bio.length && body.split(/\r?\n/).every((l) => !l.trim() || /^(USER|OPLOG) /.test(l.trim()));
  if (!plainUsers) {
    await sql`insert into device_uploads (device_id, table_name, query, bytes, sample) values (${deviceId}, ${table}, ${url.slice(0, 300)}, ${body.length}, ${body.replace(/(TMP|Tmp|Content)=([A-Za-z0-9+/=]{40})[A-Za-z0-9+/=]+/g, '$1=$2…').slice(0, 3000)})`;
    await sql`delete from device_uploads where id < (select coalesce(max(id), 0) - 300 from device_uploads)`;
  }
}

/** The machine accepted "DATA UPDATE FACE": keep our copy of its faces in step. */
async function rememberFace(deviceId: string, command: string) {
  const m = /^DATA UPDATE FACE PIN=([^\t]+)\tFID=([^\t]+)\tSIZE=([^\t]*)\tVALID=([^\t]*)\tTMP=(.*)$/.exec(command);
  if (!m) return;
  await sql`insert into device_biodata (device_id, pin, kind, idx, fields, data) values (${deviceId}, ${m[1]}, 'FACE', ${m[2]}, ${sql.json({ PIN: m[1], FID: m[2], SIZE: m[3], VALID: m[4] })}, ${m[5]})
    on conflict (device_id, pin, kind, idx) do update set fields = excluded.fields, data = excluded.data, received_at = now()`;
}

/** Queue the FACE templates other machines of the site sent, for people on `to` that have none there. */
export async function copyFacesTo(to: { id: string; site_id: string | null; serial_no: string }, pins: string[] | null, replace = false) {
  const src = await sql`select distinct on (b.pin, b.idx) b.pin, b.idx, b.fields, b.data from device_biodata b join devices d on d.id = b.device_id
    where b.kind = 'FACE' and b.device_id <> ${to.id} and d.is_active and d.site_id is not distinct from ${to.site_id} and b.data is not null
      ${pins ? sql`and b.pin in ${sql(pins)}` : sql``}
    order by b.pin, b.idx, b.received_at desc`;
  const onTo = await sql`select pin, pri from device_users where device_id = ${to.id}`;
  const has = new Set((await sql`select distinct pin from device_biodata where device_id = ${to.id} and kind = 'FACE'`).map((x) => x.pin as string));
  const pending = new Set((await sql`select substring(command from 'PIN=([^\t]+)') as pin from device_commands where device_id = ${to.id} and status in ('pending','sent') and command like 'DATA UPDATE FACE%'`).map((x) => x.pin as string));
  const skipped: string[] = [];
  const byPin = new Map<string, typeof src>();
  for (const t of src) { const l = byPin.get(t.pin) ?? []; l.push(t); byPin.set(t.pin, l); }
  let people = 0, templates = 0;
  for (const [pin, list] of byPin) {
    const u = onTo.find((x) => x.pin === pin);
    if (!u) { skipped.push(`ID ${pin} is not on ${to.serial_no}`); continue; }
    if (Number(u.pri) > 0) { skipped.push(`ID ${pin} is an admin there`); continue; }
    if (pending.has(pin)) { skipped.push(`ID ${pin} already queued`); continue; }
    if (has.has(pin) && !replace) continue;
    for (const t of list) {
      const f = t.fields as Record<string, string>;
      await sql`insert into device_commands (device_id, command) values (${to.id}, ${admsCmd.setFace(pin, t.idx, f.SIZE ?? String((t.data as string).length), f.VALID ?? '1', t.data as string)})`;
      templates++;
    }
    people++;
  }
  return { people, templates, skipped };
}
