import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { money, todayIST } from '@afb/shared';
import { api, useSave } from '@/lib/api';
import { useAuth } from '@/lib/store';
import { drawSlipPage, guMonth } from '@/lib/slip';
import { makePdf } from '@/lib/agencyReport';
import { Field, Modal, Spinner, cx } from '@/components/ui';
import { buildDays } from './WorkerCard';
import { downloadBlob, makeXlsxBook, type Cell, type Sheet } from '@/lib/xlsx';
import type { Row } from './Depart';

type P = { worker_id: string; pay_date: string; period_from: string | null; mode: string; amount: number };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (d: string | null) => (d ? `${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '');

type Pg = { url: string; w: number; h: number };
const loadImg = (url: string) => new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });

/** Put slips 4 to an A4 page (2 × 2), with dashed cut lines. */
async function fourUp(slips: Pg[]): Promise<Pg[]> {
  const W = 1654, H = 2339, M = 36, G = 28; // A4 at 200 dpi
  const cw = (W - M * 2 - G) / 2, ch = (H - M * 2 - G) / 2;
  const out: Pg[] = [];
  for (let i = 0; i < slips.length; i += 4) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
    g.setLineDash([14, 10]); g.strokeStyle = '#9CA3AF'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(W / 2, M / 2); g.lineTo(W / 2, H - M / 2); g.moveTo(M / 2, H / 2); g.lineTo(W - M / 2, H / 2); g.stroke();
    const group = slips.slice(i, i + 4);
    for (let k = 0; k < group.length; k++) {
      const img = await loadImg(group[k].url);
      const sc = Math.min(cw / img.width, ch / img.height);
      const w = img.width * sc, h = img.height * sc;
      const x = M + (k % 2) * (cw + G) + (cw - w) / 2, y = M + Math.floor(k / 2) * (ch + G);
      g.drawImage(img, x, y, w, h);
    }
    out.push({ url: c.toDataURL('image/jpeg', 0.88), w: W, h: H });
  }
  return out;
}

/** Many workers' slips (history + month attendance) in one PDF: one or more months, 1 or 4 slips per A4 page, to print or download. */
export function SlipsDialog({ rows, dh, onClose }: { rows: Row[]; dh: number; onClose: () => void }) {
  const site = useAuth((s) => s.session?.main_site?.name) ?? '';
  const ms = [...new Map(rows.flatMap((w) => w.months.map((m) => [m.from, m] as const))).values()].sort((a, b) => b.from.localeCompare(a.from));
  const [pick, setPick] = useState<string[]>(ms[0] ? [ms[0].from] : []);
  const [four, setFour] = useState(true);
  const [busy, setBusy] = useState(false);
  const pays = useQuery({ queryKey: ['payments', 'workers', rows.map((w) => w.id).join(',')], queryFn: () => api.post<P[]>('/api/depart/workers/payments', { ids: rows.map((w) => w.id) }) });
  const chosen = [...pick].sort();
  const count = (from: string) => rows.filter((w) => w.months.some((m) => m.from === from)).length;
  const total = chosen.reduce((s, f) => s + count(f), 0);
  const pages = four ? Math.ceil(total / 4) : total;
  const byPin = (a: Row, b: Row) => (Number(a.device_pin) || 1e9) - (Number(b.device_pin) || 1e9) || a.name.localeCompare(b.name);
  const build = async () => {
    const today = todayIST();
    const slips: Pg[] = [];
    for (const mFrom of chosen) {
      for (const w of rows.filter((x) => x.months.some((m) => m.from === mFrom)).sort(byPin)) {
        const m = w.months.find((x) => x.from === mFrom)!;
        slips.push(drawSlipPage({
          site, name: w.name, pin: w.device_pin, agency: w.agency_name, rate: w.salary != null ? `₹${w.salary}/મહિનો` : `₹${w.rate}/${w.basis === 'hour' ? 'કલાક' : 'દિવસ'}`,
          monthLabel: guMonth(m.from), present: m.present, payDays: m.days, hours: m.hours, earned: m.earned, paid: m.paid, balance: m.balance, totalBalance: w.balance,
          days: buildDays(w, m, dh, today).map((d) => ({ date: d.date, hours: d.hours, kind: d.kind })),
          pays: (pays.data ?? []).filter((p) => p.worker_id === w.id).map((p) => ({ date: p.pay_date, amount: p.amount, forMonth: monthOf(p.period_from) })), dayHours: dh,
        }));
        if (slips.length % 8 === 0) await new Promise((r) => setTimeout(r, 0)); // keep the page responsive
      }
    }
    return makePdf(four ? await fourUp(slips) : slips);
  };
  const run = async (print: boolean) => {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const url = await build();
      const blob = await (await fetch(url)).blob();
      const href = URL.createObjectURL(blob);
      const span = chosen.length === 1 ? chosen[0].slice(0, 7) : `${chosen[0].slice(0, 7)}-to-${chosen[chosen.length - 1].slice(0, 7)}`;
      if (print) window.open(href, '_blank');
      else { const a = document.createElement('a'); a.href = href; a.download = `slips-${span}-${total}${four ? '-4up' : ''}.pdf`; a.click(); }
      setTimeout(() => URL.revokeObjectURL(href), 60000);
    } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={<span>Slips PDF <span className="text-sm font-normal text-white/80">· {rows.length} worker(s)</span></span>} footer={<>
      <button className="btn-secondary mr-auto" onClick={onClose}>Close</button>
      <button className="btn-secondary" disabled={busy || pays.isLoading || !total} onClick={() => run(true)}>{busy ? <Spinner /> : <Printer className="h-4 w-4" />} Open to print</button>
      <button className="btn-primary" disabled={busy || pays.isLoading || !total} onClick={() => run(false)}>{busy ? <Spinner /> : <Download className="h-4 w-4" />} Download PDF</button>
    </>}>
      <div className="space-y-3 text-sm">
        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-600">
            <span>Months — tick one or more</span>
            <span className="flex gap-2"><button className="text-brand-700 hover:underline" onClick={() => setPick(ms.map((m) => m.from))}>All</button><button className="text-slate-500 hover:underline" onClick={() => setPick([])}>None</button></span>
          </div>
          <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-auto sm:grid-cols-3">
            {ms.map((m) => {
              const on = pick.includes(m.from);
              return (
                <label key={m.from} className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 ring-1', on ? 'bg-brand-50 font-semibold text-brand-900 ring-brand-400' : 'bg-white ring-slate-200 hover:bg-slate-50')}>
                  <input type="checkbox" checked={on} onChange={() => setPick((p) => (p.includes(m.from) ? p.filter((x) => x !== m.from) : [...p, m.from]))} />
                  <span className="flex-1">{m.label}</span><span className="text-[11px] text-slate-500">{count(m.from)}</span>
                </label>
              );
            })}
          </div>
        </div>
        <div>
          <div className="mb-1 text-xs font-medium text-slate-600">Page layout</div>
          <div className="grid grid-cols-2 gap-2">
            {([[true, '4 slips per A4 page', 'Easy to print and cut'], [false, '1 slip per page', 'Big, for WhatsApp / phone']] as const).map(([v, t, sub]) => (
              <button key={String(v)} onClick={() => setFour(v)} className={cx('flex items-center gap-2.5 rounded-lg p-2 text-left ring-1', four === v ? 'bg-brand-50 ring-2 ring-brand-500' : 'bg-white ring-slate-200 hover:bg-slate-50')}>
                <span className={cx('grid h-10 w-8 shrink-0 gap-0.5 rounded border border-slate-400 bg-white p-0.5', v ? 'grid-cols-2 grid-rows-2' : '')}>{Array.from({ length: v ? 4 : 1 }, (_, i) => <span key={i} className="rounded-sm bg-brand-300" />)}</span>
                <span><span className="block font-semibold">{t}</span><span className="text-xs text-slate-500">{sub}</span></span>
              </button>
            ))}
          </div>
        </div>
        <p className="rounded-lg bg-slate-50 p-2 text-slate-600"><b>{total}</b> slip(s) in {chosen.length} month(s) → <b>{pages}</b> page(s). Each slip: days present, earned, paid, remaining, the month calendar and the money given, in Gujarati. Month by month, in machine ID order.</p>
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
  const [pick, setPick] = useState<string[]>(ms[0] ? [ms[0].from] : []);
  const [oneSheet, setOneSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const pays = useQuery({ queryKey: ['payments', 'workers', rows.map((w) => w.id).join(',')], queryFn: () => api.post<P[]>('/api/depart/workers/payments', { ids: rows.map((w) => w.id) }) });
  const chosen = [...pick].sort();
  const count = (from: string) => rows.filter((w) => w.months.some((m) => m.from === from)).length;
  const toggle = (from: string) => setPick((p) => (p.includes(from) ? p.filter((x) => x !== from) : [...p, from]));
  const monLabel = (from: string) => `${MON[Number(from.slice(5, 7)) - 1]}-${from.slice(2, 4)}`;
  const nDaysOf = (from: string) => new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)), 0)).getUTCDate();

  /** Rows of one month (no header): each worker of that month, then (if wanted) its total line. */
  const monthRows = (mFrom: string, startNo: number, nCols: number, withTotal: boolean) => {
    const today = todayIST();
    const nDays = nDaysOf(mFrom);
    const list = rows.filter((w) => w.months.some((m) => m.from === mFrom)).sort((a, b) => (Number(a.device_pin) || 1e9) - (Number(b.device_pin) || 1e9) || a.name.localeCompare(b.name));
    const out: Cell[][] = [];
    const tot = { full: 0, fullRs: 0, half: 0, halfRs: 0, ot: 0, otRs: 0, pagar: 0, upad: 0, payable: 0 };
    list.forEach((w, i) => {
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
      for (let d = 1; d <= nCols; d++) {
        if (d > nDays) { dt.push({ v: '', s: 'num' }); continue; }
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
        { v: startNo + i, s: 'num' }, { v: g.startsWith('F') ? 'FEMALE' : g.startsWith('M') ? 'MALE' : '', s: 'num' }, { v: monLabel(mFrom), s: 'num' },
        { v: `${w.device_pin ? `${w.device_pin} ` : ''}${w.name}`, s: 'text' },
        { v: full, s: 'num' }, { v: fullRs, s: 'money' }, { v: half, s: 'num' }, { v: halfRs, s: 'money' }, { v: r1(ot), s: 'num' }, { v: otRs, s: 'money' },
        { v: m.earned, s: 'money' }, { v: m.paid, s: 'money' }, { v: m.balance, s: 'money' },
        { v: kharchi.join(', '), s: 'wrap' }, { v: otList.join(', '), s: 'wrap' }, ...dt,
      ]);
      tot.full += full; tot.fullRs += fullRs; tot.half += half; tot.halfRs += halfRs; tot.ot += ot; tot.otRs += otRs; tot.pagar += m.earned; tot.upad += m.paid; tot.payable += m.balance;
    });
    if (withTotal && list.length) out.push(totalRow(`${monLabel(mFrom)} total (${list.length})`, tot));
    return { out, n: list.length, tot };
  };
  const totalRow = (label: string, t: { full: number; fullRs: number; half: number; halfRs: number; ot: number; otRs: number; pagar: number; upad: number; payable: number }): Cell[] => [
    { v: '', s: 'total' }, { v: '', s: 'total' }, { v: '', s: 'total' }, { v: label, s: 'total' },
    { v: t.full, s: 'total' }, { v: r2(t.fullRs), s: 'totalMoney' }, { v: t.half, s: 'total' }, { v: r2(t.halfRs), s: 'totalMoney' }, { v: r1(t.ot), s: 'total' }, { v: r2(t.otRs), s: 'totalMoney' },
    { v: r2(t.pagar), s: 'totalMoney' }, { v: r2(t.upad), s: 'totalMoney' }, { v: r2(t.payable), s: 'totalMoney' }];
  const header = (nCols: number): Cell[] => ['Sr. No.', 'Gender', 'MONTH', 'Name', 'Full', 'Full Rs', 'Half', 'Half Rs', 'OT', 'OT Rs', 'Pagar', 'Upad', 'Payable', 'Kharchi Notes', 'OVERTIME HRS', ...Array.from({ length: nCols }, (_, i) => `dt${i + 1}`)].map((h) => ({ v: h, s: 'head' as const }));
  const widths = (nCols: number) => [6, 9, 8, 26, 6, 10, 6, 9, 6, 9, 11, 11, 11, 24, 20, ...Array.from({ length: nCols }, () => 5)];

  const run = async () => {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const base = (site || 'depart').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'depart';
      const span = chosen.length === 1 ? monLabel(chosen[0]) : `${monLabel(chosen[0])} to ${monLabel(chosen[chosen.length - 1])}`;
      let sheets: Sheet[];
      if (oneSheet && chosen.length > 1) {
        const nCols = Math.max(...chosen.map(nDaysOf));
        const all: Cell[][] = [header(nCols)];
        const grand = { full: 0, fullRs: 0, half: 0, halfRs: 0, ot: 0, otRs: 0, pagar: 0, upad: 0, payable: 0 };
        let no = 1;
        for (const f of chosen) {
          const r = monthRows(f, no, nCols, true);
          all.push(...r.out); no += r.n;
          (Object.keys(grand) as (keyof typeof grand)[]).forEach((k) => { grand[k] += r.tot[k]; });
        }
        all.push(totalRow('Grand total', grand));
        sheets = [{ name: span, rows: all, widths: widths(nCols), freeze: { rows: 1, cols: 4 } }];
      } else {
        sheets = chosen.filter((f) => count(f) > 0).map((f) => {
          const nCols = nDaysOf(f);
          const r = monthRows(f, 1, nCols, true);
          return { name: monLabel(f), rows: [header(nCols), ...r.out], widths: widths(nCols), freeze: { rows: 1, cols: 4 } };
        });
      }
      downloadBlob(makeXlsxBook(sheets), `${base} ${span}.xlsx`);
    } finally { setBusy(false); }
  };
  const total = chosen.reduce((s, f) => s + count(f), 0);
  return (
    <Modal open onClose={onClose} title={<span>Excel sheet <span className="text-sm font-normal text-white/80">· {rows.length} worker(s)</span></span>} footer={<>
      <button className="btn-secondary mr-auto" onClick={onClose}>Close</button>
      <button className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" disabled={busy || pays.isLoading || !total} onClick={run}>{busy || pays.isLoading ? <Spinner /> : <Download className="h-4 w-4" />} Download Excel</button>
    </>}>
      <div className="space-y-3 text-sm">
        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-600">
            <span>Months — tick one or more</span>
            <span className="flex gap-2"><button className="text-brand-700 hover:underline" onClick={() => setPick(ms.map((m) => m.from))}>All</button><button className="text-slate-500 hover:underline" onClick={() => setPick([])}>None</button></span>
          </div>
          <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-auto sm:grid-cols-3">
            {ms.map((m) => {
              const on = pick.includes(m.from);
              return (
                <label key={m.from} className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 ring-1', on ? 'bg-emerald-50 font-semibold text-emerald-900 ring-emerald-400' : 'bg-white ring-slate-200 hover:bg-slate-50')}>
                  <input type="checkbox" checked={on} onChange={() => toggle(m.from)} />
                  <span className="flex-1">{m.label}</span><span className="text-[11px] text-slate-500">{count(m.from)}</span>
                </label>
              );
            })}
          </div>
        </div>
        {chosen.length > 1 && (
          <div className="inline-flex overflow-hidden rounded-lg text-xs font-semibold ring-1 ring-slate-300">
            <button className={cx('px-3 py-1.5', !oneSheet ? 'bg-brand-600 text-white' : 'bg-white text-slate-600')} onClick={() => setOneSheet(false)}>One sheet per month</button>
            <button className={cx('px-3 py-1.5', oneSheet ? 'bg-brand-600 text-white' : 'bg-white text-slate-600')} onClick={() => setOneSheet(true)}>All months in one sheet</button>
          </div>
        )}
        <p className="rounded-lg bg-slate-50 p-2 text-slate-600"><FileSpreadsheet className="mr-1 inline h-4 w-4 text-emerald-700" />{chosen.length} month(s), {total} row(s): Full / Half / OT with ₹, Pagar, Upad, Payable, kharchi amounts, OT hours and dt1…dt31 — <b className="text-emerald-700">P</b> full day, <b className="text-amber-600">P/2</b> or hours for a short day, <b className="text-red-600">A</b> absent. Each month has its total line{oneSheet && chosen.length > 1 ? ', and a grand total at the end' : ''}.</p>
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
