import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye, FileText, Image as ImageIcon, IndianRupee, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { fmtDate, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useAgencies, useSiteId } from '@/lib/hooks';
import { useAuth } from '@/lib/store';
import { makePdf } from '@/lib/agencyReport';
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
  const sum = (k: 'total' | 'paid' | 'balance') => r2(bills.reduce((s, b) => s + b[k], 0));
  // Per agency balance chips (all bills, not only the filtered ones).
  const byAgency = useMemo(() => {
    const m = new Map<string, { id: string; name: string; bal: number; n: number }>();
    for (const b of all) { const x = m.get(b.agency_id) ?? { id: b.agency_id, name: b.agency_name, bal: 0, n: 0 }; x.bal = r2(x.bal + b.balance); x.n++; m.set(b.agency_id, x); }
    return [...m.values()].sort((a, b) => b.bal - a.bal);
  }, [all]);
  const viewing = all.find((b) => b.id === view) ?? null;

  const cols: Column<Bill>[] = [
    { key: 'no', header: 'Bill #', className: 'w-16', sort: (b) => b.bill_no, cell: (b) => <span className="font-bold text-brand-700">#{b.bill_no}</span> },
    { key: 'kind', header: 'Type', sort: (b) => (b.bill_kind === 'child' ? `Child of #${b.parent_no}` : 'Parent'), cell: (b) => b.bill_kind === 'child' ? <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-800">Child of #{b.parent_no}</span> : <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-800">Parent</span> },
    { key: 'date', header: 'Date', sort: (b) => b.bill_date, cell: (b) => fmtDate(b.bill_date) },
    { key: 'agency', header: 'Agency', sort: (b) => b.agency_name, cell: (b) => <span className="font-semibold">{b.agency_name}</span> },
    { key: 'ref', header: 'Ref', sort: (b) => b.ref_no ?? '', cell: (b) => b.ref_no ?? '' },
    { key: 'items', header: 'Items', cell: (b) => <span className="text-xs text-slate-600">{b.lines.map((l) => l.description).join(', ')}</span> },
    { key: 'total', header: 'Total', className: 'text-right', sort: (b) => b.total, total: (x) => money(x.reduce((s, b) => s + b.total, 0)), cell: (b) => <span className="font-semibold tabular-nums">{money(b.total)}</span> },
    { key: 'paid', header: 'Paid', className: 'text-right', sort: (b) => b.paid, total: (x) => money(x.reduce((s, b) => s + b.paid, 0)), cell: (b) => <span className="tabular-nums text-[#0E700E]">{money(b.paid)}</span> },
    { key: 'balance', header: 'Balance', className: 'text-right', sort: (b) => b.balance, total: (x) => money(x.reduce((s, b) => s + b.balance, 0)), cell: (b) => <span className={cx('font-bold tabular-nums', b.balance > 0.009 ? 'text-[#B10E1C]' : 'text-[#0E700E]')}>{money(b.balance)}</span> },
    { key: 'st', header: 'Status', cell: (b) => b.balance <= 0.009 ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">Paid</span> : b.paid > 0 ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Part paid</span> : <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">Unpaid</span> },
    { key: 'act', header: '', groupable: false, cell: (b) => (
      <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {b.balance > 0.009 && <button className="btn-sm inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 font-semibold text-white hover:bg-emerald-700" onClick={() => setPay({ agencyId: b.agency_id, billId: b.id })}><IndianRupee className="h-3.5 w-3.5" /> Pay</button>}
        <button className="btn-ghost btn-sm" title="WhatsApp / download" onClick={() => setSend({ agencyId: b.agency_id, billId: b.id })}><Send className="h-4 w-4 text-emerald-700" /></button>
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
          {agencyId && <button className="btn-secondary btn-sm" onClick={() => setSend({ agencyId })}><Send className="h-4 w-4 text-emerald-700" /> Statement</button>}
          <button className="btn-sm inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50" disabled={!all.some((b) => b.balance > 0.009)} onClick={() => setPay({ agencyId: agencyId || (byAgency.find((a) => a.bal > 0)?.id ?? '') })}><IndianRupee className="h-4 w-4" /> Pay</button>
          <button className="btn-primary btn-sm" onClick={() => setEdit('new')}><Plus className="h-4 w-4" /> New bill</button>
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 rounded-xl bg-white px-3 py-2 text-sm shadow-fluent">
        <span className="text-slate-600">Bills : <b>{bills.length}</b></span>
        <span className="text-slate-600">Billed : <b className="tabular-nums">{money(sum('total'))}</b></span>
        <span className="text-slate-600">Paid : <b className="tabular-nums text-[#0E700E]">{money(sum('paid'))}</b></span>
        <span className="text-slate-600">Balance : <b className="tabular-nums text-[#B10E1C]">{money(sum('balance'))}</b></span>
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
      {viewing && <BillView key={viewing.id} bill={viewing} kids={all.filter((k) => k.parent_id === viewing.id)} onOpen={setView} onClose={() => setView(null)} onEdit={() => { setEdit(viewing); setView(null); }} onPay={() => setPay({ agencyId: viewing.agency_id, billId: viewing.id })} onSend={() => setSend({ agencyId: viewing.agency_id, billId: viewing.id })} />}
      {pay && <PayDialog bills={all} agencies={agencies} agencyId={pay.agencyId} billId={pay.billId} onClose={() => setPay(null)} onDone={(aid, ids) => { setPay(null); setSend({ agencyId: aid, billId: ids.length === 1 ? ids[0] : undefined }); }} />}
      {send && <SendDialog bills={all} agencyId={send.agencyId} billId={send.billId} onClose={() => setSend(null)} />}
    </div>
  );
}

type L = { description: string; qty: string; unit: string; qty2: string; unit2: string; rate: string; amount: string };
const emptyLine = (u = '', u2 = 'NA - Not Applicable'): L => ({ description: '', qty: '', unit: u, qty2: '', unit2: u2, rate: '', amount: '' });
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
  const [lines, setLines] = useState<L[]>(bill ? bill.lines.map((l) => ({ description: l.description, qty: l.qty == null ? '' : String(l.qty), unit: l.unit ?? '', qty2: l.qty2 == null ? '' : String(l.qty2), unit2: l.unit2 ?? '', rate: l.rate == null ? '' : String(l.rate), amount: String(l.amount) })) : [emptyLine()]);
  const [kind, setKind] = useState<'parent' | 'child'>(bill?.bill_kind ?? 'parent');
  const [parentId, setParentId] = useState(bill?.parent_id ?? '');
  const parents = bills.filter((b) => b.agency_id === agencyId && b.bill_kind !== 'child' && b.id !== bill?.id);
  const hasKids = !!bill && bills.some((b) => b.parent_id === bill.id);
  const save = useSave<{ id: string; message: string }>({ invalidate: ['vendor-bills'], onSuccess: (r) => onSaved(r.id) });
  const setL = (i: number, p: Partial<L>) => setLines((x) => { const n = x.map((l, j) => (j === i ? { ...l, ...p } : l)); if (i === n.length - 1 && (p.description || p.amount || p.rate)) n.push(emptyLine(n[i].unit, n[i].unit2)); return n; });
  const used = lines.filter((l) => l.description.trim() && lineAmt(l) > 0);
  const total = r2(used.reduce((s, l) => s + lineAmt(l), 0));
  const bad = lines.some((l) => (l.qty || l.rate || l.amount) && !l.description.trim());
  const submit = () => save.mutate({
    method: bill ? 'put' : 'post', url: bill ? `/api/vendor-bills/${bill.id}` : '/api/vendor-bills',
    body: { agency_id: agencyId, site_id: bill?.site_id ?? (siteId || null), bill_date: date, ref_no: ref, note, bill_kind: kind, parent_id: kind === 'child' ? parentId || null : null, lines: used.map((l) => ({ description: l.description, qty: l.qty === '' ? null : Number(l.qty), unit: l.unit, qty2: l.qty2 === '' ? null : Number(l.qty2), unit2: l.unit2, rate: l.rate === '' ? null : Number(l.rate), amount: lineAmt(l) })) },
  });
  return (
    <Modal open onClose={onClose} size="full" title={bill ? `Edit bill #${bill.bill_no}` : 'New bill'} footer={<>
      <span className="mr-auto text-lg font-bold tabular-nums text-brand-800">Total {money(total)}</span>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!agencyId || !used.length || total <= 0 || bad || (kind === 'child' && !parentId) || save.isPending} onClick={submit}>{save.isPending && <Spinner />} Save bill</button>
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
          <select className={cx('input !w-auto min-w-[240px] !py-1.5', !parentId && '!border-amber-500')} value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">{agencyId ? (parents.length ? 'Choose the parent bill…' : 'No parent bill for this agency yet') : 'Choose the agency first'}</option>
            {parents.map((b) => <option key={b.id} value={b.id}>#{b.bill_no} · {fmtDate(b.bill_date)} · {money(b.total)}</option>)}
          </select>
        )}
      </div>
      <div className="mt-3 overflow-hidden rounded-lg border border-line">
        <table className="w-full table-fixed text-sm">
          <thead className="bg-brand-700 text-left text-xs font-semibold text-white">
            <tr><th className="w-7 px-1 py-2 text-right">#</th><th className="px-2 py-2">Item / work *</th><th className="w-16 px-1 py-2 text-right sm:w-20">Qty 1</th><th className="w-24 px-1 py-2 sm:w-32">Unit 1</th><th className="w-16 px-1 py-2 text-right sm:w-20">Qty 2</th><th className="w-24 px-1 py-2 sm:w-32">Unit 2</th><th className="w-20 px-1 py-2 text-right sm:w-24">Rate ₹</th><th className="w-24 px-1 py-2 text-right sm:w-28">Amount ₹</th><th className="w-8" /></tr>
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
                  <td className="py-1 pr-1">{lines.length > 1 && <button className="btn-ghost btn-sm !px-1.5 text-slate-400 hover:text-red-600" onClick={() => setLines((x) => x.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr className="border-t-2 border-brand-300 bg-brand-100 font-bold"><td colSpan={7} className="px-2 py-2 text-right">Total</td><td className="px-2 py-2 text-right tabular-nums">{money(total)}</td><td /></tr></tfoot>
        </table>
      </div>
      <p className="mt-1 text-xs text-slate-500">Qty 1 × Qty 2 × Rate makes the amount (Qty 2 blank = 1). Or leave Qty / Rate blank and type the amount. A new line comes as you type, with the same units.</p>
      <Field label="Note (optional)" className="mt-3"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {bill && bill.paid > 0 && <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">Already paid {money(bill.paid)} on this bill — the total cannot be less than that.</p>}
    </Modal>
  );
}

function BillView({ bill: b, kids, onOpen, onClose, onEdit, onPay, onSend }: { bill: Bill; kids: Bill[]; onOpen: (id: string) => void; onClose: () => void; onEdit: () => void; onPay: () => void; onSend: () => void }) {
  const save = useSave({ invalidate: ['vendor-bills'] });
  return (
    <Modal open onClose={onClose} size="lg" title={<span>Bill #{b.bill_no} <span className="text-sm font-normal text-white/80">· {b.agency_name}</span></span>} footer={<>
      {!b.payments.length && <button className="btn-secondary mr-auto text-red-700" onClick={() => confirm(`Delete bill #${b.bill_no}?`) && save.mutate({ method: 'del', url: `/api/vendor-bills/${b.id}` }, { onSuccess: onClose })}><Trash2 className="h-4 w-4" /> Delete</button>}
      <button className="btn-secondary" onClick={onEdit}><Pencil className="h-4 w-4" /> Edit</button>
      <button className="btn-secondary" onClick={onSend}><Send className="h-4 w-4 text-emerald-700" /> WhatsApp / PDF</button>
      {b.balance > 0.009 && <button className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" onClick={onPay}><IndianRupee className="h-4 w-4" /> Pay</button>}
    </>}>
      <div className="mb-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-brand-50 p-2"><div className="text-xs text-slate-500">Total</div><div className="text-lg font-bold tabular-nums text-brand-800">{money(b.total)}</div></div>
        <div className="rounded-lg bg-emerald-50 p-2"><div className="text-xs text-slate-500">Paid</div><div className="text-lg font-bold tabular-nums text-emerald-700">{money(b.paid)}</div></div>
        <div className={cx('rounded-lg p-2', b.balance > 0.009 ? 'bg-red-50' : 'bg-emerald-50')}><div className="text-xs text-slate-500">Balance</div><div className={cx('text-lg font-bold tabular-nums', b.balance > 0.009 ? 'text-red-700' : 'text-emerald-700')}>{money(b.balance)}</div></div>
      </div>
      {b.bill_kind === 'child' && b.parent_id && <button className="mb-2 rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-800 hover:bg-violet-200" onClick={() => onOpen(b.parent_id!)}>Child bill of #{b.parent_no} — open parent</button>}
      <div className="mb-2 text-xs text-slate-500">{fmtDate(b.bill_date)}{b.ref_no ? ` · Ref ${b.ref_no}` : ''}{b.note ? ` · ${b.note}` : ''}</div>
      <table className="w-full text-sm">
        <thead className="bg-slate-100 text-left text-xs text-slate-600"><tr><th className="px-2 py-1.5">Item</th><th className="px-2 py-1.5 text-right">Qty</th><th className="px-2 py-1.5 text-right">Rate</th><th className="px-2 py-1.5 text-right">Amount</th></tr></thead>
        <tbody>{b.lines.map((l, i) => <tr key={i} className="border-t border-slate-100"><td className="px-2 py-1.5">{l.description}</td><td className="px-2 py-1.5 text-right tabular-nums">{qtyText(l)}</td><td className="px-2 py-1.5 text-right tabular-nums">{l.rate != null ? money(l.rate) : ''}</td><td className="px-2 py-1.5 text-right font-semibold tabular-nums">{money(l.amount)}</td></tr>)}</tbody>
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
      <div className="mt-4 mb-1 text-sm font-semibold">Payment history</div>
      {!b.payments.length ? <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">No payment yet.</div> : (
        <div className="divide-y divide-line rounded-lg border border-line">
          {b.payments.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-24 font-semibold">{fmtDate(p.pay_date)}</span>
              <span className="flex-1 text-xs text-slate-500">{[MODES[p.mode] ?? p.mode, p.reference].filter(Boolean).join(' · ')}</span>
              <span className="font-bold tabular-nums text-emerald-700">{money(p.amount)}</span>
              <button className="btn-ghost btn-sm" onClick={() => confirm(`Delete this payment of ${money(p.amount)}?`) && save.mutate({ method: 'del', url: `/api/vendor-bill-payments/${p.id}` })} aria-label="Delete payment"><Trash2 className="h-4 w-4 text-red-600" /></button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function PayDialog({ bills, agencies, agencyId: a0, billId, onClose, onDone }: { bills: Bill[]; agencies: { id: string; name: string }[]; agencyId: string; billId?: string; onClose: () => void; onDone: (agencyId: string, billIds: string[]) => void }) {
  const [agencyId, setAgencyId] = useState(a0);
  const open = bills.filter((b) => b.agency_id === agencyId && b.balance > 0.009).sort((a, b) => a.bill_date.localeCompare(b.bill_date) || a.bill_no - b.bill_no);
  const [amt, setAmt] = useState<Record<string, string>>(() => { const b = bills.find((x) => x.id === billId); return b ? { [b.id]: String(b.balance) } : {}; });
  const [total, setTotal] = useState('');
  const [f, setF] = useState({ pay_date: todayIST(), mode: 'cash', reference: '', note: '' });
  const save = useSave<{ message: string }>({ invalidate: ['vendor-bills'], success: 'Payment saved' });
  // Typed total → spread over the oldest bills first.
  const spread = (v: string) => {
    setTotal(v);
    let left = Number(v) || 0;
    const n: Record<string, string> = {};
    for (const b of open) { if (left <= 0) break; const x = r2(Math.min(left, b.balance)); n[b.id] = String(x); left = r2(left - x); }
    setAmt(n);
  };
  const alloc = open.map((b) => ({ bill_id: b.id, amount: Number(amt[b.id]) || 0 })).filter((x) => x.amount > 0);
  const sum = r2(alloc.reduce((s, x) => s + x.amount, 0));
  const over = open.some((b) => (Number(amt[b.id]) || 0) > b.balance + 0.001);
  const submit = () => save.mutate({ method: 'post', url: '/api/vendor-bills/pay', body: { agency_id: agencyId, ...f, alloc } }, { onSuccess: () => onDone(agencyId, alloc.map((x) => x.bill_id)) });
  return (
    <Modal open onClose={onClose} size="lg" title="Pay bills" footer={<>
      <span className="mr-auto text-lg font-bold tabular-nums text-emerald-700">Pay {money(sum)}</span>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" disabled={!alloc.length || over || save.isPending} onClick={submit}>{save.isPending && <Spinner />} Save payment</button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Agency / vendor" className="sm:col-span-2">
          <select className="input" value={agencyId} onChange={(e) => { setAgencyId(e.target.value); setAmt({}); setTotal(''); }}>
            <option value="">Select…</option>
            {agencies.filter((a) => bills.some((b) => b.agency_id === a.id && b.balance > 0.009)).map((a) => <option key={a.id} value={a.id}>{a.name} · {money(r2(bills.filter((b) => b.agency_id === a.id).reduce((s, b) => s + b.balance, 0)))} due</option>)}
          </select>
        </Field>
        <Field label="Amount paid now ₹" hint="Fills the oldest bills first — or type per bill below"><input className="input text-lg font-bold tabular-nums" inputMode="decimal" placeholder="e.g. 10000" value={total} onChange={(e) => spread(e.target.value.replace(/[^0-9.]/g, ''))} /></Field>
        <Field label="Date"><DateInput value={f.pay_date} onChange={(v) => setF((p) => ({ ...p, pay_date: v }))} /></Field>
        <Field label="Mode"><select className="input" value={f.mode} onChange={(e) => setF((p) => ({ ...p, mode: e.target.value }))}>{Object.entries(MODES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Reference (UPI / cheque no.)"><input className="input" value={f.reference} onChange={(e) => setF((p) => ({ ...p, reference: e.target.value }))} /></Field>
      </div>
      {!agencyId ? null : !open.length ? <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">No unpaid bill for this agency.</div> : (
        <div className="mt-3 overflow-hidden rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="bg-brand-700 text-left text-xs text-white"><tr><th className="px-2 py-1.5">Bill</th><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5 text-right">Total</th><th className="px-2 py-1.5 text-right">Balance</th><th className="w-32 px-2 py-1.5 text-right">Pay ₹</th></tr></thead>
            <tbody>
              {open.map((b) => {
                const v = Number(amt[b.id]) || 0;
                return (
                  <tr key={b.id} className={cx('border-t border-slate-100', v > 0 && 'bg-emerald-50/60')}>
                    <td className="px-2 py-1.5 font-bold text-brand-700">#{b.bill_no}<span className="block truncate text-[11px] font-normal text-slate-500">{b.lines.map((l) => l.description).join(', ')}</span></td>
                    <td className="px-2 py-1.5">{fmtDate(b.bill_date)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(b.total)}</td>
                    <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-[#B10E1C]">{money(b.balance)}</td>
                    <td className="px-1 py-1"><input className={cx('input !py-1 text-right tabular-nums', v > b.balance + 0.001 && '!border-red-500')} inputMode="decimal" placeholder="0" value={amt[b.id] ?? ''} onChange={(e) => { setTotal(''); setAmt((p) => ({ ...p, [b.id]: e.target.value.replace(/[^0-9.]/g, '') })); }} onDoubleClick={() => setAmt((p) => ({ ...p, [b.id]: String(b.balance) }))} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {over && <p className="mt-2 text-xs text-red-700">A bill gets more than its balance.</p>}
      <Field label="Note (optional)" className="mt-3"><input className="input" value={f.note} onChange={(e) => setF((p) => ({ ...p, note: e.target.value }))} /></Field>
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
