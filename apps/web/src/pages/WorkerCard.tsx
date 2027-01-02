import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Download, IndianRupee, MessageCircle, Phone, Send, Wallet } from 'lucide-react';
import { dateRange, fmtDate, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useAuth } from '@/lib/store';
import { drawSlip, guMonth } from '@/lib/slip';
import { useSiteId, usePerm } from '@/lib/hooks';
import { n2 } from '@/lib/payout';
import { chip, tone } from '@/lib/tones';
import { Field, Loading, Modal, Spinner, cx } from '@/components/ui';
import type { Row } from './Depart';

type Pay = { id: string; pay_date: string; period_from: string | null; period_to: string | null; mode: string; reference: string | null; note: string | null; amount: number; total: number; people: number; by_name: string | null };
type DayLine = { date: string; wd: number; inT: string | null; outT: string | null; noOut: boolean; hours: number; ot: number; kind: Kind; notes: string[] };
type Kind = 'full' | 'short' | 'noout' | 'miss' | 'absent' | 'set' | 'future';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (d: string | null) => (d ? `${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '—');
const MODES: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank', cheque: 'Cheque' };
const MODE_TONE: Record<string, string> = { cash: 'bg-emerald-50 text-emerald-800', upi: 'bg-violet-50 text-violet-800', bank: 'bg-sky-50 text-sky-800', cheque: 'bg-slate-100 text-slate-700' };
const KIND: Record<Kind, { label: string; row: string; badge: string }> = {
  full: { label: 'Full day', row: '', badge: 'bg-emerald-100 text-emerald-800' },
  short: { label: 'Short', row: '', badge: 'bg-amber-100 text-amber-900' },
  noout: { label: 'OUT missing', row: 'bg-amber-50/60', badge: 'bg-amber-200 text-amber-900' },
  miss: { label: 'Miss punch', row: 'bg-amber-50/60', badge: 'bg-orange-100 text-orange-800' },
  set: { label: 'Set by hand', row: '', badge: 'bg-brand-100 text-brand-800' },
  absent: { label: 'Absent', row: 'bg-red-50/40', badge: 'bg-red-100 text-red-700' },
  future: { label: '', row: 'opacity-40', badge: '' },
};

/**
 * Depart worker card (click a name in Depart pay / Depart register): every month earned / paid / remaining,
 * each payment with its date, and the month's attendance day by day (IN, OUT, hours, OT, status).
 */
export function WorkerCard({ worker, onClose, onPay }: { worker: Row; onClose: () => void; onPay?: (w: Row) => void }) {
  const siteId = useSiteId();
  const [tab, setTab] = useState<'pay' | 'att'>('pay');
  // All months (up to 12 back) of this worker's agency, so the history is complete whatever month the page shows.
  const q = useQuery({ queryKey: ['depart', '', siteId, worker.agency_id], queryFn: () => api.get<{ day_hours: number; months: { from: string; to: string; label: string }[]; rows: Row[] }>(`/api/depart${qs({ month: '', site_id: siteId, agency_id: worker.agency_id })}`) });
  const pays = useQuery({ queryKey: ['payments', 'worker', worker.id], queryFn: () => api.get<Pay[]>(`/api/depart/worker/${worker.id}/payments`) });
  const w = q.data?.rows.find((r) => r.id === worker.id) ?? worker;
  const dh = q.data?.day_hours ?? 10;
  const months = [...w.months].sort((a, b) => b.from.localeCompare(a.from));
  const [mFrom, setMFrom] = useState<string | null>(null);
  const cur = months.find((m) => m.from === mFrom) ?? months[0];
  const today = todayIST();
  const totalPaid = (pays.data ?? []).reduce((s, p) => s + p.amount, 0);

  const build = (m: typeof cur | undefined): DayLine[] => (m ? buildDays(w, m, dh, today) : []);
  const days: DayLine[] = useMemo(() => build(cur), [cur?.from, w, dh, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const mayWa = usePerm()('depart.whatsapp');
  const [slip, setSlip] = useState(false);
  const count = (k: Kind) => days.filter((d) => d.kind === k).length;
  const extra = days.reduce((s, d) => s + (w.attx ? 0 : Math.max(0, d.hours - dh)), 0);

  return (
    <Modal open onClose={onClose} size="full" title={
      <span className="flex flex-wrap items-center gap-2">
        {w.device_pin && <span className="rounded bg-white px-2 py-0.5 text-sm font-bold text-brand-800">{w.device_pin}</span>}
        <span>{w.name}</span>
        <span className="text-sm font-normal text-slate-400">{w.code}</span>
        <span className={cx(chip, tone(w.agency_name))}>{w.agency_name}</span>
        <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800">₹{w.rate}/{w.basis === 'hour' ? 'hr' : 'day'}</span>
        {w.mobile && <a href={`tel:${w.mobile}`} className="inline-flex items-center gap-1 text-sm font-normal text-white/90 hover:text-white"><Phone className="h-3.5 w-3.5" />{w.mobile}</a>}
      </span>
    } footer={<>
      <span className="mr-auto self-center text-xs text-slate-500">History of the last 12 months</span>
      <button className="btn-secondary" onClick={onClose}>Close</button>
      {mayWa && <button className="btn-secondary !border-emerald-300 !text-emerald-800" onClick={() => setSlip(true)} disabled={!months.length}><MessageCircle className="h-4 w-4" /> WhatsApp slip</button>}
      {onPay && w.balance > 0 && <button className="btn-primary" onClick={() => onPay(w)}><IndianRupee className="h-4 w-4" /> Pay {money(w.balance)}</button>}
    </>}>
      {q.isLoading ? <Loading /> : <div className="space-y-2.5 text-[13px]">
        {/* Money at a glance */}
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-7">
          <Kpi label="Earned" value={money(w.earned)} tone="border-slate-300 bg-white text-slate-900" />
          <Kpi label="Paid" value={money(w.paid)} tone="border-emerald-200 bg-emerald-50 text-emerald-800" />
          <Kpi label="Remaining" value={money(w.balance)} tone={w.balance > 0 ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'} big />
          <Kpi label="Present days" value={String(w.present)} tone="border-slate-200 bg-white text-slate-800" />
          <Kpi label={`Pay days (÷${dh}h)`} value={n2(w.days)} tone="border-brand-200 bg-brand-50 text-brand-800" />
          <Kpi label="Hours" value={n2(w.hours)} tone="border-slate-200 bg-white text-slate-800" />
          <Kpi label={w.ruled ? 'OT hours' : 'Extra hours (over day)'} value={n2(w.ruled ? w.ot : (Object.values(w.att) as number[]).reduce((s, h) => s + Math.max(0, h - dh), 0))} tone="border-violet-200 bg-violet-50 text-violet-800" />
        </div>

        <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-[13px] font-semibold">
          <button className={cx('inline-flex items-center gap-1.5 rounded-md px-3 py-1', tab === 'pay' ? 'bg-white text-brand-700 shadow' : 'text-slate-600')} onClick={() => setTab('pay')}><Wallet className="h-4 w-4" /> Payment history</button>
          <button className={cx('inline-flex items-center gap-1.5 rounded-md px-3 py-1', tab === 'att' ? 'bg-white text-brand-700 shadow' : 'text-slate-600')} onClick={() => setTab('att')}><CalendarDays className="h-4 w-4" /> Attendance</button>
        </div>

        {tab === 'pay' ? (
          <div className="grid gap-3 xl:grid-cols-2">
            {/* Month-wise */}
            <section className="overflow-hidden rounded-lg border border-line">
              <div className="border-b border-line bg-slate-50 px-3 py-1 text-[13px] font-semibold text-slate-800">Month-wise</div>
              <table className="w-full text-[13px] tabular-nums">
                <thead className="bg-brand-700 text-xs text-white"><tr>
                  <th className="px-2.5 py-1 text-left font-semibold">Month</th><th className="px-2.5 py-1 text-right font-semibold">Days</th><th className="px-2.5 py-1 text-right font-semibold">Earned</th>
                  <th className="px-2.5 py-1 text-right font-semibold">Paid</th><th className="px-2.5 py-1 text-right font-semibold">Remaining</th><th className="px-2.5 py-1 text-left font-semibold">Status</th>
                </tr></thead>
                <tbody>{months.map((m, i) => (
                  <tr key={m.from} className={cx('cursor-pointer border-t border-slate-100 hover:bg-amber-50', i % 2 && 'bg-slate-50/60')} onClick={() => { setMFrom(m.from); setTab('att'); }} title="See this month's attendance">
                    <td className="px-2.5 py-1 font-semibold text-slate-900">{m.label}</td>
                    <td className="px-2.5 py-1 text-right">{m.present} <span className="text-xs text-slate-400">({n2(m.days)})</span></td>
                    <td className="px-2.5 py-1 text-right">{money(m.earned)}</td>
                    <td className="px-2.5 py-1 text-right text-emerald-800">{m.paid ? money(m.paid) : '—'}</td>
                    <td className={cx('px-2.5 py-1 text-right font-bold', m.balance > 0 ? 'text-red-700' : 'text-emerald-700')}>{money(m.balance)}</td>
                    <td className="px-2.5 py-1"><span className={cx(chip, m.balance <= 0 ? 'bg-emerald-100 text-emerald-800' : m.paid > 0 ? 'bg-amber-100 text-amber-900' : 'bg-red-100 text-red-700')}>{m.balance <= 0 ? 'Paid' : m.paid > 0 ? 'Part paid' : 'Unpaid'}</span></td>
                  </tr>
                ))}</tbody>
                <tfoot><tr className="border-t-2 border-brand-300 bg-brand-100 font-bold text-brand-900">
                  <td className="px-2.5 py-1">Total</td><td className="px-2.5 py-1 text-right">{w.present}</td><td className="px-2.5 py-1 text-right">{money(w.earned)}</td>
                  <td className="px-2.5 py-1 text-right">{money(w.paid)}</td><td className="px-2.5 py-1 text-right">{money(w.balance)}</td><td />
                </tr></tfoot>
              </table>
            </section>
            {/* Every payment */}
            <section className="overflow-hidden rounded-lg border border-line">
              <div className="flex items-center border-b border-line bg-slate-50 px-2.5 py-1 text-sm font-semibold text-slate-800">Payments given <span className="ml-auto text-xs font-normal text-slate-500">{pays.data?.length ?? 0} entries · {money(totalPaid)}</span></div>
              {pays.isLoading ? <Loading /> : !pays.data?.length ? <div className="p-6 text-center text-sm text-slate-500">No payment yet.</div> : (
                <div className="max-h-[62vh] overflow-auto">
                  <table className="w-full text-[13px] tabular-nums">
                    <thead className="sticky top-0 bg-brand-700 text-xs text-white"><tr>
                      <th className="px-2.5 py-1 text-left font-semibold">Date</th><th className="px-2.5 py-1 text-left font-semibold">For month</th><th className="px-2.5 py-1 text-left font-semibold">Mode</th>
                      <th className="px-2.5 py-1 text-left font-semibold">Ref / note</th><th className="px-2.5 py-1 text-right font-semibold">Amount</th>
                    </tr></thead>
                    <tbody>{pays.data.map((p, i) => (
                      <tr key={p.id} className={cx('border-t border-slate-100', i % 2 && 'bg-slate-50/60')}>
                        <td className="px-2.5 py-1 font-medium text-slate-900">{fmtDate(p.pay_date)}</td>
                        <td className="px-2.5 py-1"><span className="rounded bg-amber-50 px-1.5 text-xs font-semibold text-amber-900">{monthOf(p.period_from)}</span></td>
                        <td className="px-2.5 py-1"><span className={cx(chip, MODE_TONE[p.mode] ?? 'bg-slate-100 text-slate-700')}>{MODES[p.mode] ?? p.mode}</span></td>
                        <td className="px-2.5 py-1 text-xs text-slate-500">{[p.reference, p.note].filter(Boolean).join(' · ') || (p.people > 1 ? `with ${p.people - 1} others` : '—')}</td>
                        <td className="px-2.5 py-1 text-right font-bold text-emerald-800">{money(p.amount)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">{months.map((m) => (
              <button key={m.from} onClick={() => setMFrom(m.from)} className={cx('rounded-lg border px-2.5 py-[3px] text-left text-sm transition', cur?.from === m.from ? 'border-brand-600 bg-brand-600 text-white shadow' : 'border-slate-300 bg-white text-slate-700 hover:border-brand-400')}>
                <div className="font-semibold">{m.label}</div>
                <div className={cx('text-[11px]', cur?.from === m.from ? 'text-white/80' : 'text-slate-500')}>{m.present} days · {n2(m.hours)} h</div>
              </button>
            ))}</div>
            {cur && <>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 lg:grid-cols-9">
                <Kpi small label="Present" value={String(cur.present)} tone="border-emerald-200 bg-emerald-50 text-emerald-800" />
                <Kpi small label="Full days" value={String(count('full'))} tone="border-emerald-200 bg-white text-emerald-800" />
                <Kpi small label="Short days" value={String(count('short'))} tone="border-amber-200 bg-white text-amber-800" />
                <Kpi small label="OUT missing" value={String(count('noout') + count('miss'))} tone="border-amber-200 bg-amber-50 text-amber-900" />
                <Kpi small label="Absent" value={String(count('absent'))} tone="border-red-200 bg-red-50 text-red-700" />
                <Kpi small label="Hours" value={n2(cur.hours)} tone="border-slate-200 bg-white text-slate-800" />
                <Kpi small label={w.ruled ? 'OT hours' : 'Extra hours'} value={n2(w.ruled ? cur.ot : extra)} tone="border-violet-200 bg-violet-50 text-violet-800" />
                <Kpi small label={`Pay days ÷${dh}`} value={n2(cur.days)} tone="border-brand-200 bg-brand-50 text-brand-800" />
                <Kpi small label="Earned" value={money(cur.earned)} tone="border-slate-300 bg-white text-slate-900" />
              </div>
              <div className="max-h-[60vh] overflow-auto rounded-lg border border-line">
                <table className="w-full text-[13px] tabular-nums">
                  <thead className="sticky top-0 z-[1] bg-brand-700 text-xs text-white"><tr>
                    <th className="px-2.5 py-1 text-left font-semibold">Date</th><th className="px-2.5 py-1 text-left font-semibold">Day</th><th className="px-2.5 py-1 text-center font-semibold">IN</th>
                    <th className="px-2.5 py-1 text-center font-semibold">OUT</th><th className="px-2.5 py-1 text-right font-semibold">Hours</th><th className="px-2.5 py-1 text-right font-semibold">{w.ruled ? 'OT' : 'Extra'}</th>
                    <th className="px-2.5 py-1 text-left font-semibold">Status</th><th className="px-2.5 py-1 text-left font-semibold">Note</th>
                  </tr></thead>
                  <tbody>{days.map((d) => (
                    <tr key={d.date} className={cx('border-t border-slate-100', KIND[d.kind].row, d.wd === 0 && d.kind !== 'absent' && 'bg-amber-50/40')}>
                      <td className={cx('px-2.5 py-[3px] font-medium', d.date === today ? 'text-brand-700' : 'text-slate-900')}>{fmtDate(d.date)}</td>
                      <td className="px-2.5 py-[3px]"><span className={cx('rounded px-1.5 text-[11px] font-semibold', d.wd === 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')}>{WD[d.wd]}</span></td>
                      <td className="px-2.5 py-[3px] text-center">{d.inT ? <span className="rounded bg-emerald-50 px-1.5 font-semibold text-emerald-800">{d.inT}</span> : <span className="text-slate-300">—</span>}</td>
                      <td className="px-2.5 py-[3px] text-center">{d.outT ? <span className="rounded bg-sky-50 px-1.5 font-semibold text-sky-800">{d.outT}</span> : d.noOut ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">missing</span> : <span className="text-slate-300">—</span>}</td>
                      <td className="px-2.5 py-[3px] text-right font-bold">{d.hours ? n2(d.hours) : <span className="font-normal text-slate-300">—</span>}</td>
                      <td className="px-2.5 py-[3px] text-right">{(w.ruled ? d.ot : Math.max(0, d.hours - dh)) > 0 ? <span className="rounded bg-violet-100 px-1.5 font-semibold text-violet-800">+{n2(w.ruled ? d.ot : d.hours - dh)}</span> : <span className="text-slate-300">—</span>}</td>
                      <td className="px-2.5 py-[3px]">{KIND[d.kind].label && <span className={cx(chip, KIND[d.kind].badge)}>{KIND[d.kind].label}</span>}</td>
                      <td className="px-2.5 py-[3px] text-xs text-slate-500">{d.notes.filter((n) => n !== 'set by hand').join(' · ')}</td>
                    </tr>
                  ))}</tbody>
                  <tfoot className="sticky bottom-0"><tr className="border-t-2 border-brand-300 bg-brand-100 font-bold text-brand-900">
                    <td className="px-2.5 py-1" colSpan={4}>{cur.label} · {cur.present} days present</td>
                    <td className="px-2.5 py-1 text-right">{n2(cur.hours)}</td>
                    <td className="px-2.5 py-1 text-right">{n2(w.ruled ? cur.ot : extra)}</td>
                    <td className="px-2.5 py-1" colSpan={2}>Pay days {n2(cur.days)} · {money(cur.earned)}</td>
                  </tr></tfoot>
                </table>
              </div>
              {!w.ruled && <p className="text-xs text-slate-500">Extra = hours over {dh} h in a day. It is shown for information; set OT in Depart pay → ⚙️ Rules to pay it.</p>}
            </>}
          </div>
        )}
      </div>}
      {slip && <SlipDialog w={w} months={months} build={build} pays={pays.data ?? []} dh={dh} start={cur?.from} onClose={() => setSlip(false)} />}
    </Modal>
  );
}

/** Picture slip of one month for the worker, sent on WhatsApp (a number can be typed and saved). */
function SlipDialog({ w, months, build, pays, dh, start, onClose }: { w: Row; months: Row['months']; build: (m: Row['months'][number]) => DayLine[]; pays: Pay[]; dh: number; start?: string; onClose: () => void }) {
  const site = useAuth((s) => s.session?.main_site?.name) ?? '';
  const [mFrom, setMFrom] = useState(start ?? months[0]?.from);
  const m = months.find((x) => x.from === mFrom) ?? months[0];
  const [mobile, setMobile] = useState(w.mobile ?? '');
  const [save, setSave] = useState(!w.mobile);
  const url = useMemo(() => (m ? drawSlip({
    site, name: w.name, pin: w.device_pin, agency: w.agency_name, rate: `₹${w.rate}/${w.basis === 'hour' ? 'કલાક' : 'દિવસ'}`,
    monthLabel: guMonth(m.from), present: m.present, payDays: m.days, hours: m.hours, earned: m.earned, paid: m.paid, balance: m.balance, totalBalance: w.balance,
    days: build(m).map((d) => ({ date: d.date, hours: d.hours, kind: d.kind })),
    pays: pays.map((p) => ({ date: p.pay_date, amount: p.amount, forMonth: monthOf(p.period_from) })), dayHours: dh,
  }) : ''), [m?.from, w, pays.length, dh, site]); // eslint-disable-line react-hooks/exhaustive-deps
  const digits = mobile.replace(/[^0-9]/g, '');
  const okNo = digits.length === 10 || (digits.length >= 12 && digits.length <= 13);
  const send = useSave({ invalidate: ['depart', 'workers'], onSuccess: (r: any) => { alert(r.message); onClose(); } });
  return (
    <Modal open onClose={onClose} size="lg" title={<span>WhatsApp slip <span className="text-sm font-normal text-slate-500">· {w.name}</span></span>} footer={<>
      <a className="btn-secondary mr-auto" href={url} download={`hisab-${w.name}-${m?.from.slice(0, 7)}.jpg`}><Download className="h-4 w-4" /> Download</a>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" disabled={!okNo || send.isPending} onClick={() => send.mutate({ method: 'post', url: `/api/depart/worker/${w.id}/whatsapp-slip`, body: { image: url, mobile: digits, save_mobile: save, month: m?.label, message: `${w.name} - ${m?.label} hisab. Baki: Rs ${Math.round(w.balance)}` } })}>{send.isPending ? <Spinner /> : <Send className="h-4 w-4" />} Send on WhatsApp</button>
    </>}>
      <div className="grid gap-4 md:grid-cols-[1fr_240px]">
        <div className="max-h-[70vh] overflow-auto rounded-lg border border-line bg-slate-100 p-2">{url && <img src={url} alt="slip" className="mx-auto w-full max-w-[420px] rounded shadow" />}</div>
        <div className="space-y-3 text-sm">
          <Field label="Month"><select className="input" value={mFrom} onChange={(e) => setMFrom(e.target.value)}>{months.map((x) => <option key={x.from} value={x.from}>{x.label}</option>)}</select></Field>
          <Field label="Mobile (WhatsApp)"><input className="input text-lg tabular-nums" inputMode="tel" placeholder="10 digit number" value={mobile} onChange={(e) => setMobile(e.target.value)} /></Field>
          {!okNo && mobile && <p className="text-xs text-red-600">Type a 10 digit mobile number.</p>}
          {digits !== (w.mobile ?? '').replace(/[^0-9]/g, '') && <label className="flex items-start gap-2 text-xs text-slate-700"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /> Save this number to the worker</label>}
          <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-500">The picture is in Gujarati with big numbers: days present, money earned, given and still to come, and the month calendar (✓ / ✗).</p>
        </div>
      </div>
    </Modal>
  );
}

/** Day lines of one month for a worker (IN, OUT, hours, OT, kind) — used by the card and by printed slips. */
export function buildDays(w: Row, m: { from: string; to: string }, dh: number, today: string): DayLine[] {
  const end = m.from.slice(0, 7) === today.slice(0, 7) ? m.to : new Date(Date.UTC(Number(m.from.slice(0, 4)), Number(m.from.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return dateRange(m.from, end).map((date) => {
    const raw = w.raw[date] ?? '';
    const [inT, outT] = raw ? raw.replace(' (no OUT)', '').split('–') : [null, null];
    const noOut = raw.includes('no OUT');
    const x = w.attx?.[date];
    const hours = x ? x.h : w.att[date] ?? 0;
    const ot = x ? x.ot : Math.max(0, (w.att[date] ?? 0) - dh);
    let kind: Kind;
    if (date > today) kind = 'future';
    else if (x?.st === 'set') kind = 'set';
    else if (x?.st === 'miss_ok' || x?.st === 'miss_absent') kind = 'miss';
    else if (!raw && !hours) kind = 'absent';
    else if (noOut) kind = 'noout';
    else kind = hours >= dh - 0.01 ? 'full' : 'short';
    return { date, wd: new Date(`${date}T00:00:00`).getDay(), inT: inT || null, outT: outT || null, noOut, hours, ot: x ? ot : 0, kind, notes: x?.n ?? [] };
  });
}

function Kpi({ label, value, tone, big, small }: { label: string; value: string; tone: string; big?: boolean; small?: boolean }) {
  return (
    <div className={cx('rounded-lg border px-2.5', small ? 'py-1' : 'py-1.5', tone)}>
      <div className={cx('font-medium leading-tight opacity-80', small ? 'text-[10px]' : 'text-[11px]')}>{label}</div>
      <div className={cx('font-bold leading-tight tabular-nums', big ? 'text-xl' : small ? 'text-sm' : 'text-lg')}>{value}</div>
    </div>
  );
}
