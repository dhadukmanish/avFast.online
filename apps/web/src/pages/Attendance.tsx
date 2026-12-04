import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { dateRange, fmtDate, fmtHours, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { fileUrl, useAgencies, useCan, useIsAdmin, useSiteId, useWorkers } from '@/lib/hooks';
import { downloadCsv } from '@/lib/files';
import { DateInput } from '@/components/DateInput';
import { RangePicker, useRange } from '@/components/RangePicker';
import { Empty, Loading, Modal, SearchBox, Tabs, cx, Badge } from '@/components/ui';
import { Avatar, Timesheet } from '@/components/Timesheet';

type Tab = 'daily' | 'register' | 'log' | 'unlinked';

export default function Attendance() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Tab) || 'daily';
  return (
    <div>
      <Tabs value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} tabs={[{ value: 'daily', label: 'Day' }, { value: 'register', label: 'Register / report' }, { value: 'log', label: 'Punch log' }, { value: 'unlinked', label: 'Unlinked IDs' }]} />
      {tab === 'daily' && <Daily />}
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

function Daily() {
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

function Register() {
  const siteId = useSiteId();
  const r = useRange('month');
  const [agency, setAgency] = useState('');
  const [view, setView] = useState<'summary' | 'grid'>('summary');
  const isAdmin = useIsAdmin();
  const { data, isLoading } = useQuery({ queryKey: ['register', r.range, siteId, agency], queryFn: () => api.get<any[]>(`/api/attendance/register${qs({ ...r.range, site_id: siteId, agency_id: agency })}`) });
  const rows = (data ?? []).filter((x) => x.days.length);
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
  const exportCsv = () => {
    const out = rows.map((x) => ({ code: x.worker.code, name: x.worker.name, agency: x.worker.agency_name ?? '', site: x.worker.site_name ?? '', days: x.total.days, hours: x.total.hours, rate: x.worker.rate ?? '', rate_type: x.worker.rate_type, amount: x.total.amount ?? '', ...Object.fromEntries(cols.map((c) => [c, cell(x, c)])) }));
    downloadCsv(`attendance-${r.range.from}-${r.range.to}.csv`, out, [
      { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'agency', label: 'Agency' }, { key: 'site', label: 'Site' },
      ...cols.map((c) => ({ key: c, label: long ? c : fmtDate(c) })), { key: 'days', label: 'Days' }, { key: 'hours', label: 'Hours' },
      ...(isAdmin ? [{ key: 'rate', label: 'Rate' }, { key: 'rate_type', label: 'Per' }, { key: 'amount', label: 'Amount' }] : []),
    ]);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <RangePicker r={r} />
        <AgencySelect value={agency} onChange={setAgency} />
        <select className="input !w-auto" value={view} onChange={(e) => setView(e.target.value as 'summary' | 'grid')}><option value="summary">Summary</option><option value="grid">{long ? 'Month grid' : 'Timesheet (IN / OUT)'}</option></select>
        <button className="btn-secondary" onClick={exportCsv}>Export Excel (CSV)</button>
        <button className="btn-secondary" onClick={() => window.print()}>Print</button>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="card p-3"><div className="text-xs text-slate-500">Workers</div><div className="text-lg font-bold">{rows.length}</div></div>
        <div className="card p-3"><div className="text-xs text-slate-500">Man-days / hours</div><div className="text-lg font-bold">{totals.days} / {fmtHours(totals.hours)}</div></div>
        {isAdmin && <div className="card p-3"><div className="text-xs text-slate-500">Amount</div><div className="text-lg font-bold">{money(totals.amount)}</div></div>}
      </div>
      {isLoading ? <Loading /> : !rows.length ? <div className="card"><Empty title="No attendance in this period" /></div> : view === 'grid' && !long ? (
        <Timesheet rows={rows} from={r.range.from} to={r.range.to} />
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
                <div className="truncate text-xs text-slate-500">{[p.source === 'device' ? p.device_name ?? 'Device' : p.source === 'mobile' ? `Mobile by ${p.by_name ?? ''}` : `Manual by ${p.by_name ?? ''}`, p.site_name, p.distance_m != null ? `${p.distance_m} m from site` : null].filter(Boolean).join(' · ')}</div>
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
