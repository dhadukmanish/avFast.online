import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { money, todayIST } from '@afb/shared';
import { api, useSave } from '@/lib/api';
import { useAuth } from '@/lib/store';
import { drawSlipPage, guMonth } from '@/lib/slip';
import { makePdf } from '@/lib/agencyReport';
import { Field, Modal, Spinner } from '@/components/ui';
import { buildDays } from './WorkerCard';
import type { Row } from './Depart';

type P = { worker_id: string; pay_date: string; period_from: string | null; mode: string; amount: number };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (d: string | null) => (d ? `${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '');

/** Many workers' slips (history + month attendance) in one PDF: one page per worker, to print or send. */
export function SlipsDialog({ rows, dh, onClose }: { rows: Row[]; dh: number; onClose: () => void }) {
  const site = useAuth((s) => s.session?.main_site?.name) ?? '';
  const ms = [...new Map(rows.flatMap((w) => w.months.map((m) => [m.from, m] as const))).values()].sort((a, b) => b.from.localeCompare(a.from));
  const [mFrom, setMFrom] = useState(ms[0]?.from ?? '');
  const [busy, setBusy] = useState(false);
  const pays = useQuery({ queryKey: ['payments', 'workers', rows.map((w) => w.id).join(',')], queryFn: () => api.post<P[]>('/api/depart/workers/payments', { ids: rows.map((w) => w.id) }) });
  const withMonth = rows.filter((w) => w.months.some((m) => m.from === mFrom));
  const build = () => {
    const today = todayIST();
    const pages = withMonth.map((w) => {
      const m = w.months.find((x) => x.from === mFrom)!;
      return drawSlipPage({
        site, name: w.name, pin: w.device_pin, agency: w.agency_name, rate: w.salary != null ? `₹${w.salary}/મહિનો` : `₹${w.rate}/${w.basis === 'hour' ? 'કલાક' : 'દિવસ'}`,
        monthLabel: guMonth(m.from), present: m.present, payDays: m.days, hours: m.hours, earned: m.earned, paid: m.paid, balance: m.balance, totalBalance: w.balance,
        days: buildDays(w, m, dh, today).map((d) => ({ date: d.date, hours: d.hours, kind: d.kind })),
        pays: (pays.data ?? []).filter((p) => p.worker_id === w.id).map((p) => ({ date: p.pay_date, amount: p.amount, forMonth: monthOf(p.period_from) })), dayHours: dh,
      });
    });
    return makePdf(pages);
  };
  const run = async (print: boolean) => {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const url = build();
      const blob = await (await fetch(url)).blob();
      const href = URL.createObjectURL(blob);
      if (print) window.open(href, '_blank');
      else { const a = document.createElement('a'); a.href = href; a.download = `slips-${mFrom.slice(0, 7)}-${withMonth.length}.pdf`; a.click(); }
      setTimeout(() => URL.revokeObjectURL(href), 60000);
    } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={<span>Slips PDF <span className="text-sm font-normal text-slate-500">· {rows.length} worker(s)</span></span>} footer={<>
      <button className="btn-secondary mr-auto" onClick={onClose}>Close</button>
      <button className="btn-secondary" disabled={busy || pays.isLoading || !withMonth.length} onClick={() => run(true)}>{busy ? <Spinner /> : <Printer className="h-4 w-4" />} Open to print</button>
      <button className="btn-primary" disabled={busy || pays.isLoading || !withMonth.length} onClick={() => run(false)}>{busy ? <Spinner /> : <Download className="h-4 w-4" />} Download PDF</button>
    </>}>
      <div className="space-y-3 text-sm">
        <Field label="Month"><select className="input" value={mFrom} onChange={(e) => setMFrom(e.target.value)}>{ms.map((m) => <option key={m.from} value={m.from}>{m.label}</option>)}</select></Field>
        <p className="rounded-lg bg-slate-50 p-2 text-slate-600">One page per worker ({withMonth.length} with this month): days present, earned, paid, remaining, the month calendar (✓ / ✗) and the money given. In Gujarati, big numbers.</p>
        {withMonth.length < rows.length && <p className="text-xs text-amber-700">{rows.length - withMonth.length} ticked worker(s) have no attendance in this month and are left out.</p>}
        <p className="text-xs text-slate-500">Total remaining of the ticked: <b>{money(rows.reduce((s, w) => s + Math.max(0, w.balance), 0))}</b></p>
      </div>
    </Modal>
  );
}

/** Monthly salary for the ticked people (salaried agencies). */
export function SalaryDialog({ rows, onClose }: { rows: Row[]; onClose: () => void }) {
  const [v, setV] = useState(rows.length === 1 && rows[0].salary != null ? String(rows[0].salary) : '');
  const save = useSave({ invalidate: ['depart'], success: 'Salary saved', onSuccess: onClose });
  return (
    <Modal open onClose={onClose} size="sm" title={<span>Set salary <span className="text-sm font-normal text-slate-500">· {rows.length} worker(s)</span></span>} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending || v === ''} onClick={() => save.mutate({ method: 'post', url: '/api/depart/salary', body: { worker_ids: rows.map((w) => w.id), salary: Number(v) } })}>{save.isPending && <Spinner />} Save</button>
    </>}>
      <Field label="Salary per month ₹"><input className="input text-lg font-bold tabular-nums" inputMode="decimal" autoFocus value={v} onChange={(e) => setV(e.target.value.replace(/[^0-9.]/g, ''))} /></Field>
      <p className="mt-2 text-xs text-slate-500">Pay of a month = salary ÷ days (as set in the agency) × days present. Applies to every month shown.</p>
    </Modal>
  );
}
