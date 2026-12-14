import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, IndianRupee, Wand2 } from 'lucide-react';
import { dateRange, fmtDate, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useSiteId } from '@/lib/hooks';
import { n2 } from '@/lib/payout';
import { DataTable, type Column } from '@/components/DataTable';
import { DateInput } from '@/components/DateInput';
import { RangePicker, useRange } from '@/components/RangePicker';
import { Empty, Field, Loading, Modal, Spinner, cx } from '@/components/ui';

type Row = { id: string; code: string; device_pin: string | null; name: string; agency_id: string; agency_name: string; present: number; hours: number; days: number; basis: string; rate: number; earned: number; paid: number; last_paid: string | null; balance: number; old: Old[]; old_due: number; att: Record<string, number> };
type Old = { from: string; to: string; label: string; present: number; earned: number; paid: number; balance: number };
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
  const [att, setAtt] = useState(false);
  useEffect(() => { setSel([]); setAmt({}); }, [r.range.from, r.range.to, agencyId, siteId]);
  const rows = q.data?.rows ?? [];
  const pay = (w: Row) => Number(amt[w.id]) || 0;
  const select = (ids: string[]) => {
    // A newly ticked worker gets his balance as the amount; the admin can change it in the grid.
    setAmt((p) => { const n = { ...p }; for (const id of ids) if (!sel.includes(id) && n[id] === undefined) { const w = rows.find((x) => x.id === id); if (w && w.balance > 0) n[id] = String(w.balance); } return n; });
    setSel(ids);
  };
  const chosen = useMemo(() => rows.filter((w) => sel.includes(w.id) && (pay(w) > 0 || w.old_due > 0)), [rows, sel, amt]);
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
    { key: 'old', header: 'Old due', cell: (w) => (w.old_due ? <span className="text-amber-700" title={w.old.filter((m) => m.balance > 0).map((m) => `${m.label}: ${money(m.balance)}`).join('\n')}>{money(w.old_due)}</span> : <span className="text-slate-300">—</span>), sort: (w) => w.old_due, className: 'text-right', total: (x) => money(sumBy(x, (w) => w.old_due)) },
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
          <button className="btn-secondary btn-sm" disabled={!rows.length} onClick={() => setAtt(true)}><CalendarDays className="h-4 w-4" /> View attendance{sel.length ? ` (${sel.length})` : ''}</button>
          <button className="btn-primary btn-sm" disabled={!chosen.length} onClick={() => setOpen(true)}><IndianRupee className="h-4 w-4" /> Pay {chosen.length ? `${chosen.length} · ${money(total)}` : ''}</button>
        </div>
      </div>
      {q.isLoading || !q.data ? <Loading /> : !q.data.agencies.length ? (
        <div className="card"><Empty title="No Depart agency" text="Agencies → Edit → Work types: tick Depart." /></div>
      ) : (
        <>
          <p className="text-xs text-slate-500">Tick workers (or type an amount) → <b>Pay</b>. Ticking fills the balance; change any amount in the grid or in the popup. Old months still due show in the popup. Search box under each column. Paid amounts go to the agency's khata, worker by worker. Right-click a cell to filter.</p>
          <DataTable dense search rows={rows} columns={cols} selected={sel} onSelect={select} initialSort={{ key: 'pin', dir: 'asc' }} empty={<Empty title="No attendance in this period" />} />
        </>
      )}
      {open && <PaySummary rows={chosen} pay={pay} range={r.range} siteId={siteId} onClose={() => setOpen(false)} onDone={() => { setOpen(false); setSel([]); setAmt({}); }} />}
      {att && <AttendanceView rows={sel.length ? rows.filter((w) => sel.includes(w.id)) : rows} range={r.range} dayHours={dh} onClose={() => setAtt(false)} />}
    </div>
  );
}

/** "Nov 2026" for a whole calendar month, otherwise the date range. */
function periodLabel(from: string, to: string) {
  const end = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const whole = from.endsWith('-01') && (to === end || (to.slice(0, 7) === from.slice(0, 7) && to >= todayIST()));
  return whole ? new Date(`${from}T00:00:00Z`).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : `${fmtDate(from)} – ${fmtDate(to)}`;
}

function PaySummary({ rows, pay, range, siteId, onClose, onDone }: { rows: Row[]; pay: (w: Row) => number; range: { from: string; to: string }; siteId: string | null; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ pay_date: todayIST(), mode: 'cash', reference: '', note: '' });
  // One editable amount per worker per month: old months still due, then this period (pre-filled from the grid).
  type Line = { key: string; worker: Row; from: string; to: string; label: string; earned: number; paid: number; balance: number; old: boolean };
  const lines: Line[] = rows.flatMap((w) => [
    ...w.old.filter((m) => m.balance > 0).map((m) => ({ key: `${w.id}|${m.from}`, worker: w, from: m.from, to: m.to, label: m.label, earned: m.earned, paid: m.paid, balance: m.balance, old: true })),
    { key: `${w.id}|${range.from}`, worker: w, from: range.from, to: range.to, label: periodLabel(range.from, range.to), earned: w.earned, paid: w.paid, balance: w.balance, old: false },
  ]);
  const [amt, setAmt] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((w) => [`${w.id}|${range.from}`, pay(w) ? String(pay(w)) : ''])));
  const v = (l: Line) => Number(amt[l.key]) || 0;
  const total = lines.reduce((s, l) => s + v(l), 0);
  const oldDue = lines.filter((l) => l.old).reduce((s, l) => s + l.balance, 0);
  const save = useSave({ invalidate: ['depart', 'payouts', 'payments', 'khata', 'khata-summary', 'hisab'], onSuccess: (r: any) => { alert(r.message); onDone(); } });
  // One section per month (oldest first); inside, workers in Device ID order.
  const groups = [...new Set(lines.map((l) => l.from))].sort().map((from) => {
    const ls = lines.filter((l) => l.from === from).sort((a, b) => (Number(a.worker.device_pin) || 1e9) - (Number(b.worker.device_pin) || 1e9));
    return { from, label: ls[0].label, old: ls[0].old, lines: ls };
  });
  const body = () => ({ ...range, ...f, site_id: siteId, lines: lines.filter((l) => v(l) > 0).map((l) => ({ worker_id: l.worker.id, amount: v(l), from: l.from, to: l.to })) });
  return (
    <Modal size="lg" open onClose={onClose} title={`Pay ${rows.length} worker(s) — ${money(total)}`} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending || !(total > 0)} onClick={() => save.mutate({ method: 'post', url: '/api/depart/pay', body: body() })}>{save.isPending && <Spinner />} Save payment {money(total)}</button>
    </>}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <span>This period {fmtDate(range.from)} → {fmtDate(range.to)}</span>
        {oldDue > 0 && <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-800">Old months due {money(oldDue)}</span>}
        <span className="ml-auto flex gap-1.5">
          {oldDue > 0 && <button className="btn-secondary btn-sm" onClick={() => setAmt((p) => ({ ...p, ...Object.fromEntries(lines.filter((l) => l.old).map((l) => [l.key, String(l.balance)])) }))}>Fill old dues</button>}
          <button className="btn-secondary btn-sm" onClick={() => setAmt(Object.fromEntries(lines.map((l) => [l.key, String(Math.max(0, l.balance))])))}>Fill all balances</button>
          <button className="btn-secondary btn-sm" onClick={() => setAmt({})}>Clear</button>
        </span>
      </div>
      <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-line">
        <table className="w-full text-xs tabular-nums">
          <thead className="sticky top-0 z-[2] bg-slate-50 text-slate-500"><tr><th className="px-2 py-1 text-left">Worker</th><th className="px-2 py-1 text-left">Agency</th><th className="px-2 py-1 text-right">Earned</th><th className="px-2 py-1 text-right">Paid</th><th className="px-2 py-1 text-right">Balance</th><th className="px-2 py-1 text-right">Pay now ₹</th><th className="px-2 py-1 text-right">Left after</th></tr></thead>
          {groups.map((g) => {
            const sub = (f: (l: Line) => number) => money(g.lines.reduce((s, l) => s + f(l), 0));
            return (
              <tbody key={g.from}>
                <tr className={cx('sticky top-[22px] z-[1]', g.old ? 'bg-amber-100' : 'bg-brand-100')}>
                  <td colSpan={2} className="px-2 py-1.5 text-sm font-bold">
                    {g.label} {g.old ? <span className="ml-1 rounded bg-amber-200 px-1.5 text-[10px] font-semibold text-amber-900">old due</span> : <span className="ml-1 rounded bg-brand-200 px-1.5 text-[10px] font-semibold text-brand-900">this period</span>}
                    <span className="ml-2 text-[11px] font-normal text-slate-500">{g.lines.length} worker(s)</span>
                    <button className="ml-2 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50" onClick={() => setAmt((p) => ({ ...p, ...Object.fromEntries(g.lines.map((l) => [l.key, String(Math.max(0, l.balance))])) }))}>Fill this month</button>
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold">{sub((l) => l.earned)}</td>
                  <td className="px-2 py-1.5 text-right font-semibold">{sub((l) => l.paid)}</td>
                  <td className="px-2 py-1.5 text-right font-semibold">{sub((l) => l.balance)}</td>
                  <td className="px-2 py-1.5 text-right font-bold">{sub(v)}</td>
                  <td className="px-2 py-1.5 text-right font-semibold">{sub((l) => l.balance - v(l))}</td>
                </tr>
                {g.lines.map((l) => (
                  <tr key={l.key} className="border-t border-slate-100">
                    <td className="px-2 py-1">{l.worker.device_pin && <span className="mr-1 text-slate-400">{l.worker.device_pin}</span>}{l.worker.name}</td>
                    <td className="px-2 py-1 text-slate-500">{l.worker.agency_name}</td>
                    <td className="px-2 py-1 text-right">{money(l.earned)}</td>
                    <td className="px-2 py-1 text-right">{l.paid ? money(l.paid) : '—'}</td>
                    <td className="px-2 py-1 text-right">{money(l.balance)}</td>
                    <td className="px-2 py-0.5 text-right"><input className="input !w-24 !py-0.5 text-right text-xs tabular-nums" inputMode="decimal" placeholder="0" value={amt[l.key] ?? ''} onChange={(e) => setAmt((p) => ({ ...p, [l.key]: e.target.value.replace(/[^0-9.]/g, '') }))} /></td>
                    <td className={cx('px-2 py-1 text-right', l.balance - v(l) < 0 && 'text-red-600')}>{money(l.balance - v(l))}</td>
                  </tr>
                ))}
              </tbody>
            );
          })}
          <tfoot><tr className="border-t border-line bg-slate-50 font-semibold"><td className="px-2 py-1" colSpan={2}>Total (all months)</td><td className="px-2 py-1 text-right">{money(lines.reduce((s, l) => s + l.earned, 0))}</td><td className="px-2 py-1 text-right">{money(lines.reduce((s, l) => s + l.paid, 0))}</td><td className="px-2 py-1 text-right">{money(lines.reduce((s, l) => s + l.balance, 0))}</td><td className="px-2 py-1 text-right">{money(total)}</td><td className="px-2 py-1 text-right">{money(lines.reduce((s, l) => s + l.balance - v(l), 0))}</td></tr></tfoot>
        </table>
      </div>
      {lines.some((l) => v(l) > l.balance) && <p className="mt-2 text-xs text-red-600">Some amounts are more than the balance (advance). Check before saving.</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Date"><DateInput value={f.pay_date} onChange={(x) => setF({ ...f, pay_date: x })} /></Field>
        <Field label="Mode"><select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank / NEFT</option><option value="upi">UPI</option><option value="cheque">Cheque</option></select></Field>
        <Field label="Reference / UTR"><input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
        <Field label="Note"><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

/** Day-by-day hours of the workers for the period, to check before paying. */
function AttendanceView({ rows, range, dayHours, onClose }: { rows: Row[]; range: { from: string; to: string }; dayHours: number; onClose: () => void }) {
  const dates = dateRange(range.from, range.to);
  const wd = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  return (
    <Modal size="xl" open onClose={onClose} title={`Attendance ${fmtDate(range.from)} → ${fmtDate(range.to)} — ${rows.length} worker(s)`} footer={<button className="btn-secondary" onClick={onClose}>Close</button>}>
      <p className="mb-2 text-xs text-slate-500">Hours per day. Amber = less than {dayHours / 2} h, blank = absent.</p>
      <div className="max-h-[65vh] overflow-auto rounded-lg border border-line">
        <table className="border-separate border-spacing-0 text-[11px] tabular-nums">
          <thead className="sticky top-0 z-[2] bg-slate-50">
            <tr>
              <th className="sticky left-0 z-[3] border-b border-r border-line bg-slate-50 px-2 py-1 text-left">Worker</th>
              {dates.map((d) => <th key={d} className={cx('border-b border-line px-1 py-1 text-center font-medium', wd(d) === 0 && 'text-red-600')}>{d.slice(8)}<div className="text-[9px] font-normal text-slate-400">{'SMTWTFS'[wd(d)]}</div></th>)}
              <th className="border-b border-l border-line px-2 py-1 text-right">Days</th><th className="border-b border-line px-2 py-1 text-right">Hours</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id} className="hover:bg-slate-50">
                <td className="sticky left-0 z-[1] whitespace-nowrap border-b border-r border-slate-100 bg-white px-2 py-0.5">{w.device_pin && <span className="mr-1 text-slate-400">{w.device_pin}</span>}{w.name}</td>
                {dates.map((d) => {
                  const h = w.att[d];
                  return <td key={d} className={cx('border-b border-slate-100 px-1 py-0.5 text-center', h != null && h < dayHours / 2 && 'bg-amber-50 text-amber-800', h != null && h >= dayHours / 2 && 'text-slate-800')}>{h == null ? '' : h ? h.toFixed(1) : 'P'}</td>;
                })}
                <td className="border-b border-l border-slate-100 px-2 py-0.5 text-right font-semibold">{w.present}</td>
                <td className="border-b border-slate-100 px-2 py-0.5 text-right">{n2(w.hours)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
