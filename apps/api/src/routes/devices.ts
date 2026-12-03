import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { admsCmd, parseCmdResults } from '@afb/shared';
import { sql } from '../db';
import { adoptDevicePunches, ingestAttLog, ingestUsers } from '../services/adms';
import { parse } from '../lib/validate';
import { requireAdmin } from '../lib/auth';
import { notFound } from '../lib/errors';

/** Admin screens for the eSSL devices. */
export async function deviceRoutes(app: FastifyInstance) {
  app.get('/api/devices', async () => sql`
    select d.*, s.name as site_name,
      (select count(*)::int from punches p where p.device_id = d.id) as punches,
      (select max(punch_at) from punches p where p.device_id = d.id) as last_punch_at,
      (select count(*)::int from device_commands c where c.device_id = d.id and c.status in ('pending','sent')) as pending_commands
    from devices d left join sites s on s.id = d.site_id order by d.created_at`);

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
    select du.pin, du.name, du.seen_at, w.id as worker_id, w.name as worker_name, w.code as worker_code
    from device_users du left join workers w on w.device_pin = du.pin and w.status = 'active' where du.device_id = ${req.params.id} order by length(du.pin), du.pin`);

  /** Queue: pull old logs, read user list, or send all worker names of the site to the device. */
  app.post('/api/devices/:id/command', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    requireAdmin(req);
    const b = parse(z.object({ kind: z.enum(['pull_logs', 'pull_users', 'push_names']), from: z.string().optional(), to: z.string().optional() }), req.body);
    const [d] = await sql`select * from devices where id = ${req.params.id}`;
    if (!d) throw notFound();
    const cmds: string[] = [];
    if (b.kind === 'pull_logs') cmds.push(admsCmd.queryAttLog(b.from ?? '2020-01-01', b.to ?? '2099-12-31'));
    if (b.kind === 'pull_users') cmds.push(admsCmd.queryUsers());
    if (b.kind === 'push_names' && d.site_id) for (const w of await sql`select device_pin, name from workers where site_id = ${d.site_id} and status = 'active' and device_pin is not null`) cmds.push(admsCmd.setUser(w.device_pin, w.name));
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
  app.addContentTypeParser('*', { parseAs: 'string', bodyLimit: 20 * 1024 * 1024 }, (_req, body, done) => done(null, body));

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
        'ATTPHOTOStamp=None',
        'ErrorDelay=30',
        'Delay=10',
        'TransTimes=00:00;14:05',
        'TransInterval=1',
        'TransFlag=TransData AttLog\tOpLog\tEnrollUser',
        'Realtime=1',
        'Encrypt=None',
      ].join('\n'),
    );
  };

  const upload = async (req: FastifyRequest) => {
    const d = await device(req);
    if (!d) return 'ERROR';
    const q = req.query as Record<string, string>;
    const body = typeof req.body === 'string' ? req.body : '';
    const table = (q.table ?? '').toUpperCase();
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
        select id from device_commands where device_id = ${d.id} and status = 'pending' order by id limit 10) returning id, command`;
    if (!cmds.length) return 'OK';
    return cmds.sort((a, b) => a.id - b.id).map((c) => `C:${c.id}:${c.command}`).join('\n') + '\n';
  };

  const cmdResult = async (req: FastifyRequest) => {
    const d = await device(req);
    if (!d) return 'OK';
    for (const r of parseCmdResults(typeof req.body === 'string' ? req.body : '')) {
      await sql`update device_commands set status = ${r.ret >= 0 ? 'done' : 'failed'}, result = ${r.ret}, done_at = now() where id = ${r.id} and device_id = ${d.id}`;
    }
    return 'OK';
  };

  for (const ext of ['', '.aspx']) {
    app.get(`/iclock/cdata${ext}`, async (req, reply) => reply.type('text/plain').send(await handshake(req)));
    app.post(`/iclock/cdata${ext}`, async (req, reply) => reply.type('text/plain').send(await upload(req)));
    app.get(`/iclock/getrequest${ext}`, async (req, reply) => reply.type('text/plain').send(await getRequest(req)));
    app.post(`/iclock/devicecmd${ext}`, async (req, reply) => reply.type('text/plain').send(await cmdResult(req)));
  }
  app.get('/iclock/ping', async (req, reply) => reply.type('text/plain').send('OK'));
}
