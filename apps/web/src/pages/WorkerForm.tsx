import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ChevronLeft, ChevronRight, LayoutList, Wand2 } from 'lucide-react';
import { api, errText } from '@/lib/api';
import { toast, useSite } from '@/lib/store';
import { useAgencies, useMainSite, useWorkTypes, useIsAdmin } from '@/lib/hooks';
import { DateInput } from '@/components/DateInput';
import { ImagePick } from '@/components/Upload';
import { Field, Loading, Spinner, cx } from '@/components/ui';

const EMPTY = {
  name: '', father_name: '', gender: 'male', dob: '', mobile: '', photo_file: null as string | null, surat_address: '',
  site_id: '', agency_id: '', work_type_id: '', work_division: '', employment_type: 'contract', device_pin: '', joined_on: '',
  pay_to: 'agency', rate_type: 'hour', rate: '', pay_scale: '',
  aadhaar_no: '', pan_no: '', driving_license_no: '', election_card_no: '',
  native_address: '', native_village: '', native_district: '', native_state: '', native_police_station: '', native_police_phone: '',
  sarpanch_name: '', sarpanch_mobile: '', relative1_name: '', relative1_mobile: '', relative2_name: '', relative2_mobile: '',
  landlord_name: '', landlord_mobile: '', acquaintance1_name: '', acquaintance1_mobile: '', acquaintance2_name: '', acquaintance2_mobile: '',
  bank_name: '', account_no: '', ifsc_code: '', upi_id: '', status: 'active', police_status: 'pending', notes: '',
};
type Form = typeof EMPTY;
const DOCS = [
  { kind: 'aadhaar_front', label: 'Aadhaar — front' },
  { kind: 'aadhaar_back', label: 'Aadhaar — back' },
  { kind: 'pan', label: 'PAN card' },
  { kind: 'election', label: 'Election card' },
  { kind: 'license', label: 'Driving licence' },
] as const;
type DocKind = (typeof DOCS)[number]['kind'];

// Colour per step: title bar, step dot and ring (full class names so Tailwind keeps them).
const TONES = [
  { bar: 'bg-brand-600', dot: 'bg-brand-600', ring: 'ring-brand-200', text: 'text-brand-700' },
  { bar: 'bg-sky-600', dot: 'bg-sky-600', ring: 'ring-sky-200', text: 'text-sky-700' },
  { bar: 'bg-emerald-600', dot: 'bg-emerald-600', ring: 'ring-emerald-200', text: 'text-emerald-700' },
  { bar: 'bg-amber-600', dot: 'bg-amber-600', ring: 'ring-amber-200', text: 'text-amber-700' },
  { bar: 'bg-violet-600', dot: 'bg-violet-600', ring: 'ring-violet-200', text: 'text-violet-700' },
  { bar: 'bg-rose-600', dot: 'bg-rose-600', ring: 'ring-rose-200', text: 'text-rose-700' },
  { bar: 'bg-teal-600', dot: 'bg-teal-600', ring: 'ring-teal-200', text: 'text-teal-700' },
  { bar: 'bg-slate-700', dot: 'bg-slate-700', ring: 'ring-slate-300', text: 'text-slate-700' },
];

function Section({ title, sub, children, open, tone = 0 }: { title: string; sub?: string; children: ReactNode; open?: boolean; tone?: number }) {
  const t = TONES[tone % TONES.length];
  return (
    <details className="card group overflow-hidden" open={open}>
      <summary className={cx('flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-white', t.bar)}>
        <span><span className="font-semibold">{title}</span>{sub && <span className="block text-xs text-white/80">{sub}</span>}</span>
        <ChevronDown className="h-4 w-4 text-white/90 transition group-open:rotate-180" />
      </summary>
      <div className="grid gap-3 px-4 py-4 sm:grid-cols-2">{children}</div>
    </details>
  );
}

export default function WorkerForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const headerSite = useSite((s) => s.siteId);
  const mainSiteId = useMainSite()?.id ?? '';
  const isAdmin = useIsAdmin();
  const agencies = useAgencies().data ?? [];
  const workTypes = useWorkTypes();
  const existing = useQuery({ queryKey: ['worker', id], queryFn: () => api.get<any>(`/api/workers/${id}`), enabled: !!id });
  const [sp] = useSearchParams();
  // From Attendance → Unlinked IDs: device ID, the name typed on the machine and the site come pre-filled.
  const [f, setF] = useState<Form>({ ...EMPTY, site_id: sp.get('site') || mainSiteId || headerSite, device_pin: sp.get('pin') ?? '', name: sp.get('name') ?? '' });
  const [docs, setDocs] = useState<Partial<Record<DocKind, string | null>>>({});
  const [busy, setBusy] = useState(false);
  const [newType, setNewType] = useState('');
  const [mode, setMode] = useState<'wizard' | 'all'>(() => { try { return (localStorage.getItem('workerFormMode') as 'all') || 'wizard'; } catch { return 'wizard'; } });
  const [step, setStep] = useState(0);
  const pickMode = (m: 'wizard' | 'all') => { setMode(m); try { localStorage.setItem('workerFormMode', m); } catch { /* ignore */ } };

  useEffect(() => {
    const w = existing.data;
    if (!w) return;
    const next = { ...EMPTY } as Record<string, unknown>;
    for (const k of Object.keys(EMPTY)) next[k] = w[k] ?? (k === 'photo_file' ? null : '');
    next.rate = w.rate ? String(Number(w.rate)) : '';
    next.work_type_id = w.work_type_id ? String(w.work_type_id) : '';
    setF(next as Form);
    const d: Partial<Record<DocKind, string>> = {};
    for (const doc of w.documents ?? []) if (DOCS.some((x) => x.kind === doc.kind)) d[doc.kind as DocKind] = doc.file_key;
    setDocs(d);
  }, [existing.data]);

  const set = <K extends keyof Form>(k: K) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const inp = (k: keyof Form, label: string, props: Record<string, unknown> = {}) => (
    <Field label={label}><input className="input" value={String(f[k] ?? '')} onChange={set(k)} {...props} /></Field>
  );
  const pair = (n: keyof Form, m: keyof Form, label: string) => (
    <div className="grid grid-cols-[1fr_140px] gap-2 sm:col-span-2">
      {inp(n, `${label} — name`)}
      {inp(m, 'Mobile', { inputMode: 'tel', maxLength: 15 })}
    </div>
  );

  const addType = async () => {
    if (!newType.trim()) return;
    const t = await api.post<{ id: number }>('/api/work-types', { name: newType });
    await workTypes.refetch();
    setF((p) => ({ ...p, work_type_id: String(t.id) }));
    setNewType('');
  };

  const save = async () => {
    if (!f.name.trim()) return toast.error('Enter the worker name');
    if (!f.site_id && !mainSiteId) return toast.error('Set the site name in Settings first');
    setBusy(true);
    try {
      const body: Record<string, unknown> = { ...f, rate: f.rate === '' ? 0 : Number(f.rate), work_type_id: f.work_type_id ? Number(f.work_type_id) : null, agency_id: f.agency_id || null, site_id: f.site_id || mainSiteId || null };
      if (!isAdmin) delete body.rate;
      const w = id ? await api.put<{ id: string }>(`/api/workers/${id}`, body) : await api.post<{ id: string }>('/api/workers', body);
      const old: Record<string, string> = {};
      for (const doc of existing.data?.documents ?? []) old[doc.kind] = doc.id;
      for (const { kind } of DOCS) {
        const v = docs[kind];
        if (v && v.startsWith('data:')) await api.post(`/api/workers/${w.id}/documents`, { kind, file: v });
        else if (v === null && old[kind]) await api.del(`/api/workers/${w.id}/documents/${old[kind]}`);
      }
      qc.invalidateQueries({ queryKey: ['workers'] });
      qc.invalidateQueries({ queryKey: ['worker', w.id] });
      toast.success('Worker saved');
      nav(`/workers/${w.id}`, { replace: true });
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (id && !existing.data) return <Loading />;
  const agency = agencies.find((a) => a.id === f.agency_id);
  const steps: { title: string; short: string; sub: string; body: ReactNode }[] = [
    { title: '1. Worker', short: 'Worker', sub: 'Name, photo, Surat address, mobile', body: (<>
        <div className="flex gap-4 sm:col-span-2">
          <ImagePick label="Photo" value={f.photo_file} onChange={(v) => setF((p) => ({ ...p, photo_file: v }))} round className="shrink-0" />
          <div className="grid flex-1 gap-3">
            <Field label="Full name" required><input className="input" value={f.name} onChange={set('name')} autoFocus={!id} /></Field>
            {inp('father_name', "Father's name")}
          </div>
        </div>
        {inp('mobile', 'Mobile', { inputMode: 'tel', maxLength: 15 })}
        <div className="grid grid-cols-2 gap-2">
          <Field label="Gender"><select className="input" value={f.gender} onChange={set('gender')}><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></Field>
          <Field label="Birth date"><DateInput value={f.dob} onChange={(v) => setF((p) => ({ ...p, dob: v }))} /></Field>
        </div>
        <Field label="Address in Surat" className="sm:col-span-2"><textarea className="input" rows={2} value={f.surat_address} onChange={set('surat_address')} /></Field>
      </>) },
    { title: '2. Work', short: 'Work', sub: 'Agency, type of work, device ID', body: (<>
        <Field label="Agency / labour contractor"><select className="input" value={f.agency_id} onChange={(e) => setF((p) => ({ ...p, agency_id: e.target.value, pay_to: e.target.value ? p.pay_to : 'worker' }))}><option value="">Direct (no agency)</option>{agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <Field label="Type of work">
          <select className="input" value={f.work_type_id} onChange={set('work_type_id')}><option value="">Select…</option>{(workTypes.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <div className="mt-1 flex gap-1"><input className="input !py-1 text-xs" placeholder="New type, e.g. Mason" value={newType} onChange={(e) => setNewType(e.target.value)} /><button type="button" className="btn-secondary btn-sm" onClick={addType}>Add</button></div>
        </Field>
        {inp('work_division', 'Division / department')}
        <Field label="Employment"><select className="input" value={f.employment_type} onChange={set('employment_type')}><option value="contract">Contract based</option><option value="permanent">Permanent</option></select></Field>
        <Field label="Device ID (on eSSL machine)" hint="The number the worker is enrolled with on the face machine"><input className="input" inputMode="numeric" value={f.device_pin} onChange={set('device_pin')} /></Field>
        <Field label="Joined on"><DateInput value={f.joined_on} onChange={(v) => setF((p) => ({ ...p, joined_on: v }))} /></Field>
        {agency?.contract_type === 'lumpsum' && <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900 sm:col-span-2">This agency works on lumpsum (contract) — its payout comes from work bills, attendance is for record.</p>}
      </>) },
    { title: '3. Pay', short: 'Pay', sub: 'Hours × rate, or days × rate', body: (<>
        <Field label="Pay to"><select className="input" value={f.pay_to} onChange={set('pay_to')}><option value="agency" disabled={!f.agency_id}>Agency (in agency bill)</option><option value="worker">Worker directly</option></select></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Rate per"><select className="input" value={f.rate_type} onChange={set('rate_type')}><option value="hour">Hour</option><option value="day">Day</option></select></Field>
          {isAdmin ? <Field label="Rate ₹"><input className="input" inputMode="decimal" value={f.rate} onChange={set('rate')} /></Field> : <Field label="Rate ₹"><input className="input" disabled value="(admin sets)" /></Field>}
        </div>
        <Field label="Pay scale (printed on police form)" className="sm:col-span-2" hint={f.rate ? `e.g. ₹${f.rate} per ${f.rate_type}` : undefined}><input className="input" value={f.pay_scale} onChange={set('pay_scale')} placeholder={f.rate ? `₹${f.rate} per ${f.rate_type}` : ''} /></Field>
      </>) },
    { title: '4. Identity proof', short: 'Identity proof', sub: 'Aadhaar (front + back), PAN, election card, licence', body: (<>
        {inp('aadhaar_no', 'Aadhaar number', { inputMode: 'numeric', maxLength: 14 })}
        {inp('pan_no', 'PAN number', { maxLength: 10, style: { textTransform: 'uppercase' } })}
        {inp('election_card_no', 'Election card number')}
        {inp('driving_license_no', 'Driving licence number')}
        <div className="grid grid-cols-2 gap-3 sm:col-span-2 md:grid-cols-5">
          {DOCS.map((d) => <ImagePick key={d.kind} label={d.label} pdf value={docs[d.kind]} onChange={(v) => setDocs((p) => ({ ...p, [d.kind]: v }))} />)}
        </div>
        <p className="text-xs text-slate-500 sm:col-span-2">More photos / documents can be added on the worker page after saving.</p>
      </>) },
    { title: '5. Native place (home village)', short: 'Native place', sub: 'Police form row 10: A, B, C, D', body: (<>
        <Field label="Home address (village / city)" className="sm:col-span-2"><textarea className="input" rows={2} value={f.native_address} onChange={set('native_address')} /></Field>
        {inp('native_village', 'Village / city')}
        {inp('native_district', 'District')}
        {inp('native_state', 'State')}
        {inp('native_police_station', 'Police station of home area')}
        {inp('native_police_phone', 'Police station phone', { inputMode: 'tel' })}
        {pair('sarpanch_name', 'sarpanch_mobile', 'Sarpanch / Corporator')}
        {pair('relative1_name', 'relative1_mobile', 'Relative / neighbour 1')}
        {pair('relative2_name', 'relative2_mobile', 'Relative / neighbour 2')}
      </>) },
    { title: '6. In Surat', short: 'In Surat', sub: 'Police form E, F: landlord and two known persons', body: (<>
        {pair('landlord_name', 'landlord_mobile', 'Landlord / shelter provider')}
        {pair('acquaintance1_name', 'acquaintance1_mobile', 'Known person 1')}
        {pair('acquaintance2_name', 'acquaintance2_mobile', 'Known person 2')}
      </>) },
    { title: '7. Bank (direct payment)', short: 'Bank', sub: '', body: (<>
        {inp('bank_name', 'Bank')}
        {inp('account_no', 'Account number', { inputMode: 'numeric' })}
        {inp('ifsc_code', 'IFSC')}
        {inp('upi_id', 'UPI ID')}
      </>) },
    { title: '8. Status', short: 'Status', sub: '', body: (<>
        <Field label="Worker status"><select className="input" value={f.status} onChange={set('status')}><option value="active">Active</option><option value="left">Left</option></select></Field>
        <Field label="Police verification"><select className="input" value={f.police_status} onChange={set('police_status')}><option value="pending">Pending</option><option value="submitted">Submitted</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></Field>
        <Field label="Notes" className="sm:col-span-2"><textarea className="input" rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </>) },
  ];
  const goTo = (i: number) => {
    if (i > 0 && !f.name.trim()) { setStep(0); return toast.error('Enter the worker name'); }
    setStep(Math.max(0, Math.min(steps.length - 1, i)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const last = step === steps.length - 1;
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">{id ? 'Edit worker' : 'New worker'}</h1>
        <div className="inline-flex overflow-hidden rounded-lg text-xs font-semibold ring-1 ring-slate-300">
          <button type="button" onClick={() => pickMode('wizard')} className={cx('flex items-center gap-1 px-3 py-1.5', mode === 'wizard' ? 'bg-brand-600 text-white' : 'bg-white text-slate-600')}><Wand2 className="h-3.5 w-3.5" /> Step by step</button>
          <button type="button" onClick={() => pickMode('all')} className={cx('flex items-center gap-1 px-3 py-1.5', mode === 'all' ? 'bg-brand-600 text-white' : 'bg-white text-slate-600')}><LayoutList className="h-3.5 w-3.5" /> All on one page</button>
        </div>
      </div>

      {mode === 'all' ? <>
        <Section key={0} title={steps[0].title} sub={steps[0].sub || undefined} tone={0} open>{steps[0].body}</Section>
        <Section key={1} title={steps[1].title} sub={steps[1].sub || undefined} tone={1} open>{steps[1].body}</Section>
        <Section key={2} title={steps[2].title} sub={steps[2].sub || undefined} tone={2} open={!id}>{steps[2].body}</Section>
        <Section key={3} title={steps[3].title} sub={steps[3].sub || undefined} tone={3} >{steps[3].body}</Section>
        <Section key={4} title={steps[4].title} sub={steps[4].sub || undefined} tone={4} >{steps[4].body}</Section>
        <Section key={5} title={steps[5].title} sub={steps[5].sub || undefined} tone={5} >{steps[5].body}</Section>
        <Section key={6} title={steps[6].title} sub={steps[6].sub || undefined} tone={6} >{steps[6].body}</Section>
        <Section key={7} title={steps[7].title} sub={steps[7].sub || undefined} tone={7} >{steps[7].body}</Section>
      </> : (
        <>
          <ol className="card flex items-start gap-0 overflow-x-auto px-2 py-3">
            {steps.map((st, i) => {
              const t = TONES[i % TONES.length];
              const done = i < step;
              return (
                <li key={i} className="flex min-w-[64px] flex-1 flex-col items-center text-center">
                  <div className="flex w-full items-center">
                    <span className={cx('h-0.5 flex-1', i === 0 ? 'invisible' : i <= step ? t.dot : 'bg-slate-200')} />
                    <button type="button" onClick={() => goTo(i)} title={st.title}
                      className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition', i === step ? cx(t.dot, 'text-white ring-4', t.ring) : done ? cx(t.dot, 'text-white') : 'bg-slate-100 text-slate-500 hover:bg-slate-200')}>
                      {done ? <Check className="h-4 w-4" /> : i + 1}
                    </button>
                    <span className={cx('h-0.5 flex-1', i === steps.length - 1 ? 'invisible' : i < step ? TONES[(i + 1) % TONES.length].dot : 'bg-slate-200')} />
                  </div>
                  <span className={cx('mt-1 hidden text-[11px] font-semibold leading-tight sm:block', i === step ? t.text : 'text-slate-500')}>{st.short}</span>
                </li>
              );
            })}
          </ol>
          <div className="card overflow-hidden">
            <div className={cx('flex items-center justify-between gap-2 px-4 py-3 text-white', TONES[step % TONES.length].bar)}>
              <span><span className="font-semibold">{steps[step].title}</span>{steps[step].sub && <span className="block text-xs text-white/80">{steps[step].sub}</span>}</span>
              <span className="shrink-0 rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold">Step {step + 1} / {steps.length}</span>
            </div>
            <div className="grid gap-3 px-4 py-4 sm:grid-cols-2">{steps[step].body}</div>
          </div>
        </>
      )}

      <div className="safe-bottom sticky bottom-16 z-10 flex gap-2 rounded-lg bg-canvas/95 py-2 backdrop-blur lg:bottom-0">
        {mode === 'wizard' ? <>
          {step === 0 ? <button className="btn-secondary flex-1 sm:flex-none" onClick={() => nav(-1)}>Cancel</button>
            : <button className="btn-secondary flex-1 sm:flex-none" onClick={() => goTo(step - 1)}><ChevronLeft className="h-4 w-4" /> Back</button>}
          {!last && <button className="btn-secondary flex-1 sm:flex-none" onClick={save} disabled={busy} title="Save now — the other steps can be filled later">{busy && <Spinner />} Save now</button>}
          {last ? <button className="btn-primary flex-1" onClick={save} disabled={busy}>{busy && <Spinner />} Save worker</button>
            : <button className="btn-primary flex-1" onClick={() => goTo(step + 1)}>Next <ChevronRight className="h-4 w-4" /></button>}
        </> : <>
          <button className="btn-secondary flex-1 sm:flex-none" onClick={() => nav(-1)}>Cancel</button>
          <button className="btn-primary flex-1" onClick={save} disabled={busy}>{busy && <Spinner />} Save worker</button>
        </>}
      </div>
    </div>
  );
}
