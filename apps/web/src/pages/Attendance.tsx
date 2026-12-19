import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, Maximize2, Minimize2, MousePointerClick, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { dateRange, fmtDate, fmtHours, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { fileUrl, useAgencies, useCan, useIsAdmin, useSiteId, useWorkers } from '@/lib/hooks';
import { downloadCsv } from '@/lib/files';
import { DateInput } from '@/components/DateInput';
import { RangePicker, useRange } from '@/components/RangePicker';
import { Empty, Loading, Modal, SearchBox, Spinner, Tabs, cx, Badge } from '@/components/ui';
import { Avatar, Timesheet } from '@/components/Timesheet';
import { AttendanceGrid } from './AttendanceGrid';

type Tab = 'daily' | 'register' | 'log' | 'unlinked';

export default function Attendance() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Tab) || 'daily';
  return (
    <div>
      <Tabs value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} tabs={[{ value: 'daily', label: 'In / Out' }, { value: 'register', label: 'Register / report' }, { value: 'log', label: 'Punch log' }, { value: 'unlinked', label: 'Unlinked IDs' }]} />
      {tab === 'daily' && <InOut />}
      {tab === 'register' && <Register />}
      {tab === 'log' && <Log />}
      {tab === 'unlinked' && <Unlinked />}
    </div>
  );
}

function AgencySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const agencies = useAgencies().data ?? [];
  return (
    <select className="input !w-auto" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">All agencies</option>
      {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  );
}

/** Fix a day: set hours by hand, or add a missed punch. */
export function FixDay({ open, onClose, worker, date }: { open: boolean; onClose: () => void; worker: { id: string; name: string; site_id: string | null } | null; date: string }) {
  const [hours, setHours] = useState('');
  const [note, setNote] = useState('');
  const [time, setTime] = useState('');
  const save = useSave({ invalidate: ['daily', 'register', 'punches'], success: 'Saved', onSuccess: onClose });
  if (!worker) return null;
  return (
    <Modal open={open} onClose={onClose} title={`${worker.name} — ${fmtDate(date)}`}>
      <div className="space-y-4">
        <div className="rounded-lg border border-line p-3">
          <div className="mb-2 text-sm font-semibold">Add a missed punch</div>
          <div className="flex gap-2"><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
            <button className="btn-secondary" disabled={!time || !worker.site_id} onClick={() => save.mutate({ method: 'post', url: '/api/attendance/manual', body: { worker_id: worker.id, site_id: worker.site_id, at: `${date}T${time}` } })}><Plus className="h-4 w-4" /> Add</button></div>
        </div>
        <div className="rounded-lg border border-line p-3">
          <div className="mb-2 text-sm font-semibold">Or set the hours for this day</div>
          <div className="grid grid-cols-[100px_1fr] gap-2">
            <input className="input" inputMode="decimal" placeholder="Hours" value={hours} onChange={(e) => setHours(e.target.value)} />
            <input className="input" placeholder="Reason" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="mt-2 flex gap-2">
            <button className="btn-primary" disabled={hours === ''} onClick={() => save.mutate({ method: 'put', url: '/api/attendance/override', body: { worker_id: worker.id, work_date: date, hours: Number(hours), note } })}>Save hours</button>
            <button className="btn-ghost" onClick={() => save.mutate({ method: 'put', url: '/api/attendance/override', body: { worker_id: worker.id, work_date: date, hours: null } })}>Remove correction</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** In / Out grid (day, month or range) with "fix this day". */
function InOut() {
  const [fix, setFix] = useState<{ w: { id: string; name: string; site_id: string | null }; date: string } | null>(null);
  return (
    <>
      <AttendanceGrid onFix={(w, date) => setFix({ w, date })} />
      <FixDay open={!!fix} onClose={() => setFix(null)} worker={fix?.w ?? null} date={fix?.date ?? ''} />
    </>
  );
}

// Old simple day list, kept for reference (not shown).
export function Daily() {
  const siteId = useSiteId();
  const [date, setDate] = useState(todayIST());
  const [agency, setAgency] = useState('');
  const [show, setShow] = useState<'all' | 'present' | 'absent' | 'missing'>('present');
  const [q, setQ] = useState('');
  const [fix, setFix] = useState<any>(null);
  const can = useCan();
  const { data, isLoading } = useQuery({ queryKey: ['daily', date, siteId, agency], queryFn: () => api.get<any[]>(`/api/attendance/daily${qs({ date, site_id: siteId, agency_id: agency })}`) });
  const rows = (data ?? []).filter((r) => (show === 'all' || (show === 'present' ? r.day : show === 'absent' ? !r.day : r.day?.missingOut)) && (!q || r.name.toLowerCase().includes(q.toLowerCase())));
  const present = (data ?? []).filter((r) => r.day).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-40"><DateInput value={date} onChange={setDate} /></div>
        <AgencySelect value={agency} onChange={setAgency} />
        <SearchBox value={q} onChange={setQ} className="min-w-[180px] flex-1" />
      </div>
      <Tabs value={show} onChange={setShow} tabs={[{ value: 'present', label: `Present ${present}` }, { value: 'absent', label: `Absent ${(data?.length ?? 0) - present}` }, { value: 'missing', label: 'Missing OUT' }, { value: 'all', label: 'All' }]} />
      {isLoading ? <Loading /> : !rows.length ? <div className="card"><Empty title="Nobody here" /></div> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr className="bg-slate-50 text-left text-xs text-slate-500">
              <th className="px-3 py-2 font-medium">Worker</th><th className="px-3 py-2 font-medium">Agency</th><th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">IN</th><th className="px-3 py-2 font-medium">OUT</th><th className="px-3 py-2 text-right font-medium">Hours</th><th className="w-10" />
            </tr></thead>
            <tbody>
              {rows.map((r) => {
                const st = !r.day ? ['Absent', 'bg-slate-100 text-slate-600'] : r.day.missingOut ? ['OUT missing', 'bg-amber-100 text-amber-800'] : ['Present', 'bg-emerald-100 text-emerald-800'];
                return (
                  <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2"><div className="flex items-center gap-2"><Avatar name={r.name} file={r.photo_file} size={30} /><div className="min-w-0"><Link to={`/workers/${r.id}`} className="font-semibold hover:text-brand-700">{r.name}</Link><div className="text-xs text-slate-500">{[r.code, r.work_type].filter(Boolean).join(' · ')}</div></div></div></td>
                    <td className="px-3 py-2 text-xs text-slate-600">{r.agency_name ?? 'Direct'}</td>
                    <td className="px-3 py-2"><span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-semibold', st[1])}>{st[0]}{r.day?.overridden ? ' · fixed' : ''}</span></td>
                    <td className="px-3 py-2 tabular-nums">{r.day?.first ?? '—'}</td>
                    <td className="px-3 py-2 tabular-nums">{r.day?.last ?? '—'}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">{r.day ? fmtHours(r.day.hours) : '—'}</td>
                    <td className="px-1">{can('write') && <button className="btn-ghost btn-sm" onClick={() => setFix(r)} aria-label="Fix"><Pencil className="h-4 w-4" /></button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <FixDay open={!!fix} onClose={() => setFix(null)} worker={fix} date={date} />
    </div>
  );
}

/** Own sidebar page: the IN / OUT timesheet with bulk edit, opened straight away. */
export function TimesheetPage() {
  return <Register initialView="grid" />;
}

function Register({ initialView = 'summary' }: { initialView?: 'summary' | 'grid' }) {
  const siteId = useSiteId();
  const r = useRange('month');
  const [agency, setAgency] = useState('');
  const [view, setView] = useState<'summary' | 'grid'>(initialView);
  const isAdmin = useIsAdmin();
  const { data, isLoading } = useQuery({ queryKey: ['register', r.range, siteId, agency], queryFn: () => api.get<any[]>(`/api/attendance/register${qs({ ...r.range, site_id: siteId, agency_id: agency })}`) });
  // Worker filter: name / Device ID / code, plus what kind of days to show.
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'all' | 'missing' | 'fixed'>('all');
  // Also list workers with no attendance in the period, so their days can be filled in by hand.
  const [everyone, setEveryone] = useState(true);
  const [full, setFull] = useState(false);
  const monthList = useMemo(() => {
    const t = todayIST();
    return Array.from({ length: 13 }, (_, i) => {
      const d = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1 - i, 1));
      const from = d.toISOString().slice(0, 10);
      const to = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
      return { from, to, label: d.toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) };
    });
  }, []);
  useEffect(() => { r.setPreset('custom'); r.setRange({ from: monthList[0].from, to: monthList[0].to }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pickedMonth = monthList.find((m) => m.from === r.range.from && m.to === r.range.to)?.from ?? monthList[0].from;
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.fixed.z-50') && setFull(false);
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [full]);
  const terms = q.toLowerCase().split(',').map((t) => t.trim()).filter(Boolean);
  const rows = (data ?? []).filter((x) => (everyone || x.days.length)
    && (!terms.length || terms.some((t) => [x.worker.name, x.worker.code, (x.worker as any).device_pin].some((v) => String(v ?? '').toLowerCase() === t || (t.length > 1 && String(v ?? '').toLowerCase().includes(t)))))
    && (show === 'all' || x.days.some((d: any) => (show === 'missing' ? d.missingOut : d.overridden))));
  const days = useMemo(() => dateRange(r.range.from, r.range.to), [r.range]);
  const long = days.length > 62;
  // Long ranges (year) are shown month-wise.
  const cols = long ? [...new Set(days.map((d) => d.slice(0, 7)))] : days;
  const cell = (x: any, c: string) => {
    const hrs = x.days.filter((d: any) => (long ? d.date.startsWith(c) : d.date === c)).reduce((s: number, d: any) => s + d.hours, 0);
    const had = x.days.some((d: any) => (long ? d.date.startsWith(c) : d.date === c));
    return had ? (Math.round(hrs * 10) / 10 || 'P') : '';
  };
  const totals = rows.reduce((t, x) => ({ hours: t.hours + x.total.hours, days: t.days + x.total.days, amount: t.amount + (x.total.amount ?? 0) }), { hours: 0, days: 0, amount: 0 });
  // Bulk edit: pick many worker-days, then set hours for all of them (machine punches stay as they are).
  const can = useCan();
  const [edit, setEdit] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<{ w: number; d: number } | null>(null);
  const [fix, setFix] = useState<{ worker: any; date: string } | null>(null);
  const toggle = (keys: string[]) => setSel((p) => { const n = new Set(p); const allOn = keys.every((k) => n.has(k)); for (const k of keys) allOn ? n.delete(k) : n.add(k); return n; });
  const pick = (wid: string, d: string, shift: boolean) => {
    const wi = rows.findIndex((x) => x.worker.id === wid);
    const di = days.indexOf(d);
    if (shift && anchor) {
      const keys: string[] = [];
      for (let i = Math.min(anchor.w, wi); i <= Math.max(anchor.w, wi); i++) for (let j = Math.min(anchor.d, di); j <= Math.max(anchor.d, di); j++) keys.push(`${rows[i].worker.id}|${days[j]}`);
      setSel((p) => new Set([...p, ...keys]));
    } else toggle([`${wid}|${d}`]);
    setAnchor({ w: wi, d: di });
  };
  const exportCsv = () => {
    const out = rows.map((x) => ({ code: x.worker.code, name: x.worker.name, agency: x.worker.agency_name ?? '', site: x.worker.site_name ?? '', days: x.total.days, hours: x.total.hours, rate: x.worker.rate ?? '', rate_type: x.worker.rate_type, amount: x.total.amount ?? '', ...Object.fromEntries(cols.map((c) => [c, cell(x, c)])) }));
    downloadCsv(`attendance-${r.range.from}-${r.range.to}.csv`, out, [
      { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'agency', label: 'Agency' }, { key: 'site', label: 'Site' },
      ...cols.map((c) => ({ key: c, label: long ? c : fmtDate(c) })), { key: 'days', label: 'Days' }, { key: 'hours', label: 'Hours' },
      ...(isAdmin ? [{ key: 'rate', label: 'Rate' }, { key: 'rate_type', label: 'Per' }, { key: 'amount', label: 'Amount' }] : []),
    ]);
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-fluent print:hidden">
        <select className="input !w-auto font-semibold" value={pickedMonth} onChange={(e) => { const m = monthList.find((x) => x.from === e.target.value); if (m) { r.setPreset('custom'); r.setRange({ from: m.from, to: m.to }); } }} title="Pick a month">
          {monthList.map((m) => <option key={m.from} value={m.from}>{m.label}</option>)}
        </select>
        <AgencySelect value={agency} onChange={setAgency} />
        <SearchBox value={q} onChange={setQ} placeholder="Name / ID (comma for many)" className="min-w-[160px] flex-1" />
        <label className="flex items-center gap-1.5 self-stretch whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 text-xs text-slate-700" title="Also show workers who have no attendance in this period, so you can fill their days"><input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Workers with no attendance</label>
        <select className="input !w-auto" value={show} onChange={(e) => setShow(e.target.value as any)} title="Which workers"><option value="all">All workers</option><option value="missing">With OUT missing</option><option value="fixed">With corrections</option></select>
        <select className="input !w-auto" value={view} onChange={(e) => setView(e.target.value as 'summary' | 'grid')}><option value="summary">Summary</option><option value="grid">{long ? 'Month grid' : 'Timesheet (IN / OUT)'}</option></select>
        {can('write') && view === 'grid' && !long && <button className={edit ? 'btn-primary' : 'btn-secondary'} onClick={() => { setEdit(!edit); setSel(new Set()); setAnchor(null); }}><MousePointerClick className="h-4 w-4" /> {edit ? 'Done editing' : 'Bulk edit'}</button>}
        <button className="btn-secondary" onClick={exportCsv} title="Export Excel (CSV)">Excel</button>
        <button className="btn-secondary" onClick={() => window.print()}>Print</button>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 rounded-xl bg-white px-3 py-1.5 text-sm shadow-fluent">
        <span className="text-slate-600">Workers : <b className="text-slate-900">{rows.length}</b></span>
        <span className="text-slate-600">Man-days : <b className="text-slate-900">{totals.days}</b></span>
        <span className="text-slate-600">Hours : <b className="text-slate-900">{fmtHours(totals.hours)}</b></span>
        {isAdmin && <span className="text-slate-600">Amount : <b className="text-brand-800">{money(totals.amount)}</b></span>}
        <span className="text-xs text-slate-400">{fmtDate(r.range.from)} – {fmtDate(r.range.to)}</span>
      </div>
      {isLoading ? <Loading /> : !rows.length ? <div className="card"><Empty title="No attendance in this period" /></div> : view === 'grid' && !long ? (
        <div className={full ? 'fixed inset-0 z-40 flex flex-col gap-2 bg-white p-2 sm:p-3' : 'space-y-2'}>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {full && <>
              <span className="text-sm font-semibold">Timesheet · {fmtDate(r.range.from)} – {fmtDate(r.range.to)}</span>
              <AgencySelect value={agency} onChange={setAgency} />
              <SearchBox value={q} onChange={setQ} placeholder="Worker name / ID" className="min-w-[180px] flex-1" />
              <select className="input !w-auto" value={show} onChange={(e) => setShow(e.target.value as any)}><option value="all">All workers</option><option value="missing">With OUT missing</option><option value="fixed">With corrections</option></select>
              {can('write') && <button className={edit ? 'btn-primary' : 'btn-secondary'} onClick={() => { setEdit(!edit); setSel(new Set()); setAnchor(null); }}><MousePointerClick className="h-4 w-4" /> {edit ? 'Done editing' : 'Bulk edit'}</button>}
            </>}
            <span className={cx('text-xs text-slate-500', !full && 'mr-auto')}>{rows.length} worker(s)</span>
            <button className={cx('btn-secondary btn-sm', full && 'ml-auto')} onClick={() => setFull(!full)} title={full ? 'Exit full screen (Esc)' : 'Show the grid on the whole screen'}>{full ? <><Minimize2 className="h-4 w-4" /> Exit full screen</> : <><Maximize2 className="h-4 w-4" /> Full screen</>}</button>
          </div>
          {edit && <div className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900">Click cells to pick them (empty days too — to fill attendance by hand) · <b>Shift + click</b> picks a block · click a <b>name</b> for the whole row · click a <b>date</b> for the whole column. Then choose what to set below. Machine punches are never changed — corrections can be removed any time (<b>Back to machine</b>).</div>}
          <Timesheet rows={rows} from={r.range.from} to={r.range.to} scrollClass={full ? cx('min-h-0 flex-1', edit && sel.size > 0 && 'mb-16') : undefined}
            onCell={can('write') ? (w, d) => setFix({ worker: w, date: d }) : undefined}
            sel={edit ? sel : undefined} onPick={pick}
            onPickRow={(wid) => toggle(days.map((d) => `${wid}|${d}`))} onPickCol={(d) => toggle(rows.map((x) => `${x.worker.id}|${d}`))} />
          {edit && sel.size > 0 && <BulkBar sel={sel} full={full} onDone={() => setSel(new Set())} />}
          <FixDay open={!!fix} onClose={() => setFix(null)} worker={fix?.worker ?? null} date={fix?.date ?? ''} />
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr>
              <th className="th sticky left-0 z-[1]">Worker</th>
              {view === 'grid' && cols.map((c) => <th key={c} className="th !px-1.5 text-center">{long ? c.slice(5) : c.slice(8)}</th>)}
              <th className="th text-right">Days</th><th className="th text-right">Hours</th>
              {isAdmin && <><th className="th text-right">Rate</th><th className="th text-right">Amount</th></>}
            </tr></thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.worker.id}>
                  <td className="td sticky left-0 bg-white"><Link to={`/workers/${x.worker.id}`} className="font-medium hover:text-brand-700">{x.worker.name}</Link><div className="text-xs text-slate-500">{x.worker.agency_name ?? 'Direct'}</div></td>
                  {view === 'grid' && cols.map((c) => <td key={c} className={cx('td !px-1.5 text-center tabular-nums', cell(x, c) === '' && 'text-slate-300')}>{cell(x, c) || '·'}</td>)}
                  <td className="td text-right tabular-nums">{x.total.days}</td>
                  <td className="td text-right tabular-nums">{x.total.hours}</td>
                  {isAdmin && <><td className="td text-right tabular-nums">{x.worker.rate}/{x.worker.rate_type === 'day' ? 'd' : 'h'}</td><td className="td text-right tabular-nums">{money(x.total.amount)}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Log() {
  const siteId = useSiteId();
  const r = useRange('today');
  const [worker, setWorker] = useState('');
  const workers = useWorkers({ site_id: siteId || undefined, status: 'all' }).data ?? [];
  const can = useCan();
  const save = useSave({ invalidate: ['punches', 'daily', 'register'] });
  const { data, isLoading } = useQuery({ queryKey: ['punches', r.range, siteId, worker], queryFn: () => api.get<any[]>(`/api/attendance/punches${qs({ ...r.range, site_id: siteId, worker_id: worker })}`) });
  const t = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <RangePicker r={r} presets={['today', 'week', 'lastweek', 'month', 'custom']} />
        <select className="input !w-auto" value={worker} onChange={(e) => setWorker(e.target.value)}><option value="">All workers</option>{workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
      </div>
      {isLoading ? <Loading /> : !data?.length ? <div className="card"><Empty title="No punches" /></div> : (
        <div className="card divide-y divide-line">
          {data.map((p) => (
            <div key={p.id} className={cx('flex items-center gap-3 px-3 py-2', p.is_deleted && 'opacity-40 line-through')}>
              {p.selfie_file ? <a href={fileUrl(p.selfie_file)} target="_blank" rel="noreferrer"><img src={fileUrl(p.selfie_file)} className="h-10 w-10 rounded object-cover" alt="" loading="lazy" /></a> : <span className="h-10 w-10 rounded bg-slate-100" />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{p.worker_name ?? `Device ID ${p.device_pin}`}</div>
                <div className="truncate text-xs text-slate-500">{[p.source === 'device' ? p.device_name ?? 'Device' : p.source === 'mobile' ? `Mobile by ${p.by_name ?? ''}` : p.source === 'import' ? 'Imported (eSSL Excel)' : `Manual by ${p.by_name ?? ''}`, p.site_name, p.distance_m != null ? `${p.distance_m} m from site` : null].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="text-right">
                <div className="text-sm tabular-nums">{t(p.punch_at)}</div>
                {p.outside_fence && <Badge className="!bg-red-50 !text-red-700">outside site</Badge>}
              </div>
              {can('write') && p.source !== 'device' && <button className="btn-ghost btn-sm" onClick={() => save.mutate({ method: 'del', url: `/api/attendance/punch/${p.id}` })} aria-label="Delete / restore"><Trash2 className="h-4 w-4" /></button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Unlinked() {
  const { data, isLoading } = useQuery({ queryKey: ['unlinked'], queryFn: () => api.get<any[]>('/api/attendance/unlinked') });
  const can = useCan();
  const addAll = useSave({ invalidate: ['unlinked', 'workers', 'daily', 'register', 'dashboard'] });
  if (isLoading) return <Loading />;
  const ready = (data ?? []).filter((u) => u.site_id).length;
  return (
    <div className="space-y-3">
      {can('write') && ready > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-brand-50 p-3 ring-1 ring-brand-200">
          <span className="flex-1 text-sm">Add all {ready} ID(s) as workers now with the machine's name — fill agency, rate and documents later.</span>
          <button className="btn-primary" disabled={addAll.isPending} onClick={() => confirm(`Create ${ready} workers from the machine IDs?`) && addAll.mutate({ method: 'post', url: '/api/attendance/unlinked/create-all' })}>Add all as workers</button>
        </div>
      )}
      <p className="text-sm text-slate-600">These IDs are on the face machine (punched, or only enrolled) but no worker has that Device ID. “Add as worker” opens the form with the ID, the name saved on the machine and the site filled in — old punches get linked when you save. No name? Devices → “Read user list” once.</p>
      {!data?.length ? <div className="card"><Empty title="All device IDs are linked" /></div> : (
        <div className="card divide-y divide-line">
          {data.map((u) => (
            <div key={u.device_pin} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <span className="w-16 font-bold">ID {u.device_pin}</span>
              <span className="flex-1 truncate">{u.device_name_on_device || '—'} <span className="text-slate-500">· {u.site_name ?? ''}</span></span>
              <span className="text-xs text-slate-500">{u.punches ? `${u.punches} punches` : 'enrolled, no punch yet'}</span>
              <Link to={`/workers/new${qs({ pin: u.device_pin, name: u.device_name_on_device ?? '', site: u.site_id ?? '' })}`} className="btn-primary btn-sm">Add as worker</Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Floating bar for bulk edit: full day / half day / custom hours / absent / back to machine, with a note. */
function BulkBar({ sel, onDone, full }: { sel: Set<string>; onDone: () => void; full?: boolean }) {
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<any>('/api/settings') });
  const dayHours = Number(settings?.attendance?.dayHours) > 0 ? Number(settings.attendance.dayHours) : 10;
  const [hours, setHours] = useState('');
  const [inT, setInT] = useState('');
  const [outT, setOutT] = useState('');
  const [note, setNote] = useState('');
  const save = useSave({ invalidate: ['register', 'daily', 'hisab', 'depart', 'payouts'], onSuccess: (r: any) => { alert(r.message); onDone(); } });
  const items = [...sel].map((k) => { const [worker_id, work_date] = k.split('|'); return { worker_id, work_date }; });
  const workers = new Set(items.map((i) => i.worker_id)).size;
  const run = (h: number | null, label: string, times?: { in_time: string; out_time: string }) => {
    if (!confirm(`${label} for ${items.length} day(s) of ${workers} worker(s)?${h === null ? '' : '\n\nMachine punches stay saved; you can undo with "Back to machine".'}`)) return;
    save.mutate({ method: 'put', url: '/api/attendance/overrides/bulk', body: { items, hours: h, note: note || null, ...times } });
  };
  const span = (() => {
    if (!inT || !outT) return null;
    const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    let x = m(outT) - m(inT);
    if (x <= 0) x += 1440;
    return Math.round((x / 60) * 100) / 100;
  })();
  return (
    <div className={cx('fixed inset-x-0 z-[45] flex justify-center px-3 print:hidden', full ? 'bottom-3' : 'bottom-16 lg:bottom-4 lg:pl-[var(--sbw,15rem)]')}>
      <div className="flex w-full max-w-5xl flex-wrap items-center gap-2 rounded-2xl bg-slate-900 px-3 py-2 text-sm text-white shadow-2xl">
        <span className="font-semibold">{items.length} day(s) · {workers} worker(s)</span>
        <button className="rounded-full bg-emerald-500 px-3 py-1 text-xs font-semibold hover:bg-emerald-400" disabled={save.isPending} onClick={() => run(dayHours, `Set full day (${dayHours} h)`)}><Check className="mr-1 inline h-3.5 w-3.5" />Full day {dayHours}h</button>
        <button className="rounded-full bg-sky-500 px-3 py-1 text-xs font-semibold hover:bg-sky-400" disabled={save.isPending} onClick={() => run(dayHours / 2, `Set half day (${dayHours / 2} h)`)}>Half day {dayHours / 2}h</button>
        <span className="flex items-center gap-1">
          <input className="w-16 rounded-full bg-white/10 px-2 py-1 text-right text-xs text-white placeholder:text-white/50 outline-none ring-1 ring-white/20 focus:ring-white/60" inputMode="decimal" placeholder="hours" value={hours} onChange={(e) => setHours(e.target.value.replace(/[^0-9.]/g, ''))} />
          <button className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold hover:bg-white/25 disabled:opacity-40" disabled={save.isPending || hours === '' || Number(hours) > 24} onClick={() => run(Number(hours), `Set ${hours} h`)}>Set</button>
        </span>
        <span className="flex items-center gap-1 rounded-full bg-white/10 py-0.5 pl-2 pr-0.5 ring-1 ring-white/20">
          <span className="text-[11px] text-white/70">IN</span>
          <input type="time" className="rounded bg-transparent px-1 text-xs text-white outline-none [color-scheme:dark]" value={inT} onChange={(e) => setInT(e.target.value)} />
          <span className="text-[11px] text-white/70">OUT</span>
          <input type="time" className="rounded bg-transparent px-1 text-xs text-white outline-none [color-scheme:dark]" value={outT} onChange={(e) => setOutT(e.target.value)} />
          <button className="rounded-full bg-violet-500 px-3 py-1 text-xs font-semibold hover:bg-violet-400 disabled:opacity-40" disabled={save.isPending || span == null} title={span != null ? `${span} h` : 'Give IN and OUT time'} onClick={() => run(span, `Set IN ${inT} → OUT ${outT} (${span} h)`, { in_time: inT, out_time: outT })}>Set IN/OUT{span != null ? ` · ${span}h` : ''}</button>
        </span>
        <button className="rounded-full bg-rose-500 px-3 py-1 text-xs font-semibold hover:bg-rose-400" disabled={save.isPending} onClick={() => run(0, 'Mark absent (0 h)')}>Absent</button>
        <button className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold hover:bg-white/25" disabled={save.isPending} onClick={() => run(null, 'Remove corrections (back to machine hours)')}><RotateCcw className="mr-1 inline h-3.5 w-3.5" />Back to machine</button>
        <input className="min-w-[140px] flex-1 rounded-full bg-white/10 px-3 py-1 text-xs text-white placeholder:text-white/50 outline-none ring-1 ring-white/20 focus:ring-white/60" placeholder="Reason / note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        {save.isPending && <Spinner />}
        <button className="ml-auto rounded-full p-1 hover:bg-white/15" onClick={onDone} aria-label="Clear selection"><X className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
