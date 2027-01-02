import { useMemo, useRef, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Camera, Printer } from 'lucide-react';
import { DataTable, type Column } from '@/components/DataTable';
import { MultiSearch, searchTerms, termMatches } from '@/components/MultiSearch';
import { PoliceCommonDialog } from './PoliceCommon';
import { tone } from '@/lib/tones';
import { todayIST } from '@afb/shared';
import { useAgencies, useCan, useSiteId, useWorkers } from '@/lib/hooks';
import { useSave } from '@/lib/api';
import { fileToDataUrl } from '@/lib/files';
import { CameraCapture } from '@/components/CameraCapture';
import { toast } from '@/lib/store';
import { Badge, Empty, Loading, PageHeader, Tabs, cx } from '@/components/ui';

/** Police verification: who is pending, bulk print forms, mark submitted / approved. */
export default function Police() {
  const siteId = useSiteId();
  const [status, setStatus] = useState<'pending' | 'submitted' | 'approved' | 'rejected'>('pending');
  const { data, isLoading } = useWorkers({ site_id: siteId || undefined });
  const [sel, setSel] = useState<string[]>([]);
  const nav = useNavigate();
  const can = useCan();
  const save = useSave({ invalidate: ['workers'], success: 'Updated', onSuccess: () => setSel([]) });
  const [stampFor, setStampFor] = useState<any>(null);
  const uploadStamp = (file: string) => stampFor && save.mutate({ method: 'post', url: `/api/workers/${stampFor.id}/documents`, body: { kind: 'police_stamp', label: 'Police stamped form', file } });
  const fileInput = useRef<HTMLInputElement>(null);
  const [find, setFind] = useState('');
  const [agencyId, setAgencyId] = useState('');
  const [grp, setGrp] = useState('');
  const [common, setCommon] = useState(false);
  const agencies = useAgencies().data ?? [];
  const terms = searchTerms(find);
  const inTab = useMemo(() => (data ?? []).filter((w) => w.police_status === status), [data, status]);
  const groups = [...new Set(inTab.map((w: any) => w.group_name).filter(Boolean) as string[])].sort();
  const hit = (w: any, t: string) => termMatches(t, { name: w.name, ids: [w.device_pin, w.code, w.mobile] });
  const list = inTab.filter((w: any) => (!agencyId || (agencyId === 'none' ? !w.agency_id : w.agency_id === agencyId))
    && (!grp || (grp === '__none' ? !w.group_name : w.group_name === grp))
    && (!terms.length || terms.some((t) => hit(w, t))));
  const missing = terms.filter((t) => !inTab.some((w) => hit(w, t)));
  const cols: Column<any>[] = [
    { key: 'pin', header: 'ID', className: 'w-14', sort: (w) => Number(w.device_pin) || 1e9, cell: (w) => <span className="rounded bg-slate-800 px-1.5 py-0.5 text-xs font-bold text-white">{w.device_pin ?? '—'}</span> },
    { key: 'name', header: 'Worker', sort: (w) => w.name, cell: (w) => <span><span className="font-semibold">{w.name}</span><span className="block text-[11px] text-slate-500">{w.code}{w.mobile ? ` · ${w.mobile}` : ''}</span></span> },
    { key: 'agency', header: 'Agency', sort: (w) => w.agency_name ?? '', cell: (w) => w.agency_name ? <span className={cx('rounded px-1.5 py-0.5 text-xs font-semibold', tone(w.agency_name))}>{w.agency_name}</span> : <span className="text-xs text-slate-400">Direct</span> },
    { key: 'group', header: 'Group', sort: (w) => w.group_name ?? '', cell: (w) => w.group_name ? <span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', tone(w.group_name))}>{w.group_name}</span> : '' },
    { key: 'work', header: 'Work', sort: (w) => w.work_type ?? '', cell: (w) => w.work_type ?? '' },
    { key: 'site', header: 'Site', sort: (w) => w.site_name ?? '', cell: (w) => <span className="text-xs">{w.site_name}</span> },
    { key: 'st', header: 'Status', sort: (w) => w.police_status, cell: (w) => <Badge>{w.police_status}</Badge> },
    { key: 'act', header: '', groupable: false, cell: (w) => (
      <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {can('police.print') && <Link to={`/workers/${w.id}/police-form?photo=1&docs=1`} className="btn-ghost btn-sm" title="Form" aria-label="Form"><Printer className="h-4 w-4" /></Link>}
        {can('police.stamp') && <button className="btn-ghost btn-sm" title="Photo of police-stamped form" onClick={() => setStampFor(w)}><Camera className="h-4 w-4" /></button>}
      </span>
    ) },
  ];
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const w of data ?? []) if (w.agency_id) m.set(w.agency_id, (m.get(w.agency_id) ?? 0) + 1); return m; }, [data]);
  const mark = (s: string) => save.mutate({ method: 'post', url: '/api/workers/police-status', body: { ids: sel, police_status: s, date: s === 'submitted' ? todayIST() : undefined } });
  return (
    <div>
      <PageHeader title="Police verification" subtitle="Select workers → print forms → mark submitted" />
      <Tabs value={status} onChange={(v) => { setStatus(v); setSel([]); }} tabs={[{ value: 'pending', label: 'Pending' }, { value: 'submitted', label: 'Submitted' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }]} />
      <p className="mb-3 text-xs text-slate-600">Police stamp lagne ke baad: worker ke aage <Camera className="inline h-3.5 w-3.5" /> dabao aur stamp wale form ki photo lo — worker apne aap Approved ho jayega.</p>
      {sel.length > 0 && (
        <div className="sticky top-12 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-brand-50 p-2 ring-1 ring-brand-200">
          <span className="text-sm font-semibold">{sel.length} selected</span>
          {can('police.print') && <button className="btn-primary btn-sm" onClick={() => nav(`/police/print?ids=${sel.join(',')}&photo=1&docs=1`)}><Printer className="h-3.5 w-3.5" /> Forms + Aadhaar/PAN → PDF / Print</button>}
          {can('police.status') && status !== 'submitted' && <button className="btn-secondary btn-sm" onClick={() => mark('submitted')}>Mark submitted</button>}
          {can('police.status') && status !== 'approved' && <button className="btn-secondary btn-sm" onClick={() => mark('approved')}>Mark approved</button>}
          {can('police.status') && status !== 'rejected' && <button className="btn-secondary btn-sm" onClick={() => mark('rejected')}>Mark rejected</button>}
        </div>
      )}
      <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 shadow-fluent">
        <select className="input !w-auto min-w-[180px] font-semibold" value={agencyId} onChange={(e) => setAgencyId(e.target.value)}>
          <option value="">All agencies</option>
          {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          <option value="none">Direct (no agency)</option>
        </select>
        <select className="input !w-auto" value={grp} onChange={(e) => setGrp(e.target.value)}><option value="">All groups</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}<option value="__none">No group</option></select>
        <MultiSearch value={find} onChange={setFind} className="min-w-[220px] flex-1 sm:max-w-md" />
        {can('police.agency_details') && <button className="btn-sm ml-auto inline-flex items-center gap-1.5 rounded-md bg-amber-300 px-3 font-bold text-amber-950 hover:bg-amber-400 disabled:opacity-50" disabled={!counts.size} title="Form details that are the same for all workers of an agency (company, work, pay scale, landlord, acquaintances…)" onClick={() => setCommon(true)}><ClipboardList className="h-4 w-4" /> Agency form details</button>}
      </div>
      {terms.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm shadow-fluent">
          <span className="font-semibold">{terms.length - missing.length} of {terms.length} found</span>
          {terms.map((t, i) => {
            const n = inTab.filter((w) => hit(w, t)).length;
            return <span key={i} className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', n ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800')}>{t}{n ? (n > 1 ? ` · ${n}` : ' ✓') : ' ✗'}</span>;
          })}
          <span className="ml-auto flex gap-1.5">
            <button className="btn-primary btn-sm" disabled={!list.length} onClick={() => setSel([...new Set([...sel, ...list.map((w) => w.id)])])}>Tick found ({list.length})</button>
            <button className="btn-secondary btn-sm" onClick={() => setFind('')}>Clear</button>
          </span>
        </div>
      )}
      {isLoading ? <Loading /> : !inTab.length ? <div className="card"><Empty title={`No ${status} workers`} /></div> : (
        <DataTable grid dense search storageKey="police" rows={list} columns={cols} selected={sel} onSelect={setSel} initialSort={{ key: 'pin', dir: 'asc' }} found={(n) => `(${n}) workers`} onRowClick={can('police.print') ? (w) => nav(`/workers/${w.id}/police-form?photo=1&docs=1`) : undefined} />
      )}
      {common && <PoliceCommonDialog counts={counts} defaultAgency={agencyId && agencyId !== 'none' ? agencyId : ''} onClose={() => setCommon(false)} />}
      <CameraCapture open={!!stampFor} onClose={() => { if (!fileInput.current?.dataset.pending) setStampFor(null); }} title={stampFor ? `${stampFor.name} — stamped form` : ''} onPhoto={uploadStamp} onError={() => { if (fileInput.current) { fileInput.current.dataset.pending = '1'; fileInput.current.click(); } }} />
      <input ref={fileInput} type="file" accept="image/*,application/pdf" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        delete fileInput.current!.dataset.pending;
        if (f) uploadStamp(await fileToDataUrl(f));
        setStampFor(null);
      }} />
    </div>
  );
}
