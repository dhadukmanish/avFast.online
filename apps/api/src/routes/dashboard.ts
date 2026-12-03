import type { FastifyInstance, FastifyRequest } from 'fastify';
import { addDays, todayIST } from '@afb/shared';
import { inList, sql } from '../db';
import { openFile } from '../lib/files';
import { loadUser } from '../lib/auth';
import { notFound, unauthorized } from '../lib/errors';
import { computeRange } from '../services/compute';

export default async function dashboardRoutes(app: FastifyInstance) {
  app.get('/api/dashboard', async (req) => {
    const today = todayIST();
    const sites = req.auth.sites;
    const rows = await computeRange({ from: today, to: today, sites });
    const present = rows.filter((r) => r.days.length);
    const bySite = new Map<string, { site: string; present: number; workers: number }>();
    for (const r of rows) {
      const k = r.worker.site_name ?? '—';
      const v = bySite.get(k) ?? { site: k, present: 0, workers: 0 };
      v.workers += r.worker.status === 'active' ? 1 : 0;
      v.present += r.days.length ? 1 : 0;
      bySite.set(k, v);
    }
    const week = await computeRange({ from: addDays(today, -6), to: today, sites });
    const trend = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(today, i - 6);
      return { date: d, present: week.filter((r) => r.days.some((x) => x.date === d)).length, hours: Math.round(week.reduce((s, r) => s + (r.days.find((x) => x.date === d)?.hours ?? 0), 0)) };
    });
    const [counts] = await sql`select
        count(*) filter (where status = 'active')::int as active,
        count(*) filter (where status = 'active' and police_status = 'pending')::int as police_pending,
        count(*) filter (where status = 'active' and face_descriptor is null)::int as no_face
      from workers where true ${inList('site_id', sites)}`;
    const devices = await sql`select d.id, d.name, d.serial_no, d.last_seen_at, s.name as site_name from devices d left join sites s on s.id = d.site_id where d.is_active ${inList('d.site_id', sites)} order by d.name`;
    const [unlinked] = await sql`select count(distinct device_pin)::int as n from punches where worker_id is null and not is_deleted ${inList('site_id', sites)}`;
    return {
      today, present: present.length, hours: Math.round(present.reduce((s, r) => s + r.total.hours, 0) * 10) / 10,
      missingOut: present.filter((r) => r.days[0]?.missingOut).length,
      bySite: [...bySite.values()].sort((a, b) => b.workers - a.workers), trend, ...counts, devices, unlinked: unlinked.n,
    };
  });

  /** Uploaded files. <img> cannot send a header, so the token comes in ?t=. */
  app.get('/api/files/*', async (req: FastifyRequest<{ Params: { '*': string }; Querystring: { t?: string } }>, reply) => {
    let p: { sub: string; tv: number };
    try {
      p = app.jwt.verify(req.query.t ?? '');
    } catch {
      throw unauthorized();
    }
    await loadUser(p.sub, p.tv);
    const f = openFile(req.params['*']);
    if (!f) throw notFound('File not found');
    return reply.header('Cache-Control', 'private, max-age=86400').type(f.mime).send(f.stream);
  });
}
