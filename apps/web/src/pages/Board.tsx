import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, IndianRupee, MessageCircle, Pencil, Phone, Plus, Printer, RefreshCw, Search, Users } from 'lucide-react';
import { addDays, fmtDate, fmtHours, todayIST } from '@afb/shared';
import { api, qs } from '@/lib/api';
import { useAgencies, useCan, useIsAdmin, useSiteId, useWorkers, type Agency } from '@/lib/hooks';
import { downloadCsv } from '@/lib/files';
import { Avatar, Donut, Timesheet, type SheetRow } from '@/components/Timesheet';
import { Empty, Loading, cx } from '@/components/ui';
import { AGENCY_BLANK, AgencyForm } from './Agencies';
import { FixDay } from './Attendance';

const DIRECT = { id: 'none', name: 'Direct workers', contact_person: 'No agency — paid by company', mobile: null, contract_type: 'attendance', work_types: [], workers: 0 } as unknown as Agency;
const weekStart = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
const wa = (m?: string | null) => (m ? `https://wa.me/${m.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}` : '');

function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold', className)}>{children}</span>;
}
function ToolBtn({ icon, children, onClick, to, danger }: { icon: ReactNode; children: ReactNode; onClick?: () => void; to?: string; danger?: boolean }) {
  const cls = cx('inline-flex items-center gap-1.5 rounded-full border bg-white px-3 py-1.5 text-xs font-medium shadow-sm transition hover:bg-slate-50', danger ? 'border-red-200 text-red-600' : 'border-slate-200 text-slate-700');
  return to ? <Link to={to} className={cls}>{icon}{children}</Link> : <button onClick={onClick} className={cls}>{icon}{children}</button>;
}

/** Agency board: agencies on the left; the chosen agency's people, verification flow and timesheet on the right. */
export default function Board() {
  const siteId = useSiteId();
  const isAdmin = useIsAdmin();
  const can = useCan();
  const nav = useNavigate();
  const qc = useQueryClient();
  const agencies = useAgencies();
  const today = todayIST();
  const daily = useQuery({ queryKey: ['daily', today, siteId, ''], queryFn: () => api.get<any[]>(`/api/attendance/daily${qs({ date: today, site_id: siteId })}`) });
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState('');
  const [tab, setTab] = useState<'timesheet' | 'workers' | 'today'>('timesheet');
  const [from, setFrom] = useState(weekStart(today));
  const [span, setSpan] = useState<7 | 14 | 31>(7);
  const [fix, setFix] = useState<{ w: any; date: string } | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const [tq, setTq] = useState('');
  const [tType, setTType] = useState('');
  const [tShow, setTShow] = useState<'all' | 'present' | 'missing' | 'absent'>('all');

  const stats = useMemo(() => {
    const m = new Map<string, { total: number; present: number }>();
    for (const r of daily.data ?? []) {
      const k = r.agency_id ?? 'none';
      const v = m.get(k) ?? { total: 0, present: 0 };
      if (r.status === 'active') v.total += 1;
      if (r.day) v.present += 1;
      m.set(k, v);
    }
    return m;
  }, [daily.data]);
  const list = useMemo(() => {
    const all = [...(agencies.data ?? [])];
    if (stats.has('none')) all.push(DIRECT);
    return all.filter((a) => !q || `${a.name} ${a.contact_person ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  }, [agencies.data, stats, q]);
  const sel = list.find((a) => a.id === selId) ?? list[0];
  const agencyId = sel?.id ?? '';

  const to = addDays(from, span - 1);
  const workers = useWorkers({ site_id: siteId || undefined, agency_id: agencyId || undefined });
  const sheet = useQuery({ queryKey: ['register', { from, to }, siteId, agencyId], enabled: !!agencyId, queryFn: () => api.get<SheetRow[]>(`/api/attendance/register${qs({ from, to, site_id: siteId, agency_id: agencyId })}`) });
  const todayRows = (daily.data ?? []).filter((r) => (r.agency_id ?? 'none') === agencyId);

  if (agencies.isLoading) return <Loading />;
  const ws = workers.data ?? [];
  const count = { all: ws.length, submitted: ws.filter((w) => w.police_status !== 'pending').length, approved: ws.filter((w) => w.police_status === 'approved').length, face: ws.filter((w) => w.has_face).length, present: todayRows.filter((r) => r.day).length };
  const allRows = (sheet.data ?? []).filter((r) => r.days.length || ws.some((w) => w.id === r.worker.id));
  const typesInSheet = [...new Set(allRows.map((r) => r.worker.work_type).filter(Boolean))] as string[];
  const rows = allRows.filter((r) => {
    const s = tq.trim().toLowerCase();
    if (s && !`${r.worker.name} ${r.worker.code} ${(r.worker as any).device_pin ?? ''}`.toLowerCase().includes(s)) return false;
    if (tType && r.worker.work_type !== tType) return false;
    if (tShow === 'present' && !r.days.length) return false;
    if (tShow === 'absent' && r.days.length) return false;
    if (tShow === 'missing' && !r.days.some((d) => d.missingOut)) return false;
    return true;
  });
  const refresh = () => qc.invalidateQueries();
  const exportSheet = () => downloadCsv(`timesheet-${sel?.name ?? ''}-${from}-${to}.csv`, rows.map((r) => ({ device_pin: (r.worker as any).device_pin ?? '', code: r.worker.code, name: r.worker.name, work: r.worker.work_type ?? '', ...Object.fromEntries(r.days.map((d) => [d.date, `${d.first ?? ''}-${d.last ?? ''} (${d.hours}h)`])), days: r.total.days, hours: r.total.hours })) as any,
    [{ key: 'device_pin', label: 'Device ID' }, { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'work', label: 'Work' }, ...Array.from({ length: span }, (_, i) => addDays(from, i)).map((d) => ({ key: d, label: fmtDate(d) })), { key: 'days', label: 'Days' }, { key: 'hours', label: 'Hours' }]);

  const steps: [string, number, string][] = [
    ['Workers', count.all, 'bg-brand-600 text-white'],
    ['Police submitted', count.submitted, count.submitted === count.all && count.all ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-50 text-slate-700'],
    ['Police approved', count.approved, count.approved === count.all && count.all ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-50 text-slate-700'],
    ['Face registered', count.face, count.face === count.all && count.all ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-50 text-slate-700'],
    ['Present today', count.present, count.present ? 'bg-emerald-600 text-white' : 'bg-slate-50 text-slate-700'],
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)] print:block">
      <style>{'@media print { @page { size: A4 landscape; margin: 8mm } }'}</style>
      {/* ---------- agencies ---------- */}
      <aside className="flex flex-col rounded-2xl bg-white p-3 shadow-fluent lg:sticky lg:top-14 lg:h-[calc(100vh-4.5rem)] print:hidden">
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 className="text-lg font-bold">Agencies</h2>
          {isAdmin && <button className="rounded-full p-1.5 text-brand-700 hover:bg-brand-50" onClick={() => setEdit({ ...AGENCY_BLANK })} aria-label="New agency"><Plus className="h-4 w-4" /></button>}
        </div>
        <label className="mb-3 flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-sm"><Search className="h-4 w-4 text-slate-400" /><input className="w-full bg-transparent outline-none" placeholder="Search agency" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {!list.length && <Empty icon={<Users className="h-8 w-8" />} title="No agencies" />}
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:flex-1 lg:flex-col lg:overflow-y-auto lg:overflow-x-visible [scrollbar-width:thin]">
          {list.map((a) => {
            const st = stats.get(a.id) ?? { total: a.workers, present: 0 };
            const on = a.id === agencyId;
            return (
              <div key={a.id} onClick={() => setSelId(a.id)} role="button" className={cx('relative min-w-[250px] shrink-0 cursor-pointer rounded-xl border px-3 py-2.5 transition lg:min-w-0', on ? 'border-brand-300 bg-brand-50 shadow-fluent before:absolute before:inset-y-3 before:left-0 before:w-1 before:rounded-r before:bg-brand-600' : 'border-slate-100 bg-white hover:border-slate-200 hover:bg-slate-50')}>
                <div className="flex items-center gap-2.5">
                  <Avatar name={a.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold leading-tight text-slate-900">{a.name}</div>
                    <div className="truncate text-[11.5px] text-slate-500">{a.contact_person ?? '—'}</div>
                  </div>
                  <div className="text-right leading-tight">
                    <div className="text-sm font-bold tabular-nums text-slate-900">{st.present}<span className="text-xs font-medium text-slate-400">/{st.total}</span></div>
                    <div className="text-[10px] text-slate-500">present</div>
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  {a.contract_type === 'lumpsum' && <Pill className="bg-amber-100 text-amber-800">Lumpsum</Pill>}
                  {a.work_types?.[0] && <Pill className="max-w-[110px] truncate bg-slate-100 text-slate-600">{a.work_types[0].name}</Pill>}
                  {a.mobile && (
                    <span className="ml-auto flex gap-1" onClick={(e) => e.stopPropagation()}>
                      <a href={`tel:${a.mobile}`} title="Call" className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-brand-700 ring-1 ring-slate-200 hover:bg-brand-50"><Phone className="h-3.5 w-3.5" /></a>
                      <a href={wa(a.mobile)} target="_blank" rel="noreferrer" title="WhatsApp" className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-emerald-700 ring-1 ring-slate-200 hover:bg-emerald-50"><MessageCircle className="h-3.5 w-3.5" /></a>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {sel && (
        <section className="min-w-0 space-y-4">
          {/* ---------- header ---------- */}
          <div className="rounded-2xl bg-gradient-to-br from-brand-50 to-white p-4 shadow-fluent print:hidden">
            <div className="mb-4 flex flex-wrap gap-1.5">
              <ToolBtn icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={refresh}>Refresh</ToolBtn>
              {can('write') && <ToolBtn icon={<Plus className="h-3.5 w-3.5" />} to="/workers/new">New worker</ToolBtn>}
              <ToolBtn icon={<Download className="h-3.5 w-3.5" />} onClick={exportSheet}>Export timesheet</ToolBtn>
              <ToolBtn icon={<Printer className="h-3.5 w-3.5" />} onClick={() => { setTab('timesheet'); setTimeout(() => window.print(), 150); }}>Print timesheet</ToolBtn>
              {isAdmin && sel.id !== 'none' && <ToolBtn icon={<IndianRupee className="h-3.5 w-3.5" />} to={`/payouts/statement${qs({ from, to, site_id: siteId, agency_id: sel.id })}`}>Bill</ToolBtn>}
              {isAdmin && sel.id !== 'none' && <ToolBtn icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit({ ...AGENCY_BLANK, ...Object.fromEntries(Object.entries(sel).map(([k, v]) => [k, v ?? (k === 'license_file' ? null : '')])), work_type_ids: sel.work_types.map((t) => t.id) })}>Edit</ToolBtn>}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Avatar name={sel.name} size={52} />
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-xl font-bold text-slate-900 sm:text-2xl">{sel.name}</h1>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {sel.work_types.map((t) => <Pill key={t.id} className="bg-amber-100 text-amber-900">{t.name}</Pill>)}
                  <Pill className="bg-white text-slate-600 ring-1 ring-slate-200">{sel.contract_type === 'lumpsum' ? 'Lumpsum work' : 'Paid by attendance'}</Pill>
                  {sel.license_no && <Pill className="bg-white text-slate-600 ring-1 ring-slate-200">Licence {sel.license_no}</Pill>}
                </div>
              </div>
              <div className="text-right text-xs text-slate-500">Contact<div className="text-sm font-semibold text-slate-800">{sel.contact_person ?? '—'}</div>{sel.mobile}</div>
            </div>
            {/* verification flow: equal steps, number on top */}
            <div className="mt-4 grid grid-cols-5 gap-1.5 rounded-2xl bg-white/80 p-1.5 ring-1 ring-slate-100 max-sm:flex max-sm:overflow-x-auto">
              {steps.map(([label, n, cls], i) => (
                <div key={label} className={cx('relative flex min-w-[112px] flex-col items-center justify-center rounded-xl px-2 py-2 text-center', cls)}>
                  <span className="text-lg font-bold leading-none tabular-nums">{n}</span>
                  <span className="mt-1 text-[11px] font-medium leading-tight opacity-90">{label}</span>
                  {i < steps.length - 1 && <ChevronRight className="absolute -right-[11px] top-1/2 z-[1] h-4 w-4 -translate-y-1/2 rounded-full bg-white text-slate-400 shadow-sm max-sm:hidden" />}
                </div>
              ))}
            </div>
            <div className="mt-3 inline-flex gap-1 rounded-full bg-white p-1 ring-1 ring-slate-200">
              {(['timesheet', 'workers', 'today'] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)} className={cx('rounded-full px-4 py-1.5 text-xs font-semibold transition', tab === t ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>{t === 'timesheet' ? 'Timesheet' : t === 'workers' ? `Workers (${ws.length})` : 'Today'}</button>
              ))}
            </div>
          </div>

          {/* ---------- body ---------- */}
          {tab === 'timesheet' && (
            <div className="rounded-2xl bg-white p-4 shadow-fluent print:p-0 print:shadow-none">
              <div className="mb-1 hidden print:block"><div className="text-lg font-bold">{sel.name}</div><div className="text-xs text-slate-600">{[sel.contact_person, sel.mobile].filter(Boolean).join(' · ')}</div></div>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h3 className="mr-auto text-base font-bold">Timesheet <span className="text-sm font-normal text-slate-500">{fmtDate(from)} – {fmtDate(to)}</span></h3>
                <button className="rounded-full p-1.5 ring-1 ring-slate-200 hover:bg-slate-50 print:hidden" onClick={() => setFrom(addDays(from, -span))} aria-label="Previous"><ChevronLeft className="h-4 w-4" /></button>
                <button className="rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-slate-200 hover:bg-slate-50 print:hidden" onClick={() => setFrom(span === 7 ? weekStart(today) : addDays(today, -(span - 1)))}>Today</button>
                <button className="rounded-full p-1.5 ring-1 ring-slate-200 hover:bg-slate-50 print:hidden" onClick={() => setFrom(addDays(from, span))} aria-label="Next"><ChevronRight className="h-4 w-4" /></button>
                <select className="rounded-full border border-slate-200 px-3 py-1 text-xs print:hidden" value={span} onChange={(e) => { const n = Number(e.target.value) as 7 | 14 | 31; setSpan(n); if (n === 31) setFrom(`${today.slice(0, 8)}01`); }}>
                  <option value={7}>Week</option><option value={14}>2 weeks</option><option value={31}>Month</option>
                </select>
              </div>
              <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
                <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-sm"><Search className="h-4 w-4 text-slate-400" /><input className="w-full bg-transparent outline-none" placeholder="Name, code or device ID" value={tq} onChange={(e) => setTq(e.target.value)} /></label>
                {typesInSheet.length > 1 && <select className="rounded-full border border-slate-200 px-3 py-1.5 text-xs" value={tType} onChange={(e) => setTType(e.target.value)}><option value="">All work types</option>{typesInSheet.map((t) => <option key={t}>{t}</option>)}</select>}
                <div className="inline-flex gap-1 rounded-full bg-slate-100 p-1">
                  {([['all', 'All'], ['present', 'Came'], ['missing', 'OUT missing'], ['absent', 'Absent all period']] as const).map(([v, l]) => (
                    <button key={v} onClick={() => setTShow(v)} className={cx('rounded-full px-3 py-1 text-xs font-semibold', tShow === v ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600')}>{l}</button>
                  ))}
                </div>
                <span className="text-xs text-slate-500">{rows.length} of {allRows.length}</span>
              </div>
              {sheet.isLoading ? <Loading /> : !rows.length ? <Empty title="No workers / attendance in this period" /> : (
                <Timesheet rows={rows} from={from} to={to} onCell={can('write') ? (w, date) => setFix({ w, date }) : undefined} />
              )}
              <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500 print:hidden">
                <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded bg-emerald-200" /> IN → OUT</span>
                <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded bg-amber-200" /> OUT missing (tap to fix)</span>
                <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded bg-brand-200" /> Hours set by hand</span>
              </div>
            </div>
          )}

          {tab === 'workers' && (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 print:hidden">
              {ws.map((w) => (
                <button key={w.id} onClick={() => nav(`/workers/${w.id}`)} className="flex items-center gap-3 rounded-xl bg-white p-3 text-left shadow-fluent hover:shadow-fluent8">
                  <Avatar name={w.name} file={w.photo_file} size={42} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{w.name}</div>
                    <div className="truncate text-xs text-slate-500">{[w.code, w.work_type, w.device_pin ? `ID ${w.device_pin}` : null].filter(Boolean).join(' · ')}</div>
                    <div className="mt-1 flex gap-1">
                      <Pill className={w.police_status === 'approved' ? 'bg-emerald-100 text-emerald-800' : w.police_status === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}>Police {w.police_status}</Pill>
                      {isAdmin && <Pill className="bg-slate-100 text-slate-700">₹{Number(w.rate)}/{w.rate_type === 'day' ? 'day' : 'hr'}</Pill>}
                    </div>
                  </div>
                </button>
              ))}
              {!ws.length && <div className="rounded-xl bg-white p-6 shadow-fluent"><Empty title="No workers" /></div>}
            </div>
          )}

          {/* ---------- today + charts ---------- */}
          <div className={cx('grid gap-4 xl:grid-cols-[1fr_320px] print:hidden', tab === 'today' ? '' : 'hidden lg:grid')}>
            <div className="overflow-x-auto rounded-2xl bg-white p-4 shadow-fluent">
              <h3 className="mb-2 text-base font-bold">Today's activity <span className="text-sm font-normal text-slate-500">{fmtDate(today, true)}</span></h3>
              <table className="w-full text-sm">
                <thead><tr className="bg-slate-50 text-left text-xs text-slate-500"><th className="rounded-l-lg px-3 py-2 font-medium">Worker</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">IN</th><th className="px-3 py-2 font-medium">OUT</th><th className="rounded-r-lg px-3 py-2 text-right font-medium">Hours</th></tr></thead>
                <tbody>
                  {todayRows.filter((r) => r.status === 'active' || r.day).map((r) => {
                    const st = !r.day ? ['Absent', 'bg-slate-100 text-slate-600'] : r.day.missingOut ? ['Working', 'bg-sky-100 text-sky-800'] : ['Done', 'bg-emerald-100 text-emerald-800'];
                    return (
                      <tr key={r.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-3 py-2"><Link to={`/workers/${r.id}`} className="font-medium hover:text-brand-700">{r.name}</Link><div className="text-xs text-slate-500">{r.work_type ?? r.code}</div></td>
                        <td className="px-3 py-2"><Pill className={st[1]}>{st[0]}</Pill></td>
                        <td className="px-3 py-2 tabular-nums">{r.day?.first ?? '—'}</td>
                        <td className="px-3 py-2 tabular-nums">{r.day?.last ?? '—'}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.day ? fmtHours(r.day.hours) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!todayRows.length && <Empty title="No workers" />}
            </div>
            <div className="rounded-2xl bg-white p-4 shadow-fluent">
              <h3 className="mb-4 text-base font-bold">Status</h3>
              <div className="flex justify-around">
                <Donut value={count.present} total={count.all} color="#0E7A4E" label="Present today" />
                <Donut value={count.approved} total={count.all} color="#B45309" label="Police approved" />
              </div>
            </div>
          </div>
        </section>
      )}
      {fix && <FixDay open onClose={() => setFix(null)} worker={fix.w} date={fix.date} />}
      {edit && <AgencyForm value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
