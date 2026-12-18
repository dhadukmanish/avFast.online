import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer, Trash2 } from 'lucide-react';
import { fmtDate, money } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useAgencies, useSiteId } from '@/lib/hooks';
import { downloadCsv } from '@/lib/files';
import { RangePicker, useRange } from '@/components/RangePicker';
import { DataTable, type Column } from '@/components/DataTable';
import { Empty, Loading, Modal, SearchBox, Spinner, Tabs, cx } from '@/components/ui';

type Line = { payment_id: string; worker_id: string; amount: number; name: string; device_pin: string | null; code: string | null };
type Pay = {
  id: string; pay_date: string; period_from: string | null; period_to: string | null; amount: number; mode: string; reference: string | null; note: string | null;
  agency_id: string | null; worker_id: string | null; agency_name: string | null; is_depart: boolean | null; worker_name: string | null; worker_pin: string | null; by_name: string | null; lines: Line[];
};
type WRow = { id: string; pay: Pay; worker: string; pin: string | null; agency: string; amount: number };
type TRow = { id: string; worker: string; pin: string | null; agency: string; count: number; amount: number; last: string; months: string[] };

const MODES: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank', cheque: 'Cheque' };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (d: string | null) => (d ? `${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '');
const forText = (p: Pay) => (!p.period_from ? '' : p.period_from.slice(0, 7) === p.period_to?.slice(0, 7) ? monthOf(p.period_from) : `${monthOf(p.period_from)} – ${monthOf(p.period_to)}`);
const modeName = (m: string) => MODES[m] ?? m;
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + (Number(f(r)) || 0), 0);

/** Money → Payment history: every payment, worker-wise split, totals by mode; export and print. */
export default function PaymentHistory() {
  const siteId = useSiteId();
  const r = useRange('month');
  const agencies = useAgencies().data ?? [];
  const [agency, setAgency] = useState('');
  const [mode, setMode] = useState('');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'payments' | 'workers' | 'totals'>('payments');
  const [open, setOpen] = useState<Pay | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['payments', 'history', r.range, siteId, agency, mode], queryFn: () => api.get<Pay[]>(`/api/payments/history${qs({ ...r.range, site_id: siteId, agency_id: agency, mode })}`) });

  // One row per worker per payment (an agency payment without a split stays one row).
  const terms = q.toLowerCase().split(',').map((t) => t.trim()).filter(Boolean);
  const hit = (name: string, pin: string | null) => !terms.length || terms.some((t) => name.toLowerCase().includes(t) || (pin ?? '') === t);
  const wrows: WRow[] = useMemo(() => (data ?? []).flatMap((p) => (p.lines.length
    ? p.lines.map((l) => ({ id: `${p.id}|${l.worker_id}`, pay: p, worker: l.name, pin: l.device_pin, agency: p.agency_name ?? '', amount: l.amount }))
    : [{ id: p.id, pay: p, worker: p.worker_name ?? '', pin: p.worker_pin, agency: p.agency_name ?? (p.worker_name ? 'Direct' : ''), amount: p.amount }])), [data]);
  const wshown = wrows.filter((x) => hit(x.worker || x.agency, x.pin));
  const pays: Pay[] = (data ?? []).filter((p: Pay) => !terms.length || wshown.some((x) => x.pay.id === p.id));
  const totals: TRow[] = useMemo(() => {
    const m = new Map<string, TRow>();
    for (const x of wshown) {
      const k = x.worker ? `${x.worker}|${x.pin}` : `a|${x.agency}`;
      const t = m.get(k) ?? { id: k, worker: x.worker || '(agency, no split)', pin: x.pin, agency: x.agency, count: 0, amount: 0, last: '', months: [] };
      t.count++; t.amount += x.amount; if (x.pay.pay_date > t.last) t.last = x.pay.pay_date;
      const mo = forText(x.pay); if (mo && !t.months.includes(mo)) t.months.push(mo);
      m.set(k, t);
    }
    return [...m.values()];
  }, [wshown]);

  const total = terms.length ? sum(wshown, (x) => x.amount) : sum(pays, (p) => p.amount);
  const modeSum: Record<string, number> = {};
  for (const [k, v] of terms.length ? wshown.map((x): [string, number] => [x.pay.mode, x.amount]) : pays.map((p: Pay): [string, number] => [p.mode, p.amount])) modeSum[k] = (modeSum[k] ?? 0) + v;
  const byMode: [string, number][] = Object.entries(modeSum);
  const people = new Set(wshown.filter((x) => x.worker).map((x) => `${x.worker}|${x.pin}`)).size;

  const payCols: Column<Pay>[] = [
    { key: 'date', header: 'Date', cell: (p) => fmtDate(p.pay_date), sort: (p) => p.pay_date, text: (p) => fmtDate(p.pay_date) },
    { key: 'to', header: 'Paid to', cell: (p) => <span className="font-medium text-slate-800">{p.worker_name ? <>{p.worker_pin && <span className="mr-1 text-slate-400">{p.worker_pin}</span>}{p.worker_name}</> : p.agency_name}</span>, sort: (p) => p.worker_name ?? p.agency_name ?? '', text: (p) => p.worker_name ?? p.agency_name ?? '' },
    { key: 'agency', header: 'Agency', cell: (p) => <span className="text-slate-500">{p.worker_name ? (p.agency_name ?? 'Direct') : p.is_depart ? 'Depart pay' : 'Agency'}</span>, sort: (p) => p.agency_name ?? '' },
    { key: 'people', header: 'Workers', className: 'text-right', cell: (p) => (p.lines.length ? <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">{p.lines.length}</span> : <span className="text-slate-300">—</span>), sort: (p) => p.lines.length, total: (rows) => sum(rows, (p) => p.lines.length) || '' },
    { key: 'for', header: 'For month', cell: (p) => forText(p) || <span className="text-slate-300">—</span>, sort: (p) => p.period_from ?? '', text: (p) => forText(p) },
    { key: 'mode', header: 'Mode', cell: (p) => <ModeChip m={p.mode} />, sort: (p) => p.mode, text: (p) => modeName(p.mode) },
    { key: 'ref', header: 'Ref / note', cell: (p) => <span className="text-slate-500">{[p.reference, p.note].filter(Boolean).join(' · ') || '—'}</span>, text: (p) => [p.reference, p.note].filter(Boolean).join(' · ') },
    { key: 'by', header: 'By', cell: (p) => <span className="text-slate-500">{p.by_name ?? ''}</span>, sort: (p) => p.by_name ?? '' },
    { key: 'amount', header: 'Amount', className: 'text-right font-semibold', cell: (p) => money(p.amount), sort: (p) => p.amount, total: (rows) => money(sum(rows, (p) => p.amount)) },
  ];
  const wCols: Column<WRow>[] = [
    { key: 'date', header: 'Date', cell: (x) => fmtDate(x.pay.pay_date), sort: (x) => x.pay.pay_date, text: (x) => fmtDate(x.pay.pay_date) },
    { key: 'pin', header: 'ID', className: 'text-right text-slate-500', cell: (x) => x.pin ?? '', sort: (x) => Number(x.pin) || 1e9, text: (x) => x.pin ?? '' },
    { key: 'worker', header: 'Worker', cell: (x) => <span className="font-medium text-slate-800">{x.worker || <span className="text-slate-400">(agency, no split)</span>}</span>, sort: (x) => x.worker, text: (x) => x.worker },
    { key: 'agency', header: 'Agency', cell: (x) => <span className="text-slate-500">{x.agency}</span>, sort: (x) => x.agency, text: (x) => x.agency },
    { key: 'for', header: 'For month', cell: (x) => forText(x.pay) || '—', sort: (x) => x.pay.period_from ?? '', text: (x) => forText(x.pay) },
    { key: 'mode', header: 'Mode', cell: (x) => <ModeChip m={x.pay.mode} />, sort: (x) => x.pay.mode, text: (x) => modeName(x.pay.mode) },
    { key: 'ref', header: 'Ref / note', cell: (x) => <span className="text-slate-500">{[x.pay.reference, x.pay.note].filter(Boolean).join(' · ') || '—'}</span>, text: (x) => [x.pay.reference, x.pay.note].filter(Boolean).join(' · ') },
    { key: 'amount', header: 'Amount', className: 'text-right font-semibold', cell: (x) => money(x.amount), sort: (x) => x.amount, total: (rows) => money(sum(rows, (x) => x.amount)) },
  ];
  const tCols: Column<TRow>[] = [
    { key: 'pin', header: 'ID', className: 'text-right text-slate-500', cell: (t) => t.pin ?? '', sort: (t) => Number(t.pin) || 1e9, text: (t) => t.pin ?? '' },
    { key: 'worker', header: 'Worker', cell: (t) => <span className="font-medium text-slate-800">{t.worker}</span>, sort: (t) => t.worker, text: (t) => t.worker },
    { key: 'agency', header: 'Agency', cell: (t) => <span className="text-slate-500">{t.agency}</span>, sort: (t) => t.agency, text: (t) => t.agency },
    { key: 'count', header: 'Payments', className: 'text-right', cell: (t) => t.count, sort: (t) => t.count, total: (rows) => sum(rows, (t) => t.count) },
    { key: 'months', header: 'For months', cell: (t) => <span className="text-slate-500">{t.months.join(', ')}</span>, text: (t) => t.months.join(', ') },
    { key: 'last', header: 'Last paid', cell: (t) => fmtDate(t.last), sort: (t) => t.last },
    { key: 'amount', header: 'Total paid', className: 'text-right font-semibold', cell: (t) => money(t.amount), sort: (t) => t.amount, total: (rows) => money(sum(rows, (t) => t.amount)) },
  ];

  const exportCsv = () => {
    const name = `payments-${r.range.from}-${r.range.to}`;
    if (view === 'totals') return downloadCsv(`${name}-totals.csv`, totals.map((t) => ({ ...t, months: t.months.join(', ') })), [{ key: 'pin', label: 'ID' }, { key: 'worker', label: 'Worker' }, { key: 'agency', label: 'Agency' }, { key: 'count', label: 'Payments' }, { key: 'months', label: 'For months' }, { key: 'last', label: 'Last paid' }, { key: 'amount', label: 'Total paid' }]);
    if (view === 'workers') return downloadCsv(`${name}-workers.csv`, wshown.map((x) => ({ date: x.pay.pay_date, pin: x.pin, worker: x.worker, agency: x.agency, for: forText(x.pay), mode: modeName(x.pay.mode), ref: x.pay.reference, note: x.pay.note, amount: x.amount })),
      [{ key: 'date', label: 'Date' }, { key: 'pin', label: 'ID' }, { key: 'worker', label: 'Worker' }, { key: 'agency', label: 'Agency' }, { key: 'for', label: 'For month' }, { key: 'mode', label: 'Mode' }, { key: 'ref', label: 'Reference' }, { key: 'note', label: 'Note' }, { key: 'amount', label: 'Amount' }]);
    downloadCsv(`${name}.csv`, pays.map((p) => ({ date: p.pay_date, to: p.worker_name ?? p.agency_name, agency: p.agency_name ?? 'Direct', workers: p.lines.length || '', for: forText(p), mode: modeName(p.mode), ref: p.reference, note: p.note, by: p.by_name, amount: p.amount })),
      [{ key: 'date', label: 'Date' }, { key: 'to', label: 'Paid to' }, { key: 'agency', label: 'Agency' }, { key: 'workers', label: 'Workers' }, { key: 'for', label: 'For month' }, { key: 'mode', label: 'Mode' }, { key: 'ref', label: 'Reference' }, { key: 'note', label: 'Note' }, { key: 'by', label: 'By' }, { key: 'amount', label: 'Amount' }]);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <RangePicker r={r} />
        <select className="input !w-auto" value={agency} onChange={(e) => setAgency(e.target.value)}><option value="">All agencies</option>{agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <select className="input !w-auto" value={mode} onChange={(e) => setMode(e.target.value)}><option value="">All modes</option>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <SearchBox value={q} onChange={setQ} placeholder="Worker name / ID (comma for many)" className="min-w-[200px] flex-1" />
        <button className="btn-secondary" onClick={exportCsv}><Download className="h-4 w-4" /> Excel (CSV)</button>
        <button className="btn-secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
      </div>
      <div className="hidden text-lg font-bold print:block">Payment history · {fmtDate(r.range.from)} – {fmtDate(r.range.to)}</div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card p-3"><div className="text-xs text-slate-500">Total paid</div><div className="text-xl font-bold tabular-nums">{money(total)}</div></div>
        <div className="card p-3"><div className="text-xs text-slate-500">Payments</div><div className="text-xl font-bold">{pays.length}</div></div>
        <div className="card p-3"><div className="text-xs text-slate-500">Workers paid</div><div className="text-xl font-bold">{people}</div></div>
        <div className="card p-3"><div className="mb-1 text-xs text-slate-500">By mode</div><div className="flex flex-wrap gap-1.5">{byMode.length ? byMode.sort((a, b) => b[1] - a[1]).map(([k, v]) => <span key={k} className="text-xs"><ModeChip m={k} /> <b className="tabular-nums">{money(v)}</b></span>) : <span className="text-sm text-slate-400">—</span>}</div></div>
      </div>
      <div className="print:hidden"><Tabs value={view} onChange={setView} tabs={[{ value: 'payments', label: `Payments ${pays.length}` }, { value: 'workers', label: `Worker-wise ${wshown.length}` }, { value: 'totals', label: `Total per worker ${totals.length}` }]} /></div>
      {isLoading ? <Loading /> : !data?.length ? <div className="card"><Empty title="No payments in this period" text="Change the dates or the filters." /></div>
        : view === 'payments' ? <DataTable dense search rows={pays} columns={payCols} initialSort={{ key: 'date', dir: 'desc' }} onRowClick={setOpen} />
        : view === 'workers' ? <DataTable dense search rows={wshown} columns={wCols} initialSort={{ key: 'date', dir: 'desc' }} onRowClick={(x) => setOpen(x.pay)} />
        : <DataTable dense search rows={totals} columns={tCols} initialSort={{ key: 'pin', dir: 'asc' }} />}
      <p className="text-xs text-slate-500 print:hidden">Click a payment to see who got how much, or to delete a wrong entry.</p>
      {open && <PaymentView p={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ModeChip({ m }: { m: string }) {
  const tone = m === 'cash' ? 'bg-emerald-50 text-emerald-700' : m === 'upi' ? 'bg-violet-50 text-violet-700' : m === 'bank' ? 'bg-sky-50 text-sky-700' : 'bg-slate-100 text-slate-600';
  return <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold', tone)}>{modeName(m)}</span>;
}

/** One payment: details and worker-wise split; delete a wrong entry (balances go back). */
function PaymentView({ p, onClose }: { p: Pay; onClose: () => void }) {
  const save = useSave({ invalidate: ['payments', 'depart', 'payouts', 'khata', 'khata-summary', 'hisab'], success: 'Payment deleted', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} size="lg" title={<span>{money(p.amount)} <span className="text-base font-normal text-slate-500">· {fmtDate(p.pay_date)}</span></span>} footer={<>
      <button className="btn-ghost mr-auto text-red-600" disabled={save.isPending} onClick={() => confirm(`Delete this payment of ${money(p.amount)}${p.lines.length ? ` (${p.lines.length} workers)` : ''}?\n\nTheir balance will show as unpaid again.`) && save.mutate({ method: 'del', url: `/api/payments/${p.id}` })}>{save.isPending ? <Spinner /> : <Trash2 className="h-4 w-4" />} Delete payment</button>
      <button className="btn-secondary" onClick={onClose}>Close</button>
    </>}>
      <div className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-3">
        <Info k="Paid to" v={p.worker_name ?? p.agency_name ?? ''} />
        <Info k="Agency" v={p.worker_name ? (p.agency_name ?? 'Direct') : p.is_depart ? 'Depart pay' : 'Agency'} />
        <Info k="For month" v={forText(p) || '—'} />
        <Info k="Mode" v={modeName(p.mode)} />
        <Info k="Reference" v={p.reference || '—'} />
        <Info k="Entered by" v={p.by_name || '—'} />
        {p.note && <div className="col-span-full"><Info k="Note" v={p.note} /></div>}
      </div>
      {p.lines.length > 0 && (
        <div className="max-h-[50vh] overflow-auto rounded-lg border border-line">
          <table className="w-full text-sm tabular-nums">
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-2 text-right font-medium">ID</th><th className="px-3 py-2 text-left font-medium">Worker</th><th className="px-3 py-2 text-right font-medium">Amount</th></tr></thead>
            <tbody>{p.lines.map((l) => <tr key={l.worker_id} className="border-t border-slate-100"><td className="w-14 px-3 py-1.5 text-right text-slate-400">{l.device_pin}</td><td className="px-3 py-1.5 font-medium text-slate-800">{l.name}</td><td className="px-3 py-1.5 text-right">{money(l.amount)}</td></tr>)}</tbody>
            <tfoot><tr className="border-t border-line bg-slate-50 font-semibold"><td /><td className="px-3 py-2">{p.lines.length} worker(s)</td><td className="px-3 py-2 text-right">{money(sum(p.lines, (l) => l.amount))}</td></tr></tfoot>
          </table>
        </div>
      )}
    </Modal>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return <div><div className="text-[11px] text-slate-500">{k}</div><div className="font-medium text-slate-800">{v}</div></div>;
}
