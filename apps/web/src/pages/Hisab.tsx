import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileSpreadsheet, IndianRupee, MessageCircle, Printer, ReceiptText, Send } from 'lucide-react';
import { fmtDate, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { fileUrl, useAgencies, useSiteId } from '@/lib/hooks';
import { downloadCsv } from '@/lib/files';
import { basisShort, hisabMessage, n2, num, waLink } from '@/lib/payout';
import { DataTable, type Column } from '@/components/DataTable';
import { DateInput } from '@/components/DateInput';
import { RangePicker, useRange } from '@/components/RangePicker';
import { ImagePick } from '@/components/Upload';
import { Empty, Field, Loading, Modal, Spinner, Tabs, cx } from '@/components/ui';
import { PayDialog } from './Payouts';

type Tab = 'bill' | 'days' | 'workers' | 'khata';
const sumBy = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + (Number(f(r)) || 0), 0);

/** Agency hisab: pick an agency + period → everything (rate lines, day-wise, workers, khata) on one screen. */
export default function Hisab() {
  const siteId = useSiteId();
  const agencies = (useAgencies().data ?? []).filter((a) => a.is_active);
  const [agencyId, setAgencyId] = useState('');
  const r = useRange('month');
  const [tab, setTab] = useState<Tab>('bill');
  const summary = useQuery({ queryKey: ['khata-summary', siteId], queryFn: () => api.get<any[]>(`/api/khata/summary${qs({ site_id: siteId })}`), enabled: !agencyId });
  const h = useQuery({ queryKey: ['hisab', agencyId, r.range, siteId], queryFn: () => api.get<any>(`/api/hisab${qs({ agency_id: agencyId, ...r.range, site_id: siteId })}`), enabled: !!agencyId });
  const [bill, setBill] = useState(false);
  const [wa, setWa] = useState(false);
  const [pay, setPay] = useState(false);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-fluent print:hidden">
        <select className="input !w-auto min-w-[220px] font-semibold" value={agencyId} onChange={(e) => setAgencyId(e.target.value)}>
          <option value="">All agencies — khata</option>
          {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {agencyId && <RangePicker r={r} presets={['month', 'lastmonth', 'week', 'lastweek', 'year', 'custom']} />}
        {agencyId && h.data && (
          <div className="ml-auto flex flex-wrap gap-1.5">
            <button className="btn-primary btn-sm" onClick={() => setBill(true)}><ReceiptText className="h-4 w-4" /> Make bill</button>
            <button className="btn-secondary btn-sm" onClick={() => setPay(true)}><IndianRupee className="h-4 w-4" /> Pay</button>
            <button className="btn-secondary btn-sm" onClick={() => setWa(true)}><MessageCircle className="h-4 w-4" /> WhatsApp</button>
            <button className="btn-secondary btn-sm" onClick={() => exportCsv(h.data, tab)}><FileSpreadsheet className="h-4 w-4" /> Excel</button>
            <button className="btn-secondary btn-sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
          </div>
        )}
      </div>

      {!agencyId ? <KhataSummary rows={summary.data} loading={summary.isLoading} onOpen={setAgencyId} /> : h.isLoading || !h.data ? <Loading /> : (
        <>
          <style>{'@media print { @page { size: A4 landscape; margin: 8mm } }'}</style>
          <div className="hidden print:block">
            <div className="text-lg font-bold">{h.data.agency.name}</div>
            <div className="text-xs text-slate-600">Hisab {fmtDate(h.data.from)} → {fmtDate(h.data.to)}</div>
          </div>
          <Kpis h={h.data} />
          {!h.data.lines.length && <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">This agency has no payout setting yet. Open Agencies → Edit → <b>Payout setting</b> and add how it is paid (hajri / hours / machine / sq ft…).</div>}
          <div className="print:hidden"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'bill', label: 'Bill lines' }, { value: 'days', label: 'Day-wise' }, { value: 'workers', label: `Workers (${h.data.workers.length})` }, { value: 'khata', label: 'Khata' }]} /></div>
          {tab === 'bill' && <Lines h={h.data} />}
          {tab === 'days' && <Days h={h.data} />}
          {tab === 'workers' && <Workers h={h.data} />}
          {tab === 'khata' && <Khata agencyId={agencyId} siteId={siteId} />}
          {bill && <BillDialog h={h.data} siteId={siteId} onClose={() => setBill(false)} />}
          {wa && <WaDialog to={h.data.agency.mobile} text={hisabMessage(h.data)} event="HISAB" refId={agencyId} onClose={() => setWa(false)} />}
          {pay && <PayDialog row={{ payee_type: 'agency', id: agencyId, name: h.data.agency.name, balance: h.data.khata.balance }} range={r.range} onClose={() => { setPay(false); h.refetch(); }} />}
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'green' | 'red' | 'brand' }) {
  return (
    <div className="min-w-[110px] flex-1 rounded-xl bg-white px-3 py-2 shadow-fluent">
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
      <div className={cx('text-lg font-semibold tabular-nums', tone === 'green' && 'text-[#0E700E]', tone === 'red' && 'text-[#B10E1C]', tone === 'brand' && 'text-brand-700')}>{value}</div>
      {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
    </div>
  );
}
function Kpis({ h }: { h: any }) {
  const s = h.summary;
  return (
    <div className="flex flex-wrap gap-2">
      <Kpi label="People" value={s.people} sub={`peak ${s.peak}/day`} />
      <Kpi label="Man-days" value={s.man_days} sub={`${s.working_days} working days`} />
      <Kpi label="Hours" value={num(s.hours)} sub={`= ${num(s.hours / h.day_hours)} days (÷${h.day_hours})`} />
      <Kpi label="This period" value={money(h.total)} tone="brand" />
      <Kpi label="Billed (all)" value={money(h.khata.billed)} />
      <Kpi label="Paid + advance" value={money(h.khata.paid + h.khata.advances)} tone="green" />
      <Kpi label="Balance to pay" value={money(h.khata.balance)} tone={h.khata.balance > 0 ? 'red' : 'green'} />
    </div>
  );
}

function Lines({ h }: { h: any }) {
  const cols: Column<any>[] = [
    { key: 'name', header: 'Line', cell: (l) => <b>{l.name}</b>, sort: (l) => l.name },
    { key: 'basis', header: 'Type', cell: (l) => basisShort(l.basis), text: (l) => basisShort(l.basis) },
    { key: 'src', header: 'From', cell: (l) => (l.basis === 'headcount' || l.basis === 'hours') && l.source === 'machine' ? 'Machine' : 'Supervisor', text: (l) => l.source },
    { key: 'prev', header: 'Previous bills', cell: (l) => l.prev_qty ? `${num(l.prev_qty)} ${l.unit}` : '—', sort: (l) => l.prev_qty, className: 'text-right' },
    { key: 'qty', header: 'This period', cell: (l) => <b>{num(l.qty)} {l.unit}</b>, sort: (l) => l.qty, className: 'text-right' },
    { key: 'upto', header: 'Up to date', cell: (l) => `${num(l.upto_qty)} ${l.unit}`, sort: (l) => l.upto_qty, className: 'text-right' },
    { key: 'bal', header: 'Work left', cell: (l) => l.balance_qty == null ? '—' : <span className={l.balance_qty < 0 ? 'text-red-600' : ''}>{num(l.balance_qty)} of {num(l.total_qty)}</span>, className: 'text-right' },
    { key: 'rate', header: 'Rate', cell: (l) => `₹${num(l.rate)}/${l.unit}`, sort: (l) => l.rate, className: 'text-right' },
    { key: 'amt', header: 'Amount', cell: (l) => <b>{money(l.amount)}</b>, sort: (l) => l.amount, className: 'text-right', total: (rows) => money(sumBy(rows, (l) => l.amount)) },
    { key: 'billed', header: 'Bill', cell: (l) => l.billed.length ? <span className="rounded bg-emerald-50 px-1.5 text-emerald-800">billed {fmtDate(l.billed[0].period_from)}–{fmtDate(l.billed[0].period_to)}</span> : <span className="text-slate-400">not billed</span> },
  ];
  return <DataTable dense rows={h.lines} columns={cols} empty={<Empty title="No payout lines" />} />;
}

function Days({ h }: { h: any }) {
  const rows = h.days.map((d: any) => ({ ...d, id: d.date }));
  const cols: Column<any>[] = [
    { key: 'date', header: 'Date', cell: (d) => <span className={cx(new Date(`${d.date}T00:00:00Z`).getUTCDay() === 0 && 'text-red-600')}>{fmtDate(d.date)}</span>, sort: (d) => d.date },
    { key: 'present', header: 'Present (machine)', cell: (d) => d.present || '—', sort: (d) => d.present, className: 'text-right', total: (r) => sumBy(r, (d) => d.present) },
    { key: 'hours', header: 'Hours', cell: (d) => d.hours ? n2(d.hours) : '—', sort: (d) => d.hours, className: 'text-right', total: (r) => n2(sumBy(r, (d) => d.hours)) },
    ...h.lines.map((l: any) => ({
      key: l.id, header: `${l.name} (${l.unit})`, className: 'text-right', sort: (d: any) => d.qty[l.id] ?? null,
      cell: (d: any) => d.qty[l.id] == null ? <span className="text-slate-300">—</span> : num(d.qty[l.id]), total: (r: any[]) => num(sumBy(r, (d) => d.qty[l.id] ?? 0)),
    })),
    { key: 'note', header: 'Supervisor note', cell: (d) => d.notes.map((n: any, i: number) => <span key={i} className="mr-2">{n.note}{n.photo_file && <a className="ml-1 text-brand-700 underline" href={fileUrl(n.photo_file)} target="_blank" rel="noreferrer">photo</a>}</span>), text: (d) => d.notes.map((n: any) => n.note).join(' ') },
  ];
  return <DataTable dense rows={rows} columns={cols} />;
}

function Workers({ h }: { h: any }) {
  const cols: Column<any>[] = [
    { key: 'pin', header: 'Device ID', cell: (w) => w.device_pin ?? '—', sort: (w) => (w.device_pin ? Number(w.device_pin) || w.device_pin : null), className: 'text-right' },
    { key: 'code', header: 'Code', cell: (w) => w.code, sort: (w) => w.code },
    { key: 'name', header: 'Name', cell: (w) => <b>{w.name}</b>, sort: (w) => w.name },
    { key: 'type', header: 'Work', cell: (w) => w.work_type ?? '—', sort: (w) => w.work_type },
    { key: 'site', header: 'Site', cell: (w) => w.site_name ?? '—', sort: (w) => w.site_name },
    { key: 'present', header: 'Present days', cell: (w) => w.present, sort: (w) => w.present, className: 'text-right', total: (r) => sumBy(r, (w) => w.present) },
    { key: 'hours', header: 'Hours', cell: (w) => n2(w.hours), sort: (w) => w.hours, className: 'text-right', total: (r) => n2(sumBy(r, (w) => w.hours)) },
    { key: 'days', header: `Days (÷${h.day_hours})`, cell: (w) => n2(w.days), sort: (w) => w.days, className: 'text-right', total: (r) => n2(sumBy(r, (w) => w.days)) },
    { key: 'miss', header: 'Missing OUT', cell: (w) => w.missing_out ? <span className="text-amber-700">{w.missing_out}</span> : <span className="text-slate-300">—</span>, sort: (w) => w.missing_out, className: 'text-right' },
  ];
  return <DataTable dense rows={h.workers} columns={cols} initialSort={{ key: 'pin', dir: 'asc' }} empty={<Empty title="No machine attendance for this agency" />} />;
}

function Khata({ agencyId, siteId }: { agencyId: string; siteId: string | null }) {
  const q = useQuery({ queryKey: ['khata', agencyId, siteId], queryFn: () => api.get<any>(`/api/khata${qs({ agency_id: agencyId, site_id: siteId })}`) });
  if (!q.data) return <Loading />;
  const KIND: Record<string, string> = { bill: 'Bill', advance: 'Advance', payment: 'Payment' };
  const cols: Column<any>[] = [
    { key: 'd', header: 'Date', cell: (x) => fmtDate(x.d), sort: (x) => x.d },
    { key: 'kind', header: 'Type', cell: (x) => <span className={cx('rounded px-1.5', x.kind === 'bill' ? 'bg-brand-50 text-brand-800' : 'bg-emerald-50 text-emerald-800')}>{KIND[x.kind]}</span>, text: (x) => KIND[x.kind] },
    { key: 'text', header: 'Detail', cell: (x) => <>{x.text}{x.period_from && <span className="ml-1 text-slate-400">({fmtDate(x.period_from)}–{fmtDate(x.period_to)})</span>}</>, text: (x) => x.text },
    { key: 'credit', header: 'Bill ₹', cell: (x) => (x.credit ? money(x.credit) : ''), sort: (x) => x.credit, className: 'text-right', total: (r) => money(sumBy(r, (x) => x.credit)) },
    { key: 'debit', header: 'Paid ₹', cell: (x) => (x.debit ? money(x.debit) : ''), sort: (x) => x.debit, className: 'text-right text-emerald-700', total: (r) => money(sumBy(r, (x) => x.debit)) },
    { key: 'balance', header: 'Balance', cell: (x) => <b>{money(x.balance)}</b>, className: 'text-right' },
  ];
  return <DataTable dense rows={q.data.rows} columns={cols} empty={<Empty title="No bills or payments yet" />} />;
}

function KhataSummary({ rows, loading, onOpen }: { rows?: any[]; loading: boolean; onOpen: (id: string) => void }) {
  const list = useMemo(() => (rows ?? []).map((r) => ({ ...r, balance: r.billed - r.advances - r.paid })), [rows]);
  if (loading) return <Loading />;
  const cols: Column<any>[] = [
    { key: 'name', header: 'Agency', cell: (a) => <b className="text-brand-700">{a.name}</b>, sort: (a) => a.name },
    { key: 'type', header: 'Paid by', cell: (a) => a.bases ? a.bases.split(',').map(basisShort).join(', ') : <span className="text-amber-700">not set</span>, text: (a) => a.bases ? a.bases.split(',').map(basisShort).join(', ') : 'not set' },
    { key: 'billed', header: 'Billed', cell: (a) => money(a.billed), sort: (a) => a.billed, className: 'text-right', total: (r) => money(sumBy(r, (a) => a.billed)) },
    { key: 'adv', header: 'Advance', cell: (a) => (a.advances ? money(a.advances) : '—'), sort: (a) => a.advances, className: 'text-right', total: (r) => money(sumBy(r, (a) => a.advances)) },
    { key: 'paid', header: 'Paid', cell: (a) => (a.paid ? money(a.paid) : '—'), sort: (a) => a.paid, className: 'text-right', total: (r) => money(sumBy(r, (a) => a.paid)) },
    { key: 'bal', header: 'Balance', cell: (a) => <b className={a.balance > 0 ? 'text-[#B10E1C]' : 'text-[#0E700E]'}>{money(a.balance)}</b>, sort: (a) => a.balance, className: 'text-right', total: (r) => money(sumBy(r, (a) => a.balance)) },
    { key: 'upto', header: 'Billed up to', cell: (a) => (a.billed_upto ? fmtDate(a.billed_upto) : '—'), sort: (a) => a.billed_upto },
    { key: 'last', header: 'Last paid', cell: (a) => (a.last_paid ? fmtDate(a.last_paid) : '—'), sort: (a) => a.last_paid },
  ];
  return (
    <div>
      <p className="mb-1.5 text-xs text-slate-500">Click an agency to open its hisab. Right-click any cell to filter.</p>
      <DataTable dense rows={list} columns={cols} initialSort={{ key: 'bal', dir: 'desc' }} onRowClick={(a) => onOpen(a.id)} empty={<Empty title="No agencies" />} />
    </div>
  );
}

function BillDialog({ h, siteId, onClose }: { h: any; siteId: string | null; onClose: () => void }) {
  const open = h.lines.filter((l: any) => !l.billed.length);
  const [lines, setLines] = useState(open.map((l: any) => ({ rate_id: l.id, description: l.name, unit: l.unit, quantity: String(l.qty), rate: String(l.rate) })));
  const [billDate, setBillDate] = useState(todayIST() < h.to ? todayIST() : h.to);
  const [file, setFile] = useState<string | null>(null);
  const save = useSave({ invalidate: ['hisab', 'khata', 'khata-summary', 'work-bills', 'payouts'], onSuccess: (r: any) => { alert(r.message); onClose(); } });
  const amt = (l: any) => Math.round((Number(l.quantity) || 0) * (Number(l.rate) || 0) * 100) / 100;
  const total = lines.reduce((s: number, l: any) => s + amt(l), 0);
  return (
    <Modal size="lg" open onClose={onClose} title={`Bill — ${h.agency.name}`} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending || !(total > 0)} onClick={() => save.mutate({ method: 'post', url: '/api/hisab/bill', body: { agency_id: h.agency.id, from: h.from, to: h.to, bill_date: billDate, site_id: siteId, bill_file: file, lines: lines.map((l: any) => ({ ...l, quantity: Number(l.quantity) || 0, rate: Number(l.rate) || 0, amount: amt(l) })) } })}>{save.isPending && <Spinner />} Save bill {money(total)}</button>
    </>}>
      <p className="mb-2 text-sm text-slate-600">Period {fmtDate(h.from)} → {fmtDate(h.to)}. Quantities are filled from attendance / site diary — change them if the agency's bill differs.</p>
      {!open.length ? <Empty title="Everything in this period is already billed" /> : (
        <table className="mb-3 w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Line</th><th>Qty</th><th>Rate ₹</th><th className="text-right">Amount</th></tr></thead>
          <tbody>{lines.map((l: any, i: number) => (
            <tr key={l.rate_id} className="border-t border-slate-100">
              <td className="py-1 pr-2 font-medium">{l.description}</td>
              <td className="pr-2"><div className="flex items-center gap-1"><input className="input !w-24 !py-1" inputMode="decimal" value={l.quantity} onChange={(e) => setLines(lines.map((x: any, j: number) => (j === i ? { ...x, quantity: e.target.value } : x)))} /><span className="text-xs text-slate-500">{l.unit}</span></div></td>
              <td className="pr-2"><input className="input !w-24 !py-1" inputMode="decimal" value={l.rate} onChange={(e) => setLines(lines.map((x: any, j: number) => (j === i ? { ...x, rate: e.target.value } : x)))} /></td>
              <td className="text-right font-semibold">{money(amt(l))}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Bill date"><DateInput value={billDate} onChange={setBillDate} /></Field>
        <ImagePick label="Agency's bill / challan (optional)" pdf value={file} onChange={setFile} />
      </div>
    </Modal>
  );
}

/** Send a text on WhatsApp: through the API (Settings → WhatsApp) or by opening WhatsApp with the text. */
export function WaDialog({ to, text, event, refId, onClose }: { to?: string | null; text: string; event: string; refId?: string; onClose: () => void }) {
  const [num_, setNum] = useState(to ?? '');
  const [msg, setMsg] = useState(text);
  const send = useSave({ success: 'Sent on WhatsApp', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Send on WhatsApp" footer={<>
      <a className="btn-secondary" href={waLink(num_, msg)} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4" /> Open WhatsApp</a>
      <button className="btn-primary" disabled={send.isPending || num_.replace(/\D/g, '').length < 10} onClick={() => send.mutate({ method: 'post', url: '/api/whatsapp/send', body: { to: num_, message: msg, event, ref: refId } })}>{send.isPending ? <Spinner /> : <Send className="h-4 w-4" />} Send (API)</button>
    </>}>
      <div className="space-y-3">
        <Field label="Mobile"><input className="input" inputMode="tel" value={num_} onChange={(e) => setNum(e.target.value)} /></Field>
        <Field label="Message"><textarea className="input font-mono text-xs" rows={10} value={msg} onChange={(e) => setMsg(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function exportCsv(h: any, tab: Tab) {
  const name = `${h.agency.name}-${h.from}-${h.to}`.replace(/[^\w-]+/g, '_');
  if (tab === 'workers') return downloadCsv(`${name}-workers.csv`, h.workers, [{ key: 'device_pin', label: 'Device ID' }, { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'work_type', label: 'Work' }, { key: 'present', label: 'Present days' }, { key: 'hours', label: 'Hours' }, { key: 'days', label: `Days (÷${h.day_hours})` }]);
  if (tab === 'days') return downloadCsv(`${name}-days.csv`, h.days.map((d: any) => ({ date: fmtDate(d.date), present: d.present, hours: d.hours, ...Object.fromEntries(h.lines.map((l: any) => [l.id, d.qty[l.id] ?? ''])) })), [{ key: 'date', label: 'Date' }, { key: 'present', label: 'Present' }, { key: 'hours', label: 'Hours' }, ...h.lines.map((l: any) => ({ key: l.id, label: `${l.name} (${l.unit})` }))]);
  return downloadCsv(`${name}-bill.csv`, h.lines, [{ key: 'name', label: 'Line' }, { key: 'unit', label: 'Unit' }, { key: 'prev_qty', label: 'Previous' }, { key: 'qty', label: 'This period' }, { key: 'upto_qty', label: 'Up to date' }, { key: 'rate', label: 'Rate' }, { key: 'amount', label: 'Amount' }]);
}
