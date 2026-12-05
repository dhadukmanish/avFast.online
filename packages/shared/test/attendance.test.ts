import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcDays, payFor, workDate, distanceM, fmtHours } from '../src/attendance.ts';
import { parseAttLog, parseUsers, parseCmdResults, istLocalToIso, admsCmd } from '../src/adms.ts';

const ist = (s: string) => istLocalToIso(s)!;

test('single in/out day', () => {
  const d = calcDays([{ at: ist('2026-12-01 08:00:00') }, { at: ist('2026-12-01 17:30:00') }]);
  assert.equal(d.length, 1);
  assert.deepEqual(d[0], { date: '2026-12-01', first: '08:00', last: '17:30', punches: 2, hours: 9.5, missingOut: false });
});

test('lunch break: 4 punches pair as two sessions', () => {
  const d = calcDays(['08:00', '12:00', '13:00', '17:00'].map((t) => ({ at: ist(`2026-12-01 ${t}:00`) })));
  assert.equal(d[0].hours, 8);
});

test('double scan within 2 min is ignored', () => {
  const d = calcDays(['08:00:00', '08:00:40', '16:00:00'].map((t) => ({ at: ist(`2026-12-01 ${t}`) })));
  assert.equal(d[0].punches, 2);
  assert.equal(d[0].hours, 8);
});

test('missing out gives 0 hours and flag', () => {
  const d = calcDays([{ at: ist('2026-12-01 08:00:00') }]);
  assert.equal(d[0].hours, 0);
  assert.equal(d[0].missingOut, true);
  assert.equal(d[0].last, null);
});

test('night shift before 4am belongs to previous day', () => {
  const d = calcDays([{ at: ist('2026-12-01 20:00:00') }, { at: ist('2026-12-02 02:30:00') }]);
  assert.equal(d.length, 1);
  assert.equal(d[0].date, '2026-12-01');
  assert.equal(d[0].hours, 6.5);
  assert.equal(workDate(ist('2026-12-02 04:00:00')), '2026-12-02');
});

test('unsorted input and multiple days', () => {
  const d = calcDays([ist('2026-12-02 18:00:00'), ist('2026-12-01 09:00:00'), ist('2026-12-02 09:00:00'), ist('2026-12-01 18:00:00')].map((at) => ({ at })));
  assert.deepEqual(d.map((x) => [x.date, x.hours]), [['2026-12-01', 9], ['2026-12-02', 9]]);
});

test('pay by hour and by day', () => {
  const days = [{ hours: 8.5, punches: 2 }, { hours: 0, punches: 1 }, { hours: 9, punches: 2 }];
  assert.deepEqual(payFor(days, 'hour', 60), { hours: 17.5, days: 3, amount: 1050 });
  assert.deepEqual(payFor(days, 'day', 600), { hours: 17.5, days: 3, amount: 1800 });
});

test('ADMS ATTLOG parse, IST to UTC', () => {
  const body = '12\t2026-12-01 08:01:05\t0\t15\t0\t0\r\n7\t2026-12-01 08:02:00\t1\t1\n\nbad line\n';
  const r = parseAttLog(body);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { pin: '12', at: '2026-12-01T02:31:05.000Z', status: 0, verify: 15 });
});

test('ADMS users and command results', () => {
  assert.deepEqual(parseUsers('USER PIN=5\tName=Ramesh K\tPri=0\nUSER PIN=1\tName=Boss\tPri=14\nOPLOG 4\t0\t2026-12-01'), [{ pin: '5', name: 'Ramesh K', pri: 0 }, { pin: '1', name: 'Boss', pri: 14 }]);
  assert.deepEqual(parseCmdResults('ID=3&Return=0&CMD=DATA\nID=4&Return=-1002&CMD=DATA'), [{ id: 3, ret: 0 }, { id: 4, ret: -1002 }]);
  assert.equal(admsCmd.setUser('5', 'A\tB'), 'DATA UPDATE USERINFO PIN=5\tName=A B\tPri=0');
});

test('helpers', () => {
  assert.equal(fmtHours(8.5), '8h 30m');
  assert.equal(fmtHours(8), '8h');
  const d = distanceM(21.1702, 72.8311, 21.1712, 72.8311);
  assert.ok(d > 100 && d < 120, String(d));
});
