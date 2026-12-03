import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { amountInWords, fmtDate, fmtHours, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useSiteId } from '@/lib/hooks';
import { useAuth } from '@/lib/store';
import { downloadCsv } from '@/lib/files';
import { DateInput } from '@/components/DateInput';
import { RangePicker, useRange } from '@/components/RangePicker';
import { Empty, Field, Loading, Modal, Money, PageHeader, Spinner, Tabs, cx } from '@/components/ui';

interface Row { payee_type: 'agency' | 'worker'; id: string; name: string; code: string; agency_name: string | null; workers: number; hours: number; days: number; earned: number; bills: number; advances: number; paid: number; balance: number }

export function PayDialog({ row, range, onClose }: { row: { payee_type: 'agency' | 'worker'; id: string; name: string; balance: number } | null; range: { from: string; to: string }; onClose: () => void }) {
  const [f, setF] = useState({ amount: '', pay_date: todayIST(), mode: 'cash', reference: '', note: '' });
  const save = useSave({ invalidate: ['payouts', 'payments', 'statement'], success: 'Payment saved', onSuccess: onClose });
  if (!row) return null;
  const amount = f.amount || String(Math.max(0, row.balance));
  return (
    <Modal open onClose={onClose} title={`Pay ${row.name}`} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending || !(Number(amount) > 0)} onClick={() => save.mutate({ method: 'post', url: '/api/payments', body: { ...f, amount: Number(amount), [row.payee_type === 'agency' ? 'agency_id' : 'worker_id']: row.id, period_from: range.from, period_to: range.to } })}>{save.isPending && <Spinner />} Save payment</button>
    </>}>
      <p className="mb-3 text-sm text-slate-600">Period {fmtDate(range.from)} → {fmtDate(range.to)} · balance <b>{money(row.balance)}</b></p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount ₹"><input className="input" inputMode="decimal" value={amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Date"><DateInput value={f.pay_date} onChange={(v) => setF({ ...f, pay_date: v })} /></Field>
        <Field label="Mode"><select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank / NEFT</option><option value="upi">UPI</option><option value="cheque">Cheque</option></select></Field>
        <Field label="Reference / UTR"><input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
        <Field label="Note" className="sm:col-span-2"><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export default function Payouts() {
  const siteId = useSiteId();
  const r = useRange('lastweek');
  const [kind, setKind] = useState<'all' | 'agency' | 'worker'>('all');
  const [pay, setPay] = useState<Row | null>(null);
  const nav = useNavigate();
  const { data, isLoading } = useQuery({ queryKey: ['payouts', r.range, siteId], queryFn: () => api.get<Row[]>(`/api/payouts/summary${qs({ ...r.range, site_id: siteId })}`) });
  const rows = (data ?? []).filter((x) => kind === 'all' || x.payee_type === kind);
  const t = rows.reduce((s, x) => ({ earned: s.earned + x.earned + x.bills, advances: s.advances + x.advances, paid: s.paid + x.paid, balance: s.balance + x.balance }), { earned: 0, advances: 0, paid: 0, balance: 0 });
  const open = (x: Row) => nav(`/payouts/statement${qs({ ...r.range, site_id: siteId, [x.payee_type === 'agency' ? 'agency_id' : 'worker_id']: x.id })}`);
  return (
    <div className="space-y-3">
      <PageHeader title="Payouts" subtitle="Earned from attendance (hours × rate or days × rate) + lumpsum bills − advances − paid" actions={<button className="btn-secondary" onClick={() => downloadCsv(`payouts-${r.range.from}-${r.range.to}.csv`, rows as any, [{ key: 'payee_type', label: 'Type' }, { key: 'name', label: 'Name' }, { key: 'workers', label: 'Workers' }, { key: 'days', label: 'Man-days' }, { key: 'hours', label: 'Hours' }, { key: 'earned', label: 'Attendance amount' }, { key: 'bills', label: 'Lumpsum bills' }, { key: 'advances', label: 'Advances' }, { key: 'paid', label: 'Paid' }, { key: 'balance', label: 'Balance' }])}>Export</button>} />
      <div className="flex flex-wrap items-center gap-2"><RangePicker r={r} /></div>
      <Tabs value={kind} onChange={setKind} tabs={[{ value: 'all', label: 'All' }, { value: 'agency', label: 'Agencies' }, { value: 'worker', label: 'Direct workers' }]} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="card p-3"><div className="text-xs text-slate-500">Earned</div><div className="font-bold"><Money v={t.earned} /></div></div>
        <div className="card p-3"><div className="text-xs text-slate-500">Advances</div><div className="font-bold"><Money v={t.advances} /></div></div>
        <div className="card p-3"><div className="text-xs text-slate-500">Paid</div><div className="font-bold"><Money v={t.paid} /></div></div>
        <div className="card p-3"><div className="text-xs text-slate-500">To pay</div><div className="font-bold text-[#B10E1C]"><Money v={t.balance} /></div></div>
      </div>
      {isLoading ? <Loading /> : !rows.length ? <div className="card"><Empty title="Nothing to pay in this period" /></div> : (
        <div className="card divide-y divide-line">
          {rows.map((x) => (
            <div key={`${x.payee_type}-${x.id}`} className="flex flex-wrap items-center gap-3 px-3 py-3">
              <button className="min-w-0 flex-1 text-left" onClick={() => open(x)}>
                <div className="truncate font-semibold">{x.name} {x.payee_type === 'worker' && <span className="text-xs font-normal text-slate-500">· worker {x.code}</span>}</div>
                <div className="text-xs text-slate-500">{x.payee_type === 'agency' ? `${x.workers} workers · ` : ''}{x.days} man-days · {fmtHours(x.hours)}{x.bills ? ` · bills ${money(x.bills)}` : ''}{x.advances ? ` · adv ${money(x.advances)}` : ''}{x.paid ? ` · paid ${money(x.paid)}` : ''}</div>
              </button>
              <div className="text-right"><div className={cx('font-bold tabular-nums', x.balance > 0 && 'text-[#B10E1C]')}>{money(x.balance)}</div><div className="text-[11px] text-slate-500">of {money(x.earned + x.bills)}</div></div>
              <button className="btn-primary btn-sm" disabled={x.balance <= 0} onClick={() => setPay(x)}>Pay</button>
            </div>
          ))}
        </div>
      )}
      <PayDialog row={pay} range={r.range} onClose={() => setPay(null)} />
    </div>
  );
}

/** Printable bill of an agency / statement of a direct worker for the period. */
export function Statement() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const org = useAuth((s) => s.session?.org);
  const p = Object.fromEntries(sp.entries());
  const { data: d } = useQuery({ queryKey: ['statement', p], queryFn: () => api.get<any>(`/api/payouts/statement${qs(p)}`) });
  const [pay, setPay] = useState(false);
  if (!d) return <Loading />;
  const earned = d.workers.reduce((s: number, w: any) => s + w.amount, 0);
  const bills = d.bills.reduce((s: number, b: any) => s + Number(b.amount), 0);
  const adv = d.advances.reduce((s: number, b: any) => s + Number(b.amount), 0);
  const paid = d.payments.reduce((s: number, b: any) => s + Number(b.amount), 0);
  const balance = Math.round((earned + bills - adv - paid) * 100) / 100;
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-3 flex gap-2 print:hidden">
        <button className="btn-ghost" onClick={() => nav(-1)}><ArrowLeft className="h-4 w-4" /> Back</button>
        <button className="btn-secondary ml-auto" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
        <button className="btn-primary" disabled={balance <= 0} onClick={() => setPay(true)}>Pay {money(balance)}</button>
      </div>
      <div className="card p-5 print:shadow-none">
        <div className="mb-4 flex flex-wrap justify-between gap-2 border-b border-line pb-3">
          <div><div className="text-lg font-bold">{org?.name}</div><div className="text-xs text-slate-500">{org?.address}</div></div>
          <div className="text-right"><div className="font-semibold">{d.payee.name}</div><div className="text-xs text-slate-500">{d.payee.mobile}</div><div className="text-sm">{fmtDate(d.from)} → {fmtDate(d.to)}</div></div>
        </div>
        {d.workers.length > 0 && (
          <table className="mb-4 w-full text-sm">
            <thead><tr><th className="th">Worker</th><th className="th text-right">Days</th><th className="th text-right">Hours</th><th className="th text-right">Rate</th><th className="th text-right">Amount</th></tr></thead>
            <tbody>
              {d.workers.map((w: any) => <tr key={w.id}><td className="td"><Link to={`/workers/${w.id}`}>{w.name}</Link> <span className="text-xs text-slate-500">{w.code}</span></td><td className="td text-right">{w.days}</td><td className="td text-right">{w.hours}</td><td className="td text-right">{w.rate}/{w.rate_type === 'day' ? 'day' : 'hr'}</td><td className="td text-right">{money(w.amount)}</td></tr>)}
              <tr className="font-semibold"><td className="td" colSpan={4}>Attendance total</td><td className="td text-right">{money(earned)}</td></tr>
            </tbody>
          </table>
        )}
        {d.bills.length > 0 && (
          <table className="mb-4 w-full text-sm">
            <thead><tr><th className="th">Lumpsum work bill</th><th className="th">Date</th><th className="th text-right">Amount</th></tr></thead>
            <tbody>{d.bills.map((b: any) => <tr key={b.id}><td className="td">{b.description}{b.quantity ? ` (${Number(b.quantity)} ${b.unit ?? ''} × ${Number(b.rate ?? 0)})` : ''}</td><td className="td">{fmtDate(b.bill_date)}</td><td className="td text-right">{money(b.amount)}</td></tr>)}</tbody>
          </table>
        )}
        <div className="ml-auto max-w-xs space-y-1 text-sm">
          <div className="flex justify-between"><span>Earned</span><span>{money(earned + bills)}</span></div>
          {d.advances.map((a: any) => <div key={a.id} className="flex justify-between text-slate-600"><span>Advance {fmtDate(a.entry_date)} {a.note ?? ''}</span><span>− {money(a.amount)}</span></div>)}
          {d.payments.map((a: any) => <div key={a.id} className="flex justify-between text-slate-600"><span>Paid {fmtDate(a.pay_date)} {a.mode}</span><span>− {money(a.amount)}</span></div>)}
          <div className="flex justify-between border-t border-line pt-1 text-base font-bold"><span>Balance</span><span>{money(balance)}</span></div>
          {balance > 0 && <div className="text-xs text-slate-500">{amountInWords(balance)}</div>}
        </div>
        {d.payee.account_no && <div className="mt-4 text-xs text-slate-600">Bank: {d.payee.bank_name} · A/c {d.payee.account_no} · IFSC {d.payee.ifsc_code}</div>}
      </div>
      {pay && <PayDialog row={{ payee_type: p.agency_id ? 'agency' : 'worker', id: d.payee.id, name: d.payee.name, balance }} range={{ from: d.from, to: d.to }} onClose={() => setPay(false)} />}
    </div>
  );
}
