import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileText, Pencil, Printer, ScanFace, Trash2 } from 'lucide-react';
import { fmtDate, fmtHours, money } from '@afb/shared';
import { api, qs, useSave } from '@/lib/api';
import { fileUrl, presetRange, useCan, useIsAdmin } from '@/lib/hooks';
import { FaceRegister } from '@/components/FaceRegister';
import { ImagePick } from '@/components/Upload';
import { Badge, Confirm, Loading, Modal, PageHeader, Stat } from '@/components/ui';

const KIND: Record<string, string> = { aadhaar_front: 'Aadhaar front', aadhaar_back: 'Aadhaar back', pan: 'PAN card', police_stamp: 'Police stamped form', election: 'Election card', license: 'Driving licence', photo: 'Photo', other: 'Document' };

export default function WorkerView() {
  const { id } = useParams();
  const nav = useNavigate();
  const can = useCan();
  const isAdmin = useIsAdmin();
  const { data: w, refetch } = useQuery({ queryKey: ['worker', id], queryFn: () => api.get<any>(`/api/workers/${id}`) });
  const range = presetRange('month');
  const att = useQuery({ queryKey: ['register', id, range], queryFn: () => api.get<any[]>(`/api/attendance/register${qs({ ...range, worker_id: id })}`) });
  const [face, setFace] = useState(false);
  const [addDoc, setAddDoc] = useState<string | null>(null);
  const [docLabel, setDocLabel] = useState('');
  const [del, setDel] = useState(false);
  const [delDevice, setDelDevice] = useState(true);
  const [rmDev, setRmDev] = useState(false);
  const save = useSave({ invalidate: ['worker', 'workers'] });
  if (!w) return <Loading />;
  const r = att.data?.[0];
  const row = (label: string, v: unknown) => (v ? <div className="flex gap-3 border-t border-line py-1.5 text-sm first:border-0"><span className="w-40 shrink-0 text-slate-500">{label}</span><span className="min-w-0 break-words">{String(v)}</span></div> : null);
  const person = (n?: string, m?: string) => [n, m].filter(Boolean).join(' — ');
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="card flex flex-wrap items-center gap-4 p-4">
        {w.photo_file ? <img src={fileUrl(w.photo_file)} className="h-20 w-20 rounded-full object-cover" alt="" /> : <span className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-200 text-2xl font-bold">{w.name[0]}</span>}
        <div className="min-w-0 flex-1">
          <div className="text-lg font-bold">{w.name}</div>
          <div className="text-sm text-slate-500">{w.code}{w.device_pin ? ` · Device ID ${w.device_pin}` : ' · no device ID'} · {w.mobile ?? ''}</div>
          <div className="mt-1 flex flex-wrap gap-1.5"><Badge status={w.status} /><Badge>Police: {w.police_status}</Badge>{w.has_face ? <Badge className="!bg-brand-50 !text-brand-800">Face registered</Badge> : <Badge>No face</Badge>}</div>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {can('write') && <Link to={`/workers/${w.id}/edit`} className="btn-secondary"><Pencil className="h-4 w-4" /> Edit</Link>}
          {can('write') && <button className="btn-secondary" onClick={() => setFace(true)}><ScanFace className="h-4 w-4" /> {w.has_face ? 'Re-register face' : 'Register face'}</button>}
          <Link to={`/workers/${w.id}/police-form?photo=1`} className="btn-primary"><Printer className="h-4 w-4" /> Police form</Link>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Days this month" value={r?.total.days ?? 0} />
        <Stat label="Hours this month" value={fmtHours(r?.total.hours ?? 0)} />
        <Stat label={isAdmin ? 'Earned this month' : 'Rate'} value={isAdmin ? money(r?.total.amount ?? 0) : w.rate_type} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-4">
          <div className="mb-2 font-semibold">Work</div>
          {row('Site', w.site?.name)}
          {row('Company', w.site?.company_name)}
          {row('Agency', w.agency?.name ?? 'Direct')}
          {row('Type of work', [w.work_type, w.work_division].filter(Boolean).join(' / '))}
          {row('Employment', w.employment_type === 'permanent' ? 'Permanent' : 'Contract based')}
          {row('Pay', `${isAdmin ? `₹${Number(w.rate)} per ${w.rate_type}` : `per ${w.rate_type}`} · paid to ${w.pay_to}`)}
          {row('Joined', fmtDate(w.joined_on))}
          {row('Left', fmtDate(w.left_on))}
        </div>
        <div className="card p-4">
          <div className="mb-2 font-semibold">Identity & contacts</div>
          {row('Aadhaar', w.aadhaar_no)}
          {row('PAN', w.pan_no)}
          {row('Election card', w.election_card_no)}
          {row('Driving licence', w.driving_license_no)}
          {row('Surat address', w.surat_address)}
          {row('Native address', [w.native_address, w.native_village, w.native_district, w.native_state].filter(Boolean).join(', '))}
          {row('Home police station', [w.native_police_station, w.native_police_phone].filter(Boolean).join(' — '))}
          {row('Sarpanch', person(w.sarpanch_name, w.sarpanch_mobile))}
          {row('Relatives', [person(w.relative1_name, w.relative1_mobile), person(w.relative2_name, w.relative2_mobile)].filter(Boolean).join(' · '))}
          {row('Landlord', person(w.landlord_name, w.landlord_mobile))}
          {row('Known in Surat', [person(w.acquaintance1_name, w.acquaintance1_mobile), person(w.acquaintance2_name, w.acquaintance2_mobile)].filter(Boolean).join(' · '))}
        </div>
      </div>

      <div className="card p-4">
        <PageHeader title={<span className="text-base">Documents</span>} actions={can('write') && <button className="btn-secondary btn-sm" onClick={() => { setAddDoc(''); setDocLabel(''); }}>+ Add photo / document</button>} />
        {!w.documents.length && <p className="text-sm text-slate-500">No documents yet.</p>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {w.documents.map((d: any) => (
            <div key={d.id} className="relative">
              <a href={fileUrl(d.file_key)} target="_blank" rel="noreferrer" className="block h-28 overflow-hidden rounded-lg bg-slate-100">
                {d.file_key.endsWith('.pdf') ? <span className="flex h-full items-center justify-center"><FileText className="h-8 w-8 text-slate-500" /></span> : <img src={fileUrl(d.file_key)} className="h-full w-full object-cover" alt="" loading="lazy" />}
              </a>
              <div className="mt-1 truncate text-xs">{d.label || KIND[d.kind]}</div>
              {can('write') && <button className="absolute right-1 top-1 rounded-full bg-white/90 p-1" onClick={() => save.mutate({ method: 'del', url: `/api/workers/${w.id}/documents/${d.id}` })} aria-label="Delete"><Trash2 className="h-3.5 w-3.5 text-red-600" /></button>}
            </div>
          ))}
        </div>
      </div>

      {r && r.days.length > 0 && (
        <div className="card overflow-x-auto">
          <div className="px-4 pt-3 font-semibold">This month</div>
          <table className="w-full"><thead><tr><th className="th">Date</th><th className="th">In</th><th className="th">Out</th><th className="th text-right">Hours</th></tr></thead>
            <tbody>{r.days.map((d: any) => <tr key={d.date}><td className="td">{fmtDate(d.date)}</td><td className="td">{d.first ?? '—'}</td><td className="td">{d.last ?? (d.missingOut ? <span className="text-amber-700">missing</span> : '—')}</td><td className="td text-right tabular-nums">{fmtHours(d.hours)}{d.overridden ? ' *' : ''}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <div className="flex flex-wrap gap-2">
          {w.device_pin && <button className="btn-secondary" onClick={() => setRmDev(true)}>Remove ID {w.device_pin} from machines</button>}
          <button className="btn-danger" onClick={() => setDel(true)}><Trash2 className="h-4 w-4" /> Delete worker</button>
        </div>
      )}

      <FaceRegister workerId={w.id} open={face} onClose={() => setFace(false)} onDone={() => refetch()} />
      <Modal open={addDoc !== null} onClose={() => setAddDoc(null)} title="Add photo / document" footer={<>
        <button className="btn-secondary" onClick={() => setAddDoc(null)}>Cancel</button>
        <button className="btn-primary" disabled={!addDoc || save.isPending} onClick={() => save.mutate({ method: 'post', url: `/api/workers/${w.id}/documents`, body: { kind: 'other', label: docLabel, file: addDoc } }, { onSuccess: () => setAddDoc(null) })}>Upload</button>
      </>}>
        <input className="input mb-3" placeholder="Label, e.g. Bank passbook" value={docLabel} onChange={(e) => setDocLabel(e.target.value)} />
        <ImagePick label="File" pdf value={addDoc} onChange={(v) => setAddDoc(v)} />
      </Modal>
      <Modal open={del} onClose={() => setDel(false)} title="Delete this worker?" footer={<>
        <button className="btn-secondary" onClick={() => setDel(false)}>Cancel</button>
        <button className="btn-danger" disabled={save.isPending} onClick={() => save.mutate({ method: 'del', url: `/api/workers/${w.id}${delDevice && w.device_pin ? '?device=1' : ''}` }, { onSuccess: () => nav('/workers') })}>Delete</button>
      </>}>
        <p className="text-sm text-slate-600">Only possible if there is no attendance or payment — otherwise set status to <b>Left</b> (and use “Remove from machines”).</p>
        {w.device_pin && <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={delDevice} onChange={(e) => setDelDevice(e.target.checked)} /><span>Also remove ID <b>{w.device_pin}</b> from both attendance machines. Their face / finger on the machine is deleted too and must be enrolled again if they come back.</span></label>}
      </Modal>
      <Confirm open={rmDev} onClose={() => setRmDev(false)} danger title={`Remove ID ${w.device_pin} from machines?`} text="The worker stays in the app with all attendance. On both machines this ID, its face and finger are deleted; they can no longer punch there." confirmText="Remove" onConfirm={() => save.mutate({ method: 'post', url: `/api/workers/${w.id}/remove-from-devices` })} />
    </div>
  );
}
