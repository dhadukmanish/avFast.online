import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Camera, Printer } from 'lucide-react';
import { todayIST } from '@afb/shared';
import { useCan, useSiteId, useWorkers } from '@/lib/hooks';
import { useSave } from '@/lib/api';
import { fileToDataUrl } from '@/lib/files';
import { CameraCapture } from '@/components/CameraCapture';
import { toast } from '@/lib/store';
import { Badge, Empty, Loading, PageHeader, Tabs } from '@/components/ui';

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
  const list = useMemo(() => (data ?? []).filter((w) => w.police_status === status), [data, status]);
  const all = list.length > 0 && sel.length === list.length;
  const mark = (s: string) => save.mutate({ method: 'post', url: '/api/workers/police-status', body: { ids: sel, police_status: s, date: s === 'submitted' ? todayIST() : undefined } });
  return (
    <div>
      <PageHeader title="Police verification" subtitle="Select workers → print forms → mark submitted" />
      <Tabs value={status} onChange={(v) => { setStatus(v); setSel([]); }} tabs={[{ value: 'pending', label: 'Pending' }, { value: 'submitted', label: 'Submitted' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }]} />
      <p className="mb-3 text-xs text-slate-600">Police stamp lagne ke baad: worker ke aage <Camera className="inline h-3.5 w-3.5" /> dabao aur stamp wale form ki photo lo — worker apne aap Approved ho jayega.</p>
      {sel.length > 0 && (
        <div className="sticky top-12 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-brand-50 p-2 ring-1 ring-brand-200">
          <span className="text-sm font-semibold">{sel.length} selected</span>
          <button className="btn-primary btn-sm" onClick={() => nav(`/police/print?ids=${sel.join(',')}&photo=1&docs=1`)}><Printer className="h-3.5 w-3.5" /> Forms + Aadhaar/PAN → PDF / Print</button>
          {can('write') && status !== 'submitted' && <button className="btn-secondary btn-sm" onClick={() => mark('submitted')}>Mark submitted</button>}
          {can('write') && status !== 'approved' && <button className="btn-secondary btn-sm" onClick={() => mark('approved')}>Mark approved</button>}
          {can('write') && status !== 'rejected' && <button className="btn-secondary btn-sm" onClick={() => mark('rejected')}>Mark rejected</button>}
        </div>
      )}
      {isLoading ? <Loading /> : !list.length ? <div className="card"><Empty title={`No ${status} workers`} /></div> : (
        <div className="card divide-y divide-line">
          <label className="flex items-center gap-3 px-3 py-2 text-xs text-slate-500"><input type="checkbox" checked={all} onChange={() => setSel(all ? [] : list.map((w) => w.id))} /> Select all</label>
          {list.map((w) => (
            <label key={w.id} className="flex items-center gap-3 px-3 py-2.5">
              <input type="checkbox" checked={sel.includes(w.id)} onChange={() => setSel((s) => (s.includes(w.id) ? s.filter((x) => x !== w.id) : [...s, w.id]))} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{w.name} <span className="font-normal text-slate-500">· {w.code}</span></div>
                <div className="truncate text-xs text-slate-500">{[w.agency_name ?? 'Direct', w.site_name].filter(Boolean).join(' · ')}</div>
              </div>
              <Badge>{w.police_status}</Badge>
              <Link to={`/workers/${w.id}/police-form?photo=1&docs=1`} className="btn-ghost btn-sm" onClick={(e) => e.stopPropagation()} aria-label="Form"><Printer className="h-4 w-4" /></Link>
              {can('write') && <button className="btn-ghost btn-sm" title="Photo of police-stamped form" onClick={(e) => { e.preventDefault(); setStampFor(w); }}><Camera className="h-4 w-4" /></button>}
            </label>
          ))}
        </div>
      )}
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
