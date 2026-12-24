import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Download, Eye, IndianRupee, Printer, Tag, Users } from 'lucide-react';
import { dateRange, fmtDate, money, todayIST } from '@afb/shared';
import { api, qs } from '@/lib/api';
import { useSiteId } from '@/lib/hooks';
import { n2 } from '@/lib/payout';
import { chip, tone } from '@/lib/tones';
import { downloadCsv } from '@/lib/files';
import { DataTable, type Column } from '@/components/DataTable';
import { Empty, Loading, cx } from '@/components/ui';
import { GroupDialog } from '@/components/GroupDialog';
import { AttendanceView, PaySummary, RateDialog, type Row } from './Depart';
import { WorkerCard } from './WorkerCard';

const sumBy = (rows: Row[], f: (r: Row) => number) => rows.reduce((s, r) => s + (Number(f(r)) || 0), 0);
const monthOptions = () => { const out: { v: string; l: string }[] = []; const t = todayIST(); for (let i = 0; i < 12; i++) { const d = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1 - i, 1)); out.push({ v: d.toISOString().slice(0, 7), l: d.toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) }); } return out; };
const dash = <span className="text-slate-300">—</span>;
const WD = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/**
 * Depart register: every worker of the Depart agencies in one industry-style grid — attendance, earned, paid, balance.
 * Group by any column (drag the header), quick search, column chooser, totals, day columns for one month, export.
 */
export default function DepartRegister() {
  const siteId = useSiteId();
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const [agencyId, setAgencyId] = useState('');
  const [onlyDue, setOnlyDue] = useState(false);
  const [dayCols, setDayCols] = useState(true);
  const [grp, setGrp] = useState('');
  const [grpDlg, setGrpDlg] = useState(false);
  const q = useQuery({ queryKey: ['depart', month, siteId, agencyId], queryFn: () => api.get<{ day_hours: number; months: { from: string; to: string; label: string }[]; from: string; to: string; rows: Row[] }>(`/api/depart${qs({ month, site_id: siteId, agency_id: agencyId })}`) });
  const all = useQuery({ queryKey: ['depart-agencies'], queryFn: () => api.get<any[]>('/api/depart/agencies') });
  const [sel, setSel] = useState<string[]>([]);
  const [visible, setVisible] = useState<Row[]>([]);
  const [pay, setPay] = useState<Row[] | null>(null);
  const [att, setAtt] = useState<Row[] | null>(null);
  const [rate, setRate] = useState<Row[] | null>(null);
  const [card, setCard] = useState<Row | null>(null);
  useEffect(() => setSel([]), [month, agencyId, siteId]);
  const dh = q.data?.day_hours ?? 10;
  const groups = [...new Set((q.data?.rows ?? []).map((w) => w.group_name).filter(Boolean) as string[])].sort();
  const rows = (q.data?.rows ?? []).filter((w) => !onlyDue || w.balance > 0).filter((w) => !grp || (grp === '__none' ? !w.group_name : w.group_name === grp));
  const picked = rows.filter((w) => sel.includes(w.id));
  const today = todayIST();
  // Day columns only for one month (all months would be too wide).
  const days = month && dayCols && q.data ? dateRange(q.data.from, q.data.to > today ? today : q.data.to) : [];

  const cols: Column<Row>[] = useMemo(() => [
    {
      key: 'act', header: 'Detail', groupable: false,
      cell: (w) => (
        <span className="flex items-center gap-1.5 text-slate-500" onClick={(e) => e.stopPropagation()}>
          <button title="View attendance" className="hover:text-brand-700" onClick={() => setAtt([w])}><Eye className="h-4 w-4" /></button>
          <button title="Pay" className="hover:text-emerald-700 disabled:opacity-30" disabled={!(w.balance > 0)} onClick={() => setPay([w])}><IndianRupee className="h-4 w-4" /></button>
          <button title="Set rate" className="hover:text-sky-700" onClick={() => setRate([w])}><Tag className="h-4 w-4" /></button>
        </span>
      ),
    },
    { key: 'pin', header: 'ID', className: 'text-center', cell: (w) => (w.device_pin ? <span className="inline-block min-w-[2rem] rounded bg-slate-800 px-1.5 text-center text-[11px] font-bold text-white">{w.device_pin}</span> : ''), sort: (w) => Number(w.device_pin) || 1e9, text: (w) => w.device_pin ?? '', groupable: false },
    { key: 'name', header: 'Name', cell: (w) => <button className="text-left font-semibold text-brand-800 hover:underline" title="Open pay history and attendance" onClick={(e) => { e.stopPropagation(); setCard(w); }}>{w.name} <span className="text-[10px] font-normal text-slate-400">{w.code}</span></button>, sort: (w) => w.name, text: (w) => w.name, groupable: false },
    { key: 'gender', header: 'M/F', className: 'text-center', cell: (w) => (w.gender ? <span className={cx('rounded px-1 text-[10px] font-bold', w.gender === 'female' ? 'bg-pink-50 text-pink-700' : 'bg-sky-50 text-sky-700')}>{w.gender === 'female' ? 'F' : 'M'}</span> : dash), sort: (w) => w.gender ?? '', text: (w) => (w.gender === 'female' ? 'F' : w.gender ? 'M' : '') },
    { key: 'agency', header: 'Agency', cell: (w) => <span className={cx(chip, tone(w.agency_name))}>{w.agency_name}</span>, sort: (w) => w.agency_name, text: (w) => w.agency_name },
    { key: 'group', header: 'Group', cell: (w) => (w.group_name ? <span className={cx(chip, tone(w.group_name))}>{w.group_name}</span> : dash), sort: (w) => w.group_name ?? '', text: (w) => w.group_name ?? '' },
    { key: 'mobile', header: 'Mobile', cell: (w) => w.mobile || dash, text: (w) => w.mobile ?? '', hidden: true, groupable: false },
    { key: 'today', header: 'Today', className: 'text-center', cell: (w) => (w.today ? <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-semibold', w.today.out ? 'bg-slate-100 text-slate-600' : 'bg-emerald-50 text-emerald-700')} title={`IN ${w.today.in}${w.today.out ? ` · OUT ${w.today.out}` : ''}`}>{w.today.out ? `${w.today.in}–${w.today.out}` : `IN ${w.today.in}`}</span> : <span className="text-[10px] text-slate-400">absent</span>), text: (w) => (w.today ? (w.today.out ? 'Out' : 'In') : 'Absent'), sort: (w) => (w.today ? (w.today.out ? 1 : 2) : 0) },
    { key: 'last', header: 'Last punch', cell: (w) => (w.last_punch ? fmtDate(w.last_punch) : dash), sort: (w) => w.last_punch ?? '', text: (w) => (w.last_punch ? fmtDate(w.last_punch) : ''), groupable: false },
    { key: 'rate', header: 'Rate', className: 'text-right', cell: (w) => <span className="rounded bg-sky-50 px-1.5 font-semibold text-sky-800" title={w.rate_hist.length ? w.rate_hist.map((h) => `₹${h.rate} from ${fmtDate(h.from)}`).join('\n') : undefined}>₹{w.rate}/{w.basis === 'hour' ? 'hr' : 'day'}</span>, sort: (w) => w.rate, text: (w) => w.rate },
    { key: 'present', header: 'Present', className: 'text-right', cell: (w) => <b className="text-emerald-800">{w.present}</b>, sort: (w) => w.present, total: (x) => sumBy(x, (w) => w.present), groupable: false },
    { key: 'hours', header: 'Hours', className: 'text-right', cell: (w) => n2(w.hours), sort: (w) => w.hours, total: (x) => n2(sumBy(x, (w) => w.hours)), groupable: false },
    { key: 'days', header: `Days ÷${dh}`, className: 'text-right', cell: (w) => <span className="rounded bg-brand-50 px-1.5 font-bold text-brand-800">{n2(w.days)}</span>, sort: (w) => w.days, total: (x) => n2(sumBy(x, (w) => w.days)), groupable: false },
    { key: 'ot', header: 'OT hrs', className: 'text-right', cell: (w) => (w.ot ? <span className="text-violet-700">{n2(w.ot)}</span> : dash), sort: (w) => w.ot, total: (x) => n2(sumBy(x, (w) => w.ot)), groupable: false },
    { key: 'short', header: 'Short hrs', className: 'text-right', cell: (w) => (w.short ? <span className="text-[#B10E1C]">{n2(w.short)}</span> : dash), sort: (w) => w.short, total: (x) => n2(sumBy(x, (w) => w.short)), groupable: false, hidden: true },
    { key: 'miss', header: 'Miss punch', className: 'text-right', cell: (w) => (w.miss_ok + w.miss_absent ? <span className="text-amber-700">{w.miss_ok + w.miss_absent}</span> : dash), sort: (w) => w.miss_ok + w.miss_absent, total: (x) => sumBy(x, (w) => w.miss_ok + w.miss_absent), groupable: false },
    ...days.map((d): Column<Row> => {
      const wd = new Date(`${d}T00:00:00`).getDay();
      return {
        key: `d${d}`, header: <span className={cx('block text-center leading-tight', wd === 0 && 'text-amber-300', d === today && 'rounded bg-white/20 px-0.5')}>{Number(d.slice(8))}<span className="block text-[9px] font-normal opacity-70">{WD[wd]}</span></span>,
        className: cx('!px-1 text-center', wd === 0 && 'bg-amber-50/50'), groupable: false,
        text: (w) => w.att[d] ?? '',
        cell: (w) => {
          const h = w.att[d];
          const raw = w.raw[d];
          if (!h && !raw) return <span className="text-[10px] text-slate-300">{d <= today ? 'A' : ''}</span>;
          const full = h >= dh;
          return <span title={raw ? `${fmtDate(d)} · ${raw}` : fmtDate(d)} className={cx('inline-block min-w-[26px] rounded px-0.5 text-[11px] font-semibold', raw?.includes('no OUT') ? 'bg-amber-100 text-amber-800' : full ? 'bg-emerald-100 text-emerald-800' : h ? 'bg-sky-50 text-sky-800' : 'bg-red-50 text-red-700')}>{h ? n2(h) : '0'}</span>;
        },
        total: (x) => <span className="text-[10px]">{x.filter((w) => w.att[d]).length || ''}</span>,
      };
    }),
    { key: 'earned', header: 'Earned', className: 'text-right', cell: (w) => money(w.earned), sort: (w) => w.earned, total: (x) => money(sumBy(x, (w) => w.earned)), groupable: false },
    { key: 'paid', header: 'Paid', className: 'text-right', cell: (w) => (w.paid ? <span className="rounded bg-emerald-50 px-1.5 font-semibold text-[#0E700E]">{money(w.paid)}</span> : dash), sort: (w) => w.paid, total: (x) => money(sumBy(x, (w) => w.paid)), groupable: false },
    { key: 'lastpaid', header: 'Last paid', cell: (w) => (w.last_paid ? fmtDate(w.last_paid) : dash), sort: (w) => w.last_paid ?? '', groupable: false, hidden: true },
    { key: 'bal', header: 'Remaining', className: 'text-right', cell: (w) => <b className={cx('rounded px-1.5', w.balance > 0 ? 'bg-red-50 text-[#B10E1C]' : 'bg-emerald-50 text-[#0E700E]')}>{money(w.balance)}</b>, sort: (w) => w.balance, total: (x) => <span className="text-[#B10E1C]">{money(sumBy(x, (w) => w.balance))}</span>, groupable: false },
    { key: 'status', header: 'Status', cell: (w) => (w.balance <= 0 ? <span className="rounded bg-emerald-50 px-1.5 text-[11px] font-semibold text-emerald-700">Paid</span> : w.paid > 0 ? <span className="rounded bg-amber-50 px-1.5 text-[11px] font-semibold text-amber-800">Part paid</span> : <span className="rounded bg-red-50 px-1.5 text-[11px] font-semibold text-red-700">Unpaid</span>), text: (w) => (w.balance <= 0 ? 'Paid' : w.paid > 0 ? 'Part paid' : 'Unpaid'), sort: (w) => (w.balance <= 0 ? 2 : w.paid > 0 ? 1 : 0) },
    { key: 'due', header: 'Due months', cell: (w) => (w.due_months.length ? <span className="flex gap-1">{w.due_months.map((m) => <span key={m} className="rounded bg-amber-50 px-1.5 text-[11px] text-amber-800">{m}</span>)}</span> : dash), text: (w) => w.due_months.join(' ') },
  ], [days.join(','), dh, today]);

  const v = visible.length || !rows.length ? visible : rows;
  const stats = [
    ['Workers', String(v.length)],
    ['Present today', String(v.filter((w) => w.today).length)],
    ['Days', n2(sumBy(v, (w) => w.days))],
    ['Hours', n2(sumBy(v, (w) => w.hours))],
    ['OT hrs', n2(sumBy(v, (w) => w.ot))],
    ['Earned', money(sumBy(v, (w) => w.earned))],
    ['Paid', money(sumBy(v, (w) => w.paid))],
    ['Remaining', money(sumBy(v, (w) => w.balance))],
  ];
  const exportCsv = () => downloadCsv(`depart-register-${month || 'all'}.csv`, v.map((w) => ({
    pin: w.device_pin, name: w.name, gender: w.gender, agency: w.agency_name, mobile: w.mobile, rate: w.rate, present: w.present, hours: w.hours, days: w.days, ot: w.ot, miss: w.miss_ok + w.miss_absent,
    ...Object.fromEntries(days.map((d) => [d, w.att[d] ?? ''])), earned: w.earned, paid: w.paid, balance: w.balance, last_paid: w.last_paid, due: w.due_months.join(' '),
  })), [
    { key: 'pin', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'gender', label: 'Gender' }, { key: 'agency', label: 'Agency' }, { key: 'mobile', label: 'Mobile' }, { key: 'rate', label: 'Rate' },
    { key: 'present', label: 'Present' }, { key: 'hours', label: 'Hours' }, { key: 'days', label: 'Days' }, { key: 'ot', label: 'OT hrs' }, { key: 'miss', label: 'Miss punch' },
    ...days.map((d) => ({ key: d, label: fmtDate(d).slice(0, 5) })),
    { key: 'earned', label: 'Earned' }, { key: 'paid', label: 'Paid' }, { key: 'balance', label: 'Remaining' }, { key: 'last_paid', label: 'Last paid' }, { key: 'due', label: 'Due months' },
  ]);
  const payBtn = <button className="btn-primary btn-sm" disabled={!picked.some((w) => w.balance > 0)} onClick={() => setPay(picked.filter((w) => w.balance > 0))}><IndianRupee className="h-4 w-4" /> Pay {picked.length ? `${picked.length} · ${money(sumBy(picked, (w) => Math.max(0, w.balance)))}` : ''}</button>;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-fluent print:hidden">
        <select className="input !w-auto min-w-[190px] font-semibold" value={agencyId} onChange={(e) => setAgencyId(e.target.value)}>
          <option value="">All Depart agencies</option>
          {(all.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select className="input !w-auto font-semibold" value={month} onChange={(e) => setMonth(e.target.value)}>
          <option value="">All months — still to pay</option>
          {monthOptions().map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
        </select>
        <select className="input !w-auto" value={grp} onChange={(e) => setGrp(e.target.value)}><option value="">All groups</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}<option value="__none">No group</option></select>
        <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} /> Only with remaining</label>
        {month && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={dayCols} onChange={(e) => setDayCols(e.target.checked)} /> Day columns</label>}
        <span className="ml-auto flex flex-wrap gap-1.5">
          <button className="btn-secondary btn-sm" onClick={() => setAtt(picked.length ? picked : v)}><CalendarDays className="h-4 w-4" /> View attendance{picked.length ? ` (${picked.length})` : ''}</button>
          <button className="btn-sm inline-flex items-center gap-1.5 rounded-md bg-amber-300 px-2.5 font-bold text-amber-950 hover:bg-amber-400 disabled:opacity-50" disabled={!picked.length} title="Tick workers, then give them a group name" onClick={() => setGrpDlg(true)}><Users className="h-4 w-4" /> Group{picked.length ? ` (${picked.length})` : ''}</button>
          <button className="btn-secondary btn-sm" disabled={!picked.length} onClick={() => setRate(picked)}><Tag className="h-4 w-4" /> Set rate{picked.length ? ` (${picked.length})` : ''}</button>
          <button className="btn-secondary btn-sm" onClick={exportCsv}><Download className="h-4 w-4" /> Excel</button>
          <button className="btn-secondary btn-sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
          {payBtn}
        </span>
      </div>
      {/* Summary bar, for what is shown after filters */}
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 rounded-xl bg-white px-3 py-2 text-sm shadow-fluent">
        {stats.map(([k, x]) => <span key={k} className="whitespace-nowrap text-slate-600">{k} : <b className={cx('tabular-nums', k === 'Remaining' ? 'text-[#B10E1C]' : k === 'Paid' ? 'text-[#0E700E]' : 'text-slate-900')}>{x}</b></span>)}
        <span className="text-xs text-slate-400">{q.data ? `${fmtDate(q.data.from)} – ${fmtDate(q.data.to)}` : ''}</span>
      </div>
      {q.isLoading ? <Loading /> : !q.data?.rows.length ? <div className="card"><Empty title="No Depart workers" text="Turn on “Is Depart” in Agencies for the agencies whose workers you pay per day." /></div> : (
        <DataTable grid dense search storageKey="depart-register" rows={rows} columns={cols} selected={sel} onSelect={setSel} onVisible={setVisible}
          initialSort={{ key: 'pin', dir: 'asc' }} onRefresh={() => q.refetch()} actions={payBtn}
          rowClass={(w) => (w.today && !w.today.out ? 'shadow-[inset_3px_0_0_#10b981]' : undefined)}
          found={(n) => `(${n}) workers found`} />
      )}
      {grpDlg && <GroupDialog ids={sel} groups={groups} onClose={() => setGrpDlg(false)} onDone={() => setGrpDlg(false)} />}
      {att && q.data && <AttendanceView rows={att} months={q.data.months} dayHours={dh} onClose={() => setAtt(null)} />}
      {pay && <PaySummary rows={pay} pay={(w) => Math.max(0, w.balance)} siteId={siteId} dayHours={dh} onClose={() => setPay(null)} onDone={() => { setPay(null); setSel([]); }} />}
      {rate && <RateDialog rows={rate} onClose={() => setRate(null)} />}
      {card && <WorkerCard worker={card} onClose={() => setCard(null)} onPay={(w) => { setCard(null); setPay([w]); }} />}
    </div>
  );
}
