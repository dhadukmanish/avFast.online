import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { fmtDate, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useAgencies, useSiteId, useWorkers } from '@/lib/hooks';
import { DateInput } from '@/components/DateInput';
import { RangePicker, useRange } from '@/components/RangePicker';
import { Empty, Field, Loading, Modal, Spinner, Tabs } from '@/components/ui';
import VendorBills from './VendorBills';

type Kind = 'advances' | 'work-bills' | 'payments';
const DATE: Record<Kind, string> = { advances: 'entry_date', 'work-bills': 'bill_date', payments: 'pay_date' };

export default function Ledger() {
  const [tab, setTab] = useState<Kind | 'bills'>(() => { try { return (localStorage.getItem('ledgerTab') as Kind) || 'bills'; } catch { return 'bills'; } });
  const pick = (t: Kind | 'bills') => { setTab(t); try { localStorage.setItem('ledgerTab', t); } catch { /* ignore */ } };
  const tabs = <Tabs value={tab} onChange={pick} tabs={[{ value: 'bills', label: 'Bills & pay' }, { value: 'advances', label: 'Advances' }, { value: 'work-bills', label: 'Lumpsum work bills' }, { value: 'payments', label: 'Payments' }]} />;
  if (tab === 'bills') return <div className="space-y-3">{tabs}<VendorBills /></div>;
  return <OldLedger kind={tab} tabs={tabs} />;
}

function OldLedger({ kind, tabs }: { kind: Kind; tabs: ReactNode }) {
  const siteId = useSiteId();
  const r = useRange('month');
  const [add, setAdd] = useState(false);
  const save = useSave({ invalidate: [kind, 'payouts'] });
  const { data, isLoading } = useQuery({ queryKey: [kind, r.range, siteId], queryFn: () => api.get<any[]>(`/api/${kind}${qs({ ...r.range, site_id: siteId })}`) });
  const total = (data ?? []).reduce((s, x) => s + Number(x.amount), 0);
  return (
    <div className="space-y-3">
      {tabs}
      <div className="flex flex-wrap items-center gap-2">
        <RangePicker r={r} />
        <button className="btn-primary ml-auto" onClick={() => setAdd(true)}><Plus className="h-4 w-4" /> Add</button>
      </div>
      <div className="text-sm text-slate-600">Total: <b>{money(total)}</b></div>
      {isLoading ? <Loading /> : !data?.length ? <div className="card"><Empty title="No entries" /></div> : (
        <div className="card divide-y divide-line">
          {data.map((x) => (
            <div key={x.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{x.worker_name ?? x.agency_name}{x.worker_name && x.agency_name ? <span className="font-normal text-slate-500"> · {x.agency_name}</span> : null}</div>
                <div className="truncate text-xs text-slate-500">{[fmtDate(x[DATE[kind]]), x.site_name, x.description, x.mode, x.reference, x.note, x.period_from ? `for ${fmtDate(x.period_from)}–${fmtDate(x.period_to)}` : null].filter(Boolean).join(' · ')}</div>
              </div>
              <span className="font-semibold tabular-nums">{money(x.amount)}</span>
              <button className="btn-ghost btn-sm" onClick={() => confirm('Delete this entry?') && save.mutate({ method: 'del', url: `/api/${kind}/${x.id}` })} aria-label="Delete"><Trash2 className="h-4 w-4 text-red-600" /></button>
            </div>
          ))}
        </div>
      )}
      {add && <AddEntry kind={kind} onClose={() => setAdd(false)} />}
    </div>
  );
}

function AddEntry({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const siteId = useSiteId();
  const agencies = useAgencies().data ?? [];
  const workers = useWorkers({ site_id: siteId || undefined }).data ?? [];
  const [to, setTo] = useState<'agency' | 'worker'>('agency');
  const [f, setF] = useState<Record<string, string>>({ date: todayIST(), agency_id: '', worker_id: '', site_id: siteId, amount: '', note: '', description: '', quantity: '', unit: '', rate: '', mode: 'cash', reference: '' });
  const save = useSave({ invalidate: [kind, 'payouts'], success: 'Saved', onSuccess: onClose });
  const set = (k: string) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const qty = Number(f.quantity) * Number(f.rate);
  const submit = () => {
    const base = { site_id: f.site_id || null, amount: Number(f.amount || (kind === 'work-bills' ? qty : 0)) };
    const who = kind === 'work-bills' || to === 'agency' ? { agency_id: f.agency_id } : { worker_id: f.worker_id };
    const body = kind === 'advances' ? { ...base, ...who, entry_date: f.date, note: f.note } : kind === 'payments' ? { ...base, ...who, pay_date: f.date, mode: f.mode, reference: f.reference, note: f.note }
      : { ...base, agency_id: f.agency_id, bill_date: f.date, description: f.description, quantity: f.quantity || null, unit: f.unit || null, rate: f.rate || null };
    save.mutate({ method: 'post', url: `/api/${kind}`, body });
  };
  return (
    <Modal open onClose={onClose} title={kind === 'advances' ? 'Advance' : kind === 'payments' ? 'Payment' : 'Lumpsum work bill'} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" onClick={submit} disabled={save.isPending}>{save.isPending && <Spinner />} Save</button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {kind !== 'work-bills' && <Field label="To" className="sm:col-span-2"><Tabs value={to} onChange={setTo} tabs={[{ value: 'agency', label: 'Agency' }, { value: 'worker', label: 'Worker' }]} /></Field>}
        {kind === 'work-bills' || to === 'agency'
          ? <Field label="Agency"><select className="input" value={f.agency_id} onChange={set('agency_id')}><option value="">Select…</option>{agencies.map((a) => <option key={a.id} value={a.id}>{a.name}{a.contract_type === 'lumpsum' ? ' (lumpsum)' : ''}</option>)}</select></Field>
          : <Field label="Worker"><select className="input" value={f.worker_id} onChange={set('worker_id')}><option value="">Select…</option>{workers.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.code}</option>)}</select></Field>}
        <Field label="Date"><DateInput value={f.date} onChange={(v) => setF((p) => ({ ...p, date: v }))} /></Field>
        {kind === 'work-bills' && <>
          <Field label="Work description" className="sm:col-span-2"><input className="input" value={f.description} onChange={set('description')} placeholder="e.g. 3rd floor slab shuttering" /></Field>
          <div className="grid grid-cols-3 gap-2 sm:col-span-2">
            <Field label="Qty"><input className="input" inputMode="decimal" value={f.quantity} onChange={set('quantity')} /></Field>
            <Field label="Unit"><input className="input" value={f.unit} onChange={set('unit')} placeholder="sq.ft" /></Field>
            <Field label="Rate"><input className="input" inputMode="decimal" value={f.rate} onChange={set('rate')} /></Field>
          </div>
        </>}
        <Field label="Amount ₹" hint={kind === 'work-bills' && qty ? `Qty × rate = ${money(qty)}` : undefined}><input className="input" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder={kind === 'work-bills' && qty ? String(qty) : ''} /></Field>
        {kind === 'payments' && <>
          <Field label="Mode"><select className="input" value={f.mode} onChange={set('mode')}><option value="cash">Cash</option><option value="bank">Bank / NEFT</option><option value="upi">UPI</option><option value="cheque">Cheque</option></select></Field>
          <Field label="Reference"><input className="input" value={f.reference} onChange={set('reference')} /></Field>
        </>}
        {kind !== 'work-bills' && <Field label="Note" className="sm:col-span-2"><input className="input" value={f.note} onChange={set('note')} /></Field>}
      </div>
    </Modal>
  );
}
