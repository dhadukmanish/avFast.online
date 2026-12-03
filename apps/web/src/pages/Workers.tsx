import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HardHat, Plus, ScanFace } from 'lucide-react';
import { useAgencies, useCan, useSiteId, useWorkers, fileUrl } from '@/lib/hooks';
import { downloadCsv } from '@/lib/files';
import { Badge, Empty, Loading, PageHeader, SearchBox, cx } from '@/components/ui';

export default function Workers() {
  const siteId = useSiteId();
  const [agency, setAgency] = useState('');
  const [status, setStatus] = useState('active');
  const [q, setQ] = useState('');
  const { data, isLoading } = useWorkers({ site_id: siteId || undefined, agency_id: agency || undefined, status });
  const agencies = useAgencies().data ?? [];
  const can = useCan();
  const nav = useNavigate();
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data ?? []).filter((w) => !s || `${w.name} ${w.code} ${w.mobile ?? ''} ${w.device_pin ?? ''} ${w.agency_name ?? ''}`.toLowerCase().includes(s));
  }, [data, q]);
  return (
    <div>
      <PageHeader title="Workers" subtitle={`${list.length} shown`} actions={<>
        <button className="btn-secondary" onClick={() => downloadCsv('workers.csv', list, [{ key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'mobile', label: 'Mobile' }, { key: 'device_pin', label: 'Device ID' }, { key: 'agency_name', label: 'Agency' }, { key: 'site_name', label: 'Site' }, { key: 'work_type', label: 'Work' }, { key: 'rate_type', label: 'Rate type' }, { key: 'rate', label: 'Rate' }, { key: 'police_status', label: 'Police' }])}>Export</button>
        {can('write') && <Link to="/workers/new" className="btn-primary"><Plus className="h-4 w-4" /> Add worker</Link>}
      </>} />
      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_200px_140px]">
        <SearchBox value={q} onChange={setQ} placeholder="Name, code, mobile, device ID…" />
        <select className="input" value={agency} onChange={(e) => setAgency(e.target.value)}>
          <option value="">All agencies</option>
          {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">Active</option><option value="left">Left</option><option value="all">All</option>
        </select>
      </div>
      {isLoading ? <Loading /> : !list.length ? (
        <div className="card"><Empty icon={<HardHat className="h-10 w-10" />} title="No workers" text="Add workers with their photo, Aadhaar and device ID." /></div>
      ) : (
        <div className="card divide-y divide-line">
          {list.map((w) => (
            <button key={w.id} onClick={() => nav(`/workers/${w.id}`)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50">
              {w.photo_file ? <img src={fileUrl(w.photo_file)} className="h-10 w-10 shrink-0 rounded-full object-cover" alt="" loading="lazy" /> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-bold text-slate-600">{w.name.slice(0, 1)}</span>}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{w.name} <span className="font-normal text-slate-500">· {w.code}{w.device_pin ? ` · ID ${w.device_pin}` : ''}</span></div>
                <div className="truncate text-xs text-slate-500">{[w.agency_name ?? 'Direct', w.work_type, w.site_name].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <Badge className={cx(w.police_status === 'approved' ? '!bg-green-50 !text-green-800' : w.police_status === 'pending' ? '!bg-amber-50 !text-amber-800' : '')}>{w.police_status}</Badge>
                {w.has_face && <ScanFace className="h-3.5 w-3.5 text-brand-600" aria-label="Face registered" />}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
