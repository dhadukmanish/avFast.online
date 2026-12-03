import { useState } from 'react';
import { Crosshair, Pencil, Plus } from 'lucide-react';
import { useSave } from '@/lib/api';
import { useClients, useCompanies, useIsAdmin, useSites, type Site } from '@/lib/hooks';
import { toast } from '@/lib/store';
import { Badge, Empty, Field, Loading, Modal, PageHeader, Spinner, Switch } from '@/components/ui';

const BLANK = { name: '', company_id: '', client_id: '', address: '', city: '', police_station: '', contact_person: '', contact_mobile: '', latitude: '', longitude: '', geofence_m: '300', is_active: true };

export default function Sites() {
  const { data, isLoading } = useSites(true);
  const isAdmin = useIsAdmin();
  const [edit, setEdit] = useState<(typeof BLANK & { id?: string }) | null>(null);
  const open = (s?: Site) => setEdit(s ? { id: s.id, name: s.name, company_id: s.company_id ?? '', client_id: (s as any).client_id ?? '', address: s.address ?? '', city: s.city ?? '', police_station: s.police_station ?? '', contact_person: s.contact_person ?? '', contact_mobile: s.contact_mobile ?? '', latitude: s.latitude == null ? '' : String(s.latitude), longitude: s.longitude == null ? '' : String(s.longitude), geofence_m: String(s.geofence_m), is_active: s.is_active } : { ...BLANK });
  return (
    <div>
      <PageHeader title="Sites" actions={isAdmin && <button className="btn-primary" onClick={() => open()}><Plus className="h-4 w-4" /> Add site</button>} />
      {isLoading ? <Loading /> : !data?.length ? <div className="card"><Empty title="No sites" /></div> : (
        <div className="card divide-y divide-line">
          {data.map((s) => (
            <div key={s.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{s.name} {!s.is_active && <Badge>inactive</Badge>}</div>
                <div className="truncate text-xs text-slate-500">{[s.company_name, s.client_name, s.address, s.contact_person && `${s.contact_person} ${s.contact_mobile ?? ''}`, s.latitude != null ? `GPS ±${s.geofence_m} m` : 'no GPS'].filter(Boolean).join(' · ')}</div>
              </div>
              <span className="text-xs text-slate-500">{s.workers} workers</span>
              {isAdmin && <button className="btn-ghost btn-sm" onClick={() => open(s)} aria-label="Edit"><Pencil className="h-4 w-4" /></button>}
            </div>
          ))}
        </div>
      )}
      {edit && <SiteForm value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function SiteForm({ value, onClose }: { value: typeof BLANK & { id?: string }; onClose: () => void }) {
  const [f, setF] = useState(value);
  const companies = useCompanies().data ?? [];
  const clients = useClients().data ?? [];
  const save = useSave({ invalidate: ['sites'], success: 'Saved', onSuccess: onClose });
  const set = (k: keyof typeof BLANK) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const here = () => navigator.geolocation?.getCurrentPosition((p) => setF((x) => ({ ...x, latitude: p.coords.latitude.toFixed(6), longitude: p.coords.longitude.toFixed(6) })), () => toast.error('Could not get location'), { enableHighAccuracy: true });
  const { id, ...rest } = f;
  const body = { ...rest, company_id: rest.company_id || null, client_id: rest.client_id || null, geofence_m: Number(rest.geofence_m) || 300 };
  return (
    <Modal size="lg" open onClose={onClose} title={id ? 'Edit site' : 'New site'} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!f.name || save.isPending} onClick={() => save.mutate({ method: id ? 'put' : 'post', url: id ? `/api/sites/${id}` : '/api/sites', body })}>{save.isPending && <Spinner />} Save</button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Site name" required className="sm:col-span-2"><input className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="Company"><select className="input" value={f.company_id} onChange={set('company_id')}><option value="">—</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Client"><select className="input" value={f.client_id} onChange={set('client_id')}><option value="">—</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Site address" className="sm:col-span-2"><textarea className="input" rows={2} value={f.address} onChange={set('address')} /></Field>
        <Field label="City"><input className="input" value={f.city} onChange={set('city')} /></Field>
        <Field label="Police station (site area)"><input className="input" value={f.police_station} onChange={set('police_station')} /></Field>
        <Field label="Site contact person"><input className="input" value={f.contact_person} onChange={set('contact_person')} /></Field>
        <Field label="Contact mobile"><input className="input" inputMode="tel" value={f.contact_mobile} onChange={set('contact_mobile')} /></Field>
        <div className="grid grid-cols-[1fr_1fr_90px] gap-2 sm:col-span-2">
          <Field label="Latitude"><input className="input" inputMode="decimal" value={f.latitude} onChange={set('latitude')} /></Field>
          <Field label="Longitude"><input className="input" inputMode="decimal" value={f.longitude} onChange={set('longitude')} /></Field>
          <Field label="Radius m"><input className="input" inputMode="numeric" value={f.geofence_m} onChange={set('geofence_m')} /></Field>
        </div>
        <button type="button" className="btn-secondary" onClick={here}><Crosshair className="h-4 w-4" /> Use my current location</button>
        <Switch checked={f.is_active} onChange={(v) => setF((p) => ({ ...p, is_active: v }))} label="Active" />
      </div>
    </Modal>
  );
}
