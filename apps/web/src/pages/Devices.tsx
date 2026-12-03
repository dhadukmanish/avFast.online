import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cpu, Download, Upload, Users } from 'lucide-react';
import { api, useSave } from '@/lib/api';
import { useSites } from '@/lib/hooks';
import { Badge, Empty, Field, Loading, Modal, PageHeader } from '@/components/ui';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const online = (iso: string | null) => !!iso && Date.now() - Date.parse(iso) < 3 * 60 * 1000;

export default function Devices() {
  const { data, isLoading } = useQuery({ queryKey: ['devices'], queryFn: () => api.get<any[]>('/api/devices'), refetchInterval: 30_000 });
  const sites = useSites().data ?? [];
  const save = useSave({ invalidate: ['devices'], success: 'Saved' });
  const [users, setUsers] = useState<any>(null);
  const [add, setAdd] = useState(false);
  const [sn, setSn] = useState('');
  return (
    <div className="space-y-4">
      <PageHeader title="Attendance devices" subtitle="eSSL face machines push punches to this server (ADMS)" actions={<button className="btn-secondary" onClick={() => setAdd(true)}>Add by serial no.</button>} />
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
                <Field label="Site"><select className="input" value={d.site_id ?? ''} onChange={(e) => save.mutate({ method: 'put', url: `/api/devices/${d.id}`, body: { site_id: e.target.value || null } })}><option value="">— choose site —</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn-secondary btn-sm" onClick={() => save.mutate({ method: 'post', url: `/api/devices/${d.id}/command`, body: { kind: 'pull_logs' } })}><Download className="h-3.5 w-3.5" /> Pull old logs</button>
                <button className="btn-secondary btn-sm" onClick={() => save.mutate({ method: 'post', url: `/api/devices/${d.id}/command`, body: { kind: 'pull_users' } })}><Users className="h-3.5 w-3.5" /> Read user list</button>
                <button className="btn-secondary btn-sm" disabled={!d.site_id} onClick={() => save.mutate({ method: 'post', url: `/api/devices/${d.id}/command`, body: { kind: 'push_names' } })}><Upload className="h-3.5 w-3.5" /> Send worker names</button>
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
    </div>
  );
}

function DeviceUsers({ device, onClose }: { device: any; onClose: () => void }) {
  const { data } = useQuery({ queryKey: ['device-users', device.id], queryFn: () => api.get<any[]>(`/api/devices/${device.id}/users`) });
  return (
    <Modal open onClose={onClose} title={`Users on ${device.name || device.serial_no}`} size="lg">
      {!data ? <Loading /> : !data.length ? <p className="text-sm text-slate-500">No list yet. Tap “Read user list” and wait a minute.</p> : (
        <table className="w-full text-sm"><thead><tr><th className="th">ID</th><th className="th">Name on device</th><th className="th">Worker</th></tr></thead>
          <tbody>{data.map((u) => <tr key={u.pin}><td className="td">{u.pin}</td><td className="td">{u.name}</td><td className="td">{u.worker_name ? `${u.worker_name} (${u.worker_code})` : <span className="text-amber-700">not linked</span>}</td></tr>)}</tbody>
        </table>
      )}
    </Modal>
  );
}
