import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Cpu, MessageCircle, Printer, Save, Trash2, UserPlus } from 'lucide-react';
import { api, useSave } from '@/lib/api';
import { useAgencies, useSiteId, useSites, useWorkers } from '@/lib/hooks';
import { waLink } from '@/lib/payout';
import { Empty, Modal, Spinner, cx } from '@/components/ui';
import { ImagePick } from '@/components/Upload';

type Row = { name: string; mobile: string; gender: 'male' | 'female'; photo?: string | null; aadhaar?: string | null; pan?: string | null };
const blank = (g: Row['gender'] = 'male'): Row => ({ name: '', mobile: '', gender: g });
const digits = (s: string) => s.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');

/**
 * Spot registration: pick the agency once, type (or paste) names and mobiles in a grid, then
 * "Save & send to machines" — Device IDs are given automatically, so only the face is left to enrol on the machine.
 */
export default function SpotRegister() {
  const globalSite = useSiteId();
  const sites = useSites().data ?? [];
  const agencies = (useAgencies().data ?? []).filter((a) => a.is_active);
  const [siteId, setSiteId] = useState(globalSite ?? '');
  const [agencyId, setAgencyId] = useState('');
  const [rows, setRows] = useState<Row[]>([blank()]);
  const [result, setResult] = useState<any>(null);
  useEffect(() => { if (globalSite) setSiteId(globalSite); else if (!siteId && sites.length) setSiteId(sites[0].id); }, [globalSite, sites]);
  const next = useQuery({ queryKey: ['next-device-id'], queryFn: () => api.get<{ next: number }>('/api/workers/next-device-id') });
  const existing = useWorkers({ status: 'active' }).data ?? [];
  const refs = useRef<Record<string, HTMLInputElement | null>>({});
  const box = () => refs.current ?? {};

  // Always keep one empty row at the end to type into.
  const set = (i: number, patch: Partial<Row>) => setRows((p) => {
    const n = p.map((r, j) => (j === i ? { ...r, ...patch } : r));
    if (n[n.length - 1].name.trim() || n[n.length - 1].mobile.trim()) n.push(blank(n[n.length - 1].gender));
    return n;
  });
  const filled = rows.filter((r) => r.name.trim());
  const pinOf = (i: number) => (next.data ? next.data.next + rows.slice(0, i).filter((r) => r.name.trim()).length : null);

  const warn = useMemo(() => rows.map((r, i) => {
    const w: string[] = [];
    const m = digits(r.mobile);
    if (r.mobile.trim() && m.length !== 10) w.push('mobile must be 10 digits');
    if (!r.name.trim() && r.mobile.trim()) w.push('name missing');
    if (r.name.trim()) {
      const same = existing.find((x) => x.name.trim().toLowerCase() === r.name.trim().toLowerCase() && (!m || !x.mobile || digits(x.mobile) === m));
      if (same) w.push(`already a worker: ${same.name} (${same.device_pin ? `ID ${same.device_pin}` : same.code})`);
      if (rows.some((o, j) => j < i && o.name.trim().toLowerCase() === r.name.trim().toLowerCase() && digits(o.mobile) === m)) w.push('typed twice');
    }
    return w;
  }), [rows, existing]);
  const hardError = rows.some((r, i) => (r.name.trim() || r.mobile.trim()) && warn[i].some((x) => x.startsWith('mobile') || x.startsWith('name')));

  // Paste a list (one per line; "name<TAB>mobile", "name, mobile" or "name mobile") into the grid.
  const paste = (i: number, text: string) => {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2 && !/\t/.test(text)) return false;
    const parsed = lines.map((l) => {
      const parts = l.split(/\t|,|;/).map((x) => x.trim()).filter(Boolean);
      // A word like F / Female / M / Male in the line sets the gender.
      const g: Row['gender'] = /(^|[\s,;\t(])(f|female|mahila|stri)([\s,;\t)]|$)/i.test(l) ? 'female' : 'male';
      const clean = (x: string) => x.replace(/(^|[\s,;\t(])(f|m|female|male|mahila|stri|purush)(?=[\s,;\t)]|$)/gi, ' ').replace(/[()]/g, ' ').replace(/^\s*\d+[.)]?\s+/, '').replace(/\s+/g, ' ').trim();
      if (parts.length >= 2) { const mob = parts.find((p) => digits(p).length >= 10) ?? ''; return { name: clean(parts.filter((p) => p !== mob).join(' ')), mobile: mob, gender: g }; }
      const m = l.match(/^(.*?)[\s-]*(\+?\d[\d\s]{9,14})$/);
      return m ? { name: clean(m[1]), mobile: m[2], gender: g } : { name: clean(l), mobile: '', gender: g };
    });
    setRows((p) => [...p.slice(0, i), ...parsed, ...p.slice(i + 1).filter((r) => r.name.trim() || r.mobile.trim()), blank()]);
    return true;
  };
  const key = (i: number, f: 'name' | 'mobile') => (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const target = f === 'name' ? box()[`${i}|mobile`] : box()[`${i + 1}|name`];
    target?.focus();
  };

  const save = useSave({ invalidate: ['workers', 'next-device-id', 'devices'], onSuccess: (r: any) => { setResult(r); setRows([blank()]); } });
  const submit = (send: boolean) => save.mutate({ method: 'post', url: '/api/workers/spot', body: { agency_id: agencyId, site_id: siteId, send, rows: filled.map((r) => ({ name: r.name.trim(), mobile: r.mobile.trim() || null, gender: r.gender, photo: r.photo ?? null, aadhaar: r.aadhaar ?? null, pan: r.pan ?? null })) } });
  const agency = agencies.find((a) => a.id === agencyId);

  return (
    <div className="mx-auto max-w-3xl space-y-3 pb-24">
      <div className="flex items-center gap-2">
        <Link to="/workers" className="btn-ghost btn-sm"><ArrowLeft className="h-4 w-4" /></Link>
        <div>
          <h1 className="text-lg font-semibold">Spot registration</h1>
          <p className="text-xs text-slate-500">Choose the agency, type names (and mobiles), save & send — Device IDs are given automatically.</p>
        </div>
      </div>

      <div className="rounded-xl bg-white p-3 shadow-fluent">
        <label className="block"><span className="label">Agency *</span>
          <select className={cx('input font-semibold', !agencyId && 'ring-2 ring-brand-300')} value={agencyId} onChange={(e) => setAgencyId(e.target.value)}>
            <option value="">Select agency…</option>{agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      </div>

      <div className="overflow-hidden rounded-xl bg-white shadow-fluent">
        <div><table className="w-full table-fixed text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
            <tr><th className="hidden w-10 px-2 py-2 text-right sm:table-cell">#</th><th className="w-14 px-1 py-2 text-right sm:w-20 sm:px-2">ID</th><th className="px-2 py-2">Name *</th><th className="w-28 px-2 py-2 sm:w-40">Mobile</th><th className="w-[76px] px-1 py-2 sm:w-[92px] sm:px-2">M / F</th><th className="hidden w-[132px] px-1 py-2 md:table-cell" title="Optional: camera or gallery">Photo · Proof</th><th className="w-8" /></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const used = !!(r.name.trim() || r.mobile.trim());
              return (
                <tr key={i} className="border-t border-slate-100 align-top">
                  <td className="hidden px-2 py-1.5 text-right text-xs text-slate-400 sm:table-cell">{i + 1}</td>
                  <td className="px-1 py-1.5 text-right font-semibold tabular-nums text-brand-700 sm:px-2">{r.name.trim() ? pinOf(i) ?? '…' : <span className="text-slate-300">auto</span>}</td>
                  <td className="px-1 py-1">
                    <input ref={(el) => { box()[`${i}|name`] = el; }} className="input !py-1.5" placeholder={i === 0 ? 'Type a name, or paste a list' : 'Name'} value={r.name}
                      onChange={(e) => set(i, { name: e.target.value })} onKeyDown={key(i, 'name')}
                      onPaste={(e) => { if (paste(i, e.clipboardData.getData('text'))) e.preventDefault(); }} />
                    {used && <div className="mt-1 md:hidden"><span className="flex gap-1"><ImagePick mini="Ph" label="Photo" value={r.photo ?? null} onChange={(v) => set(i, { photo: v })} /><ImagePick mini="Ad" label="Aadhaar card" value={r.aadhaar ?? null} onChange={(v) => set(i, { aadhaar: v })} /><ImagePick mini="PAN" label="PAN card" value={r.pan ?? null} onChange={(v) => set(i, { pan: v })} /></span></div>}
                    {used && warn[i].length > 0 && <div className={cx('mt-0.5 text-[11px]', warn[i].some((x) => x.startsWith('mobile') || x.startsWith('name')) ? 'text-red-600' : 'text-amber-700')}>{warn[i].join(' · ')}</div>}
                  </td>
                  <td className="px-1 py-1"><input ref={(el) => { box()[`${i}|mobile`] = el; }} className="input !py-1.5 tabular-nums" inputMode="tel" placeholder="10 digits" value={r.mobile} onChange={(e) => set(i, { mobile: e.target.value })} onKeyDown={key(i, 'mobile')} /></td>
                  <td className="px-1 py-1">
                    <div className="inline-flex overflow-hidden rounded-lg ring-1 ring-slate-200">
                      {(['male', 'female'] as const).map((g) => (
                        <button key={g} type="button" title={g === 'male' ? 'Male' : 'Female'} onClick={() => set(i, { gender: g })}
                          className={cx('px-2.5 py-1.5 text-xs font-bold', r.gender === g ? (g === 'male' ? 'bg-sky-600 text-white' : 'bg-pink-600 text-white') : 'bg-white text-slate-500 hover:bg-slate-50')}>{g === 'male' ? 'M' : 'F'}</button>
                      ))}
                    </div>
                  </td>
                  <td className="hidden px-1 py-1 md:table-cell"><span className="flex gap-1"><ImagePick mini="Ph" label="Photo" value={r.photo ?? null} onChange={(v) => set(i, { photo: v })} /><ImagePick mini="Ad" label="Aadhaar card" value={r.aadhaar ?? null} onChange={(v) => set(i, { aadhaar: v })} /><ImagePick mini="PAN" label="PAN card" value={r.pan ?? null} onChange={(v) => set(i, { pan: v })} /></span></td>
                  <td className="py-1 pr-1">{used && <button className="btn-ghost btn-sm !px-1.5 text-slate-400 hover:text-red-600" onClick={() => setRows((p) => (p.length > 1 ? p.filter((_, j) => j !== i) : [blank()]))} aria-label="Remove row"><Trash2 className="h-4 w-4" /></button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        <div className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500">Enter = next box · a new row appears as you type (same M/F as the row above) · paste many lines from Excel / WhatsApp at once (an F or Female in the line marks Female).</div>
      </div>

      <div className="fixed inset-x-0 bottom-16 z-10 flex justify-center px-3 lg:bottom-4 lg:pl-[var(--sbw,15rem)]">
        <div className="flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-2xl bg-white p-2 shadow-xl ring-1 ring-line">
          <span className="px-1 text-sm font-semibold">{filled.length} worker(s){agency ? ` · ${agency.name}` : ''}</span>
          <button className="btn-secondary ml-auto" disabled={save.isPending || !filled.length || !agencyId || !siteId || hardError} onClick={() => submit(false)}><Save className="h-4 w-4" /> Save</button>
          <button className="btn-primary" disabled={save.isPending || !filled.length || !agencyId || !siteId || hardError} onClick={() => submit(true)}>{save.isPending ? <Spinner /> : <Cpu className="h-4 w-4" />} Save & send to machines</button>
        </div>
      </div>

      {result && <Result r={result} onClose={() => setResult(null)} />}
    </div>
  );
}

function Result({ r, onClose }: { r: any; onClose: () => void }) {
  const text = [`*${r.agency}* — new workers`, ...r.workers.map((w: any) => `ID ${w.device_pin} — ${w.name}${w.gender ? ` (${w.gender === 'female' ? 'F' : 'M'})` : ''}${w.mobile ? ` ${w.mobile}` : ''}`), '', 'Please register face on the machine for each ID.'].join('\n');
  return (
    <Modal open onClose={onClose} title={<span className="flex items-center gap-2"><UserPlus className="h-5 w-5 text-emerald-600" /> {r.workers.length} worker(s) registered</span>} footer={<>
      <a className="btn-secondary" href={waLink('', text)} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4" /> WhatsApp list</a>
      <button className="btn-secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
      <button className="btn-primary" onClick={onClose}>Done</button>
    </>}>
      <p className="mb-2 text-sm text-slate-600">{r.message}</p>
      {r.workers.length ? (
        <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-2 py-1 text-right">Device ID</th><th className="px-2 py-1">Name</th><th className="px-2 py-1">M/F</th><th className="px-2 py-1">Mobile</th><th className="px-2 py-1">Code</th></tr></thead>
            <tbody>{r.workers.map((w: any) => <tr key={w.id} className="border-t border-slate-100"><td className="px-2 py-1 text-right font-bold text-brand-700">{w.device_pin}</td><td className="px-2 py-1">{w.name}</td><td className="px-2 py-1">{w.gender === 'female' ? 'F' : w.gender === 'male' ? 'M' : '—'}</td><td className="px-2 py-1 tabular-nums">{w.mobile ?? '—'}</td><td className="px-2 py-1 text-slate-500">{w.code}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <Empty title="Nothing registered" />}
      {r.skipped?.length > 0 && <div className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><b>Not sent to a machine:</b><br />{r.skipped.join(' · ')}<br />Devices → "Read user list" on that machine, then Workers → select → Send to machines.</div>}
      <p className="mt-2 text-xs text-slate-500">Next: on each machine, Menu → User Mgt → open the ID → enrol Face.</p>
    </Modal>
  );
}
