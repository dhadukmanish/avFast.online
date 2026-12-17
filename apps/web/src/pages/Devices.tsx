import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, Cpu, Download, Users } from 'lucide-react';
import { api, useSave } from '@/lib/api';
import { fileUrl, useMainSite, useSites } from '@/lib/hooks';
import { Badge, Empty, Field, Loading, Modal, PageHeader, Spinner } from '@/components/ui';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const online = (iso: string | null) => !!iso && Date.now() - Date.parse(iso) < 3 * 60 * 1000;

export default function Devices() {
  const [copy, setCopy] = useState<any>(null);
  const [photos, setPhotos] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['devices'], queryFn: () => api.get<any[]>('/api/devices'), refetchInterval: 30_000 });
  const sites = useSites(true).data ?? [];
  const main = useMainSite();
  const save = useSave({ invalidate: ['devices'], success: 'Saved' });
  const [users, setUsers] = useState<any>(null);
  const [add, setAdd] = useState(false);
  const [sn, setSn] = useState('');
  return (
    <div className="space-y-4">
      <PageHeader title="Attendance devices" subtitle="eSSL face machines push punches to this server (ADMS)" actions={<><button className="btn-secondary" onClick={() => setPhotos(true)}><Camera className="h-4 w-4" /> Punch photos</button><button className="btn-secondary" onClick={() => setAdd(true)}>Add by serial no.</button></>} />
      <div className="card p-4 text-sm leading-relaxed">
        <div className="mb-1 font-semibold">Device setup (one time, on each machine)</div>
        <ol className="list-decimal space-y-0.5 pl-5 text-slate-700">
          <li>Menu → Comm. → <b>Ethernet / Wi-Fi</b>: connect the machine to internet (DHCP on).</li>
          <li>Menu → Comm. → <b>Cloud Server Settings</b>: Server Mode <b>ADMS</b>, Enable Domain Name <b>ON</b>, Server Address <b>avfast.online</b>, Server Port <b>80</b>, Proxy <b>OFF</b>.</li>
          <li>Menu → System → Date Time: correct India time.</li>
          <li>Within a minute it appears below. Choose its <b>site</b>. Then “Pull old logs” once to bring earlier punches.</li>
          <li>Each worker's <b>Device ID</b> (user ID on the machine) is typed in the worker's form — punches link automatically.</li>
        </ol>
      </div>
      {isLoading ? <Loading /> : !data?.length ? <div className="card"><Empty icon={<Cpu className="h-10 w-10" />} title="No device connected yet" text="Set the server on the machine as shown above." /></div> : (
        <div className="space-y-3">
          {data.map((d) => (
            <div key={d.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className={online(d.last_seen_at) ? 'h-2.5 w-2.5 rounded-full bg-green-500' : 'h-2.5 w-2.5 rounded-full bg-slate-400'} />
                <span className="font-semibold">{d.serial_no}</span>
                <Badge>{online(d.last_seen_at) ? 'online' : `seen ${when(d.last_seen_at)}`}</Badge>
                {d.pending_commands > 0 && <Badge className="!bg-amber-50 !text-amber-800">{d.pending_commands} command(s) waiting</Badge>}
                <span className="ml-auto text-xs text-slate-500">{d.punches} punches · last {when(d.last_punch_at)}</span>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <Field label="Name"><input className="input" defaultValue={d.name} onBlur={(e) => e.target.value !== d.name && save.mutate({ method: 'put', url: `/api/devices/${d.id}`, body: { name: e.target.value } })} /></Field>
                <Field label="Site">{d.site_id ? <div className="input flex items-center text-slate-600">{sites.find((s) => s.id === d.site_id)?.name ?? '—'}</div>
                  : main ? <button className="btn-secondary w-full" onClick={() => save.mutate({ method: 'put', url: `/api/devices/${d.id}`, body: { site_id: main.id } })}>Use for {main.name}</button> : <div className="input text-slate-400">Set the site in Settings</div>}</Field>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn-secondary btn-sm" onClick={() => save.mutate({ method: 'post', url: `/api/devices/${d.id}/command`, body: { kind: 'pull_logs' } })}><Download className="h-3.5 w-3.5" /> Pull old logs</button>
                <button className="btn-secondary btn-sm" onClick={() => save.mutate({ method: 'post', url: `/api/devices/${d.id}/command`, body: { kind: 'pull_users' } })}><Users className="h-3.5 w-3.5" /> Read user list</button>
                <button className="btn-secondary btn-sm" title="Machine reads the server settings again, so it starts sending faces and photos" onClick={() => save.mutate({ method: 'post', url: `/api/devices/${d.id}/command`, body: { kind: 'reload' } })}>Refresh settings</button>
                <button className="btn-secondary btn-sm" title="Ask the machine for the faces already enrolled on it" onClick={() => save.mutate({ method: 'post', url: `/api/devices/${d.id}/command`, body: { kind: 'pull_faces' } })}>Read faces</button>
                <button className="btn-secondary btn-sm" title="Copy faces enrolled on the other machine to this one" onClick={() => setCopy(d)}>Copy faces here</button>
                <button className="btn-secondary btn-sm" title="Ask the machine for today's punch photos" onClick={() => { const t = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); save.mutate({ method: 'post', url: `/api/devices/${d.id}/command`, body: { kind: 'pull_photos', from: t, to: t } }); }}><Camera className="h-3.5 w-3.5" /> Read today's photos</button>
                <span className="self-center text-[11px] text-slate-500">Faces on server: <b>{d.faces ?? 0}</b> · Punch photos: <b>{d.punch_photos ?? 0}</b>{d.last_photo_at ? ` (last ${when(d.last_photo_at)})` : ''}</span>
                <button className="btn-ghost btn-sm" onClick={() => setUsers(d)}>Users on device</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {users && <DeviceUsers device={users} onClose={() => setUsers(null)} />}
      <Modal open={add} onClose={() => setAdd(false)} title="Add device" footer={<button className="btn-primary" disabled={sn.length < 3} onClick={() => save.mutate({ method: 'post', url: '/api/devices', body: { serial_no: sn, name: sn } }, { onSuccess: () => setAdd(false) })}>Add</button>}>
        <Field label="Serial number (Menu → System Info → Device Info)"><input className="input" value={sn} onChange={(e) => setSn(e.target.value.toUpperCase())} placeholder="EUF7253200596" /></Field>
      </Modal>
    {copy && <CopyFaces device={copy} onClose={() => setCopy(null)} />}
    {photos && <PunchPhotos devices={data ?? []} onClose={() => setPhotos(false)} />}
    </div>
  );
}

function DeviceUsers({ device, onClose }: { device: any; onClose: () => void }) {
  const { data } = useQuery({ queryKey: ['device-users', device.id], queryFn: () => api.get<any[]>(`/api/devices/${device.id}/users`) });
  const save = useSave({ invalidate: ['device-users', 'devices'] });
  const role = (u: any, admin: boolean) => {
    if (admin && !confirm(`Make ID ${u.pin} (${u.name || 'no name'}) Super Admin on ${device.name || device.serial_no}? An admin can open the machine menu and change settings.`)) return;
    save.mutate({ method: 'post', url: `/api/devices/${device.id}/users/${encodeURIComponent(u.pin)}/role`, body: { admin } });
  };
  const admins = (data ?? []).filter((u) => Number(u.pri) > 0).length;
  return (
    <Modal open onClose={onClose} title={`Users on ${device.name || device.serial_no}`} size="lg">
      {!data ? <Loading /> : !data.length ? <p className="text-sm text-slate-500">No list yet. Tap “Read user list” and wait a minute.</p> : (
        <>
          <p className={admins ? 'mb-2 text-xs text-slate-500' : 'mb-2 rounded bg-red-50 px-3 py-2 text-xs font-semibold text-red-700'}>{admins ? `${admins} admin(s) on this machine.` : 'No admin on this machine — anyone can open its menu. Make one trusted ID Super Admin.'}</p>
          <table className="w-full text-sm"><thead><tr><th className="th">ID</th><th className="th">Name on machine</th><th className="th">Worker</th><th className="th">Role</th><th className="th" /></tr></thead>
            <tbody>{data.map((u) => {
              const isAdmin = Number(u.pri) > 0;
              return (
                <tr key={u.pin}>
                  <td className="td font-semibold">{u.pin}</td><td className="td">{u.name}</td>
                  <td className="td">{u.worker_name ? `${u.worker_name} (${u.worker_code})` : <span className="text-amber-700">not linked</span>}</td>
                  <td className="td">{u.pri == null ? <span className="text-slate-400">?</span> : isAdmin ? <Badge className="!bg-red-50 !text-red-700">Admin</Badge> : 'User'}</td>
                  <td className="td text-right">{isAdmin ? <button className="btn-ghost btn-sm" onClick={() => role(u, false)}>Make normal</button> : <button className="btn-secondary btn-sm" onClick={() => role(u, true)}>Make admin</button>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </>
      )}
    </Modal>
  );
}

/** Copy faces from the other machine: first test one ID, then all who have no face here. */
function CopyFaces({ device, onClose }: { device: any; onClose: () => void }) {
  const [mode, setMode] = useState<'test' | 'all'>('test');
  const [pins, setPins] = useState('');
  const save = useSave({ invalidate: ['devices'], onSuccess: (r: any) => { alert(r.message + (r.skipped?.length ? `\n\nSkipped: ${r.skipped.slice(0, 8).join('; ')}` : '')); onClose(); } });
  const list = pins.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  return (
    <Modal open onClose={onClose} title={`Copy faces to ${device.serial_no}`} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending || (mode === 'test' && !list.length)} onClick={() => save.mutate({ method: 'post', url: `/api/devices/${device.id}/copy-faces`, body: mode === 'test' ? { pins: list, replace: true } : {} })}>{save.isPending && <Spinner />} Copy</button>
    </>}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">Faces enrolled on the other machine are sent to this one. Both machines must be the same model. Admin IDs are never touched.</p>
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">First press <b>Read faces</b> on <b>both</b> machines and wait 2 minutes, so the server knows who already has a face here.</p>
        <label className="flex items-start gap-2"><input type="radio" className="mt-1" checked={mode === 'test'} onChange={() => setMode('test')} /><span><b>Test with ID(s)</b><input className="input mt-1" placeholder="e.g. 212 or 212, 219" value={pins} onChange={(e) => setPins(e.target.value)} onFocus={() => setMode('test')} /><span className="text-xs text-slate-500">That person should then punch on this machine without enrolling again.</span></span></label>
        <label className="flex items-start gap-2"><input type="radio" className="mt-1" checked={mode === 'all'} onChange={() => setMode('all')} /><span><b>Everyone who has no face here yet</b><span className="block text-xs text-slate-500">Takes a few minutes; the machine works normally meanwhile.</span></span></label>
      </div>
    </Modal>
  );
}

/** Photos the machines took at each punch: one day, filter by ID / machine, click to enlarge. */
function PunchPhotos({ devices, onClose }: { devices: any[]; onClose: () => void }) {
  const [date, setDate] = useState(() => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10));
  const [pin, setPin] = useState('');
  const [dev, setDev] = useState('');
  const [big, setBig] = useState<any>(null);
  const qs = new URLSearchParams({ date, ...(pin.trim() ? { pin: pin.trim() } : {}), ...(dev ? { device_id: dev } : {}) }).toString();
  const { data, isLoading } = useQuery({ queryKey: ['punch-photos', qs], queryFn: () => api.get<any[]>(`/api/punch-photos?${qs}`), refetchInterval: 60_000 });
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '—');
  return (
    <Modal open onClose={onClose} title="Punch photos" size="full">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="Date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Device ID"><input className="input w-28" placeholder="all" value={pin} onChange={(e) => setPin(e.target.value)} /></Field>
        <Field label="Machine"><select className="input" value={dev} onChange={(e) => setDev(e.target.value)}><option value="">Both</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name || d.serial_no}</option>)}</select></Field>
        <span className="ml-auto self-center text-sm text-slate-500">{data?.length ?? 0} photo(s)</span>
      </div>
      {isLoading ? <Loading /> : !data?.length ? <Empty icon={<Camera className="h-10 w-10" />} title="No photos for this day" text="Turn on photo saving on the machine (see below), then punch once." /> : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
          {data.map((p) => (
            <button key={p.id} className="overflow-hidden rounded-lg border bg-white text-left hover:ring-2 hover:ring-brand-400" onClick={() => setBig(p)}>
              <img src={fileUrl(p.file_key)} loading="lazy" className="aspect-[3/4] w-full bg-slate-100 object-cover" alt="" />
              <div className="px-1.5 py-1 text-[11px] leading-tight">
                <div className="truncate font-semibold">{p.pin ? `${p.pin} · ${p.worker_name ?? 'not in workers'}` : <span className="text-red-600">Not recognised</span>}</div>
                <div className="truncate text-slate-500">{time(p.taken_at)} · {p.device_name || p.serial_no?.slice(-3)}</div>
              </div>
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">Photos come only when the machine saves them: on the machine, Menu → System → Attendance → <b>Camera Mode</b> → “Take photo and save”. Then press <b>Refresh settings</b> once for that machine.</p>
      {big && (
        <Modal open onClose={() => setBig(null)} title={`${big.pin ?? 'Not recognised'} ${big.worker_name ?? ''} · ${time(big.taken_at)}`}>
          <img src={fileUrl(big.file_key)} className="mx-auto max-h-[70vh] rounded-lg" alt="" />
          <div className="mt-2 text-center text-xs text-slate-500">{big.agency_name ?? ''} · {big.device_name || big.serial_no}</div>
        </Modal>
      )}
    </Modal>
  );
}
