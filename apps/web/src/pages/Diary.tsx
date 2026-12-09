import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Cpu, Save } from 'lucide-react';
import { addDays, fmtDate, todayIST } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { useCan, useSiteId, useSites } from '@/lib/hooks';
import { num } from '@/lib/payout';
import { DateInput } from '@/components/DateInput';
import { ImagePick } from '@/components/Upload';
import { Empty, Loading, Spinner, cx } from '@/components/ui';

const LABEL: Record<string, string> = { headcount: 'People today', hours: 'Total hours today', machine: 'Running hours', measure: 'Work done today' };

/** Supervisor's daily site diary: one card per agency, only the boxes its payout setting needs. One Save for all. */
export default function Diary() {
  const globalSite = useSiteId();
  const sites = useSites().data ?? [];
  const [siteId, setSiteId] = useState(globalSite ?? '');
  const [date, setDate] = useState(todayIST());
  useEffect(() => { if (globalSite) setSiteId(globalSite); else if (!siteId && sites.length) setSiteId(sites[0].id); }, [globalSite, sites]);
  const q = useQuery({ queryKey: ['diary', siteId, date], queryFn: () => api.get<any>(`/api/diary${qs({ site_id: siteId, date })}`), enabled: !!siteId });
  const [val, setVal] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<Record<string, string | null>>({});
  const [dirty, setDirty] = useState(false);
  const can = useCan();
  useEffect(() => {
    if (!q.data) return;
    const v: Record<string, string> = {};
    const n: Record<string, string> = {};
    const p: Record<string, string | null> = {};
    for (const e of q.data.entries) {
      if (e.rate_id) v[`${e.agency_id}|${e.rate_id}`] = e.qty == null ? '' : String(e.qty);
      else { n[e.agency_id] = e.note ?? ''; p[e.agency_id] = e.photo_file; }
    }
    setVal(v); setNote(n); setPhoto(p); setDirty(false);
  }, [q.data]);
  const save = useSave({ invalidate: ['diary', 'hisab'], success: 'Diary saved', onSuccess: () => setDirty(false) });
  const submit = () => {
    const items: any[] = [];
    for (const a of q.data.agencies) {
      for (const r of a.rates) {
        const s = val[`${a.id}|${r.id}`];
        items.push({ agency_id: a.id, rate_id: r.id, qty: s === undefined || s.trim() === '' ? null : Number(s) });
      }
      items.push({ agency_id: a.id, rate_id: null, qty: null, note: note[a.id] || null, photo: photo[a.id] ?? null });
    }
    save.mutate({ method: 'put', url: '/api/diary', body: { date, site_id: siteId, items } });
  };
  const edit = <T,>(set: (f: (p: Record<string, T>) => Record<string, T>) => void, k: string, v: T) => { set((p) => ({ ...p, [k]: v })); setDirty(true); };

  return (
    <div className="mx-auto max-w-2xl space-y-3 pb-20">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-fluent">
        {(sites.length > 1 || !siteId) && (
          <select className="input !w-auto flex-1" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            <option value="">Select site…</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <button className="rounded-full p-1.5 ring-1 ring-slate-200" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day"><ChevronLeft className="h-4 w-4" /></button>
        <div className="w-40"><DateInput value={date} onChange={setDate} /></div>
        <button className="rounded-full p-1.5 ring-1 ring-slate-200 disabled:opacity-40" disabled={date >= todayIST()} onClick={() => setDate(addDays(date, 1))} aria-label="Next day"><ChevronRight className="h-4 w-4" /></button>
      </div>
      {!siteId ? <Empty title="Select a site" /> : q.isLoading || !q.data ? <Loading /> : !q.data.agencies.length ? (
        <div className="card"><Empty title="No agency has a payout setting for this site" text="Admin: Agencies → Edit → Payout setting." /></div>
      ) : q.data.agencies.map((a: any) => (
        <div key={a.id} className="rounded-xl bg-white px-3 py-2.5 shadow-fluent">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div className="font-semibold">{a.name}</div>
            <div className="flex items-center gap-1 text-[11px] text-slate-500"><Cpu className="h-3 w-3" /> Machine: {a.machine.present} present · {num(a.machine.hours)} h{a.machine.own > 0 && <span className="text-amber-700" title="These workers are set 'Paid to: Worker', so they are paid one by one in Payouts and not counted for the agency"> · +{a.machine.own} paid to worker</span>}</div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {a.rates.map((r: any) => {
              const auto = r.source === 'machine' && (r.basis === 'headcount' || r.basis === 'hours');
              const hint = auto ? (r.basis === 'headcount' ? a.machine.present : num(a.machine.hours)) : '';
              const k = `${a.id}|${r.id}`;
              return (
                <label key={r.id} className="block">
                  <span className="block truncate text-[11px] font-medium text-slate-600" title={`${r.name} · ${LABEL[r.basis]}`}>{r.name} <span className="text-slate-400">· {LABEL[r.basis]}{r.basis === 'measure' ? ` (${r.unit})` : ''}</span></span>
                  <input className={cx('input !py-1.5 text-base font-semibold tabular-nums', val[k] && 'ring-1 ring-brand-300')} inputMode="decimal" placeholder={auto ? `${hint} (machine)` : '0'} value={val[k] ?? ''} disabled={!can('write')} onChange={(e) => edit(setVal, k, e.target.value.replace(/[^0-9.]/g, ''))} />
                  {auto && <span className="text-[10px] text-slate-400">Blank = machine count</span>}
                </label>
              );
            })}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <input className="input !py-1.5 flex-1 text-sm" placeholder="Note (optional) — work area, challan no…" value={note[a.id] ?? ''} disabled={!can('write')} onChange={(e) => edit(setNote, a.id, e.target.value)} />
            <ImagePick compact pdf label="Photo / challan" value={photo[a.id] ?? null} onChange={(v) => edit(setPhoto, a.id, v)} />
          </div>
        </div>
      ))}
      {q.data?.agencies.length > 0 && can('write') && (
        <div className="fixed inset-x-0 bottom-16 z-10 flex justify-center px-3 lg:bottom-4 lg:pl-60">
          <button className={cx('btn-primary w-full max-w-2xl shadow-lg', !dirty && 'opacity-70')} disabled={save.isPending} onClick={submit}>
            {save.isPending ? <Spinner /> : <Save className="h-4 w-4" />} Save diary — {fmtDate(date)}
          </button>
        </div>
      )}
    </div>
  );
}
