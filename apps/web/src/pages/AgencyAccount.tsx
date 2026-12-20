import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText, History, Image as ImageIcon, IndianRupee, MessageCircle, Send } from 'lucide-react';
import { fmtDate, money, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useAuth } from '@/lib/store';
import { n2 } from '@/lib/payout';
import { chip, tone } from '@/lib/tones';
import { drawSummaryPage, drawWorkerPages, makePdf, monthName, type Lang, type RData } from '@/lib/agencyReport';
import { DateInput } from '@/components/DateInput';
import { Field, Loading, Modal, Spinner, cx } from '@/components/ui';
import type { Row } from './Depart';

type APay = { id: string; pay_date: string; period_from: string | null; period_to: string | null; mode: string; reference: string | null; note: string | null; amount: number; people: number; by_name: string | null };
type AMonth = { from: string; to: string; label: string; workers: number; present: number; days: number; hours: number; earned: number; paid: number; balance: number };
type DepartData = { day_hours: number; months: { from: string; to: string; label: string }[]; rows: Row[] };
const MODES: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank', cheque: 'Cheque' };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Month-by-month account of an agency that is paid as a whole: earned (workers' rate × attendance), paid to the agency, remaining. */
export function useAgencyAccount(agencyId: string, siteId: string | null) {
  const q = useQuery({ queryKey: ['depart', '', siteId, agencyId], queryFn: () => api.get<DepartData>(`/api/depart${qs({ month: '', site_id: siteId, agency_id: agencyId })}`) });
  const pays = useQuery({ queryKey: ['payments', 'agency', agencyId], queryFn: () => api.get<APay[]>(`/api/depart/agency/${agencyId}/payments`) });
  const months: AMonth[] = useMemo(() => {
    const rows = q.data?.rows ?? [];
    return (q.data?.months ?? []).map((m) => {
      const ms = rows.map((w) => w.months.find((x) => x.from === m.from)).filter((x): x is NonNullable<typeof x> => !!x && x.earned > 0);
      const paid = (pays.data ?? []).filter((p) => p.period_from?.slice(0, 7) === m.from.slice(0, 7)).reduce((s, p) => s + p.amount, 0);
      const earned = r2(ms.reduce((s, x) => s + x.earned, 0));
      return { ...m, workers: ms.length, present: ms.reduce((s, x) => s + x.present, 0), days: r2(ms.reduce((s, x) => s + x.days, 0)), hours: r2(ms.reduce((s, x) => s + x.hours, 0)), earned, paid: r2(paid), balance: r2(earned - paid) };
    }).filter((m) => m.earned > 0 || m.paid > 0);
  }, [q.data, pays.data]);
  const tot = months.reduce((t, m) => ({ earned: t.earned + m.earned, paid: t.paid + m.paid, balance: t.balance + m.balance, days: t.days + m.days }), { earned: 0, paid: 0, balance: 0, days: 0 });
  return { q, pays, months, tot, dh: q.data?.day_hours ?? 10 };
}

/** Panel on Depart pay for an agency paid as a whole. */
export function AgencyPanel({ agency, siteId }: { agency: any; siteId: string | null }) {
  const { q, pays, months, tot, dh } = useAgencyAccount(agency.id, siteId);
  const [pay, setPay] = useState(false);
  const [report, setReport] = useState(false);
  const [hist, setHist] = useState(false);
  if (q.isLoading) return <Loading />;
  const last = [...months].sort((a, b) => b.from.localeCompare(a.from));
  return (
    <div className="rounded-xl border border-violet-200 bg-white shadow-fluent">
      <div className="flex flex-wrap items-center gap-2 rounded-t-xl bg-violet-50 px-3 py-2">
        <span className={cx(chip, tone(agency.name), 'text-sm')}>{agency.name}</span>
        <span className="rounded bg-violet-600 px-2 py-0.5 text-[11px] font-semibold text-white">Paid to agency</span>
        {agency.contact_person && <span className="text-xs text-slate-600">{agency.contact_person}</span>}
        {agency.mobile && <span className="text-xs tabular-nums text-slate-600">{agency.mobile}</span>}
        <span className="ml-auto flex flex-wrap gap-1.5">
          <button className="btn-secondary btn-sm" onClick={() => setHist(!hist)}><History className="h-4 w-4" /> Payments {pays.data?.length ? `(${pays.data.length})` : ''}</button>
          <button className="btn-secondary btn-sm !border-emerald-300 !text-emerald-800" disabled={!months.length} onClick={() => setReport(true)}><MessageCircle className="h-4 w-4" /> WhatsApp / PDF</button>
          <button className="btn-primary btn-sm" disabled={!(tot.balance > 0)} onClick={() => setPay(true)}><IndianRupee className="h-4 w-4" /> Pay to agency</button>
        </span>
      </div>
      <div className="grid gap-3 p-3 lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
          <Kpi label="Earned (rate × attendance)" value={money(tot.earned)} tone="border-slate-200 bg-white text-slate-900" />
          <Kpi label="Paid to agency" value={money(tot.paid)} tone="border-emerald-200 bg-emerald-50 text-emerald-800" />
          <Kpi label="Remaining" value={money(tot.balance)} tone={tot.balance > 0 ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'} big />
        </div>
        <div className="overflow-auto rounded-lg border border-line">
          <table className="w-full text-[13px] tabular-nums">
            <thead className="bg-brand-700 text-xs text-white"><tr>
              <th className="px-2.5 py-1 text-left font-semibold">Month</th><th className="px-2.5 py-1 text-right font-semibold">Workers</th><th className="px-2.5 py-1 text-right font-semibold">Pay days (÷{dh}h)</th>
              <th className="px-2.5 py-1 text-right font-semibold">Earned</th><th className="px-2.5 py-1 text-right font-semibold">Paid</th><th className="px-2.5 py-1 text-right font-semibold">Remaining</th><th className="px-2.5 py-1 text-left font-semibold">Status</th>
            </tr></thead>
            <tbody>{last.map((m, i) => (
              <tr key={m.from} className={cx('border-t border-slate-100', i % 2 && 'bg-slate-50/60')}>
                <td className="px-2.5 py-1 font-semibold text-slate-900">{m.label}</td>
                <td className="px-2.5 py-1 text-right">{m.workers}</td>
                <td className="px-2.5 py-1 text-right font-semibold text-brand-800">{n2(m.days)}</td>
                <td className="px-2.5 py-1 text-right">{money(m.earned)}</td>
                <td className="px-2.5 py-1 text-right text-emerald-800">{m.paid ? money(m.paid) : '—'}</td>
                <td className={cx('px-2.5 py-1 text-right font-bold', m.balance > 0 ? 'text-red-700' : 'text-emerald-700')}>{money(m.balance)}</td>
                <td className="px-2.5 py-1"><span className={cx(chip, m.balance <= 0 ? 'bg-emerald-100 text-emerald-800' : m.paid > 0 ? 'bg-amber-100 text-amber-900' : 'bg-red-100 text-red-700')}>{m.balance <= 0 ? 'Paid' : m.paid > 0 ? 'Part paid' : 'Unpaid'}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
      {hist && (
        <div className="border-t border-line p-3">
          {!pays.data?.length ? <p className="text-sm text-slate-500">No payment to this agency yet.</p> : (
            <div className="max-h-72 overflow-auto rounded-lg border border-line">
              <table className="w-full text-[13px] tabular-nums">
                <thead className="sticky top-0 bg-brand-700 text-xs text-white"><tr>
                  <th className="px-2.5 py-1 text-left font-semibold">Date</th><th className="px-2.5 py-1 text-left font-semibold">For month</th><th className="px-2.5 py-1 text-left font-semibold">Mode</th>
                  <th className="px-2.5 py-1 text-left font-semibold">Ref / note</th><th className="px-2.5 py-1 text-left font-semibold">By</th><th className="px-2.5 py-1 text-right font-semibold">Amount</th>
                </tr></thead>
                <tbody>{pays.data.map((p, i) => (
                  <tr key={p.id} className={cx('border-t border-slate-100', i % 2 && 'bg-slate-50/60')}>
                    <td className="px-2.5 py-1 font-medium">{fmtDate(p.pay_date)}</td>
                    <td className="px-2.5 py-1"><span className="rounded bg-amber-50 px-1.5 text-xs font-semibold text-amber-900">{p.period_from ? monthName(p.period_from, 'en') : '—'}</span></td>
                    <td className="px-2.5 py-1">{MODES[p.mode] ?? p.mode}</td>
                    <td className="px-2.5 py-1 text-xs text-slate-500">{[p.reference, p.note].filter(Boolean).join(' · ') || (p.people ? `${p.people} workers (old, worker-wise)` : '—')}</td>
                    <td className="px-2.5 py-1 text-xs text-slate-500">{p.by_name ?? ''}</td>
                    <td className="px-2.5 py-1 text-right font-bold text-emerald-800">{money(p.amount)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <p className="mt-1 text-[11px] text-slate-500">To change or delete a payment: Money → Payment history.</p>
        </div>
      )}
      {pay && <AgencyPayDialog agency={agency} months={months} siteId={siteId} onClose={() => setPay(false)} />}
      {report && q.data && <AgencyReportDialog agency={agency} months={months} data={q.data} pays={pays.data ?? []} totalBalance={tot.balance} onClose={() => setReport(false)} />}
    </div>
  );
}

/** One amount to the agency; it goes to the oldest month first, every month's share can be changed. */
function AgencyPayDialog({ agency, months, siteId, onClose }: { agency: any; months: AMonth[]; siteId: string | null; onClose: () => void }) {
  const due = [...months].filter((m) => m.balance > 0).sort((a, b) => a.from.localeCompare(b.from));
  const [total, setTotal] = useState('');
  const [amt, setAmt] = useState<Record<string, string>>({});
  const [f, setF] = useState({ pay_date: todayIST(), mode: 'cash', reference: '', note: '' });
  const spread = (t: number) => { let left = t; const o: Record<string, string> = {}; for (const m of due) { const x = r2(Math.min(left, m.balance)); o[m.from] = x > 0 ? String(x) : ''; left = r2(left - x); } if (left > 0 && due.length) o[due[due.length - 1].from] = String(r2(Number(o[due[due.length - 1].from] || 0) + left)); setAmt(o); };
  const v = (m: AMonth) => Number(amt[m.from]) || 0;
  const sum = r2(due.reduce((s, m) => s + v(m), 0));
  const save = useSave({ invalidate: ['payments', 'depart', 'khata', 'khata-summary', 'hisab'], onSuccess: (r: any) => { alert(r.message); onClose(); } });
  return (
    <Modal open onClose={onClose} size="lg" title={<span>Pay to agency <span className="text-sm font-normal text-slate-500">· {agency.name}</span></span>} footer={<>
      <span className="mr-auto self-center text-sm">Paying <b>{money(sum)}</b></span>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!(sum > 0) || save.isPending} onClick={() => save.mutate({ method: 'post', url: `/api/depart/agency/${agency.id}/pay`, body: { ...f, site_id: siteId, months: due.filter((m) => v(m) > 0).map((m) => ({ from: m.from, to: m.to, amount: v(m) })) } })}>{save.isPending && <Spinner />} Save payment {money(sum)}</button>
    </>}>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
        <div className="space-y-2">
          <Field label="Amount given to the agency ₹"><input className="input text-lg font-bold tabular-nums" inputMode="decimal" autoFocus placeholder="0" value={total} onChange={(e) => { const t = e.target.value.replace(/[^0-9.]/g, ''); setTotal(t); spread(Number(t) || 0); }} /></Field>
          <div className="overflow-hidden rounded-lg border border-line">
            <table className="w-full text-[13px] tabular-nums">
              <thead className="bg-brand-700 text-xs text-white"><tr><th className="px-2.5 py-1 text-left font-semibold">Month</th><th className="px-2.5 py-1 text-right font-semibold">Remaining</th><th className="px-2.5 py-1 text-right font-semibold">Pay ₹</th><th className="px-2.5 py-1 text-right font-semibold">Left</th></tr></thead>
              <tbody>{due.map((m) => (
                <tr key={m.from} className="border-t border-slate-100">
                  <td className="px-2.5 py-1 font-semibold">{m.label}</td>
                  <td className="px-2.5 py-1 text-right text-red-700">{money(m.balance)}</td>
                  <td className="px-2 py-0.5 text-right"><input className="input !h-8 !w-28 !py-0 text-right tabular-nums" inputMode="decimal" placeholder="0" value={amt[m.from] ?? ''} onChange={(e) => setAmt((p) => ({ ...p, [m.from]: e.target.value.replace(/[^0-9.]/g, '') }))} /></td>
                  <td className={cx('px-2.5 py-1 text-right', m.balance - v(m) < 0 ? 'text-red-600' : 'text-slate-700')}>{money(m.balance - v(m))}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">The amount goes to the oldest month first; change any month if needed. Workers are not paid one by one — the account stays with the agency.</p>
        </div>
        <div className="space-y-3">
          <Field label="Date"><DateInput value={f.pay_date} onChange={(x) => setF({ ...f, pay_date: x })} /></Field>
          <Field label="Mode"><select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>{Object.entries(MODES).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select></Field>
          <Field label="Reference / UTR"><input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="Note"><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

/** Report to the agency's person on WhatsApp: summary picture and / or PDF (total per worker, or day by day). */
function AgencyReportDialog({ agency, months, data, pays, totalBalance, onClose }: { agency: any; months: AMonth[]; data: DepartData; pays: APay[]; totalBalance: number; onClose: () => void }) {
  const site = useAuth((s) => s.session?.main_site?.name) ?? '';
  const sorted = [...months].sort((a, b) => b.from.localeCompare(a.from));
  const [mFrom, setMFrom] = useState(sorted[0]?.from ?? '');
  const [lang, setLang] = useState<Lang>('en');
  const [mode, setMode] = useState<'total' | 'days'>('total');
  const [mobile, setMobile] = useState(agency.mobile ?? '');
  const [saveNo, setSaveNo] = useState(!agency.mobile);
  const m = months.find((x) => x.from === mFrom) ?? sorted[0];
  const today = todayIST();
  const rd: RData | null = useMemo(() => {
    if (!m) return null;
    const end = m.to;
    const dates: string[] = [];
    for (let d = m.from; d <= end; d = new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) dates.push(d);
    const workers = data.rows.map((w) => ({ w, x: w.months.find((y) => y.from === m.from) })).filter((o) => o.x && o.x.earned > 0)
      .sort((a, b) => (Number(a.w.device_pin) || 1e9) - (Number(b.w.device_pin) || 1e9))
      .map(({ w, x }) => ({ pin: w.device_pin, name: w.name, present: x!.present, days: x!.days, hours: x!.hours, rate: `₹${w.rate}/${w.basis === 'hour' ? 'hr' : 'day'}`, earned: x!.earned, att: w.att, raw: w.raw }));
    const asMonth = (y: AMonth) => ({ from: y.from, label: y.label, workers: y.workers, days: y.days, earned: y.earned, paid: y.paid, balance: y.balance });
    return {
      site, agency: agency.name, monthFrom: m.from, monthLabel: m.label, dayHours: data.day_hours, today,
      month: asMonth(m), months: sorted.map(asMonth),
      pays: pays.map((p) => ({ date: p.pay_date, amount: p.amount, forMonth: p.period_from ? monthName(p.period_from, lang) : '', mode: MODES[p.mode] ?? p.mode })),
      totalBalance, workers, dates,
    };
  }, [m?.from, lang, data, pays.length, totalBalance, site]); // eslint-disable-line react-hooks/exhaustive-deps
  const page1 = useMemo(() => (rd ? drawSummaryPage(rd, lang) : null), [rd, lang]);
  const img = page1?.url ?? '';
  const digits = mobile.replace(/[^0-9]/g, '');
  const okNo = digits.length === 10 || (digits.length >= 12 && digits.length <= 13);
  const [busy, setBusy] = useState('');
  const pdf = () => (rd && page1 ? makePdf([page1, ...drawWorkerPages(rd, lang, mode)]) : '');
  const msg = () => {
    if (!m) return agency.name;
    return lang === 'gu'
      ? `${agency.name} – ${monthName(m.from, 'gu')}\nકારીગર ${m.workers}, પગાર દિવસ ${n2(m.days)}\nકમાણી ₹${Math.round(m.earned)} | ચૂકવેલ ₹${Math.round(m.paid)} | બાકી ₹${Math.round(m.balance)}\nકુલ બાકી (બધા મહિના): ₹${Math.round(totalBalance)}`
      : `${agency.name} – ${monthName(m.from, 'en')}\nWorkers ${m.workers}, Pay days ${n2(m.days)}\nEarned Rs ${Math.round(m.earned)} | Paid Rs ${Math.round(m.paid)} | Remaining Rs ${Math.round(m.balance)}\nTotal remaining (all months): Rs ${Math.round(totalBalance)}`;
  };
  const send = useSave({ invalidate: ['depart-agencies'], onSuccess: (r: any) => alert(r.message) });
  const go = async (kind: 'image' | 'pdf') => {
    setBusy(kind);
    try {
      await new Promise((r) => setTimeout(r, 30));
      const file = kind === 'image' ? img : pdf();
      await send.mutateAsync({ method: 'post', url: `/api/depart/agency/${agency.id}/whatsapp`, body: { file, kind, mobile: digits, save_mobile: saveNo, message: msg(), name: `${agency.name}-${m?.from.slice(0, 7)}` } });
    } catch { /* shown by the toast */ } finally { setBusy(''); }
  };
  const download = (url: string, name: string) => { const a = document.createElement('a'); a.href = url; a.download = name; a.click(); };
  return (
    <Modal open onClose={onClose} size="xl" title={<span>Send to agency <span className="text-sm font-normal text-slate-500">· {agency.name}</span></span>} footer={<>
      <button className="btn-secondary mr-auto" onClick={() => download(img, `${agency.name}-${m?.from.slice(0, 7)}.jpg`)}><Download className="h-4 w-4" /> Photo</button>
      <button className="btn-secondary" onClick={() => download(pdf(), `${agency.name}-${m?.from.slice(0, 7)}.pdf`)}><Download className="h-4 w-4" /> PDF</button>
      <button className="btn-primary !bg-emerald-600 hover:!bg-emerald-700" disabled={!okNo || !!busy} onClick={() => go('image')}>{busy === 'image' ? <Spinner /> : <ImageIcon className="h-4 w-4" />} Send photo</button>
      <button className="btn-primary !bg-emerald-700 hover:!bg-emerald-800" disabled={!okNo || !!busy} onClick={() => go('pdf')}>{busy === 'pdf' ? <Spinner /> : <FileText className="h-4 w-4" />} Send PDF</button>
    </>}>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
        <div className="max-h-[72vh] overflow-auto rounded-lg border border-line bg-slate-100 p-2">{img && <img src={img} alt="" className="mx-auto w-full max-w-[440px] rounded shadow" />}</div>
        <div className="space-y-3 text-sm">
          <Field label="Month"><select className="input" value={mFrom} onChange={(e) => setMFrom(e.target.value)}>{sorted.map((x) => <option key={x.from} value={x.from}>{x.label}</option>)}</select></Field>
          <div>
            <div className="mb-1 text-xs font-medium text-slate-600">Language</div>
            <div className="inline-flex overflow-hidden rounded-md border border-slate-300 text-sm font-semibold">
              {(['en', 'gu'] as const).map((k) => <button key={k} className={cx('px-3 py-1.5', lang === k ? 'bg-brand-600 text-white' : 'bg-white text-slate-700')} onClick={() => setLang(k)}>{k === 'en' ? 'English' : 'ગુજરાતી'}</button>)}
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-slate-600">In the PDF, for each worker</div>
            {([['total', 'Total only (days, hours, amount)'], ['days', 'Day by day (1–31 ✓ / ✗)']] as const).map(([k, t]) => (
              <label key={k} className={cx('mb-1 flex cursor-pointer items-center gap-2 rounded-lg border p-2', mode === k ? 'border-brand-500 bg-brand-50' : 'border-line')}><input type="radio" checked={mode === k} onChange={() => setMode(k)} /> {t}</label>
            ))}
          </div>
          <Field label="Agency person's mobile (WhatsApp)"><input className="input text-lg tabular-nums" inputMode="tel" placeholder="10 digit number" value={mobile} onChange={(e) => setMobile(e.target.value)} /></Field>
          {digits !== String(agency.mobile ?? '').replace(/[^0-9]/g, '') && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={saveNo} onChange={(e) => setSaveNo(e.target.checked)} /> Save this number to the agency</label>}
          <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-500"><Send className="mr-1 inline h-3 w-3" />The photo is the summary. The PDF has the summary page and then every worker ({rd?.workers.length ?? 0}).</p>
        </div>
      </div>
    </Modal>
  );
}

function Kpi({ label, value, tone: t, big }: { label: string; value: string; tone: string; big?: boolean }) {
  return (
    <div className={cx('rounded-lg border px-2.5 py-1.5', t)}>
      <div className="text-[11px] font-medium leading-tight opacity-80">{label}</div>
      <div className={cx('font-bold leading-tight tabular-nums', big ? 'text-xl' : 'text-lg')}>{value}</div>
    </div>
  );
}
