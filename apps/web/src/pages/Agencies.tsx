import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Users } from 'lucide-react';
import { useSave } from '@/lib/api';
import { useAgencies, useIsAdmin, useWorkTypes, type Agency } from '@/lib/hooks';
import { ImagePick } from '@/components/Upload';
import { Badge, Empty, Field, Loading, Modal, PageHeader, SearchBox, Spinner, Switch } from '@/components/ui';

export const AGENCY_BLANK = { name: '', contact_person: '', mobile: '', address: '', gst_no: '', pan_no: '', license_no: '', license_file: null as string | null, contract_type: 'attendance', bank_name: '', account_no: '', ifsc_code: '', is_active: true, work_type_ids: [] as number[] };

export default function Agencies() {
  const { data, isLoading } = useAgencies();
  const isAdmin = useIsAdmin();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<(typeof AGENCY_BLANK & { id?: string }) | null>(null);
  const list = (data ?? []).filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase()));
  const open = (a?: Agency) => setEdit(a ? { ...AGENCY_BLANK, ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v ?? (k === 'license_file' ? null : '')])), work_type_ids: a.work_types.map((t) => t.id) } as any : { ...AGENCY_BLANK });
  return (
    <div>
      <PageHeader title="Agencies" subtitle="Labour contractors / recruitment agencies" actions={isAdmin && <button className="btn-primary" onClick={() => open()}><Plus className="h-4 w-4" /> Add agency</button>} />
      <SearchBox value={q} onChange={setQ} className="mb-3" />
      {isLoading ? <Loading /> : !list.length ? <div className="card"><Empty icon={<Users className="h-10 w-10" />} title="No agencies" /></div> : (
        <div className="card divide-y divide-line">
          {list.map((a) => (
            <div key={a.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{a.name} {a.contract_type === 'lumpsum' && <Badge className="!bg-amber-50 !text-amber-800">Lumpsum</Badge>}</div>
                <div className="truncate text-xs text-slate-500">{[a.contact_person, a.mobile, a.work_types.map((t) => t.name).join(', '), a.license_no ? `Licence ${a.license_no}` : 'no licence no.'].filter(Boolean).join(' · ')}</div>
              </div>
              <Link to={`/workers`} className="text-xs text-slate-500">{a.workers} workers</Link>
              {isAdmin && <button className="btn-ghost btn-sm" onClick={() => open(a)} aria-label="Edit"><Pencil className="h-4 w-4" /></button>}
            </div>
          ))}
        </div>
      )}
      {edit && <AgencyForm value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

export function AgencyForm({ value, onClose }: { value: typeof AGENCY_BLANK & { id?: string }; onClose: () => void }) {
  const [f, setF] = useState(value);
  const types = useWorkTypes().data ?? [];
  const save = useSave({ invalidate: ['agencies'], success: 'Saved', onSuccess: onClose });
  const set = (k: keyof typeof AGENCY_BLANK) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const { id, ...body } = f as any;
  for (const k of ['workers', 'work_types', 'created_at', 'ac_id']) delete body[k];
  return (
    <Modal size="lg" open onClose={onClose} title={f.id ? 'Edit agency' : 'New agency'} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!f.name || save.isPending} onClick={() => save.mutate({ method: id ? 'put' : 'post', url: id ? `/api/agencies/${id}` : '/api/agencies', body })}>{save.isPending && <Spinner />} Save</button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Agency name" required className="sm:col-span-2"><input className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="Contact person"><input className="input" value={f.contact_person} onChange={set('contact_person')} /></Field>
        <Field label="Mobile"><input className="input" inputMode="tel" value={f.mobile} onChange={set('mobile')} /></Field>
        <Field label="Address" className="sm:col-span-2"><textarea className="input" rows={2} value={f.address} onChange={set('address')} /></Field>
        <Field label="How they are paid"><select className="input" value={f.contract_type} onChange={set('contract_type')}><option value="attendance">By attendance (hours / days × rate)</option><option value="lumpsum">Lumpsum work (work bills)</option></select></Field>
        <Field label="Licence / registration no." hint="Printed on police form row 7"><input className="input" value={f.license_no} onChange={set('license_no')} /></Field>
        <Field label="GST no."><input className="input" value={f.gst_no} onChange={set('gst_no')} /></Field>
        <Field label="PAN"><input className="input" value={f.pan_no} onChange={set('pan_no')} /></Field>
        <div className="sm:col-span-2">
          <span className="label">Work types</span>
          <div className="flex flex-wrap gap-1.5">{types.map((t) => {
            const on = f.work_type_ids.includes(t.id);
            return <button type="button" key={t.id} className={on ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => setF((p) => ({ ...p, work_type_ids: on ? p.work_type_ids.filter((x) => x !== t.id) : [...p.work_type_ids, t.id] }))}>{t.name}</button>;
          })}</div>
        </div>
        <ImagePick label="Licence proof" pdf value={f.license_file} onChange={(v) => setF((p) => ({ ...p, license_file: v }))} />
        <div className="grid gap-3">
          <Field label="Bank"><input className="input" value={f.bank_name} onChange={set('bank_name')} /></Field>
          <Field label="Account no."><input className="input" value={f.account_no} onChange={set('account_no')} /></Field>
          <Field label="IFSC"><input className="input" value={f.ifsc_code} onChange={set('ifsc_code')} /></Field>
        </div>
        <Switch checked={f.is_active} onChange={(v) => setF((p) => ({ ...p, is_active: v }))} label="Active" />
      </div>
    </Modal>
  );
}
