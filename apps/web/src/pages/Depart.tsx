import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { IndianRupee, Wand2 } from 'lucide-react';
import { fmtDate, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useSiteId } from '@/lib/hooks';
import { n2 } from '@/lib/payout';
import { DataTable, type Column } from '@/components/DataTable';
import { DateInput } from '@/components/DateInput';
import { RangePicker, useRange } from '@/components/RangePicker';
import { Empty, Field, Loading, Modal, Spinner, cx } from '@/components/ui';

type Row = { id: string; code: string; device_pin: string | null; name: string; agency_id: string; agency_name: string; present: number; hours: number; days: number; basis: string; rate: number; earned: number; paid: number; last_paid: string | null; balance: number };
const sumBy = (rows: Row[], f: (r: Row) => number) => rows.reduce((s, r) => s + (Number(f(r)) || 0), 0);

/** Depart pay: workers of Depart agencies, earned from attendance, paid so far; tick workers, type amounts, pay. */
export default function Depart() {
  const siteId = useSiteId();
  const r = useRange('lastmonth');
  const [agencyId, setAgencyId] = useState('');
  const q = useQuery({ queryKey: ['depart', r.range, siteId, agencyId], queryFn: () => api.get<{ day_hours: number; agencies: any[]; rows: Row[] }>(`/api/depart${qs({ ...r.range, site_id: siteId, agency_id: agencyId })}`) });
  const all = useQuery({ queryKey: ['depart-agencies'], queryFn: () => api.get<any[]>('/api/depart/agencies') });
  const [sel, setSel] = useState<string[]>([]);
  const [amt, setAmt] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  useEffect(() => { setSel([]); setAmt({}); }, [r.range.from, r.range.to, agencyId, siteId]);
  const rows = q.data?.rows ?? [];
  const pay = (w: Row) => Number(amt[w.id]) || 0;
  const select = (ids: string[]) => {
    // A newly ticked worker gets his balance as the amount; the admin can change it in the grid.
    setAmt((p) => { const n = { ...p }; for (const id of ids) if (!sel.includes(id) && n[id] === undefined) { const w = rows.find((x) => x.id === id); if (w && w.balance > 0) n[id] = String(w.balance); } return n; });
    setSel(ids);
  };
  const chosen = useMemo(() => rows.filter((w) => sel.includes(w.id) && pay(w) > 0), [rows, sel, amt]);
  const total = sumBy(chosen, pay);
  const dh = q.data?.day_hours ?? 10;

  const cols: Column<Row>[] = [
    { key: 'pin', header: 'ID', cell: (w) => w.device_pin ?? '—', sort: (w) => (w.device_pin ? Number(w.device_pin) || w.device_pin : null), className: 'text-right' },
    { key: 'name', header: 'Name', cell: (w) => <><b>{w.name}</b> <span className="text-slate-400">{w.code}</span></>, sort: (w) => w.name },
    { key: 'agency', header: 'Agency', cell: (w) => w.agency_name, sort: (w) => w.agency_name },
    { key: 'present', header: 'Days', cell: (w) => w.present, sort: (w) => w.present, className: 'text-right', total: (x) => sumBy(x, (w) => w.present) },
    { key: 'hours', header: 'Hours', cell: (w) => n2(w.hours), sort: (w) => w.hours, className: 'text-right', total: (x) => n2(sumBy(x, (w) => w.hours)) },
    { key: 'days', header: `÷${dh} days`, cell: (w) => n2(w.days), sort: (w) => w.days, className: 'text-right', total: (x) => n2(sumBy(x, (w) => w.days)) },
    { key: 'rate', header: 'Rate', cell: (w) => `₹${w.rate}/${w.basis === 'hour' ? 'hr' : 'day'}`, sort: (w) => w.rate, className: 'text-right' },
    { key: 'earned', header: 'Earned', cell: (w) => money(w.earned), sort: (w) => w.earned, className: 'text-right', total: (x) => money(sumBy(x, (w) => w.earned)) },
    { key: 'paid', header: 'Paid', cell: (w) => (w.paid ? <span className="text-[#0E700E]" title={w.last_paid ? `last ${fmtDate(w.last_paid)}` : ''}>{money(w.paid)}</span> : <span className="text-slate-300">—</span>), sort: (w) => w.paid, className: 'text-right', total: (x) => money(sumBy(x, (w) => w.paid)) },
    { key: 'bal', header: 'Balance', cell: (w) => <b className={w.balance > 0 ? 'text-[#B10E1C]' : 'text-[#0E700E]'}>{money(w.balance)}</b>, sort: (w) => w.balance, className: 'text-right', total: (x) => money(sumBy(x, (w) => w.balance)) },
    {
      key: 'pay', header: 'Pay now ₹', className: 'text-right', sort: (w) => pay(w), total: (x) => money(sumBy(x.filter((w) => sel.includes(w.id)), pay)),
      cell: (w) => (
        <input className={cx('input !w-24 !py-0.5 text-right text-xs tabular-nums', sel.includes(w.id) && 'ring-1 ring-brand-300')} inputMode="decimal" placeholder="0" value={amt[w.id] ?? ''} onClick={(e) => e.stopPropagation()}
          onChange={(e) => { const v = e.target.value.replace(/[^0-9.]/g, ''); setAmt((p) => ({ ...p, [w.id]: v })); if (Number(v) > 0 && !sel.includes(w.id)) setSel((p) => [...p, w.id]); }} />
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-fluent">
        <select className="input !w-auto min-w-[200px] font-semibold" value={agencyId} onChange={(e) => setAgencyId(e.target.value)}>
          <option value="">All Depart agencies</option>
          {(all.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <RangePicker r={r} presets={['lastmonth', 'month', 'lastweek', 'week', 'custom']} />
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {sel.length > 0 && <button className="btn-secondary btn-sm" title="Set Pay now = balance for the ticked workers" onClick={() => setAmt((p) => { const n = { ...p }; for (const w of rows) if (sel.includes(w.id)) n[w.id] = String(Math.max(0, w.balance)); return n; })}><Wand2 className="h-4 w-4" /> Fill balance</button>}
          <button className="btn-primary btn-sm" disabled={!chosen.length} onClick={() => setOpen(true)}><IndianRupee className="h-4 w-4" /> Pay {chosen.length ? `${chosen.length} · ${money(total)}` : ''}</button>
        </div>
      </div>
      {q.isLoading || !q.data ? <Loading /> : !q.data.agencies.length ? (
        <div className="card"><Empty title="No Depart agency" text="Agencies → Edit → Work types: tick Depart." /></div>
      ) : (
        <>
          <p className="text-xs text-slate-500">Tick workers (or type an amount) → <b>Pay</b>. Ticking fills the balance; change any amount in the grid. Paid amounts go to the agency's khata, worker by worker. Right-click a cell to filter.</p>
          <DataTable dense rows={rows} columns={cols} selected={sel} onSelect={select} initialSort={{ key: 'pin', dir: 'asc' }} empty={<Empty title="No attendance in this period" />} />
        </>
      )}
      {open && <PaySummary rows={chosen} pay={pay} range={r.range} siteId={siteId} onClose={() => setOpen(false)} onDone={() => { setOpen(false); setSel([]); setAmt({}); }} />}
    </div>
  );
}

function PaySummary({ rows, pay, range, siteId, onClose, onDone }: { rows: Row[]; pay: (w: Row) => number; range: { from: string; to: string }; siteId: string | null; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ pay_date: todayIST(), mode: 'cash', reference: '', note: '' });
  const save = useSave({ invalidate: ['depart', 'payouts', 'payments', 'khata', 'khata-summary', 'hisab'], onSuccess: (r: any) => { alert(r.message); onDone(); } });
  const groups = [...new Set(rows.map((w) => w.agency_name))].map((name) => ({ name, rows: rows.filter((w) => w.agency_name === name) }));
  const total = rows.reduce((s, w) => s + pay(w), 0);
  return (
    <Modal size="lg" open onClose={onClose} title={`Pay ${rows.length} worker(s) — ${money(total)}`} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending} onClick={() => save.mutate({ method: 'post', url: '/api/depart/pay', body: { ...range, ...f, site_id: siteId, lines: rows.map((w) => ({ worker_id: w.id, amount: pay(w) })) } })}>{save.isPending && <Spinner />} Save payment {money(total)}</button>
    </>}>
      <p className="mb-2 text-sm text-slate-600">For work {fmtDate(range.from)} → {fmtDate(range.to)}</p>
      <div className="max-h-[45vh] overflow-y-auto rounded-lg border border-line">
        <table className="w-full text-xs tabular-nums">
          <thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="px-2 py-1 text-left">Worker</th><th className="px-2 py-1 text-right">Earned</th><th className="px-2 py-1 text-right">Paid</th><th className="px-2 py-1 text-right">Balance</th><th className="px-2 py-1 text-right">Pay now</th><th className="px-2 py-1 text-right">Left after</th></tr></thead>
          {groups.map((g) => (
            <tbody key={g.name}>
              <tr className="bg-brand-50/60"><td colSpan={4} className="px-2 py-1 font-semibold">{g.name}</td><td className="px-2 py-1 text-right font-semibold">{money(g.rows.reduce((s, w) => s + pay(w), 0))}</td><td /></tr>
              {g.rows.map((w) => (
                <tr key={w.id} className="border-t border-slate-100">
                  <td className="px-2 py-1">{w.device_pin && <span className="mr-1 text-slate-400">{w.device_pin}</span>}{w.name}</td>
                  <td className="px-2 py-1 text-right">{money(w.earned)}</td>
                  <td className="px-2 py-1 text-right">{w.paid ? money(w.paid) : '—'}</td>
                  <td className="px-2 py-1 text-right">{money(w.balance)}</td>
                  <td className="px-2 py-1 text-right font-semibold">{money(pay(w))}</td>
                  <td className={cx('px-2 py-1 text-right', w.balance - pay(w) < 0 && 'text-red-600')}>{money(w.balance - pay(w))}</td>
                </tr>
              ))}
            </tbody>
          ))}
          <tfoot><tr className="border-t border-line bg-slate-50 font-semibold"><td className="px-2 py-1">Total</td><td className="px-2 py-1 text-right">{money(rows.reduce((s, w) => s + w.earned, 0))}</td><td className="px-2 py-1 text-right">{money(rows.reduce((s, w) => s + w.paid, 0))}</td><td className="px-2 py-1 text-right">{money(rows.reduce((s, w) => s + w.balance, 0))}</td><td className="px-2 py-1 text-right">{money(total)}</td><td className="px-2 py-1 text-right">{money(rows.reduce((s, w) => s + w.balance - pay(w), 0))}</td></tr></tfoot>
        </table>
      </div>
      {rows.some((w) => pay(w) > w.balance) && <p className="mt-2 text-xs text-red-600">Some amounts are more than the balance (advance). Check before saving.</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Date"><DateInput value={f.pay_date} onChange={(v) => setF({ ...f, pay_date: v })} /></Field>
        <Field label="Mode"><select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank / NEFT</option><option value="upi">UPI</option><option value="cheque">Cheque</option></select></Field>
        <Field label="Reference / UTR"><input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
        <Field label="Note"><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
