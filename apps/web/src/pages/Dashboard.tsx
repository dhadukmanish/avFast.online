import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, Cpu, ScanFace, Shield } from 'lucide-react';
import { fmtDate } from '@afb/shared';
import { api } from '@/lib/api';
import { Loading, PageHeader, Stat, cx } from '@/components/ui';

interface Dash {
  today: string; present: number; hours: number; missingOut: number; active: number; police_pending: number; no_face: number; unlinked: number;
  bySite: { site: string; present: number; workers: number }[]; trend: { date: string; present: number; hours: number }[];
  devices: { id: string; name: string; serial_no: string; last_seen_at: string | null; site_name: string | null }[];
}
const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 2 ? 'online' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

export default function Dashboard() {
  const { data: d } = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dash>('/api/dashboard'), refetchInterval: 60_000 });
  if (!d) return <Loading />;
  const max = Math.max(1, ...d.trend.map((t) => t.present));
  return (
    <div className="space-y-4">
      <PageHeader title="Today" subtitle={fmtDate(d.today, true)} actions={<Link to="/punch" className="btn-primary"><ScanFace className="h-4 w-4" /> Face attendance</Link>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Present today" value={`${d.present} / ${d.active}`} tone="green" />
        <Stat label="Hours today" value={d.hours} />
        <Stat label="Missing OUT punch" value={d.missingOut} tone={d.missingOut ? 'amber' : undefined} />
        <Stat label="Police verification pending" value={d.police_pending} tone={d.police_pending ? 'red' : undefined} />
      </div>
      {(d.unlinked > 0 || d.no_face > 0) && (
        <div className="space-y-2">
          {d.unlinked > 0 && <Link to="/attendance?tab=unlinked" className="flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200"><AlertTriangle className="h-4 w-4" /> {d.unlinked} device ID(s) punch but are not given to any worker. Tap to link.</Link>}
          {d.no_face > 0 && <Link to="/workers" className="flex items-center gap-2 rounded-lg bg-brand-50 px-4 py-3 text-sm text-brand-800 ring-1 ring-brand-200"><ScanFace className="h-4 w-4" /> {d.no_face} worker(s) have no face registered for mobile attendance.</Link>}
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <div className="mb-3 text-sm font-semibold">Last 7 days — workers present</div>
          <div className="flex h-36 items-end gap-2">
            {d.trend.map((t) => (
              <div key={t.date} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-[11px] font-semibold text-slate-700">{t.present}</span>
                <div className="w-full rounded-t bg-brand-500" style={{ height: `${(t.present / max) * 100}px` }} title={`${t.hours} h`} />
                <span className="text-[10px] text-slate-500">{fmtDate(t.date).slice(0, 5)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card p-4">
          <div className="mb-2 text-sm font-semibold">Sites today</div>
          {d.bySite.map((s) => (
            <div key={s.site} className="flex items-center gap-3 border-t border-line py-2 text-sm first:border-0">
              <span className="flex-1 truncate">{s.site}</span>
              <div className="h-2 w-24 overflow-hidden rounded bg-slate-200"><div className="h-full bg-[#0E700E]" style={{ width: `${s.workers ? (s.present / s.workers) * 100 : 0}%` }} /></div>
              <span className="w-16 text-right tabular-nums">{s.present}/{s.workers}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="card p-4">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Cpu className="h-4 w-4" /> Attendance devices</div>
        {!d.devices.length && <p className="text-sm text-slate-500">No device has connected yet. See Devices for setup.</p>}
        {d.devices.map((v) => (
          <div key={v.id} className="flex items-center gap-3 border-t border-line py-2 text-sm first:border-0">
            <span className={cx('h-2.5 w-2.5 rounded-full', ago(v.last_seen_at) === 'online' ? 'bg-green-500' : 'bg-slate-400')} />
            <span className="flex-1 truncate">{v.name || v.serial_no} <span className="text-slate-500">· {v.site_name ?? 'no site'}</span></span>
            <span className="text-xs text-slate-500">{ago(v.last_seen_at)}</span>
          </div>
        ))}
      </div>
      <Link to="/police" className="flex items-center gap-2 text-sm text-brand-700"><Shield className="h-4 w-4" /> Police verification forms</Link>
    </div>
  );
}
