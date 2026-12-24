import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Pencil } from 'lucide-react';
import { dateRange, fmtDate, fmtHours, todayIST } from '@afb/shared';
import { api, qs } from '@/lib/api';
import { useAgencies, useCan, useSiteId } from '@/lib/hooks';
import { downloadCsv } from '@/lib/files';
import { chip, tone } from '@/lib/tones';
import { DataTable, type Column } from '@/components/DataTable';
import { Empty, Loading, cx } from '@/components/ui';
import { Avatar } from '@/components/Timesheet';

type Day = { date: string; first: string | null; last: string | null; punches: number; hours: number; missingOut: boolean; overridden?: boolean; note?: string | null };
type Reg = { worker: { id: string; code: string; name: string; photo_file: string | null; agency_name: string | null; site_id: string | null; work_type: string | null; device_pin: string | null; gender?: string | null; mobile?: string | null; group_name?: string | null }; days: Day[] };
type Line = { id: string; date: string; w: Reg['worker']; d: Day | null; status: Status };
type Status = 'Present' | 'OUT missing' | 'Absent' | 'Corrected';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => ymd(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5));
const minutes = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
const STATUS: Record<Status, string> = { Present: 'bg-emerald-100 text-emerald-800', 'OUT missing': 'bg-amber-100 text-amber-900', Absent: 'bg-red-50 text-red-700', Corrected: 'bg-violet-100 text-violet-800' };
const dash = <span className="text-slate-300">—</span>;

/** One month-picker list: this month and 11 before. */
function months() {
  const t = todayIST();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1 - i, 1));
    const from = ymd(d);
    const to = ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
    return { v: from.slice(0, 7), l: `${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`, from, to };
  });
}

/**
 * Attendance → In / Out: one row per worker per day (IN, OUT, hours, status), industry-style grid.
 * Day or month or any range; agency, status, gender, late-after and short-hours filters; group by date / agency / status.
 */
export function AttendanceGrid({ onFix }: { onFix: (w: { id: string; name: string; site_id: string | null }, date: string) => void }) {
  const siteId = useSiteId();
  const can = useCan();
  const today = todayIST();
  const [mode, setMode] = useState<'day' | 'month' | 'range'>('day');
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [rf, setRf] = useState(addDays(today, -6));
  const [rt, setRt] = useState(today);
  const [agency, setAgency] = useState('');
  const [status, setStatus] = useState<'all' | 'in' | Status>('in');
  const [gender, setGender] = useState('');
  const [late, setLate] = useState('');
  const [shortH, setShortH] = useState('');
  const agencies = useAgencies().data ?? [];
  const m = months().find((x) => x.v === month) ?? months()[0];
  const from = mode === 'day' ? day : mode === 'month' ? m.from : rf;
  const to0 = mode === 'day' ? day : mode === 'month' ? m.to : rt;
  const to = to0 > today ? today : to0;
  const q = useQuery({ queryKey: ['register', { from, to }, siteId, agency], enabled: from <= to, queryFn: () => api.get<Reg[]>(`/api/attendance/register${qs({ from, to, site_id: siteId, agency_id: agency })}`) });

  // Every worker × every day of the range; a day without punches is an "Absent" line.
  const all: Line[] = useMemo(() => {
    const ds = from <= to ? dateRange(from, to) : [];
    const out: Line[] = [];
    for (const r of q.data ?? []) {
      const by = new Map<string, Day>(r.days.map((d): [string, Day] => [d.date, d]));
      for (const date of ds) {
        const d = by.get(date) ?? null;
        const present = !!d && (d.punches > 0 || d.hours > 0);
        const st: Status = !present ? 'Absent' : d!.overridden ? 'Corrected' : d!.missingOut ? 'OUT missing' : 'Present';
        out.push({ id: `${r.worker.id}|${date}`, date, w: r.worker, d: present ? d : null, status: st });
      }
    }
    return out;
  }, [q.data, from, to]);
  const lateMin = late ? minutes(late) : null;
  const isLate = (l: Line) => lateMin != null && !!l.d?.first && minutes(l.d.first)! > lateMin;
  const rows = all.filter((l) => (status === 'all' || (status === 'in' ? l.status !== 'Absent' : l.status === status))
    && (!gender || (gender === 'none' ? !l.w.gender : l.w.gender === gender))
    && (lateMin == null || isLate(l))
    && (!shortH || (!!l.d && l.d.hours < Number(shortH))));
  const [vis, setVis] = useState<Line[]>([]);
  const v = vis.length || !rows.length ? vis : rows;
  const count = (s: Status) => all.filter((l) => l.status === s).length;
  const presentAll = all.filter((l) => l.status !== 'Absent');
  const hours = v.reduce((s, l) => s + (l.d?.hours ?? 0), 0);
  const nDays = from <= to ? dateRange(from, to).length : 0;

  const cols: Column<Line>[] = [
    { key: 'date', header: 'Date', cell: (l) => <span className={cx('font-medium', l.date === today && 'text-brand-700')}>{fmtDate(l.date)}</span>, sort: (l) => l.date, text: (l) => fmtDate(l.date) },
    { key: 'wd', header: 'Day', cell: (l) => { const wd = new Date(`${l.date}T00:00:00`).getDay(); return <span className={cx('rounded px-1.5 text-[11px] font-semibold', wd === 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')}>{WD[wd]}</span>; }, text: (l) => WD[new Date(`${l.date}T00:00:00`).getDay()], sort: (l) => new Date(`${l.date}T00:00:00`).getDay() },
    { key: 'pin', header: 'ID', className: 'text-center', cell: (l) => (l.w.device_pin ? <span className="inline-block min-w-[2rem] rounded bg-slate-800 px-1.5 text-center text-[11px] font-bold text-white">{l.w.device_pin}</span> : ''), sort: (l) => Number(l.w.device_pin) || 1e9, text: (l) => l.w.device_pin ?? '', groupable: false },
    { key: 'name', header: 'Worker', cell: (l) => <span className="flex items-center gap-2"><Avatar name={l.w.name} file={l.w.photo_file} size={22} /><span className="font-semibold text-slate-900">{l.w.name}</span><span className="text-[10px] text-slate-400">{l.w.code}</span></span>, sort: (l) => l.w.name, text: (l) => l.w.name },
    { key: 'gender', header: 'M/F', className: 'text-center', cell: (l) => (l.w.gender ? <span className={cx('rounded px-1 text-[10px] font-bold', l.w.gender === 'female' ? 'bg-pink-100 text-pink-800' : 'bg-sky-100 text-sky-800')}>{l.w.gender === 'female' ? 'F' : 'M'}</span> : dash), text: (l) => (l.w.gender === 'female' ? 'F' : l.w.gender ? 'M' : '') },
    { key: 'agency', header: 'Agency', cell: (l) => <span className={cx(chip, tone(l.w.agency_name))}>{l.w.agency_name ?? 'Direct'}</span>, sort: (l) => l.w.agency_name ?? '', text: (l) => l.w.agency_name ?? 'Direct' },
    { key: 'group', header: 'Group', cell: (l) => (l.w.group_name ? <span className={cx(chip, tone(l.w.group_name))}>{l.w.group_name}</span> : dash), text: (l) => l.w.group_name ?? '', sort: (l) => l.w.group_name ?? '' },
    { key: 'work', header: 'Work', cell: (l) => l.w.work_type ?? dash, text: (l) => l.w.work_type ?? '', hidden: true },
    { key: 'in', header: 'IN', className: 'text-center', cell: (l) => (l.d?.first ? <span className={cx('rounded px-1.5 py-0.5 font-semibold tabular-nums', isLate(l) ? 'bg-red-100 text-red-800' : 'bg-emerald-50 text-emerald-800')}>{l.d.first}</span> : dash), sort: (l) => minutes(l.d?.first ?? null) ?? '', text: (l) => l.d?.first ?? '', groupable: false },
    { key: 'out', header: 'OUT', className: 'text-center', cell: (l) => (l.d?.last ? <span className="rounded bg-sky-50 px-1.5 py-0.5 font-semibold tabular-nums text-sky-800">{l.d.last}</span> : l.d ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">missing</span> : dash), sort: (l) => minutes(l.d?.last ?? null) ?? '', text: (l) => l.d?.last ?? '', groupable: false },
    { key: 'punches', header: 'Punches', className: 'text-right', cell: (l) => l.d?.punches || dash, sort: (l) => l.d?.punches ?? 0, groupable: false, hidden: true },
    { key: 'hours', header: 'Hours', className: 'text-right font-bold', cell: (l) => (l.d ? <span className={cx(shortH && l.d.hours < Number(shortH) && 'text-red-700')}>{fmtHours(l.d.hours)}</span> : dash), sort: (l) => l.d?.hours ?? 0, groupable: false, total: (x) => fmtHours(x.reduce((s, l) => s + (l.d?.hours ?? 0), 0)) },
    { key: 'status', header: 'Status', cell: (l) => <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold', STATUS[l.status])}>{l.status}</span>, sort: (l) => l.status, text: (l) => l.status, total: (x) => <span className="text-[11px]">{x.filter((l) => l.status !== 'Absent').length} present</span> },
    { key: 'note', header: 'Note', cell: (l) => <span className="text-slate-500">{l.d?.note ?? ''}</span>, text: (l) => l.d?.note ?? '', groupable: false },
    ...(can('write') ? [{ key: 'fix', header: '', groupable: false, cell: (l: Line) => <button className="rounded p-1 text-slate-500 hover:bg-brand-50 hover:text-brand-700" title="Fix this day" onClick={(e) => { e.stopPropagation(); onFix({ id: l.w.id, name: l.w.name, site_id: l.w.site_id }, l.date); }}><Pencil className="h-3.5 w-3.5" /></button> }] : []),
  ];

  const exportCsv = () => downloadCsv(`attendance-${from}-${to}.csv`, v.map((l) => ({ date: l.date, day: WD[new Date(`${l.date}T00:00:00`).getDay()], pin: l.w.device_pin, name: l.w.name, code: l.w.code, gender: l.w.gender, agency: l.w.agency_name ?? 'Direct', in: l.d?.first, out: l.d?.last, hours: l.d?.hours ?? 0, status: l.status, note: l.d?.note })),
    [{ key: 'date', label: 'Date' }, { key: 'day', label: 'Day' }, { key: 'pin', label: 'ID' }, { key: 'name', label: 'Worker' }, { key: 'code', label: 'Code' }, { key: 'gender', label: 'Gender' }, { key: 'agency', label: 'Agency' }, { key: 'in', label: 'IN' }, { key: 'out', label: 'OUT' }, { key: 'hours', label: 'Hours' }, { key: 'status', label: 'Status' }, { key: 'note', label: 'Note' }]);

  const chip = (k: typeof status, label: string, n: number, tone: string) => (
    <button className={cx('rounded-full border px-3 py-1 text-xs font-semibold transition', status === k ? cx(tone, 'border-transparent ring-2 ring-offset-1 ring-brand-300') : 'border-slate-300 bg-white text-slate-700 hover:border-brand-400')} onClick={() => setStatus(k)}>{label} <span className="tabular-nums">{n}</span></button>
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-fluent">
        <div className="inline-flex overflow-hidden rounded-md border border-slate-300 text-sm font-semibold">
          {(['day', 'month', 'range'] as const).map((k) => <button key={k} className={cx('px-3 py-1.5', mode === k ? 'bg-brand-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50')} onClick={() => setMode(k)}>{k === 'day' ? 'Day' : k === 'month' ? 'Month' : 'From – to'}</button>)}
        </div>
        {mode === 'day' && <>
          <button className="btn-secondary btn-sm" onClick={() => setDay(addDays(day, -1))} title="Day before">‹</button>
          <input type="date" className="input !w-auto" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <button className="btn-secondary btn-sm" disabled={day >= today} onClick={() => setDay(addDays(day, 1))} title="Next day">›</button>
          {day !== today && <button className="btn-ghost btn-sm" onClick={() => setDay(today)}>Today</button>}
        </>}
        {mode === 'month' && <select className="input !w-auto font-semibold" value={month} onChange={(e) => setMonth(e.target.value)}>{months().map((x) => <option key={x.v} value={x.v}>{x.l}</option>)}</select>}
        {mode === 'range' && <>
          <input type="date" className="input !w-auto" value={rf} max={today} onChange={(e) => e.target.value && setRf(e.target.value)} /> <span className="text-slate-500">to</span>
          <input type="date" className="input !w-auto" value={rt} max={today} onChange={(e) => e.target.value && setRt(e.target.value)} />
        </>}
        <select className="input !w-auto" value={agency} onChange={(e) => setAgency(e.target.value)}><option value="">All agencies</option>{agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select className="input !w-auto" value={gender} onChange={(e) => setGender(e.target.value)} title="Gender"><option value="">M + F</option><option value="male">Male</option><option value="female">Female</option><option value="none">Not set</option></select>
        <label className="flex items-center gap-1 text-xs text-slate-600" title="Show only those whose IN is after this time">Late after <input type="time" className="input !w-auto !py-1 text-xs" value={late} onChange={(e) => setLate(e.target.value)} /></label>
        <label className="flex items-center gap-1 text-xs text-slate-600" title="Show only days with fewer hours">Hours below <input className="input !w-14 !py-1 text-xs" inputMode="decimal" placeholder="—" value={shortH} onChange={(e) => setShortH(e.target.value.replace(/[^0-9.]/g, ''))} /></label>
        <button className="btn-secondary btn-sm ml-auto" onClick={exportCsv}><Download className="h-4 w-4" /> Excel</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {chip('in', 'Came', presentAll.length, 'bg-emerald-600 text-white')}
        {chip('Present', 'Present', count('Present'), 'bg-emerald-100 text-emerald-900')}
        {chip('OUT missing', 'OUT missing', count('OUT missing'), 'bg-amber-200 text-amber-900')}
        {chip('Corrected', 'Corrected', count('Corrected'), 'bg-violet-200 text-violet-900')}
        {chip('Absent', 'Absent', count('Absent'), 'bg-red-100 text-red-800')}
        {chip('all', 'All', all.length, 'bg-slate-700 text-white')}
        <span className="ml-auto flex flex-wrap gap-x-5 text-sm text-slate-600">
          <span>Days : <b className="text-slate-900">{nDays}</b></span>
          <span>Workers : <b className="text-slate-900">{q.data?.length ?? 0}</b></span>
          <span>Rows : <b className="text-slate-900">{v.length}</b></span>
          <span>Hours : <b className="text-slate-900">{fmtHours(hours)}</b></span>
          <span>Avg / day : <b className="text-slate-900">{fmtHours(v.filter((l) => l.d).length ? hours / v.filter((l) => l.d).length : 0)}</b></span>
        </span>
      </div>
      {q.isLoading ? <Loading /> : !q.data?.length ? <div className="card"><Empty title="No workers" /></div> : (
        <DataTable grid dense search storageKey="attendance-inout" rows={rows} columns={cols} onVisible={setVis} onRefresh={() => q.refetch()}
          initialSort={{ key: mode === 'day' ? 'pin' : 'date', dir: mode === 'day' ? 'asc' : 'desc' }}
          rowClass={(l) => (l.status === 'Absent' ? 'text-slate-500' : undefined)}
          found={(n) => `(${n}) attendance rows found`} />
      )}
    </div>
  );
}
