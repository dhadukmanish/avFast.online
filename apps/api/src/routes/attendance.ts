import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { calcDays, distanceM, istTime, todayIST, workDate } from '@afb/shared';
import { attendanceSettings, inList, sql } from '../db';
import { parse } from '../lib/validate';
import { assertSite, siteScope } from '../lib/auth';
import { badRequest, HttpError, notFound } from '../lib/errors';
import { saveDataUrl } from '../lib/files';
import { computeRange } from '../services/compute';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
type Q = { from?: string; to?: string; date?: string; site_id?: string; agency_id?: string; worker_id?: string };

export default async function attendanceRoutes(app: FastifyInstance) {
  /** One day: every worker in scope with in / out / hours (absent ones too). */
  app.get('/api/attendance/daily', async (req: FastifyRequest<{ Querystring: Q }>) => {
    const day = req.query.date || todayIST();
    const rows = await computeRange({ from: day, to: day, sites: siteScope(req, req.query.site_id), agencyId: req.query.agency_id });
    return rows.map((r) => ({ ...r.worker, day: r.days[0] ?? null }));
  });

  /** Range register (weekly / monthly / yearly): hours per day + totals and amount. */
  app.get('/api/attendance/register', async (req: FastifyRequest<{ Querystring: Q }>) => {
    const from = parse(date, req.query.from);
    const to = parse(date, req.query.to);
    if (to < from) throw badRequest('To date is before From date');
    if (Date.parse(to) - Date.parse(from) > 370 * 86400000) throw badRequest('Choose a range of up to one year');
    const rows = await computeRange({ from, to, sites: siteScope(req, req.query.site_id), agencyId: req.query.agency_id, workerId: req.query.worker_id });
    const hideMoney = req.auth.role !== 'admin';
    return rows.map((r) => ({ ...r, worker: hideMoney ? { ...r.worker, rate: null } : r.worker, total: hideMoney ? { ...r.total, amount: null } : r.total }));
  });

  /** Every punch of one worker in a range, for checking and correcting. */
  app.get('/api/attendance/punches', async (req: FastifyRequest<{ Querystring: Q }>) => {
    const from = parse(date, req.query.from);
    const to = parse(date, req.query.to);
    const scope = siteScope(req, req.query.site_id);
    return sql`select p.id, p.worker_id, p.device_pin, p.punch_at, p.work_date, p.source, p.verify_mode, p.latitude, p.longitude, p.accuracy_m, p.distance_m, p.outside_fence,
        p.selfie_file, p.face_score, p.is_deleted, s.name as site_name, d.name as device_name, w.name as worker_name, w.code as worker_code, u.name as by_name
      from punches p left join sites s on s.id = p.site_id left join devices d on d.id = p.device_id left join workers w on w.id = p.worker_id left join users u on u.id = p.created_by
      where p.work_date between ${from} and ${to} ${inList('p.site_id', scope)}
      ${req.query.worker_id ? sql`and p.worker_id = ${req.query.worker_id}` : sql``}
      order by p.punch_at desc limit 3000`;
  });

  /**
   * Device IDs with no worker yet: IDs that punched, plus users enrolled on a machine (from "Read user list")
   * who have not punched. Site = where they punched, else the machine's site.
   */
  const unlinked = (req: any) => sql`
    with cand as (
      select p.device_pin as pin, count(*)::int as punches, max(p.punch_at) as last_at, max(p.site_id::text) as site_id
      from punches p where p.worker_id is null and not p.is_deleted ${inList('p.site_id', req.auth.sites)}
      group by p.device_pin
      union all
      select du.pin, 0, null, max(d.site_id::text)
      from device_users du join devices d on d.id = du.device_id
      where d.site_id is not null ${inList('d.site_id', req.auth.sites)}
        and not exists (select 1 from workers w where w.device_pin = du.pin and w.status = 'active')
      group by du.pin
    ), g as (
      select pin, sum(punches)::int as punches, max(last_at) as last_at, max(site_id) as site_id from cand group by pin
    )
    select g.pin as device_pin, g.punches, g.last_at, g.site_id, s.name as site_name,
      (select du.name from device_users du where du.pin = g.pin and du.name <> '' order by du.seen_at desc limit 1) as device_name_on_device
    from g left join sites s on s.id = g.site_id::uuid
    order by g.last_at desc nulls last, nullif(regexp_replace(g.pin, '[^0-9]', '', 'g'), '')::bigint
    limit 2000`;

  app.get('/api/attendance/unlinked', async (req) => unlinked(req));

  /**
   * Creates a worker for every unlinked device ID (punched or only enrolled on the machine): name = the name typed on
   * the machine (or "Worker <ID>"), site as above. Details (agency, rate, documents) are filled in later. Old punches get linked.
   */
  app.post('/api/attendance/unlinked/create-all', async (req) => {
    if (req.auth.role === 'viewer') throw badRequest('View-only access');
    const pins = (await unlinked(req)).filter((p) => p.site_id && /^[0-9]{1,9}$/.test(p.device_pin));
    let created = 0;
    await sql.begin(async (tx) => {
      for (const p of pins) {
        const [taken] = await tx`select 1 from workers where device_pin = ${p.device_pin} and status = 'active'`;
        if (taken) continue;
        const [w] = await tx`insert into workers ${tx({ name: (p.device_name_on_device || `Worker ${p.device_pin}`).trim(), device_pin: p.device_pin, site_id: p.site_id, pay_to: 'worker', notes: 'Added from attendance machine — fill agency, rate and documents', created_by: req.auth.id })} returning id`;
        await tx`update punches set worker_id = ${w.id} where worker_id is null and device_pin = ${p.device_pin} and site_id is not null`;
        created++;
      }
    });
    return { message: `${created} worker(s) added`, created };
  });

  /** Supervisor adds a missed punch by hand. */
  app.post('/api/attendance/manual', async (req) => {
    const b = parse(z.object({ worker_id: z.string().uuid(), site_id: z.string().uuid(), at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/) }), req.body);
    assertSite(req, b.site_id);
    const opt = await attendanceSettings();
    const at = new Date(`${b.at}:00+05:30`);
    const [p] = await sql`insert into punches (worker_id, site_id, punch_at, work_date, source, created_by)
      values (${b.worker_id}, ${b.site_id}, ${at}, ${workDate(at, opt.cutoffHour)}, 'manual', ${req.auth.id}) returning id`;
    return p;
  });

  app.delete('/api/attendance/punch/:id', async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const [p] = await sql`select site_id from punches where id = ${req.params.id}`;
    if (!p) throw notFound();
    assertSite(req, p.site_id);
    await sql`update punches set is_deleted = not is_deleted where id = ${req.params.id}`;
    return { message: 'Updated' };
  });

  /** Set the hours of a worker-day by hand (replaces computed hours). hours = null removes the correction. */
  app.put('/api/attendance/override', async (req) => {
    const b = parse(z.object({ worker_id: z.string().uuid(), work_date: date, hours: z.coerce.number().min(0).max(24).nullable(), note: z.string().max(300).optional().nullable() }), req.body);
    const [w] = await sql`select site_id from workers where id = ${b.worker_id}`;
    if (!w) throw notFound();
    assertSite(req, w.site_id);
    if (b.hours === null) await sql`delete from attendance_overrides where worker_id = ${b.worker_id} and work_date = ${b.work_date}`;
    else await sql`insert into attendance_overrides (worker_id, work_date, hours, note, created_by) values (${b.worker_id}, ${b.work_date}, ${b.hours}, ${b.note ?? null}, ${req.auth.id})
      on conflict (worker_id, work_date) do update set hours = excluded.hours, note = excluded.note, in_time = null, out_time = null, created_by = excluded.created_by, created_at = now()`;
    return { message: 'Saved' };
  });

  /**
   * Bulk correction of many worker-days at once. Only the correction layer (attendance_overrides) changes:
   * machine punches are never touched, and hours = null removes the correction so the machine hours show again.
   */
  app.put('/api/attendance/overrides/bulk', async (req) => {
    if (req.auth.role === 'viewer') throw badRequest('View-only access');
    const b = parse(z.object({
      items: z.array(z.object({ worker_id: z.string().uuid(), work_date: date })).min(1).max(5000),
      hours: z.coerce.number().min(0).max(24).nullable(), note: z.string().max(300).optional().nullable(),
      in_time: z.string().regex(/^\d{2}:\d{2}$/).optional().nullable(), out_time: z.string().regex(/^\d{2}:\d{2}$/).optional().nullable(),
    }), req.body);
    // IN + OUT given: hours = OUT − IN (OUT earlier than IN = next morning, night shift).
    let inT: string | null = null;
    let outT: string | null = null;
    if (b.in_time || b.out_time) {
      if (!b.in_time || !b.out_time) throw badRequest('Give both IN and OUT time');
      const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
      if (m(b.in_time) > 1439 || m(b.out_time) > 1439) throw badRequest('Time is not valid');
      let mins = m(b.out_time) - m(b.in_time);
      if (mins <= 0) mins += 1440;
      b.hours = Math.round((mins / 60) * 100) / 100;
      inT = b.in_time;
      outT = b.out_time;
    }
    const ids = [...new Set(b.items.map((i) => i.worker_id))];
    const ws = await sql`select id, site_id from workers where id in ${sql(ids)}`;
    if (ws.length !== ids.length) throw notFound('Worker not found');
    for (const w of ws) assertSite(req, w.site_id);
    let n = 0;
    await sql.begin(async (tx) => {
      for (const it of b.items) {
        if (b.hours === null) n += (await tx`delete from attendance_overrides where worker_id = ${it.worker_id} and work_date = ${it.work_date} returning 1`).length;
        else {
          await tx`insert into attendance_overrides (worker_id, work_date, hours, note, in_time, out_time, created_by) values (${it.worker_id}, ${it.work_date}, ${b.hours}, ${b.note || null}, ${inT}, ${outT}, ${req.auth.id})
            on conflict (worker_id, work_date) do update set hours = excluded.hours, note = excluded.note, in_time = excluded.in_time, out_time = excluded.out_time, created_by = excluded.created_by, created_at = now()`;
          n++;
        }
      }
    });
    await sql`insert into activity_log (user_id, action, detail) values (${req.auth.id}, 'attendance.bulk', ${`${b.hours === null ? 'removed corrections' : `set ${inT ? `${inT}-${outT} ` : ''}${b.hours} h`} on ${n} day(s), ${ids.length} worker(s)${b.note ? ` · ${b.note}` : ''}`.slice(0, 480)})`;
    return { message: b.hours === null ? `${n} correction(s) removed — machine hours shown again` : `${n} day(s) set to ${inT ? `${inT} → ${outT} = ` : ''}${b.hours} h` };
  });

  // ---------- mobile face attendance ----------
  /** Faces of the site's workers, for matching on the phone. */
  app.get('/api/mobile/faces', async (req: FastifyRequest<{ Querystring: { site_id: string } }>) => {
    const siteId = parse(z.string().uuid(), req.query.site_id);
    assertSite(req, siteId);
    const [site] = await sql`select id, name, latitude, longitude, geofence_m from sites where id = ${siteId}`;
    const workers = await sql`select w.id, w.code, w.name, w.photo_file, w.face_descriptor, a.name as agency_name from workers w left join agencies a on a.id = w.agency_id
      where w.site_id = ${siteId} and w.status = 'active' order by w.name`;
    return { site, workers, threshold: (await attendanceSettings()).faceThreshold };
  });

  app.post('/api/mobile/punch', async (req) => {
    const b = parse(z.object({
      worker_id: z.string().uuid(), site_id: z.string().uuid(), selfie: z.string().min(20, 'Photo is required'),
      latitude: z.number().nullable().optional(), longitude: z.number().nullable().optional(), accuracy_m: z.number().nullable().optional(), face_score: z.number().nullable().optional(),
    }), req.body);
    assertSite(req, b.site_id);
    const [w] = await sql`select id, name from workers where id = ${b.worker_id} and status = 'active'`;
    if (!w) throw notFound('Worker not found');
    const [site] = await sql`select latitude, longitude, geofence_m from sites where id = ${b.site_id}`;
    const opt = await attendanceSettings();
    const now = new Date();
    // A worker still standing in front of the phone must not get an OUT right after the IN.
    const gapMin = Math.max(opt.dedupeMinutes, 5);
    const [recent] = await sql`select punch_at from punches where worker_id = ${w.id} and not is_deleted and punch_at > ${new Date(now.getTime() - gapMin * 60000)} order by punch_at desc limit 1`;
    if (recent) throw new HttpError(409, `${w.name}: already punched at ${istTime(recent.punch_at)}`);
    let distance: number | null = null;
    if (site?.latitude != null && site?.longitude != null && b.latitude != null && b.longitude != null) distance = distanceM(site.latitude, site.longitude, b.latitude, b.longitude);
    const outside = distance !== null && distance > Number(site.geofence_m) + Math.min(Number(b.accuracy_m ?? 0), 200);
    const selfie = saveDataUrl(b.selfie, 3 * 1024 * 1024);
    const wd = workDate(now, opt.cutoffHour);
    await sql`insert into punches (worker_id, site_id, punch_at, work_date, source, latitude, longitude, accuracy_m, distance_m, outside_fence, selfie_file, face_score, created_by)
      values (${w.id}, ${b.site_id}, ${now}, ${wd}, 'mobile', ${b.latitude ?? null}, ${b.longitude ?? null}, ${b.accuracy_m == null ? null : Math.round(b.accuracy_m)}, ${distance}, ${outside}, ${selfie}, ${b.face_score ?? null}, ${req.auth.id})`;
    const today = await sql`select punch_at from punches where worker_id = ${w.id} and work_date = ${wd} and not is_deleted`;
    const day = calcDays(today.map((p) => ({ at: p.punch_at })), opt)[0];
    return { name: w.name, time: istTime(now), kind: (day?.punches ?? 1) % 2 === 1 ? 'IN' : 'OUT', hours: day?.hours ?? 0, outside, distance };
  });
}
