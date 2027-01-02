import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye, FileSpreadsheet, FileText, Image as ImageIcon, IndianRupee, Pencil, Plus, Send, Trash2, Unlock } from 'lucide-react';
import { fmtDate, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useAgencies, usePerm, useSiteId } from '@/lib/hooks';
import { useAuth } from '@/lib/store';
import { makePdf } from '@/lib/agencyReport';
import { exportBillsExcel } from '@/lib/billsExcel';
import { UNITS, billMessage, drawBill, drawStatement, qtyText, statementMessage, type Bill, type Lang } from '@/lib/billChallan';
import { DataTable, type Column } from '@/components/DataTable';
import { DateInput } from '@/components/DateInput';
import { Empty, Field, Loading, Modal, Spinner, cx } from '@/components/ui';

const MODES: Record<string, string> = { cash: 'Cash', bank: 'Bank / NEFT', upi: 'UPI', cheque: 'Cheque' };
const r2 = (n: number) => Math.round(n * 100) / 100;
type Status = 'all' | 'due' | 'paid';

/** Bills (invoices) of agencies that are not Depart and not Salaried, with part payments and WhatsApp challan. */
export default function VendorBills() {
  const siteId = useSiteId();
  const site = useAuth((s) => s.session?.main_site?.name) ?? '';
  const may = usePerm();
  const agencies = (useAgencies().data ?? []).filter((a: any) => !a.is_depart && !a.is_salaried);
  const [agencyId, setAgencyId] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const [edit, setEdit] = useState<Bill | 'new' | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [pay, setPay] = useState<{ agencyId: string; billId?: string } | null>(null);
  const [send, setSend] = useState<{ agencyId: string; billId?: string } | null>(null);
  const q = useQuery({ queryKey: ['vendor-bills', siteId], queryFn: () => api.get<{ bills: Bill[] }>(`/api/vendor-bills${qs({ site_id: siteId })}`) });
  const all = q.data?.bills ?? [];
  const bills = all.filter((b) => (!agencyId || b.agency_id === agencyId) && (status === 'all' || (status === 'due' ? b.balance > 0.009 : b.balance <= 0.009)));
  const sum = (k: 'total' | 'paid' | 'balance' | 'hold_left' | 'due_now') => r2(bills.reduce((s, b) => s + b[k], 0));
  // Per agency balance chips (all bills, not only the filtered ones).
  const byAgency = useMemo(() => {
    const m = new Map<string, { id: string; name: string; bal: number; n: number }>();
    for (const b of all) { const x = m.get(b.agency_id) ?? { id: b.agency_id, name: b.agency_name, bal: 0, n: 0 }; x.bal = r2(x.bal + b.balance); x.n++; m.set(b.agency_id, x); }
    return [...m.values()].sort((a, b) => b.bal - a.bal);
  }, [all]);
  const viewing = all.find((b) => b.id === view) ?? null;

  const cols: Column<Bill>[] = [
    { key: 'no', header: 'Bill #', className: 'w-16', sort: (b) => b.bill_no, cell: (b) => <span className="font-bold text-brand-700">#{b.bill_no}</span> },
    { key: 'kind', header: 'Type', sort: (b) => (b.bill_kind === 'child' ? (b.parent_no ? `Child of #${b.parent_no}` : 'Child – not linked') : 'Parent'), cell: (b) => b.bill_kind === 'child' ? (b.parent_no ? <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-800">Child of #{b.parent_no}</span> : <span className="rounded-full border border-dashed border-violet-400 bg-white px-2 py-0.5 text-xs font-bold text-violet-700">Child · not linked</span>) : <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-800">Parent</span> },
    { key: 'date', header: 'Date', sort: (b) => b.bill_date, cell: (b) => fmtDate(b.bill_date) },
    { key: 'agency', header: 'Agency', sort: (b) => b.agency_name, cell: (b) => <span className="font-semibold">{b.agency_name}</span> },
    { key: 'ref', header: 'Ref', sort: (b) => b.ref_no ?? '', cell: (b) => b.ref_no ?? '' },
    { key: 'items', header: 'Items', cell: (b) => <span className="text-xs text-slate-600">{b.lines.map((l) => l.description).join(', ')}</span> },
    { key: 'total', header: 'Total', className: 'text-right', sort: (b) => b.total, total: (x) => money(x.reduce((s, b) => s + b.total, 0)), cell: (b) => <span className="font-semibold tabular-nums">{money(b.total)}</span> },
    { key: 'paid', header: 'Paid', className: 'text-right', sort: (b) => b.paid, total: (x) => money(x.reduce((s, b) => s + b.paid, 0)), cell: (b) => <span className="tabular-nums text-[#0E700E]">{money(b.paid)}</span> },
    { key: 'balance', header: 'Balance', className: 'text-right', sort: (b) => b.balance, total: (x) => money(x.reduce((s, b) => s + b.balance, 0)), cell: (b) => <span className={cx('font-bold tabular-nums', b.balance > 0.009 ? 'text-[#B10E1C]' : 'text-[#0E700E]')}>{money(b.balance)}</span> },
    { key: 'hold', header: 'On hold', className: 'text-right', sort: (b) => b.hold_left, total: (x) => money(x.reduce((s, b) => s + b.hold_left, 0)), cell: (b) => b.hold > 0 ? <span className={cx('tabular-nums', b.hold_left > 0.009 ? 'font-semibold text-amber-700' : 'text-slate-400 line-through')} title={`Hold ${money(b.hold)} · released ${money(b.released)}`}>{money(b.hold_left > 0.009 ? b.hold_left : b.hold)}</span> : '' },
    { key: 'due', header: 'Pay now', className: 'text-right', sort: (b) => b.due_now, total: (x) => money(x.reduce((s, b) => s + b.due_now, 0)), cell: (b) => <span className={cx('font-bold tabular-nums', b.due_now > 0.009 ? 'text-[#B10E1C]' : 'text-slate-400')}>{money(b.due_now)}</span> },
    { key: 'st', header: 'Status', cell: (b) => b.balance > 0.009 && b.due_now <= 0.009 ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">On hold</span> : b.balance <= 0.009 ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">Paid</span> : b.paid > 0 ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Part paid</span> : <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">Unpaid</span> },
    { key: 'act', header: '', groupable: false, cell: (b) => (
      <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {may('ledger.pay') && b.due_now > 0.009 && <button className="btn-sm inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 font-semibold text-white hover:bg-emerald-700" onClick={() => setPay({ agencyId: b.agency_id, billId: b.id })}><IndianRupee className="h-3.5 w-3.5" /> Pay</button>}
        {may('ledger.send') && <button className="btn-ghost btn-sm" title="WhatsApp / download" onClick={() => setSend({ agencyId: b.agency_id, billId: b.id })}><Send className="h-4 w-4 text-emerald-700" /></button>}
        <button className="btn-ghost btn-sm" title="Open" onClick={() => setView(b.id)}><Eye className="h-4 w-4" /></button>
      </span>
    ) },
  ];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-fluent">
        <select className="input !w-auto min-w-[200px] font-semibold" value={agencyId} onChange={(e) => setAgencyId(e.target.value)}>
          <option value="">All agencies</option>
          {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <div className="inline-flex overflow-hidden rounded-lg text-xs font-semibold ring-1 ring-slate-300">
          {([['all', 'All'], ['due', 'Unpaid'], ['paid', 'Paid']] as const).map(([k, l]) => <button key={k} className={cx('px-3 py-1.5', status === k ? 'bg-brand-600 text-white' : 'bg-white text-slate-600')} onClick={() => setStatus(k)}>{l}</button>)}
        </div>
        <span className="ml-auto flex flex-wrap gap-1.5">
          {agencyId && may('ledger.send') && <button className="btn-secondary btn-sm" onClick={() => setSend({ agencyId })}><Send className="h-4 w-4 text-emerald-700" /> Statement</button>}
          {may('ledger.pay') && <button className="btn-sm inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50" disabled={!all.some((b) => b.due_now > 0.009)} onClick={() => setPay({ agencyId: agencyId || (all.find((b) => b.due_now > 0.009)?.agency_id ?? '') })}><IndianRupee className="h-4 w-4" /> Pay</button>}
          <button className="btn-secondary btn-sm" disabled={!bills.length} title="Excel: summary + one sheet per agency (the bills shown now)" onClick={() => exportBillsExcel(bills, site)}><FileSpreadsheet className="h-4 w-4 text-emerald-700" /> Excel</button>
          {may('ledger.add') && <button className="btn-primary btn-sm" onClick={() => setEdit('new')}><Plus className="h-4 w-4" /> New bill</button>}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 rounded-xl bg-white px-3 py-2 text-sm shadow-fluent">
        <span className="text-slate-600">Bills : <b>{bills.length}</b></span>
        <span className="text-slate-600">Billed : <b className="tabular-nums">{money(sum('total'))}</b></span>
        <span className="text-slate-600">Paid : <b className="tabular-nums text-[#0E700E]">{money(sum('paid'))}</b></span>
        <span className="text-slate-600">Balance : <b className="tabular-nums">{money(sum('balance'))}</b></span>
        <span className="text-slate-600">On hold : <b className="tabular-nums text-amber-700">{money(sum('hold_left'))}</b></span>
        <span className="text-slate-600">Pay now : <b className="tabular-nums text-[#B10E1C]">{money(sum('due_now'))}</b></span>
      </div>
      {byAgency.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {byAgency.map((a) => (
            <button key={a.id} onClick={() => setAgencyId(agencyId === a.id ? '' : a.id)} className={cx('rounded-full px-3 py-1 text-xs font-semibold ring-1', agencyId === a.id ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50')}>
              {a.name} · <span className={agencyId === a.id ? '' : a.bal > 0 ? 'text-[#B10E1C]' : 'text-[#0E700E]'}>{money(a.bal)}</span>
            </button>
          ))}
        </div>
      )}
      {q.isLoading ? <Loading /> : !all.length ? (
        <div className="card"><Empty title="No bills yet" text="Press “New bill” to enter a bill (items with qty × rate) of an agency / vendor. Then press Pay to pay it fully or in parts." /></div>
      ) : (
        <DataTable grid dense search storageKey="vendor-bills" rows={bills} columns={cols} onRowClick={(b) => setView(b.id)} initialSort={{ key: 'date', dir: 'desc' }} onRefresh={() => q.refetch()} found={(n) => `(${n}) bills`} />
      )}
      {edit && <BillEditor bill={edit === 'new' ? null : edit} bills={all} agencies={agencies} defaultAgency={agencyId} onClose={() => setEdit(null)} onSaved={(id) => { setEdit(null); setView(id); }} />}
      {viewing && <BillView key={viewing.id} bill={viewing} all={all} kids={all.filter((k) => k.parent_id === viewing.id)} onOpen={setView} onClose={() => setView(null)} onEdit={() => { setEdit(viewing); setView(null); }} onPay={() => setPay({ agencyId: viewing.agency_id, billId: viewing.id })} onSend={() => setSend({ agencyId: viewing.agency_id, billId: viewing.id })} />}
      {pay && <PayDialog bills={all} agencies={agencies} agencyId={pay.agencyId} billId={pay.billId} onClose={() => setPay(null)} onDone={(aid, ids) => { setPay(null); setSend({ agencyId: aid, billId: ids.length === 1 ? ids[0] : undefined }); }} />}
      {send && <SendDialog bills={all} agencyId={send.agencyId} billId={send.billId} onClose={() => setSend(null)} />}
    </div>
  );
}

type L = { description: string; qty: string; unit: string; qty2: string; unit2: string; rate: string; amount: string; hold: string };
const emptyLine = (u = '', u2 = 'NA - Not Applicable'): L => ({ description: '', qty: '', unit: u, qty2: '', unit2: u2, rate: '', amount: '', hold: '' });
const lineAmt = (l: L) => (l.qty !== '' && l.rate !== '' ? r2(Number(l.qty) * (l.qty2 === '' ? 1 : Number(l.qty2)) * Number(l.rate)) : Number(l.amount) || 0);
const dec = (v: string) => v.replace(/[^0-9.]/g, '');

function UnitPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select className="input !px-1.5 !py-1.5 text-xs" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
      {value && !UNITS.includes(value) && <option value={value}>{value}</option>}
    </select>
  );
}

function BillEditor({ bill, bills, agencies, defaultAgency, onClose, onSaved }: { bill: Bill | null; bills: Bill[]; agencies: { id: string; name: string }[]; defaultAgency: string; onClose: () => void; onSaved: (id: string) => void }) {
  const siteId = useSiteId();
  const [agencyId, setAgencyId] = useState(bill?.agency_id ?? defaultAgency);
  const [date, setDate] = useState(bill?.bill_date ?? todayIST());
  const [ref, setRef] = useState(bill?.ref_no ?? '');
  const [note, setNote] = useState(bill?.note ?? '');
  const [lines, setLines] = useState<L[]>(bill ? bill.lines.map((l) => ({ description: l.description, qty: l.qty == null ? '' : String(l.qty), unit: l.unit ?? '', qty2: l.qty2 == null ? '' : String(l.qty2), unit2: l.unit2 ?? '', rate: l.rate == null ? '' : String(l.rate), amount: String(l.amount), hold: l.hold_pct ? String(l.hold_pct) : '' })) : [emptyLine()]);
  const [billHold, setBillHold] = useState(bill?.hold_pct ? String(bill.hold_pct) : '');
  const [kind, setKind] = useState<'parent' | 'child'>(bill?.bill_kind ?? 'parent');
  const [parentId, setParentId] = useState(bill?.parent_id ?? '');
  const parents = bills.filter((b) => b.agency_id === agencyId && b.bill_kind !== 'child' && b.id !== bill?.id);
  const hasKids = !!bill && bills.some((b) => b.parent_id === bill.id);
  const save = useSave<{ id: string; message: string }>({ invalidate: ['vendor-bills'], onSuccess: (r) => onSaved(r.id) });
  const setL = (i: number, p: Partial<L>) => setLines((x) => { const n = x.map((l, j) => (j === i ? { ...l, ...p } : l)); if (i === n.length - 1 && (p.description || p.amount || p.rate)) n.push(emptyLine(n[i].unit, n[i].unit2)); return n; });
  const used = lines.filter((l) => l.description.trim() && lineAmt(l) > 0);
  const total = r2(used.reduce((s, l) => s + lineAmt(l), 0));
  const lineHold = r2(used.reduce((s, l) => s + (lineAmt(l) * Math.min(100, Number(l.hold) || 0)) / 100, 0));
  const billHoldAmt = r2(((total - lineHold) * Math.min(100, Number(billHold) || 0)) / 100);
  const hold = r2(lineHold + billHoldAmt);
  const bad = lines.some((l) => (l.qty || l.rate || l.amount) && !l.description.trim());
  const submit = () => save.mutate({
    method: bill ? 'put' : 'post', url: bill ? `/api/vendor-bills/${bill.id}` : '/api/vendor-bills',
    body: { agency_id: agencyId, site_id: bill?.site_id ?? (siteId || null), bill_date: date, ref_no: ref, note, bill_kind: kind, parent_id: kind === 'child' ? parentId || null : null, hold_pct: Math.min(100, Number(billHold) || 0), lines: used.map((l) => ({ description: l.description, qty: l.qty === '' ? null : Number(l.qty), unit: l.unit, qty2: l.qty2 === '' ? null : Number(l.qty2), unit2: l.unit2, rate: l.rate === '' ? null : Number(l.rate), hold_pct: Math.min(100, Number(l.hold) || 0), amount: lineAmt(l) })) },
  });
  return (
    <Modal open onClose={onClose} size="full" title={bill ? `Edit bill #${bill.bill_no}` : 'New bill'} footer={<>
      <span className="mr-auto text-lg font-bold tabular-nums text-brand-800">Total {money(total)}{hold > 0 && <span className="ml-2 text-sm font-semibold text-amber-700">· hold {money(hold)} · pay {money(r2(total - hold))}</span>}</span>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!agencyId || !used.length || total <= 0 || bad || save.isPending} onClick={submit}>{save.isPending && <Spinner />} Save bill</button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <Field label="Agency / vendor" required>
          <select className="input" value={agencyId} disabled={!!bill?.paid || hasKids} onChange={(e) => { setAgencyId(e.target.value); setParentId(''); }}><option value="">Select…</option>{agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        </Field>
        <Field label="Bill date"><DateInput value={date} onChange={setDate} /></Field>
        <Field label="Their bill no. (optional)"><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-slate-50 px-3 py-2">
        <span className="text-xs font-semibold text-slate-600">Bill type</span>
        <label className="flex items-center gap-1.5 text-sm font-semibold"><input type="radio" name="bill-kind" checked={kind === 'parent'} onChange={() => setKind('parent')} /> Parent bill</label>
        <label className={cx('flex items-center gap-1.5 text-sm font-semibold', hasKids && 'opacity-50')} title={hasKids ? 'This bill has child bills' : ''}><input type="radio" name="bill-kind" disabled={hasKids} checked={kind === 'child'} onChange={() => setKind('child')} /> Child bill</label>
        {kind === 'child' && (
          <select className="input !w-auto min-w-[260px] !py-1.5" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">Not linked yet (link to a parent later)</option>
            {parents.map((b) => <option key={b.id} value={b.id}>#{b.bill_no} · {fmtDate(b.bill_date)} · {money(b.total)}</option>)}
          </select>
        )}
      </div>
      <div className="mt-3 overflow-hidden rounded-lg border border-line">
        <table className="w-full table-fixed text-sm">
          <thead className="bg-brand-700 text-left text-xs font-semibold text-white">
            <tr><th className="w-7 px-1 py-2 text-right">#</th><th className="px-2 py-2">Item / work *</th><th className="w-16 px-1 py-2 text-right sm:w-20">Qty 1</th><th className="w-24 px-1 py-2 sm:w-32">Unit 1</th><th className="w-16 px-1 py-2 text-right sm:w-20">Qty 2</th><th className="w-24 px-1 py-2 sm:w-32">Unit 2</th><th className="w-20 px-1 py-2 text-right sm:w-24">Rate ₹</th><th className="w-24 px-1 py-2 text-right sm:w-28">Amount ₹</th><th className="w-14 px-1 py-2 text-right" title="Hold % on this line">Hold %</th><th className="w-8" /></tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const auto = l.qty !== '' && l.rate !== '';
              return (
                <tr key={i} className="border-t border-slate-100">
                  <td className="px-1 py-1 text-right text-xs text-slate-400">{i + 1}</td>
                  <td className="px-1 py-1"><input className="input !py-1.5" placeholder={i === 0 ? 'e.g. A4 xerox copies' : ''} value={l.description} onChange={(e) => setL(i, { description: e.target.value })} /></td>
                  <td className="px-1 py-1"><input className="input !px-1.5 !py-1.5 text-right tabular-nums" inputMode="decimal" value={l.qty} onChange={(e) => setL(i, { qty: dec(e.target.value) })} /></td>
                  <td className="px-1 py-1"><UnitPick value={l.unit} onChange={(v) => setL(i, { unit: v })} /></td>
                  <td className="px-1 py-1"><input className="input !px-1.5 !py-1.5 text-right tabular-nums" inputMode="decimal" placeholder="1" value={l.qty2} onChange={(e) => setL(i, { qty2: dec(e.target.value) })} /></td>
                  <td className="px-1 py-1"><UnitPick value={l.unit2} onChange={(v) => setL(i, { unit2: v })} /></td>
                  <td className="px-1 py-1"><input className="input !px-1.5 !py-1.5 text-right tabular-nums" inputMode="decimal" value={l.rate} onChange={(e) => setL(i, { rate: e.target.value.replace(/[^0-9.]/g, '') })} /></td>
                  <td className="px-1 py-1">{auto ? <div className="px-2 py-1.5 text-right font-semibold tabular-nums">{money(lineAmt(l))}</div> : <input className="input !py-1.5 text-right tabular-nums" inputMode="decimal" placeholder="0" value={l.amount} onChange={(e) => setL(i, { amount: e.target.value.replace(/[^0-9.]/g, '') })} />}</td>
                  <td className="px-1 py-1"><input className={cx('input !px-1.5 !py-1.5 text-right tabular-nums', Number(l.hold) > 0 && '!bg-amber-50 font-semibold text-amber-800')} inputMode="decimal" placeholder="0" value={l.hold} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, hold: dec(e.target.value) } : y)))} /></td>
                  <td className="py-1 pr-1">{lines.length > 1 && <button className="btn-ghost btn-sm !px-1.5 text-slate-400 hover:text-red-600" onClick={() => setLines((x) => x.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="text-sm">
            <tr className="border-t-2 border-brand-300 bg-brand-100 font-bold"><td colSpan={7} className="px-2 py-2 text-right">Total</td><td className="px-2 py-2 text-right tabular-nums">{money(total)}</td><td colSpan={2} /></tr>
            {lineHold > 0 && <tr className="bg-amber-50 text-amber-900"><td colSpan={7} className="px-2 py-1.5 text-right">Hold on lines</td><td className="px-2 py-1.5 text-right font-semibold tabular-nums">− {money(lineHold)}</td><td colSpan={2} /></tr>}
            <tr className="bg-amber-50 text-amber-900">
              <td colSpan={7} className="px-2 py-1.5 text-right">Bill hold % <span className="text-xs">(on {money(r2(total - lineHold))} left after line holds)</span></td>
              <td className="px-2 py-1 text-right font-semibold tabular-nums">{billHoldAmt > 0 ? `− ${money(billHoldAmt)}` : ''}</td>
              <td className="px-1 py-1"><input className="input !px-1.5 !py-1 text-right tabular-nums" inputMode="decimal" placeholder="0" value={billHold} onChange={(e) => setBillHold(dec(e.target.value))} /></td><td />
            </tr>
            {hold > 0 && <tr className="bg-emerald-50 font-bold text-emerald-900"><td colSpan={7} className="px-2 py-2 text-right">Payable now (hold {money(hold)} paid after work completion)</td><td className="px-2 py-2 text-right tabular-nums">{money(r2(total - hold))}</td><td colSpan={2} /></tr>}
          </tfoot>
        </table>
      </div>
      <p className="mt-1 text-xs text-slate-500">Qty 1 × Qty 2 × Rate makes the amount (Qty 2 blank = 1). Or leave Qty / Rate blank and type the amount. A new line comes as you type, with the same units.</p>
      <Field label="Note (optional)" className="mt-3"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {bill && bill.paid > 0 && <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">Already paid {money(bill.paid)} on this bill — the payable amount cannot be less than that.</p>}
    </Modal>
  );
}

/** Child bill: link it to a parent bill of the same agency, change the parent, or unlink. */
function LinkParent({ bill: b, bills }: { bill: Bill; bills: Bill[] }) {
  const parents = bills.filter((x) => x.agency_id === b.agency_id && x.bill_kind !== 'child' && x.id !== b.id);
  const [pid, setPid] = useState(b.parent_id ?? '');
  const save = useSave<{ message: string }>({ invalidate: ['vendor-bills'] });
  return (
    <div className={cx('mb-2 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm', b.parent_id ? 'bg-violet-50' : 'border border-dashed border-violet-400 bg-white')}>
      <span className="font-semibold text-violet-800">{b.parent_id ? 'Parent bill' : 'Not linked to a parent yet'}</span>
      <select className="input !w-auto min-w-[220px] !py-1" value={pid} onChange={(e) => setPid(e.target.value)}>
        <option value="">{parents.length ? 'Choose the parent bill…' : 'No parent bill for this agency yet'}</option>
        {parents.map((x) => <option key={x.id} value={x.id}>#{x.bill_no} · {fmtDate(x.bill_date)} · {money(x.total)}</option>)}
      </select>
      <button className="btn-primary btn-sm" disabled={!pid || pid === b.parent_id || save.isPending} onClick={() => save.mutate({ method: 'put', url: '/api/vendor-bills/link', body: { ids: [b.id], parent_id: pid } })}>{save.isPending && <Spinner />} Link to parent</button>
      {b.parent_id && <button className="btn-secondary btn-sm" disabled={save.isPending} onClick={() => save.mutate({ method: 'put', url: '/api/vendor-bills/link', body: { ids: [b.id], parent_id: null } }, { onSuccess: () => setPid('') })}>Unlink</button>}
    </div>
  );
}

/** Parent bill: pick waiting (unlinked) child bills of the same agency and join them to it. */
function AddChildren({ bill: b, bills }: { bill: Bill; bills: Bill[] }) {
  const waiting = bills.filter((x) => x.bill_kind === 'child' && !x.parent_id && x.agency_id === b.agency_id);
  const [pick, setPick] = useState<string[]>([]);
  const save = useSave<{ message: string }>({ invalidate: ['vendor-bills'], onSuccess: () => setPick([]) });
  return (
    <div className="mb-2 rounded-lg border border-dashed border-violet-400 bg-white px-3 py-2 text-sm">
      <div className="mb-1 font-semibold text-violet-800">{waiting.length} child bill(s) of this agency are not linked — tick to add here</div>
      <div className="flex flex-wrap gap-1.5">
        {waiting.map((x) => (
          <label key={x.id} className={cx('flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ring-1', pick.includes(x.id) ? 'bg-violet-100 font-semibold ring-violet-400' : 'ring-slate-200')}>
            <input type="checkbox" checked={pick.includes(x.id)} onChange={() => setPick((p) => (p.includes(x.id) ? p.filter((y) => y !== x.id) : [...p, x.id]))} />
            #{x.bill_no} · {fmtDate(x.bill_date)} · {money(x.total)}
          </label>
        ))}
        <button className="btn-primary btn-sm ml-auto" disabled={!pick.length || save.isPending} onClick={() => save.mutate({ method: 'put', url: '/api/vendor-bills/link', body: { ids: pick, parent_id: b.id } })}>{save.isPending && <Spinner />} Add {pick.length || ''} as child</button>
      </div>
    </div>
  );
}

function BillView({ bill: b, all, kids, onOpen, onClose, onEdit, onPay, onSend }: { bill: Bill; all: Bill[]; kids: Bill[]; onOpen: (id: string) => void; onClose: () => void; onEdit: () => void; onPay: () => void; onSend: () => void }) {
  const save = useSave({ invalidate: ['vendor-bills'] });
  const may = usePerm();
  const [rel, setRel] = useState(false);
  const kidsHold = r2(kids.reduce((s, k) => s + k.hold_left, 0));
  return (
    <Modal open onClose={onClose} size="lg" title={<span>Bill #{b.bill_no} <span className="text-sm font-normal text-white/80">· {b.agency_name}</span></span>} footer={<>
      {may('ledger.delete') && !b.payments.length && <button className="btn-secondary mr-auto text-red-700" onClick={() => confirm(`Delete bill #${b.bill_no}?`) && save.mutate({ method: 'del', url: `/api/vendor-bills/${b.id}` }, { onSuccess: onClose })}><Trash2 className="h-4 w-4" /> Delete</button>}
      {may('ledger.edit') && <button className="btn-secondary" onClick={onEdit}><Pencil className="h-4 w-4" /> Edit</button>}
      {may('ledger.send') && <button className="btn-secondary" onClick={onSend}><Send className="h-4 w-4 text-emerald-700" /> WhatsApp / PDF</button>}
      {may('ledger.release') && (b.hold_left > 0.009 || kidsHold > 0.009) && <button className="btn-primary !bg-amber-500 !text-amber-950 hover:!bg-amber-400" onClick={() => setRel(true)}><Unlock className="h-4 w-4" /> Release hold</button>}
      {may('ledger.pay') && b.due_now > 0.009 && <button className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" onClick={onPay}><IndianRupee className="h-4 w-4" /> Pay</button>}
    </>}>
      <div className={cx('mb-3 grid gap-2 text-center', b.hold > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3')}>
        <div className="rounded-lg bg-brand-50 p-2"><div className="text-xs text-slate-500">Total</div><div className="text-lg font-bold tabular-nums text-brand-800">{money(b.total)}</div></div>
        {b.hold > 0 && <div className="rounded-lg bg-amber-50 p-2"><div className="text-xs text-slate-500">On hold{b.released > 0 ? ` (of ${money(b.hold)})` : ''}</div><div className="text-lg font-bold tabular-nums text-amber-700">{money(b.hold_left)}</div></div>}
        <div className="rounded-lg bg-emerald-50 p-2"><div className="text-xs text-slate-500">Paid</div><div className="text-lg font-bold tabular-nums text-emerald-700">{money(b.paid)}</div></div>
        <div className={cx('rounded-lg p-2', b.due_now > 0.009 ? 'bg-red-50' : 'bg-emerald-50')}><div className="text-xs text-slate-500">Pay now</div><div className={cx('text-lg font-bold tabular-nums', b.due_now > 0.009 ? 'text-red-700' : 'text-emerald-700')}>{money(b.due_now)}</div></div>
      </div>
      {may('ledger.edit') && b.bill_kind === 'child' && <LinkParent bill={b} bills={all} />}
      {may('ledger.edit') && b.bill_kind !== 'child' && all.some((x) => x.bill_kind === 'child' && !x.parent_id && x.agency_id === b.agency_id) && <AddChildren bill={b} bills={all} />}
      {b.bill_kind === 'child' && b.parent_id && <button className="mb-2 rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-800 hover:bg-violet-200" onClick={() => onOpen(b.parent_id!)}>Child bill of #{b.parent_no} — open parent</button>}
      <div className="mb-2 text-xs text-slate-500">{fmtDate(b.bill_date)}{b.ref_no ? ` · Ref ${b.ref_no}` : ''}{b.note ? ` · ${b.note}` : ''}</div>
      <table className="w-full text-sm">
        <thead className="bg-slate-100 text-left text-xs text-slate-600"><tr><th className="px-2 py-1.5">Item</th><th className="px-2 py-1.5 text-right">Qty</th><th className="px-2 py-1.5 text-right">Rate</th><th className="px-2 py-1.5 text-right">Amount</th></tr></thead>
        <tbody>{b.lines.map((l, i) => <tr key={i} className="border-t border-slate-100"><td className="px-2 py-1.5">{l.description}{l.hold_pct > 0 && <span className="ml-1.5 rounded bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800">hold {l.hold_pct}%</span>}</td><td className="px-2 py-1.5 text-right tabular-nums">{qtyText(l)}</td><td className="px-2 py-1.5 text-right tabular-nums">{l.rate != null ? money(l.rate) : ''}</td><td className="px-2 py-1.5 text-right font-semibold tabular-nums">{money(l.amount)}</td></tr>)}</tbody>
      </table>
      {kids.length > 0 && (
        <div className="mt-4">
          <div className="mb-1 text-sm font-semibold">Child bills ({kids.length})</div>
          <div className="divide-y divide-line rounded-lg border border-violet-200">
            {kids.map((k) => (
              <button key={k.id} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-violet-50" onClick={() => onOpen(k.id)}>
                <span className="w-12 font-bold text-violet-700">#{k.bill_no}</span><span className="w-24">{fmtDate(k.bill_date)}</span>
                <span className="flex-1 truncate text-xs text-slate-500">{k.lines.map((l) => l.description).join(', ')}</span>
                <span className="tabular-nums">{money(k.total)}</span><span className={cx('w-24 text-right font-semibold tabular-nums', k.balance > 0.009 ? 'text-red-700' : 'text-emerald-700')}>{money(k.balance)}</span>
              </button>
            ))}
            <div className="flex items-center gap-3 bg-violet-50 px-3 py-2 text-sm font-bold"><span className="flex-1">Parent + child bills</span><span className="tabular-nums">{money(r2(b.total + kids.reduce((s, k) => s + k.total, 0)))}</span><span className="w-24 text-right tabular-nums text-red-700">{money(r2(b.balance + kids.reduce((s, k) => s + k.balance, 0)))}</span></div>
          </div>
        </div>
      )}
      {b.hold > 0 && <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Hold {money(b.hold)}{b.hold_pct > 0 ? ` (incl. bill hold ${b.hold_pct}% on what is left after line holds)` : ''} — paid after work completion with “Release hold”.</div>}
      {b.releases.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-sm font-semibold">Hold released</div>
          <div className="divide-y divide-line rounded-lg border border-amber-200">
            {b.releases.map((r) => (
              <div key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-24 font-semibold">{fmtDate(r.release_date)}</span>
                <span className="flex-1 text-xs text-slate-500">{[r.pct ? `${r.pct}% of hold` : '', r.note].filter(Boolean).join(' · ')}</span>
                <span className="font-bold tabular-nums text-amber-700">{money(r.amount)}</span>
                {may('ledger.release') && <button className="btn-ghost btn-sm" onClick={() => confirm(`Delete this release of ${money(r.amount)}?`) && save.mutate({ method: 'del', url: `/api/vendor-bill-releases/${r.id}` })} aria-label="Delete release"><Trash2 className="h-4 w-4 text-red-600" /></button>}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="mt-4 mb-1 text-sm font-semibold">Payment history</div>
      {!b.payments.length ? <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">No payment yet.</div> : (
        <div className="divide-y divide-line rounded-lg border border-line">
          {b.payments.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-24 font-semibold">{fmtDate(p.pay_date)}</span>
              <span className="flex-1 text-xs text-slate-500">{[MODES[p.mode] ?? p.mode, p.reference].filter(Boolean).join(' · ')}</span>
              <span className="font-bold tabular-nums text-emerald-700">{money(p.amount)}</span>
              {may('ledger.delete') && <button className="btn-ghost btn-sm" onClick={() => confirm(`Delete this payment of ${money(p.amount)}?`) && save.mutate({ method: 'del', url: `/api/vendor-bill-payments/${p.id}` })} aria-label="Delete payment"><Trash2 className="h-4 w-4 text-red-600" /></button>}
            </div>
          ))}
        </div>
      )}
      {rel && <ReleaseDialog bill={b} kids={kids} onClose={() => setRel(false)} />}
    </Modal>
  );
}

function ReleaseDialog({ bill: b, kids, onClose }: { bill: Bill; kids: Bill[]; onClose: () => void }) {
  const [by, setBy] = useState<'pct' | 'amount'>('pct');
  const [value, setValue] = useState('100');
  const [date, setDate] = useState(todayIST());
  const [note, setNote] = useState('');
  const [withKids, setWithKids] = useState(kids.some((k) => k.hold_left > 0.009));
  const save = useSave<{ message: string }>({ invalidate: ['vendor-bills'], onSuccess: (r) => { alert(r.message); onClose(); } });
  const v = Number(value) || 0;
  const targets = [b, ...(withKids && by === 'pct' ? kids : [])].filter((x) => x.hold_left > 0.009);
  const amt = r2(targets.reduce((s, x) => s + (by === 'pct' ? Math.min(x.hold_left, (x.hold * Math.min(100, v)) / 100) : Math.min(v, x.hold_left)), 0));
  const bad = v <= 0 || (by === 'pct' ? v > 100 : v > b.hold_left + 0.001);
  return (
    <Modal open onClose={onClose} size="sm" title={`Release hold · #${b.bill_no}`} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary !bg-amber-500 !text-amber-950 hover:!bg-amber-400" disabled={bad || amt <= 0 || save.isPending} onClick={() => save.mutate({ method: 'post', url: `/api/vendor-bills/${b.id}/release`, body: { release_date: date, by, value: v, note, with_children: withKids && by === 'pct' } })}>{save.isPending && <Spinner />} Release {money(amt)}</button>
    </>}>
      <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">On hold: <b>{money(b.hold_left)}</b>{b.released > 0 && <> of {money(b.hold)} (released {money(b.released)})</>}</div>
      <div className="mb-2 inline-flex overflow-hidden rounded-lg text-xs font-semibold ring-1 ring-slate-300">
        <button className={cx('px-3 py-1.5', by === 'pct' ? 'bg-brand-600 text-white' : 'bg-white text-slate-600')} onClick={() => { setBy('pct'); setValue('100'); }}>% of hold</button>
        <button className={cx('px-3 py-1.5', by === 'amount' ? 'bg-brand-600 text-white' : 'bg-white text-slate-600')} onClick={() => { setBy('amount'); setValue(String(b.hold_left)); }}>₹ amount</button>
      </div>
      <Field label={by === 'pct' ? 'Release % (100 = all of the hold)' : 'Release ₹'}>
        <input autoFocus className={cx('input text-lg font-bold tabular-nums', bad && '!border-red-500')} inputMode="decimal" value={value} onChange={(e) => setValue(dec(e.target.value))} />
      </Field>
      {by === 'pct' && <div className="mt-1 flex gap-1.5">{[25, 50, 100].map((x) => <button key={x} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold hover:bg-slate-200" onClick={() => setValue(String(x))}>{x}%</button>)}</div>}
      {kids.some((k) => k.hold_left > 0.009) && (
        <label className={cx('mt-3 flex items-center gap-2 text-sm', by !== 'pct' && 'opacity-50')}><input type="checkbox" disabled={by !== 'pct'} checked={withKids && by === 'pct'} onChange={(e) => setWithKids(e.target.checked)} /> Also release the same % on its {kids.filter((k) => k.hold_left > 0.009).length} child bill(s)</label>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Date"><DateInput value={date} onChange={setDate} /></Field>
        <Field label="Note"><input className="input" placeholder="e.g. work complete" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <p className="mt-2 text-xs text-slate-500">Released money becomes “Pay now” — then press Pay.</p>
    </Modal>
  );
}

type Entry = { pay_date: string; amount: string; bill: string; mode: string; reference: string; note: string };
const newEntry = (prev?: Entry, bill = ''): Entry => ({ pay_date: prev?.pay_date ?? todayIST(), amount: '', bill, mode: prev?.mode ?? 'cash', reference: '', note: '' });

/** Pay one agency: one or many entries (each with its own date, e.g. old payments), each to a bill or oldest bills first. Saved together. */
function PayDialog({ bills, agencies, agencyId: a0, billId, onClose, onDone }: { bills: Bill[]; agencies: { id: string; name: string }[]; agencyId: string; billId?: string; onClose: () => void; onDone: (agencyId: string, billIds: string[]) => void }) {
  const [agencyId, setAgencyId] = useState(a0);
  const open = bills.filter((b) => b.agency_id === agencyId && b.due_now > 0.009).sort((a, b) => a.bill_date.localeCompare(b.bill_date) || a.bill_no - b.bill_no);
  const [rows, setRows] = useState<Entry[]>(() => { const b = bills.find((x) => x.id === billId); return [{ ...newEntry(undefined, b?.id ?? ''), amount: b ? String(b.due_now) : '' }]; });
  const save = useSave<{ message: string }>({ invalidate: ['vendor-bills'] });
  const setRow = (i: number, p: Partial<Entry>) => setRows((x) => x.map((r, j) => (j === i ? { ...r, ...p } : r)));

  // Work out, entry by entry, which bill gets what (a chosen bill, or the oldest bills first with what is still left).
  const left = new Map(open.map((b) => [b.id, b.due_now]));
  const plan = rows.map((r) => {
    let amt = Number(r.amount) || 0;
    const alloc: { bill_id: string; amount: number }[] = [];
    let err = '';
    if (amt > 0 && r.bill) {
      const l = left.get(r.bill) ?? 0;
      if (amt > l + 0.001) err = `Only ${money(l)} left on this bill`;
      else { alloc.push({ bill_id: r.bill, amount: r2(amt) }); left.set(r.bill, r2(l - amt)); }
    } else if (amt > 0) {
      for (const b of open) {
        if (amt <= 0.001) break;
        const l = left.get(b.id) ?? 0;
        if (l <= 0.001) continue;
        const x = r2(Math.min(l, amt));
        alloc.push({ bill_id: b.id, amount: x });
        left.set(b.id, r2(l - x)); amt = r2(amt - x);
      }
      if (amt > 0.001) err = `${money(amt)} more than all bills can take now`;
    }
    return { alloc, err };
  });
  const used = rows.map((r, i) => ({ r, p: plan[i] })).filter(({ r }) => (Number(r.amount) || 0) > 0);
  const hasErr = plan.some((p) => p.err) || used.some(({ r }) => !r.pay_date);
  const sum = r2(used.reduce((s, { r }) => s + (Number(r.amount) || 0), 0));
  const paying = (id: string) => r2((open.find((b) => b.id === id)?.due_now ?? 0) - (left.get(id) ?? 0));
  const submit = () => save.mutate({
    method: 'post', url: '/api/vendor-bills/pay',
    body: { agency_id: agencyId, payments: used.map(({ r, p }) => ({ pay_date: r.pay_date, mode: r.mode, reference: r.reference, note: r.note, alloc: p.alloc })) },
  }, { onSuccess: (res) => { alert(res.message); onDone(agencyId, [...new Set(used.flatMap(({ p }) => p.alloc.map((x) => x.bill_id)))]); } });

  return (
    <Modal open onClose={onClose} size="xl" title="Pay bills" footer={<>
      <span className="mr-auto text-lg font-bold tabular-nums text-emerald-700">Pay {money(sum)}{used.length > 1 && <span className="ml-2 text-sm font-semibold text-slate-500">in {used.length} entries</span>}</span>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" disabled={!used.length || hasErr || save.isPending} onClick={submit}>{save.isPending && <Spinner />} Save {used.length > 1 ? `${used.length} payments` : 'payment'}</button>
    </>}>
      <Field label="Agency / vendor">
        <select className="input" value={agencyId} onChange={(e) => { setAgencyId(e.target.value); setRows([newEntry(rows[0])]); }}>
          <option value="">Select…</option>
          {agencies.filter((a) => bills.some((b) => b.agency_id === a.id && b.due_now > 0.009)).map((a) => <option key={a.id} value={a.id}>{a.name} · {money(r2(bills.filter((b) => b.agency_id === a.id).reduce((s, b) => s + b.due_now, 0)))} due</option>)}
        </select>
      </Field>
      {!agencyId ? null : !open.length ? <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Nothing to pay now for this agency (any held money must be released first).</div> : <>
        <div className="mt-3 overflow-hidden rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left text-xs text-slate-600"><tr><th className="px-2 py-1.5">Bill</th><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5 text-right">Total</th><th className="px-2 py-1.5 text-right">Can pay now</th><th className="px-2 py-1.5 text-right">Paying now</th><th className="px-2 py-1.5 text-right">Left after</th></tr></thead>
            <tbody>
              {open.map((b) => {
                const v = paying(b.id);
                return (
                  <tr key={b.id} className={cx('border-t border-slate-100', v > 0 && 'bg-emerald-50/60')}>
                    <td className="px-2 py-1.5 font-bold text-brand-700">#{b.bill_no}<span className="block max-w-[260px] truncate text-[11px] font-normal text-slate-500">{b.lines.map((l) => l.description).join(', ')}</span></td>
                    <td className="px-2 py-1.5">{fmtDate(b.bill_date)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(b.total)}</td>
                    <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-[#B10E1C]">{money(b.due_now)}{b.hold_left > 0.009 && <span className="block text-[10px] font-normal text-amber-700">+{money(b.hold_left)} on hold</span>}</td>
                    <td className="px-2 py-1.5 text-right font-bold tabular-nums text-emerald-700">{v > 0 ? money(v) : ''}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(left.get(b.id) ?? 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mb-1 mt-4 flex items-center justify-between">
          <span className="text-sm font-semibold">Payment entries <span className="font-normal text-slate-500">— add old dates too; all are saved together</span></span>
          <button className="btn-secondary btn-sm" onClick={() => setRows((x) => [...x, newEntry(x[x.length - 1])])}><Plus className="h-4 w-4" /> Add entry</button>
        </div>
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-emerald-700 text-left text-xs font-semibold text-white"><tr><th className="w-8 px-2 py-2 text-right">#</th><th className="w-40 px-2 py-2">Date</th><th className="w-32 px-2 py-2 text-right">Amount ₹</th><th className="w-44 px-2 py-2">To bill</th><th className="w-28 px-2 py-2">Mode</th><th className="px-2 py-2">Reference / note</th><th className="w-8" /></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={cx('border-t border-slate-100 align-top', plan[i].err && 'bg-red-50')}>
                  <td className="px-2 py-2 text-right text-xs text-slate-400">{i + 1}</td>
                  <td className="px-1 py-1"><DateInput value={r.pay_date} onChange={(v) => setRow(i, { pay_date: v })} /></td>
                  <td className="px-1 py-1">
                    <input className={cx('input !py-1.5 text-right font-bold tabular-nums', plan[i].err && '!border-red-500')} inputMode="decimal" placeholder="0" value={r.amount} onChange={(e) => setRow(i, { amount: dec(e.target.value) })} />
                    {plan[i].err && <div className="mt-0.5 text-[11px] text-red-700">{plan[i].err}</div>}
                    {!plan[i].err && !r.bill && plan[i].alloc.length > 0 && <div className="mt-0.5 text-[11px] text-slate-500">→ {plan[i].alloc.map((x) => `#${open.find((b) => b.id === x.bill_id)?.bill_no} ${money(x.amount)}`).join(', ')}</div>}
                  </td>
                  <td className="px-1 py-1"><select className="input !py-1.5" value={r.bill} onChange={(e) => setRow(i, { bill: e.target.value })}><option value="">Oldest bills first</option>{open.map((b) => <option key={b.id} value={b.id}>#{b.bill_no} · {fmtDate(b.bill_date)}</option>)}</select></td>
                  <td className="px-1 py-1"><select className="input !py-1.5" value={r.mode} onChange={(e) => setRow(i, { mode: e.target.value })}>{Object.entries(MODES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                  <td className="px-1 py-1 space-y-1"><input className="input !py-1.5" placeholder="UPI / cheque no." value={r.reference} onChange={(e) => setRow(i, { reference: e.target.value })} /><input className="input !py-1.5 text-xs" placeholder="Note (optional)" value={r.note} onChange={(e) => setRow(i, { note: e.target.value })} /></td>
                  <td className="py-2 pr-1">{rows.length > 1 && <button className="btn-ghost btn-sm !px-1.5 text-slate-400 hover:text-red-600" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label="Remove entry"><Trash2 className="h-4 w-4" /></button>}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="border-t-2 border-emerald-300 bg-emerald-50 font-bold"><td colSpan={2} className="px-2 py-2 text-right">Total</td><td className="px-2 py-2 text-right tabular-nums text-emerald-800">{money(sum)}</td><td colSpan={4} /></tr></tfoot>
          </table>
        </div>
        <p className="mt-1 text-xs text-slate-500">Each entry is one payment with its own date, mode and reference. "Oldest bills first" fills the oldest bill, then the next.</p>
      </>}
    </Modal>
  );
}

/** Bill challan or the agency statement as a photo / PDF: download or send on WhatsApp. */
function SendDialog({ bills, agencyId, billId, onClose }: { bills: Bill[]; agencyId: string; billId?: string; onClose: () => void }) {
  const site = useAuth((s) => s.session?.main_site?.name) ?? '';
  const mine = bills.filter((b) => b.agency_id === agencyId);
  const [what, setWhat] = useState<string>(billId ?? 'statement');
  const [lang, setLang] = useState<Lang>('en');
  const first = mine[0];
  const [mobile, setMobile] = useState(first?.agency_mobile ?? '');
  const [saveNo, setSaveNo] = useState(!first?.agency_mobile);
  const [busy, setBusy] = useState('');
  const bill = mine.find((b) => b.id === what);
  const page = useMemo(() => (bill ? drawBill(bill, site, lang) : first ? drawStatement(first.agency_name, mine, site, lang) : null), [what, lang, bills, site]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = `${first?.agency_name ?? 'agency'}-${bill ? `bill-${bill.bill_no}` : 'statement'}`;
  const digits = mobile.replace(/[^0-9]/g, '');
  const okNo = digits.length === 10 || (digits.length >= 12 && digits.length <= 13);
  const sendIt = useSave({ invalidate: ['vendor-bills', 'agencies'], onSuccess: (r: any) => alert(r.message) });
  const go = async (kind: 'image' | 'pdf') => {
    if (!page || !first) return;
    setBusy(kind);
    try {
      const file = kind === 'image' ? page.url : makePdf([page]);
      await sendIt.mutateAsync({ method: 'post', url: `/api/depart/agency/${agencyId}/whatsapp`, body: { file, kind, mobile: digits, save_mobile: saveNo, message: bill ? billMessage(bill, lang) : statementMessage(first.agency_name, mine, lang), name } });
    } catch { /* toast */ } finally { setBusy(''); }
  };
  const download = (url: string, n: string) => { const a = document.createElement('a'); a.href = url; a.download = n; a.click(); };
  if (!first) return null;
  return (
    <Modal open onClose={onClose} size="xl" title={<span>Send <span className="text-sm font-normal text-white/80">· {first.agency_name}</span></span>} footer={<>
      <button className="btn-secondary mr-auto" disabled={!page} onClick={() => page && download(page.url, `${name}.jpg`)}><Download className="h-4 w-4" /> Photo</button>
      <button className="btn-secondary" disabled={!page} onClick={() => page && download(makePdf([page]), `${name}.pdf`)}><Download className="h-4 w-4" /> PDF</button>
      <button className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" disabled={!okNo || !!busy} onClick={() => go('image')}>{busy === 'image' ? <Spinner /> : <ImageIcon className="h-4 w-4" />} Send photo</button>
      <button className="btn-primary !bg-emerald-700 hover:!bg-emerald-800" disabled={!okNo || !!busy} onClick={() => go('pdf')}>{busy === 'pdf' ? <Spinner /> : <FileText className="h-4 w-4" />} Send PDF</button>
    </>}>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
        <div className="max-h-[72vh] overflow-auto rounded-lg border border-line bg-slate-100 p-2">{page && <img src={page.url} alt="" className="mx-auto w-full max-w-[440px] rounded shadow" />}</div>
        <div className="space-y-3 text-sm">
          <Field label="What to send">
            <select className="input" value={what} onChange={(e) => setWhat(e.target.value)}>
              <option value="statement">Full statement (all bills + payments)</option>
              {mine.map((b) => <option key={b.id} value={b.id}>Bill #{b.bill_no} · {fmtDate(b.bill_date)} · {money(b.total)}</option>)}
            </select>
          </Field>
          <div>
            <div className="mb-1 text-xs font-medium text-slate-600">Language</div>
            <div className="inline-flex overflow-hidden rounded-md border border-slate-300 text-sm font-semibold">
              {(['en', 'gu'] as const).map((k) => <button key={k} className={cx('px-3 py-1.5', lang === k ? 'bg-brand-600 text-white' : 'bg-white text-slate-700')} onClick={() => setLang(k)}>{k === 'en' ? 'English' : 'ગુજરાતી'}</button>)}
            </div>
          </div>
          <Field label="Mobile (WhatsApp)"><input className="input text-lg tabular-nums" inputMode="tel" placeholder="10 digit number" value={mobile} onChange={(e) => setMobile(e.target.value)} /></Field>
          {digits !== String(first.agency_mobile ?? '').replace(/[^0-9]/g, '') && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={saveNo} onChange={(e) => setSaveNo(e.target.checked)} /> Save this number to the agency</label>}
        </div>
      </div>
    </Modal>
  );
}
