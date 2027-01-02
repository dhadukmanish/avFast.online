import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Tag, CalendarDays, FileSpreadsheet, IndianRupee, Printer, Settings2, Users, Wand2 } from 'lucide-react';
import { applyRules, dateRange, fmtDate, money, ruleDayHours, todayIST, withRules, type AttRules } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useSiteId, usePerm } from '@/lib/hooks';
import { n2 } from '@/lib/payout';
import { chip, tone } from '@/lib/tones';
import { WorkerCard } from './WorkerCard';
import { AgencyPanel } from './AgencyAccount';
import { ExcelDialog, SalaryDialog, SlipsDialog } from './Slips';
import { DataTable, type Column } from '@/components/DataTable';
import { GroupDialog } from '@/components/GroupDialog';
import { MultiSearch, searchTerms, termMatches } from '@/components/MultiSearch';
import { DateInput } from '@/components/DateInput';
import { Empty, Field, Loading, Modal, Spinner, cx } from '@/components/ui';

type Month = { from: string; to: string; label: string; present: number; hours: number; days: number; ot: number; short: number; miss_ok: number; miss_absent: number; earned: number; paid: number; balance: number };
type DayX = { h: number; ot: number; st: string; n: string[] };
export type Row = { group_name?: string | null; salary?: number | null; salary_basis?: string | null; mobile?: string | null; gender?: string | null; last_punch?: string | null; today?: { in: string; out: string | null } | null; id: string; code: string; device_pin: string | null; name: string; agency_id: string; agency_name: string; present: number; hours: number; days: number; basis: string; rate: number; earned: number; paid: number; last_paid: string | null; balance: number; due_months: string[]; months: Month[]; att: Record<string, number>; ot: number; short: number; miss_ok: number; miss_absent: number; ruled: boolean; attx?: Record<string, DayX>; raw: Record<string, string>; base_rate: number; rate_hist: { rate: number; from: string }[] };
const sumBy = (rows: Row[], f: (r: Row) => number) => rows.reduce((s, r) => s + (Number(f(r)) || 0), 0);
const monthOptions = () => { const out: { v: string; l: string }[] = []; const t = todayIST(); for (let i = 0; i < 12; i++) { const d = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1 - i, 1)); out.push({ v: d.toISOString().slice(0, 7), l: d.toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }) }); } return out; };

/** Depart pay: opens on everything still to pay (all months); tick workers, type amounts, pay — the popup splits by month. */
export default function Depart() {
  const siteId = useSiteId();
  const [month, setMonth] = useState('');
  const [agencyId, setAgencyId] = useState('');
  const [onlyDue, setOnlyDue] = useState(true);
  const [grp, setGrp] = useState('');
  const [grpDlg, setGrpDlg] = useState(false);
  const may = usePerm();
  const [find, setFind] = useState('');
  const q = useQuery({ queryKey: ['depart', month, siteId, agencyId], queryFn: () => api.get<{ day_hours: number; agencies: any[]; months: { from: string; to: string; label: string }[]; from: string; to: string; rows: Row[] }>(`/api/depart${qs({ month, site_id: siteId, agency_id: agencyId })}`) });
  const all = useQuery({ queryKey: ['depart-agencies'], queryFn: () => api.get<any[]>('/api/depart/agencies') });
  const [sel, setSel] = useState<string[]>([]);
  const [amt, setAmt] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [att, setAtt] = useState(false);
  const [card, setCard] = useState<Row | null>(null);
  const [payOne, setPayOne] = useState<Row | null>(null);
  const [rules, setRules] = useState(false);
  const [rateBox, setRateBox] = useState(false);
  const [slips, setSlips] = useState(false);
  const [xls, setXls] = useState(false);
  const [salBox, setSalBox] = useState(false);
  useEffect(() => { setSel([]); setAmt({}); }, [month, agencyId, siteId]);
  const agency = (all.data ?? []).find((a) => a.id === agencyId);
  // Agencies paid as a whole: their account is kept at agency level (panel on top), not worker by worker.
  const toAgency = new Set((all.data ?? []).filter((a) => a.depart_pay === 'agency' && !a.is_salaried).map((a) => a.id as string));
  const agencyMode = !!agency && toAgency.has(agency.id);
  const byAgency = (w: Row) => toAgency.has(w.agency_id);
  const ruled = (q.data?.rows ?? []).some((w) => w.ruled);
  const groups = [...new Set((q.data?.rows ?? []).map((w) => w.group_name).filter(Boolean) as string[])].sort();
  const terms = searchTerms(find);
  const hit = (w: Row, t: string) => termMatches(t, { name: w.name, ids: [w.device_pin, w.code] });
  // Searching shows the named workers even with no balance.
  const rows = (q.data?.rows ?? []).filter((w) => !grp || (grp === '__none' ? !w.group_name : w.group_name === grp))
    .filter((w) => !terms.length || terms.some((t) => hit(w, t)))
    .filter((w) => terms.length > 0 || agencyMode || !onlyDue || (byAgency(w) ? w.earned > 0 : w.balance > 0) || (!!w.salary_basis && w.salary == null) || sel.includes(w.id));
  const missing = terms.filter((t) => !(q.data?.rows ?? []).some((w) => hit(w, t)));
  const pay = (w: Row) => Number(amt[w.id]) || 0;
  const select = (ids: string[]) => {
    // A newly ticked worker gets his whole balance as the amount; change it in the grid or in the popup.
    setAmt((p) => { const n = { ...p }; for (const id of ids) if (!sel.includes(id) && n[id] === undefined) { const w = rows.find((x) => x.id === id); if (w && w.balance > 0 && !byAgency(w)) n[id] = String(w.balance); } return n; });
    setSel(ids);
  };
  const chosen = useMemo(() => rows.filter((w) => sel.includes(w.id) && pay(w) > 0 && !byAgency(w)), [rows, sel, amt, all.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = sumBy(chosen, pay);
  const dh = q.data?.day_hours ?? 10;
  const label = q.data?.months?.length ? (q.data.months.length === 1 ? q.data.months[0].label : `${q.data.months[0].label} – ${q.data.months[q.data.months.length - 1].label}`) : '';

  const cols: Column<Row>[] = [
    { key: 'pin', header: 'ID', cell: (w) => (w.device_pin ? <span className="inline-block min-w-[2rem] rounded bg-slate-800 px-1.5 text-center text-[11px] font-bold text-white">{w.device_pin}</span> : '—'), sort: (w) => (w.device_pin ? Number(w.device_pin) || w.device_pin : null), text: (w) => w.device_pin ?? '', className: 'text-center', groupable: false },
    { key: 'name', header: 'Name', cell: (w) => <button className="text-left hover:underline" title="Open pay history and attendance" onClick={(e) => { e.stopPropagation(); setCard(w); }}><b className="text-brand-800">{w.name}</b> <span className="text-[10px] text-slate-400">{w.code}</span></button>, sort: (w) => w.name, text: (w) => w.name, groupable: false },
    { key: 'agency', header: 'Agency', cell: (w) => <span className={cx(chip, tone(w.agency_name))}>{w.agency_name}</span>, sort: (w) => w.agency_name, text: (w) => w.agency_name },
    { key: 'group', header: 'Group', cell: (w) => (w.group_name ? <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold', tone(w.group_name))}>{w.group_name}</span> : <span className="text-slate-300">—</span>), sort: (w) => w.group_name ?? '', text: (w) => w.group_name ?? '' },
    { key: 'present', groupable: false, header: 'Days', cell: (w) => <b className="text-emerald-800">{w.present}</b>, sort: (w) => w.present, className: 'text-right', total: (x) => sumBy(x, (w) => w.present) },
    { key: 'hours', groupable: false, header: 'Hours', cell: (w) => n2(w.hours), sort: (w) => w.hours, className: 'text-right', total: (x) => n2(sumBy(x, (w) => w.hours)) },
    { key: 'days', groupable: false, header: `÷${dh} days`, cell: (w) => <span className="rounded bg-brand-50 px-1.5 font-bold text-brand-800">{n2(w.days)}</span>, sort: (w) => w.days, className: 'text-right', total: (x) => n2(sumBy(x, (w) => w.days)) },
    ...(ruled ? [
      { key: 'ot', groupable: false, header: 'OT hrs', cell: (w: Row) => (w.ot ? <span className="text-violet-700">{n2(w.ot)}</span> : <span className="text-slate-300">—</span>), sort: (w: Row) => w.ot, className: 'text-right', total: (x: Row[]) => n2(sumBy(x, (w) => w.ot)) },
      { key: 'short', groupable: false, header: 'Short hrs', cell: (w: Row) => (w.short ? <span className="text-[#B10E1C]">{n2(w.short)}</span> : <span className="text-slate-300">—</span>), sort: (w: Row) => w.short, className: 'text-right', total: (x: Row[]) => n2(sumBy(x, (w) => w.short)) },
      { key: 'miss', groupable: false, header: 'Miss punch', cell: (w: Row) => (w.miss_ok || w.miss_absent ? <span>{w.miss_ok ? <span className="text-amber-700">{w.miss_ok} ok</span> : null}{w.miss_ok && w.miss_absent ? ' · ' : ''}{w.miss_absent ? <span className="text-[#B10E1C]">{w.miss_absent} absent</span> : null}</span> : <span className="text-slate-300">—</span>), sort: (w: Row) => w.miss_ok + w.miss_absent, className: 'text-right' },
    ] as Column<Row>[] : []),
    { key: 'rate', groupable: false, header: 'Rate', sort: (w) => w.rate, className: 'text-right', text: (w) => w.rate,
      cell: (w) => (
        <span title={w.rate_hist.length ? ['Rate history:', ...w.rate_hist.map((h) => `₹${h.rate}/day from ${fmtDate(h.from)}`), `before: ₹${w.base_rate}/day`].join('\n') : undefined}>
          {w.salary != null
            ? <span className="rounded bg-teal-50 px-1.5 font-semibold text-teal-800" title={`₹${n2(w.rate)} per day this month`}>₹{w.salary}/month</span>
            : <span className="rounded bg-sky-50 px-1.5 font-semibold text-sky-800">₹{w.rate}/{w.basis === 'hour' ? 'hr' : 'day'}</span>}
          {w.rate_hist.length > 0 && <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] text-sky-800">from {fmtDate(w.rate_hist[0].from).slice(0, 5)}</span>}
        </span>
      ) },
    { key: 'earned', groupable: false, header: 'Earned', cell: (w) => money(w.earned), sort: (w) => w.earned, className: 'text-right', total: (x) => money(sumBy(x, (w) => w.earned)) },
    { key: 'paid', groupable: false, header: 'Paid', cell: (w) => byAgency(w) ? <span className="text-[11px] text-slate-400">agency a/c</span> : (w.paid ? <span className="rounded bg-emerald-50 px-1.5 font-semibold text-[#0E700E]" title={w.last_paid ? `last ${fmtDate(w.last_paid)}` : ''}>{money(w.paid)}</span> : <span className="text-slate-300">—</span>), sort: (w) => w.paid, className: 'text-right', total: (x) => money(sumBy(x, (w) => w.paid)) },
    { key: 'bal', groupable: false, header: 'Balance', cell: (w) => byAgency(w) ? <span className="text-[11px] text-slate-400">agency a/c</span> : <b className={cx('rounded px-1.5', w.balance > 0 ? 'bg-red-50 text-[#B10E1C]' : 'bg-emerald-50 text-[#0E700E]')}>{money(w.balance)}</b>, sort: (w) => w.balance, className: 'text-right', total: (x) => money(sumBy(x, (w) => w.balance)) },
    { key: 'due', groupable: false, header: 'Due months', cell: (w) => (w.due_months.length ? <span className="flex gap-1">{w.due_months.map((m) => <span key={m} className="rounded bg-amber-50 px-1.5 text-[11px] text-amber-800">{m}</span>)}</span> : <span className="text-slate-300">—</span>), text: (w) => w.due_months.join(' ') },
    {
      key: 'pay', groupable: false, header: 'Pay now ₹', className: 'text-right', sort: (w) => pay(w), total: (x) => money(sumBy(x.filter((w) => sel.includes(w.id)), pay)),
      cell: (w) => byAgency(w) ? <span className="rounded bg-violet-50 px-1.5 text-[11px] font-semibold text-violet-800" title="This agency is paid as a whole">→ agency</span> : (
        <input className={cx('input !w-24 !py-0.5 text-right text-xs tabular-nums', sel.includes(w.id) && 'ring-1 ring-brand-300')} inputMode="decimal" placeholder="0" value={amt[w.id] ?? ''} onClick={(e) => e.stopPropagation()}
          onChange={(e) => { const v = e.target.value.replace(/[^0-9.]/g, ''); setAmt((p) => ({ ...p, [w.id]: v })); if (Number(v) > 0 && !sel.includes(w.id)) setSel((p) => [...p, w.id]); }} />
      ),
    },
  ];
  const shownCols = agencyMode ? cols.filter((c) => !['paid', 'bal', 'due', 'pay'].includes(c.key)) : cols;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-fluent">
        <select className="input !w-auto min-w-[200px] font-semibold" value={agencyId} onChange={(e) => setAgencyId(e.target.value)}>
          <option value="">All Depart agencies</option>
          {(all.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select className="input !w-auto font-semibold" value={month} onChange={(e) => setMonth(e.target.value)}>
          <option value="">All months — still to pay</option>
          {monthOptions().map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
        </select>
        {agency && <button className={cx('btn-sm', agency.att_rules?.enabled ? 'btn-primary' : 'btn-secondary')} title="Attendance rules of this agency" onClick={() => setRules(true)}><Settings2 className="h-4 w-4" /> Rules{agency.att_rules?.enabled ? ' · ON' : ''}</button>}
        {<select className="input !w-auto" value={grp} onChange={(e) => setGrp(e.target.value)}><option value="">All groups</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}<option value="__none">No group</option></select>}
        <MultiSearch value={find} onChange={setFind} className="min-w-[220px] flex-1 sm:max-w-md" />
        <label className="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} /> Only with balance</label>
        {label && <span className="text-xs text-slate-500">{label}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {may('depart.group') && sel.length > 0 && <button className="btn-sm inline-flex items-center gap-1.5 rounded-md bg-amber-300 px-2.5 font-bold text-amber-950 hover:bg-amber-400" title="Give the ticked workers a group name" onClick={() => setGrpDlg(true)}><Users className="h-4 w-4" /> Group ({sel.length})</button>}
          {may('depart.rate') && sel.length > 0 && <button className="btn-secondary btn-sm" title="Change the per-day rate of the ticked workers from a date" onClick={() => setRateBox(true)}><Tag className="h-4 w-4" /> Set rate ({sel.length})</button>}
          {may('depart.pay') && sel.length > 0 && <button className="btn-secondary btn-sm" title="Set Pay now = balance for the ticked workers" onClick={() => setAmt((p) => { const n = { ...p }; for (const w of rows) if (sel.includes(w.id)) n[w.id] = String(Math.max(0, w.balance)); return n; })}><Wand2 className="h-4 w-4" /> Fill balance</button>}
          {may('depart.slips') && sel.length > 0 && <button className="btn-secondary btn-sm" title="Print / PDF the slips of the ticked workers" onClick={() => setSlips(true)}><Printer className="h-4 w-4" /> Slips PDF ({sel.length})</button>}
          {may('depart.rate') && sel.length > 0 && (all.data ?? []).some((a) => a.is_salaried && rows.some((w) => sel.includes(w.id) && w.agency_id === a.id)) && <button className="btn-secondary btn-sm" onClick={() => setSalBox(true)}><Tag className="h-4 w-4" /> Set salary</button>}
          {may('depart.slips') && <button className="btn-secondary btn-sm" disabled={!rows.length} title="Month sheet in Excel (ticked workers, or all shown)" onClick={() => setXls(true)}><FileSpreadsheet className="h-4 w-4 text-emerald-700" /> Excel{sel.length ? ` (${sel.length})` : ''}</button>}
          <button className="btn-secondary btn-sm" disabled={!rows.length} onClick={() => setAtt(true)}><CalendarDays className="h-4 w-4" /> View attendance{sel.length ? ` (${sel.length})` : ''}</button>
          {may('depart.pay') && <button className="btn-primary btn-sm" disabled={!chosen.length} onClick={() => setOpen(true)}><IndianRupee className="h-4 w-4" /> Pay {chosen.length ? `${chosen.length} · ${money(total)}` : ''}</button>}
        </div>
      </div>
      {q.isLoading || !q.data ? <Loading /> : !q.data.agencies.length ? (
        <div className="card"><Empty title="No Depart agency" text="Agencies → Edit → switch on Is Depart." /></div>
      ) : (
        <>
          {agencyMode && <AgencyPanel agency={agency} siteId={siteId} />}
          <p className={cx('text-xs text-slate-500', agencyMode && 'hidden')}>Opens on everything still to pay. Tick workers (or type an amount) → <b>Pay</b>: the popup splits it month by month, oldest month first, and every month's amount can be changed. Search box under each column.</p>
      {terms.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm shadow-fluent">
          <span className="font-semibold">{terms.length - missing.length} of {terms.length} found</span>
          {terms.map((t, i) => {
            const n = (q.data?.rows ?? []).filter((w) => hit(w, t)).length;
            return <span key={i} className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', n ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800')}>{t}{n ? (n > 1 ? ` · ${n}` : ' ✓') : ' ✗'}</span>;
          })}
          <span className="ml-auto flex gap-1.5">
            <button className="btn-primary btn-sm" disabled={!rows.length} onClick={() => select([...new Set([...sel, ...rows.map((w) => w.id)])])}>Tick found ({rows.length})</button>
            <button className="btn-secondary btn-sm" onClick={() => setFind('')}>Clear</button>
          </span>
        </div>
      )}
          <DataTable grid dense search storageKey="depart-pay" rows={rows} columns={shownCols} selected={sel} onSelect={select} initialSort={{ key: 'pin', dir: 'asc' }} onRefresh={() => q.refetch()} found={(n) => `(${n}) workers found`}
            actions={may('depart.pay') && <button className="btn-primary btn-sm" disabled={!chosen.length} onClick={() => setOpen(true)}><IndianRupee className="h-4 w-4" /> Pay {chosen.length ? `${chosen.length} · ${money(total)}` : ''}</button>} empty={<Empty title={onlyDue ? 'Nothing left to pay' : 'No attendance'} />} />
        </>
      )}
      {open && q.data && <PaySummary rows={chosen} pay={pay} siteId={siteId} dayHours={dh} onClose={() => setOpen(false)} onDone={() => { setOpen(false); setSel([]); setAmt({}); }} />}
      {grpDlg && <GroupDialog ids={sel} groups={groups} onClose={() => setGrpDlg(false)} onDone={() => setGrpDlg(false)} />}
      {xls && <ExcelDialog rows={sel.length ? (q.data?.rows ?? []).filter((w) => sel.includes(w.id)) : rows} dh={dh} onClose={() => setXls(false)} />}
      {slips && <SlipsDialog rows={(q.data?.rows ?? []).filter((w) => sel.includes(w.id))} dh={dh} onClose={() => setSlips(false)} />}
      {salBox && <SalaryDialog rows={(q.data?.rows ?? []).filter((w) => sel.includes(w.id))} onClose={() => setSalBox(false)} />}
      {rateBox && <RateDialog rows={(q.data?.rows ?? []).filter((w) => sel.includes(w.id))} onClose={() => setRateBox(false)} />}
      {rules && agency && <RulesDialog agency={agency} onClose={() => setRules(false)} />}
      {att && q.data && <AttendanceView rows={sel.length ? rows.filter((w) => sel.includes(w.id)) : rows} months={q.data.months} dayHours={dh} onClose={() => setAtt(false)} />}
      {card && <WorkerCard worker={card} onClose={() => setCard(null)} onPay={byAgency(card) ? undefined : (w) => { setCard(null); setPayOne(w); }} />}
      {payOne && <PaySummary rows={[payOne]} pay={(w) => Math.max(0, w.balance)} siteId={siteId} dayHours={dh} onClose={() => setPayOne(null)} onDone={() => setPayOne(null)} />}
    </div>
  );
}

export function PaySummary({ rows, pay, siteId, dayHours, onClose, onDone }: { rows: Row[]; pay: (w: Row) => number; siteId: string | null; dayHours: number; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ pay_date: todayIST(), mode: 'cash', reference: '', note: '' });
  const [att, setAtt] = useState(false);
  // One editable amount per worker per month still due; the grid amount is spread over the oldest months first.
  type Line = { key: string; worker: Row; from: string; to: string; label: string; earned: number; paid: number; balance: number; old: boolean };
  const current = `${todayIST().slice(0, 7)}-01`;
  const lines: Line[] = rows.flatMap((w) => w.months.filter((m) => m.balance > 0).map((m) => ({ key: `${w.id}|${m.from}`, worker: w, from: m.from, to: m.to, label: m.label, earned: m.earned, paid: m.paid, balance: m.balance, old: m.from < current })));
  const [amt, setAmt] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const w of rows) {
      let left = pay(w);
      const ls = lines.filter((l) => l.worker.id === w.id).sort((a, b) => a.from.localeCompare(b.from));
      ls.forEach((l, i) => { const x = i === ls.length - 1 ? left : Math.min(left, l.balance); if (x > 0) out[l.key] = String(Math.round(x * 100) / 100); left = Math.round((left - Math.max(0, x)) * 100) / 100; });
    }
    return out;
  });
  const v = (l: Line) => Number(amt[l.key]) || 0;
  const total = lines.reduce((s, l) => s + v(l), 0);
  const oldDue = lines.filter((l) => l.old).reduce((s, l) => s + l.balance, 0);
  const save = useSave({ invalidate: ['depart', 'payouts', 'payments', 'khata', 'khata-summary', 'hisab'], onSuccess: (r: any) => { alert(r.message); onDone(); } });
  // One section per month (oldest first); inside, workers in Device ID order.
  const groups = [...new Set(lines.map((l) => l.from))].sort().map((from) => {
    const ls = lines.filter((l) => l.from === from).sort((a, b) => (Number(a.worker.device_pin) || 1e9) - (Number(b.worker.device_pin) || 1e9));
    return { from, label: ls[0].label, old: ls[0].old, lines: ls };
  });
  const paying = lines.filter((l) => v(l) > 0);
  const body = () => ({ from: paying.reduce((m, l) => (l.from < m ? l.from : m), paying[0]?.from ?? current), to: paying.reduce((m, l) => (l.to > m ? l.to : m), paying[0]?.to ?? current), ...f, site_id: siteId, lines: paying.map((l) => ({ worker_id: l.worker.id, amount: v(l), from: l.from, to: l.to })) });
  const agencies = [...new Set(rows.map((w) => w.agency_name ?? ''))];
  const oneAgency = agencies.length <= 1;
  const sum = (ls: Line[], f: (l: Line) => number) => ls.reduce((s, l) => s + f(l), 0);
  const th = 'px-3 py-2 text-right font-medium';
  return (
    <>
    <Modal size="xl" open onClose={onClose} title={<span>Pay {rows.length} worker(s) <span className="ml-1 text-base font-normal text-slate-500">{oneAgency ? agencies[0] : `${agencies.length} agencies`}</span></span>} footer={<>
      <span className="mr-auto self-center text-sm text-slate-600">{paying.length} line(s) · <b className="text-slate-900">{money(total)}</b></span>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending || !(total > 0)} onClick={() => save.mutate({ method: 'post', url: '/api/depart/pay', body: body() })}>{save.isPending && <Spinner />} Save payment {money(total)}</button>
    </>}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        {/* Left: month-wise lines */}
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {oldDue > 0 && <button className="btn-secondary btn-sm" onClick={() => setAmt((p) => ({ ...p, ...Object.fromEntries(lines.filter((l) => l.old).map((l) => [l.key, String(l.balance)])) }))}>Fill old dues</button>}
            <button className="btn-secondary btn-sm" onClick={() => setAmt(Object.fromEntries(lines.map((l) => [l.key, String(Math.max(0, l.balance))])))}>Fill all balances</button>
            <button className="btn-secondary btn-sm" onClick={() => setAmt({})}>Clear</button>
            <button className="btn-secondary btn-sm ml-auto" onClick={() => setAtt(true)}><CalendarDays className="h-3.5 w-3.5" /> View attendance</button>
          </div>
          <div className="max-h-[58vh] overflow-auto rounded-lg border border-line">
            <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm tabular-nums">
              <thead className="sticky top-0 z-[3] bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="border-b border-line px-3 py-2 text-left font-medium">Worker</th>
                  {!oneAgency && <th className="border-b border-line px-3 py-2 text-left font-medium">Agency</th>}
                  <th className={cx(th, 'border-b border-line w-24')}>Earned</th>
                  <th className={cx(th, 'border-b border-line w-20')}>Paid</th>
                  <th className={cx(th, 'border-b border-line w-24')}>Balance</th>
                  <th className={cx(th, 'border-b border-line w-32')}>Pay now ₹</th>
                  <th className={cx(th, 'border-b border-line w-24')}>Left</th>
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.from}>
                  <tr className={g.old ? 'bg-amber-50' : 'bg-brand-50'}>
                    <td colSpan={oneAgency ? 1 : 2} className="border-b border-line px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{g.label}</span>
                        <span className={cx('rounded-full px-2 py-0.5 text-[10px] font-semibold', g.old ? 'bg-amber-200 text-amber-900' : 'bg-brand-200 text-brand-900')}>{g.old ? 'old due' : 'this month'}</span>
                        <span className="text-xs text-slate-500">{g.lines.length} worker(s)</span>
                        <button className="ml-auto whitespace-nowrap rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50" onClick={() => setAmt((p) => ({ ...p, ...Object.fromEntries(g.lines.map((l) => [l.key, String(Math.max(0, l.balance))])) }))}>Fill month</button>
                      </div>
                    </td>
                    <td className="border-b border-line px-3 py-2 text-right text-xs font-semibold text-slate-600">{money(sum(g.lines, (l) => l.earned))}</td>
                    <td className="border-b border-line px-3 py-2 text-right text-xs font-semibold text-slate-600">{money(sum(g.lines, (l) => l.paid))}</td>
                    <td className="border-b border-line px-3 py-2 text-right text-xs font-semibold text-slate-600">{money(sum(g.lines, (l) => l.balance))}</td>
                    <td className="border-b border-line px-3 py-2 text-right font-bold text-slate-900">{money(sum(g.lines, v))}</td>
                    <td className="border-b border-line px-3 py-2 text-right text-xs font-semibold text-slate-600">{money(sum(g.lines, (l) => l.balance - v(l)))}</td>
                  </tr>
                  {g.lines.map((l) => (
                    <tr key={l.key} className="hover:bg-slate-50">
                      <td className="border-b border-slate-100 px-3 py-1.5"><span className="inline-block w-8 text-xs text-slate-400">{l.worker.device_pin}</span><span className="font-medium text-slate-800">{l.worker.name}</span></td>
                      {!oneAgency && <td className="border-b border-slate-100 px-3 py-1.5 text-xs text-slate-500">{l.worker.agency_name}</td>}
                      <td className="border-b border-slate-100 px-3 py-1.5 text-right">{money(l.earned)}</td>
                      <td className="border-b border-slate-100 px-3 py-1.5 text-right text-slate-400">{l.paid ? <span className="text-slate-700">{money(l.paid)}</span> : '—'}</td>
                      <td className="border-b border-slate-100 px-3 py-1.5 text-right">{money(l.balance)}</td>
                      <td className="border-b border-slate-100 px-2 py-1 text-right"><input className="input !h-8 !w-28 !py-0 text-right text-sm tabular-nums" inputMode="decimal" placeholder="0" value={amt[l.key] ?? ''} onChange={(e) => setAmt((p) => ({ ...p, [l.key]: e.target.value.replace(/[^0-9.]/g, '') }))} /></td>
                      <td className={cx('border-b border-slate-100 px-3 py-1.5 text-right', l.balance - v(l) < 0 ? 'font-semibold text-red-600' : l.balance - v(l) === 0 ? 'text-emerald-600' : 'text-slate-700')}>{money(l.balance - v(l))}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
              <tfoot className="sticky bottom-0 z-[3]">
                <tr className="bg-slate-100 font-semibold">
                  <td colSpan={oneAgency ? 1 : 2} className="border-t border-line px-3 py-2">Total</td>
                  <td className="border-t border-line px-3 py-2 text-right">{money(sum(lines, (l) => l.earned))}</td>
                  <td className="border-t border-line px-3 py-2 text-right">{money(sum(lines, (l) => l.paid))}</td>
                  <td className="border-t border-line px-3 py-2 text-right">{money(sum(lines, (l) => l.balance))}</td>
                  <td className="border-t border-line px-3 py-2 text-right text-brand-800">{money(total)}</td>
                  <td className="border-t border-line px-3 py-2 text-right">{money(sum(lines, (l) => l.balance - v(l)))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {lines.some((l) => v(l) > l.balance) && <p className="mt-2 text-xs text-red-600">Some amounts are more than the balance (advance). Check before saving.</p>}
        </div>
        {/* Right: totals and payment details */}
        <div className="space-y-3">
          <div className="rounded-xl bg-slate-900 p-3 text-white">
            <div className="text-xs text-white/60">Paying now</div>
            <div className="text-2xl font-bold tabular-nums">{money(total)}</div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
              <div><div className="text-white/60">Balance</div><div className="font-semibold tabular-nums">{money(sum(lines, (l) => l.balance))}</div></div>
              <div><div className="text-white/60">Left after</div><div className="font-semibold tabular-nums">{money(sum(lines, (l) => l.balance - v(l)))}</div></div>
              <div><div className="text-white/60">Months</div><div className="font-semibold">{groups.length}</div></div>
              {oldDue > 0 && <div><div className="text-amber-300/80">Old due</div><div className="font-semibold tabular-nums text-amber-300">{money(oldDue)}</div></div>}
            </div>
          </div>
          <Field label="Date"><DateInput value={f.pay_date} onChange={(x) => setF({ ...f, pay_date: x })} /></Field>
          <Field label="Mode"><select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank / NEFT</option><option value="upi">UPI</option><option value="cheque">Cheque</option></select></Field>
          <Field label="Reference / UTR"><input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="Note"><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
      </div>
    </Modal>
      {att && <AttendanceView rows={rows} months={[...new Map(lines.map((l) => [l.from, { from: l.from, to: l.to, label: l.label }])).values()].sort((x, y) => x.from.localeCompare(y.from))} dayHours={dayHours} onClose={() => setAtt(false)} />}
    </>
  );
}

/** Month-wise attendance register of the workers (tabs per month): hours each day, totals and what the month earned. */
export function AttendanceView({ rows, months, dayHours, onClose }: { rows: Row[]; months: { from: string; to: string; label: string }[]; dayHours: number; onClose: () => void }) {
  const list = months.length ? months : [{ from: `${todayIST().slice(0, 7)}-01`, to: todayIST(), label: 'This month' }];
  const [mi, setMi] = useState(0);
  const m = list[Math.min(mi, list.length - 1)];
  const end = new Date(Date.UTC(Number(m.from.slice(0, 4)), Number(m.from.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const dates = dateRange(m.from, end);
  const today = todayIST();
  const wd = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const ws = [...rows].sort((a, b) => (Number(a.device_pin) || 1e9) - (Number(b.device_pin) || 1e9));
  const stat = (w: Row) => {
    const hrs = dates.map((d) => w.att[d]).filter((h) => h != null) as number[];
    const mm = w.months.find((x) => x.from === m.from);
    return { present: hrs.filter((h) => h > 0).length, hours: hrs.reduce((s, h) => s + h, 0), earned: mm?.earned ?? 0, paid: mm?.paid ?? 0, balance: mm?.balance ?? 0 };
  };
  const totals = ws.reduce((t, w) => { const x = stat(w); return { present: t.present + x.present, hours: t.hours + x.hours, earned: t.earned + x.earned, balance: t.balance + x.balance }; }, { present: 0, hours: 0, earned: 0, balance: 0 });
  const perDay = (d: string) => ws.filter((w) => (w.att[d] ?? 0) > 0).length;
  const cell = (w: Row, d: string) => {
    const h = w.att[d];
    const x = w.attx?.[d];
    if (d > today) return <span className="text-slate-200">·</span>;
    if (x) {
      // Agency rules: counted hours; red = less than a full day, small violet = OT, M = miss punch.
      if (x.st === 'miss_absent') return <span className="font-semibold text-rose-500">A<sup className="text-[8px]">M</sup></span>;
      if (x.h <= 0 && x.ot <= 0) return x.st === 'absent' && !w.raw[d] ? <span className="text-slate-300">–</span> : <span className="font-semibold text-rose-500">A</span>;
      return <span className={cx('font-semibold', x.h < dayHours ? 'text-[#B10E1C]' : 'text-emerald-700')}>{x.h.toFixed(1)}{x.ot > 0 && <sup className="ml-0.5 text-[9px] text-violet-700">+{x.ot.toFixed(1)}</sup>}{x.st === 'miss_ok' && <sup className="text-[8px] text-amber-600">M</sup>}</span>;
    }
    if (h == null) return <span className="text-slate-300">–</span>;
    if (h <= 0) return <span className="font-semibold text-rose-500">A</span>;
    return <span className={cx('font-semibold', h < dayHours / 2 ? 'text-amber-700' : h >= dayHours ? 'text-emerald-700' : 'text-slate-800')}>{h.toFixed(1)}</span>;
  };
  return (
    <Modal size="full" open onClose={onClose} title={`Attendance — ${ws.length} worker(s)`} footer={<button className="btn-secondary" onClick={onClose}>Close</button>}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-full bg-slate-100 p-1">
          {list.map((x, i) => <button key={x.from} onClick={() => setMi(i)} className={cx('rounded-full px-4 py-1 text-sm font-semibold transition', i === mi ? 'bg-white text-brand-700 shadow' : 'text-slate-500 hover:text-slate-800')}>{x.label}</button>)}
        </div>
        <div className="ml-auto flex flex-wrap gap-3 text-[11px] text-slate-500">
          {ws.some((w) => w.ruled) && <span><b className="text-[#B10E1C]">9.5</b> less than a day · <b className="text-violet-700">+2.0</b> OT · <b className="text-amber-600">M</b> miss punch · hover = punch time &amp; reason</span>}
          <span><b className="text-emerald-700">10.0</b> full day</span><span><b className="text-slate-800">7.5</b> hours</span><span><b className="text-amber-700">3.0</b> under half day</span><span><b className="text-rose-500">A</b> absent (set)</span><span><b className="text-slate-300">–</b> no punch</span>
        </div>
      </div>
      <div className="grid gap-2 pb-3 sm:grid-cols-4">
        {[['Workers', ws.length], ['Man-days', totals.present], ['Hours', n2(totals.hours)], ['Earned · balance', `${money(totals.earned)} · ${money(totals.balance)}`]].map(([k, v]) => (
          <div key={String(k)} className="rounded-lg bg-slate-50 px-3 py-2"><div className="text-[11px] text-slate-500">{k}</div><div className="text-base font-semibold tabular-nums">{v}</div></div>
        ))}
      </div>
      <div className="max-h-[60vh] overflow-auto rounded-xl border border-line">
        <table className="w-full border-separate border-spacing-0 text-[11px] tabular-nums">
          <thead className="sticky top-0 z-[2]">
            <tr className="bg-slate-50 text-slate-600">
              <th className="sticky left-0 z-[3] min-w-[170px] border-b border-r border-line bg-slate-50 px-3 py-2 text-left text-xs">Worker</th>
              {dates.map((d) => <th key={d} className={cx('min-w-[34px] border-b border-line px-0.5 py-1 text-center', wd(d) === 0 ? 'bg-rose-50 text-rose-600' : 'bg-slate-50', d === today && '!bg-brand-100 text-brand-800')}><div className="text-xs font-bold">{Number(d.slice(8))}</div><div className="text-[9px] font-normal opacity-70">{'SMTWTFS'[wd(d)]}</div></th>)}
              <th className="border-b border-l border-line bg-slate-50 px-2 py-2 text-right">Days</th>
              <th className="border-b border-line bg-slate-50 px-2 py-2 text-right">Hours</th>
              <th className="border-b border-line bg-slate-50 px-2 py-2 text-right">÷{dayHours}</th>
              <th className="border-b border-line bg-slate-50 px-2 py-2 text-right">Earned</th>
              <th className="border-b border-line bg-slate-50 px-2 py-2 text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            {ws.map((w, i) => {
              const x = stat(w);
              return (
                <tr key={w.id} className={cx('hover:bg-brand-50/50', i % 2 ? 'bg-slate-50/40' : 'bg-white')}>
                  <td className="sticky left-0 z-[1] whitespace-nowrap border-b border-r border-slate-100 bg-inherit px-3 py-1.5 text-xs"><span className="mr-1.5 inline-block w-7 text-right text-slate-400">{w.device_pin}</span><b>{w.name}</b></td>
                  {dates.map((d) => <td key={d} title={[w.raw[d] ? `Punch ${w.raw[d]}` : '', ...(w.attx?.[d]?.n ?? [])].filter(Boolean).join('\n') || undefined} className={cx('border-b border-slate-100 px-0.5 py-1.5 text-center', wd(d) === 0 && 'bg-rose-50/50')}>{cell(w, d)}</td>)}
                  <td className="border-b border-l border-slate-100 px-2 py-1.5 text-right font-bold">{x.present}</td>
                  <td className="border-b border-slate-100 px-2 py-1.5 text-right">{n2(x.hours)}</td>
                  <td className="border-b border-slate-100 px-2 py-1.5 text-right">{n2(x.hours / dayHours)}</td>
                  <td className="border-b border-slate-100 px-2 py-1.5 text-right">{money(x.earned)}</td>
                  <td className={cx('border-b border-slate-100 px-2 py-1.5 text-right font-semibold', x.balance > 0 ? 'text-[#B10E1C]' : 'text-[#0E700E]')}>{money(x.balance)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="sticky bottom-0 z-[2]">
            <tr className="bg-slate-100 font-semibold">
              <td className="sticky left-0 z-[3] border-t border-r border-line bg-slate-100 px-3 py-1.5 text-xs">Present per day</td>
              {dates.map((d) => <td key={d} className="border-t border-line px-0.5 py-1.5 text-center">{d > today ? '' : perDay(d) || ''}</td>)}
              <td className="border-l border-t border-line px-2 py-1.5 text-right">{totals.present}</td>
              <td className="border-t border-line px-2 py-1.5 text-right">{n2(totals.hours)}</td>
              <td className="border-t border-line px-2 py-1.5 text-right">{n2(totals.hours / dayHours)}</td>
              <td className="border-t border-line px-2 py-1.5 text-right">{money(totals.earned)}</td>
              <td className="border-t border-line px-2 py-1.5 text-right">{money(totals.balance)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Modal>
  );
}

/** One labelled line of the rules form (top level, so inputs keep focus while typing). */
function Row_({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="grid items-center gap-x-3 gap-y-1 border-b border-slate-100 py-2.5 last:border-0 sm:grid-cols-[120px_1fr]">
      <div className="text-sm font-semibold text-slate-800">{label}{hint && <div className="text-[11px] font-normal leading-tight text-slate-500">{hint}</div>}</div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">{children}</div>
    </div>
  
  );
}

/** ⚙️ Attendance rules of one agency — the client decides every value; the examples below update as you type. */
function RulesDialog({ agency, onClose }: { agency: any; onClose: () => void }) {
  const [f, setF] = useState<AttRules>(withRules(agency.att_rules));
  const save = useSave({ invalidate: ['depart', 'depart-agencies'], success: 'Rules saved', onSuccess: onClose });
  const set = <K extends keyof AttRules>(k: K, v: AttRules[K]) => setF((p) => ({ ...p, [k]: v }));
  const num = (k: keyof AttRules) => (e: { target: { value: string } }) => set(k, (Number(e.target.value) || 0) as any);
  const time = (k: keyof AttRules) => <input type="time" className="input !w-[112px] !px-2 !py-1 text-sm tabular-nums" value={String(f[k])} onChange={(e) => set(k, e.target.value as any)} />;
  const box = (k: keyof AttRules, unit: string) => (
    <span className="inline-flex items-center overflow-hidden rounded-lg ring-1 ring-slate-300 focus-within:ring-2 focus-within:ring-brand-400">
      <input className="w-12 bg-white px-2 py-1 text-right text-sm tabular-nums outline-none" inputMode="decimal" value={String(f[k])} onChange={num(k)} />
      {unit && <span className="bg-slate-50 px-1.5 py-1 text-[11px] text-slate-500">{unit}</span>}
    </span>
  );
  const mode = (k: 'late_mode' | 'early_mode') => (
    <select className="input !w-auto !py-1 text-sm" value={f[k]} onChange={(e) => set(k, e.target.value as any)}><option value="fixed">cut fixed</option><option value="actual">count real time</option></select>
  );
  const t = (x: string) => <span className="text-xs text-slate-500">{x}</span>;
  const full = ruleDayHours(f);
  const samples: [string, string | null][] = [[f.shift_start, f.shift_end], ['08:29', '17:45'], ['08:42', '18:00'], ['09:20', '18:00'], ['08:00', '17:10'], ['08:00', '12:30'], ['08:00', '20:30'], ['07:55', '03:40'], ['08:05', null]];
  return (
    <Modal size="xl" open onClose={onClose} title={`Attendance rules — ${agency.name}`} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending} onClick={() => save.mutate({ method: 'put', url: `/api/agencies/${agency.id}/att-rules`, body: f })}>{save.isPending && <Spinner />} Save rules</button>
    </>}>
      <div className="grid gap-5 lg:grid-cols-[1.15fr_1fr]">
        <div>
          <label className={cx('mb-1 flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ring-1', f.enabled ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-slate-50 text-slate-700 ring-slate-200')}><input type="checkbox" checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} /> {f.enabled ? 'Rules ON' : 'Rules OFF'} — use these rules for {agency.name}</label>
          <Row_ label="1. Shift" hint={`Full day = ${full} h`}>{time('shift_start')}{t('to')}{time('shift_end')}{t('lunch')}{box('lunch_min', 'min')}</Row_>
          <Row_ label="2. Late IN" hint="Within grace = from shift start">{t('grace')}{box('late_grace_min', 'min')}{t('then')}{mode('late_mode')}{f.late_mode === 'fixed' && box('late_cut_min', 'min')}</Row_>
          <Row_ label="3. Early OUT" hint="Within grace = to shift end">{t('grace')}{box('early_grace_min', 'min')}{t('then')}{mode('early_mode')}{f.early_mode === 'fixed' && box('early_cut_min', 'min')}</Row_>
          <Row_ label="4. Half day" hint="Left before this time">{t('before')}{time('half_day_before')}{t('at least')}{box('half_day_min_hours', 'h')}</Row_>
          <Row_ label="5. Miss punch" hint="IN only, no OUT — per month">{box('miss_allowed', 'allowed')}<select className="input !w-auto !py-1 text-sm" value={f.miss_count} onChange={(e) => set('miss_count', e.target.value as any)}><option value="full">count full day</option><option value="to_end">count IN → shift end</option></select>{t('more = absent')}</Row_>
          <Row_ label="6. OT" hint="Time between these = OT hours">
            <label className="flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" checked={f.ot_enabled} onChange={(e) => set('ot_enabled', e.target.checked)} /> On</label>
            <span className={cx('flex flex-wrap items-center gap-2', !f.ot_enabled && 'pointer-events-none opacity-40')}>{time('ot_start')}{t('to')}{time('ot_end')}{t('rate ×')}{box('ot_rate', '')}{t('count if ≥')}{box('ot_min_min', 'min')}</span>
          </Row_>
          <p className="mt-2 text-[11px] text-slate-500">Pay = (hours + OT × rate) ÷ {full} h × day rate. Machine punches are not changed. Night punches up to the "day change hour" in Settings count for the previous day.</p>
        </div>
        <div>
          <div className="mb-1 text-sm font-semibold">Examples with these rules <span className="font-normal text-slate-500">— change a value, these update</span></div>
          <table className="w-full overflow-hidden rounded-lg text-xs tabular-nums ring-1 ring-line">
            <thead className="bg-slate-50 text-slate-500"><tr><th className="px-2 py-1 text-left">IN</th><th className="px-2 py-1 text-left">OUT</th><th className="px-2 py-1 text-right">Hours</th><th className="px-2 py-1 text-right">OT</th><th className="px-2 py-1 text-left">Why</th></tr></thead>
            <tbody>{samples.map(([i, o], k) => {
              const x = applyRules(f, { first: i, last: o, punches: o ? 2 : 1, hours: 0 }, 0);
              return <tr key={k} className="border-t border-slate-100"><td className="px-2 py-1">{i}</td><td className="px-2 py-1">{o ?? <span className="text-amber-700">no OUT</span>}</td><td className={cx('px-2 py-1 text-right font-semibold', x.hours < full ? 'text-[#B10E1C]' : 'text-emerald-700')}>{x.hours.toFixed(2)}</td><td className="px-2 py-1 text-right text-violet-700">{x.ot ? x.ot.toFixed(2) : ''}</td><td className="px-2 py-1 text-slate-500">{x.notes.join(' · ') || 'full day'}</td></tr>;
            })}</tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

/** Bulk per-person day rate from an effective date; earlier days keep their old rate. */
export function RateDialog({ rows, onClose }: { rows: Row[]; onClose: () => void }) {
  const [rate, setRate] = useState('');
  const [from, setFrom] = useState(`${todayIST().slice(0, 7)}-01`);
  const save = useSave({ invalidate: ['depart'], onSuccess: (r: any) => { alert(r.message); onClose(); } });
  const ws = [...rows].sort((a, b) => (Number(a.device_pin) || 1e9) - (Number(b.device_pin) || 1e9));
  const go = (value: number | null) => {
    const msg = value === null ? `Remove the rate set from ${fmtDate(from)} for ${ws.length} worker(s)?` : `Set ₹${value}/day from ${fmtDate(from)} for ${ws.length} worker(s)?\n\nDays before ${fmtDate(from)} keep their old rate; balances are worked out again.`;
    if (confirm(msg)) save.mutate({ method: 'post', url: '/api/depart/rates', body: { worker_ids: ws.map((w) => w.id), rate: value, effective_from: from } });
  };
  return (
    <Modal size="lg" open onClose={onClose} title={`Set rate — ${ws.length} worker(s)`} footer={<>
      <button className="btn-ghost mr-auto text-red-600" disabled={save.isPending} onClick={() => go(null)}>Remove rate of this date</button>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending || rate === '' || Number(rate) < 0} onClick={() => go(Number(rate))}>{save.isPending && <Spinner />} Save rate</button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="New rate (per person per day)"><span className="flex items-center gap-2"><span className="text-lg font-semibold text-slate-500">₹</span><input className="input text-lg font-semibold" inputMode="decimal" autoFocus placeholder="e.g. 550" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ''))} /></span></Field>
        <Field label="Effective from" hint="This rate is used from this date on"><DateInput value={from} onChange={setFrom} /></Field>
      </div>
      <div className="mt-3 max-h-[45vh] overflow-y-auto rounded-lg border border-line">
        <table className="w-full text-xs tabular-nums">
          <thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="px-2 py-1 text-right">ID</th><th className="px-2 py-1 text-left">Worker</th><th className="px-2 py-1 text-left">Agency</th><th className="px-2 py-1 text-right">Rate now</th><th className="px-2 py-1 text-left">Earlier changes</th><th className="px-2 py-1 text-right">New</th></tr></thead>
          <tbody>{ws.map((w) => (
            <tr key={w.id} className="border-t border-slate-100">
              <td className="px-2 py-1 text-right text-slate-400">{w.device_pin}</td>
              <td className="px-2 py-1 font-medium">{w.name}</td>
              <td className="px-2 py-1 text-slate-500">{w.agency_name}</td>
              <td className="px-2 py-1 text-right">₹{w.rate}</td>
              <td className="px-2 py-1 text-slate-500">{w.rate_hist.length ? w.rate_hist.map((h) => `₹${h.rate} from ${fmtDate(h.from)}`).join(', ') : `agency ₹${w.base_rate}`}</td>
              <td className="px-2 py-1 text-right font-semibold text-brand-700">{rate ? `₹${rate}` : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">Days before the effective date keep the old rate. Already-paid money stays; balances are worked out again with the new rate.</p>
    </Modal>
  );
}
