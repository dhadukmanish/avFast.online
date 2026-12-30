import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { money, todayIST } from '@afb/shared';
import { api, useSave } from '@/lib/api';
import { useAuth } from '@/lib/store';
import { drawSlipPage, guMonth } from '@/lib/slip';
import { makePdf } from '@/lib/agencyReport';
import { Field, Modal, Spinner } from '@/components/ui';
import { buildDays } from './WorkerCard';
import { downloadBlob, makeXlsx, type Cell } from '@/lib/xlsx';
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

const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Month sheet in Excel: one row per worker — Full / Half / OT with ₹, Pagar, Upad, Payable, kharchi, OT hours and dt1…dt31 (P / P/2 / A). */
export function ExcelDialog({ rows, dh, onClose }: { rows: Row[]; dh: number; onClose: () => void }) {
  const site = useAuth((s) => s.session?.main_site?.name) ?? '';
  const ms = [...new Map(rows.flatMap((w) => w.months.map((m) => [m.from, m] as const))).values()].sort((a, b) => b.from.localeCompare(a.from));
  const [mFrom, setMFrom] = useState(ms[0]?.from ?? '');
  const [busy, setBusy] = useState(false);
  const pays = useQuery({ queryKey: ['payments', 'workers', rows.map((w) => w.id).join(',')], queryFn: () => api.post<P[]>('/api/depart/workers/payments', { ids: rows.map((w) => w.id) }) });
  const withMonth = rows.filter((w) => w.months.some((m) => m.from === mFrom)).sort((a, b) => (Number(a.device_pin) || 1e9) - (Number(b.device_pin) || 1e9) || a.name.localeCompare(b.name));
  const run = async () => {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const today = todayIST();
      const y = Number(mFrom.slice(0, 4)), mo = Number(mFrom.slice(5, 7));
      const nDays = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const monLabel = `${MON[mo - 1]}-${String(y).slice(2)}`;
      const head = ['Sr. No.', 'Gender', 'MONTH', 'Name', 'Full', 'Full Rs', 'Half', 'Half Rs', 'OT', 'OT Rs', 'Pagar', 'Upad', 'Payable', 'Kharchi Notes', 'OVERTIME HRS', ...Array.from({ length: nDays }, (_, i) => `dt${i + 1}`)];
      const out: Cell[][] = [head.map((h) => ({ v: h, s: 'head' as const }))];
      const tot = { full: 0, fullRs: 0, half: 0, halfRs: 0, ot: 0, otRs: 0, pagar: 0, upad: 0, payable: 0 };
      withMonth.forEach((w, i) => {
        const m = w.months.find((x) => x.from === mFrom)!;
        const days = buildDays(w, m, dh, today);
        const hist = [...(w.rate_hist ?? [])].sort((a, b) => a.from.localeCompare(b.from));
        const rateOn = (d: string) => {
          if (w.salary != null) return m.days > 0 ? m.earned / m.days : 0;
          let r = w.base_rate ?? w.rate;
          for (const h of hist) if (h.from <= d) r = h.rate;
          return w.basis === 'hour' ? r * dh : r;
        };
        let full = 0, fullRs = 0, half = 0, halfRs = 0, ot = 0;
        const otList: number[] = [];
        const dt: Cell[] = [];
        for (let d = 1; d <= nDays; d++) {
          const date = `${mFrom.slice(0, 8)}${String(d).padStart(2, '0')}`;
          const x = days.find((z) => z.date === date);
          if (!x || x.kind === 'future') { dt.push({ v: '', s: 'num' }); continue; }
          if (x.ot > 0) { ot += x.ot; otList.push(r1(x.ot)); }
          if (x.hours >= dh - 0.01) { full++; fullRs += rateOn(date); dt.push({ v: 'P', s: 'green' }); }
          else if (x.hours > 0) { half++; halfRs += (rateOn(date) * x.hours) / dh; dt.push({ v: Math.abs(x.hours - dh / 2) < 0.26 ? 'P/2' : `${r1(x.hours)}h`, s: 'amber' }); }
          else dt.push({ v: 'A', s: 'red' });
        }
        fullRs = r2(fullRs); halfRs = r2(halfRs);
        const otRs = r2(Math.max(0, m.earned - fullRs - halfRs));
        const kharchi = (pays.data ?? []).filter((p) => p.worker_id === w.id && (p.period_from ?? p.pay_date).slice(0, 7) === mFrom.slice(0, 7)).sort((a, b) => a.pay_date.localeCompare(b.pay_date)).map((p) => p.amount);
        const g = (w.gender ?? '').toUpperCase();
        out.push([
          { v: i + 1, s: 'num' }, { v: g.startsWith('F') ? 'FEMALE' : g.startsWith('M') ? 'MALE' : '', s: 'num' }, { v: monLabel, s: 'num' },
          { v: `${w.device_pin ? `${w.device_pin} ` : ''}${w.name}`, s: 'text' },
          { v: full, s: 'num' }, { v: fullRs, s: 'money' }, { v: half, s: 'num' }, { v: halfRs, s: 'money' }, { v: r1(ot), s: 'num' }, { v: otRs, s: 'money' },
          { v: m.earned, s: 'money' }, { v: m.paid, s: 'money' }, { v: m.balance, s: 'money' },
          { v: kharchi.join(', '), s: 'wrap' }, { v: otList.join(', '), s: 'wrap' }, ...dt,
        ]);
        tot.full += full; tot.fullRs += fullRs; tot.half += half; tot.halfRs += halfRs; tot.ot += ot; tot.otRs += otRs; tot.pagar += m.earned; tot.upad += m.paid; tot.payable += m.balance;
      });
      out.push([{ v: '', s: 'total' }, { v: '', s: 'total' }, { v: '', s: 'total' }, { v: `Total (${withMonth.length})`, s: 'total' },
        { v: tot.full, s: 'total' }, { v: r2(tot.fullRs), s: 'totalMoney' }, { v: tot.half, s: 'total' }, { v: r2(tot.halfRs), s: 'totalMoney' }, { v: r1(tot.ot), s: 'total' }, { v: r2(tot.otRs), s: 'totalMoney' },
        { v: r2(tot.pagar), s: 'totalMoney' }, { v: r2(tot.upad), s: 'totalMoney' }, { v: r2(tot.payable), s: 'totalMoney' }]);
      const widths = [6, 9, 8, 26, 6, 10, 6, 9, 6, 9, 11, 11, 11, 24, 20, ...Array.from({ length: nDays }, () => 5)];
      downloadBlob(makeXlsx(`${monLabel}`, out, widths, { rows: 1, cols: 4 }), `${(site || 'depart').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'depart'} ${monLabel}.xlsx`);
    } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={<span>Excel sheet <span className="text-sm font-normal text-white/80">· {rows.length} worker(s)</span></span>} footer={<>
      <button className="btn-secondary mr-auto" onClick={onClose}>Close</button>
      <button className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" disabled={busy || pays.isLoading || !withMonth.length} onClick={run}>{busy || pays.isLoading ? <Spinner /> : <Download className="h-4 w-4" />} Download Excel</button>
    </>}>
      <div className="space-y-3 text-sm">
        <Field label="Month"><select className="input" value={mFrom} onChange={(e) => setMFrom(e.target.value)}>{ms.map((m) => <option key={m.from} value={m.from}>{m.label}</option>)}</select></Field>
        <p className="rounded-lg bg-slate-50 p-2 text-slate-600"><FileSpreadsheet className="mr-1 inline h-4 w-4 text-emerald-700" />One row per worker ({withMonth.length}): Full / Half / OT with ₹, Pagar, Upad, Payable, kharchi amounts, OT hours and dt1…dt31 — <b className="text-emerald-700">P</b> full day, <b className="text-amber-600">P/2</b> or hours for a short day, <b className="text-red-600">A</b> absent.</p>
        {withMonth.length < rows.length && <p className="text-xs text-amber-700">{rows.length - withMonth.length} worker(s) have no attendance in this month and are left out.</p>}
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
