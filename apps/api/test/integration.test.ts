/**
 * Runs the attendance + payout SQL against a real, empty PostgreSQL.
 * DATABASE_URL must point at a throw-away database that already has migrations/*.sql applied.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql, inList } from '../src/db';
import { adoptDevicePunches, ingestAttLog, ingestUsers } from '../src/services/adms';
import { computeRange, payoutSummary } from '../src/services/compute';

after(() => sql.end());

let site = '', site2 = '', agency = '', lump = '', w1 = '', w2 = '', w3 = '', dev = '';

test('seed masters', async () => {
  [{ id: site }] = await sql`insert into sites ${sql({ name: 'Vesu Tower', geofence_m: 300 })} returning id`;
  [{ id: site2 }] = await sql`insert into sites ${sql({ name: 'Adajan' })} returning id`;
  [{ id: agency }] = await sql`insert into agencies ${sql({ name: 'Shree Labour' })} returning id`;
  [{ id: lump }] = await sql`insert into agencies ${sql({ name: 'Slab Contract', contract_type: 'lumpsum' })} returning id`;
  [{ id: w1 }] = await sql`insert into workers ${sql({ name: 'Ramesh', device_pin: '1', agency_id: agency, site_id: site, rate_type: 'hour', rate: 60, pay_to: 'agency' })} returning id`;
  [{ id: w2 }] = await sql`insert into workers ${sql({ name: 'Suresh', device_pin: '2', agency_id: agency, site_id: site, rate_type: 'day', rate: 700, pay_to: 'worker' })} returning id`;
  [{ id: w3 }] = await sql`insert into workers ${sql({ name: 'Mahesh', site_id: site2, rate_type: 'hour', rate: 50, pay_to: 'worker' })} returning id`;
  [{ id: dev }] = await sql`insert into devices ${sql({ serial_no: 'EUF7253200596', site_id: site })} returning id`;
  const [w] = await sql`select code from workers where id = ${w1}`;
  assert.match(w.code, /^W\d{4}$/);
});

test('ADMS ingest: link by device ID, ignore repeats, keep unknown IDs', async () => {
  const d = { id: dev, serial_no: 'EUF7253200596', site_id: site };
  const body = ['1\t2026-12-01 08:00:00\t0\t15', '1\t2026-12-01 17:30:00\t1\t15', '2\t2026-12-01 09:00:00\t0\t15', '2\t2026-12-01 18:00:00\t1\t15', '2\t2026-12-02 09:00:00\t0\t15', '99\t2026-12-01 10:00:00\t0\t15'].join('\n');
  assert.deepEqual(await ingestAttLog(d, body, '12345'), [6, 6]);
  assert.deepEqual(await ingestAttLog(d, body), [6, 0]); // device re-sends: nothing doubles
  const [{ n }] = await sql`select count(*)::int as n from punches where worker_id is null`;
  assert.equal(n, 1);
  const [dv] = await sql`select att_stamp from devices where id = ${dev}`;
  assert.equal(dv.att_stamp, '12345');
  assert.equal(await ingestUsers(d, 'USER PIN=99\tName=New Guy\tPri=0'), 1);
});

test('device without a site: punches kept but not counted until admin assigns the site', async () => {
  const [{ id }] = await sql`insert into devices ${sql({ serial_no: 'UNKNOWN1' })} returning id`;
  assert.deepEqual(await ingestAttLog({ id, serial_no: 'UNKNOWN1', site_id: null }, '1\t2026-12-01 12:00:00\t0\t15'), [1, 1]);
  const [p] = await sql`select worker_id, site_id from punches where device_id = ${id}`;
  assert.equal(p.worker_id, null);
  await adoptDevicePunches(id, site2);
  const [q] = await sql`select worker_id, site_id from punches where device_id = ${id}`;
  assert.equal(q.worker_id, w1);
  assert.equal(q.site_id, site2);
  await sql`delete from punches where device_id = ${id}`;
});

test('register: hours × rate, days × rate, missing out, override', async () => {
  await sql`insert into attendance_overrides ${sql({ worker_id: w2, work_date: '2026-12-02', hours: 8, note: 'forgot out' })}`;
  const rows = await computeRange({ from: '2026-12-01', to: '2026-12-31', sites: null });
  const by = Object.fromEntries(rows.map((r) => [r.worker.name, r]));
  assert.equal(by.Ramesh.total.hours, 9.5);
  assert.equal(by.Ramesh.total.amount, 570);
  assert.equal(by.Suresh.total.days, 2);
  assert.equal(by.Suresh.total.amount, 1400);
  assert.equal(by.Suresh.days[1].overridden, true);
  assert.equal(by.Mahesh.days.length, 0);
});

test('site scope filters punches and workers', async () => {
  const only2 = await computeRange({ from: '2026-12-01', to: '2026-12-31', sites: [site2] });
  assert.deepEqual(only2.map((r) => r.worker.name), ['Mahesh']);
  const none = await computeRange({ from: '2026-12-01', to: '2026-12-31', sites: [] });
  assert.equal(none.length, 0);
  const q = await sql`select id from sites where true ${inList('id', [site, site2])}`;
  assert.equal(q.length, 2);
});

test('payout summary: agency bill, direct worker, lumpsum, advances, payments', async () => {
  await sql`insert into work_bills ${sql({ bill_date: '2026-12-05', agency_id: lump, site_id: site, description: 'Slab', amount: 25000 })}`;
  await sql`insert into advances ${sql({ entry_date: '2026-12-03', agency_id: agency, worker_id: w1, site_id: site, amount: 100 })}`;
  await sql`insert into advances ${sql({ entry_date: '2026-12-03', worker_id: w2, site_id: site, amount: 200 })}`;
  await sql`insert into payments ${sql({ pay_date: '2026-12-10', agency_id: lump, site_id: site, period_from: '2026-12-01', period_to: '2026-12-31', amount: 5000 })}`;
  const s = await payoutSummary({ from: '2026-12-01', to: '2026-12-31', sites: null });
  const by = Object.fromEntries(s.map((r) => [r.name, r]));
  assert.equal(by['Shree Labour'].earned, 570);
  assert.equal(by['Shree Labour'].advances, 100);
  assert.equal(by['Shree Labour'].balance, 470);
  assert.equal(by.Suresh.payee_type, 'worker');
  assert.equal(by.Suresh.balance, 1200);
  assert.equal(by['Slab Contract'].bills, 25000);
  assert.equal(by['Slab Contract'].balance, 20000);
  const scoped = await payoutSummary({ from: '2026-12-01', to: '2026-12-31', sites: [site] });
  assert.equal(scoped.find((r) => r.name === 'Slab Contract')?.balance, 20000);
  assert.equal((await payoutSummary({ from: '2026-12-01', to: '2026-12-31', sites: [site2] })).length, 0);
  // A payment for another period does not count here.
  const nov = await payoutSummary({ from: '2026-11-01', to: '2026-11-30', sites: null });
  assert.equal(nov.length, 0);
});

test('linking a device ID later picks up old punches', async () => {
  const [{ id }] = await sql`insert into workers ${sql({ name: 'New Guy', site_id: site, device_pin: '99' })} returning id`;
  await sql`update punches set worker_id = ${id} where worker_id is null and device_pin = '99'`;
  const r = await computeRange({ from: '2026-12-01', to: '2026-12-01', sites: null, workerId: id });
  assert.equal(r[0].days[0].missingOut, true);
});
