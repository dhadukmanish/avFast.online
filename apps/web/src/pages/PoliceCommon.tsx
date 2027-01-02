import { useEffect, useState, type ReactNode } from 'react';
import { useAgencies, useIsAdmin } from '@/lib/hooks';
import { useSave } from '@/lib/api';
import { Field, Modal, Spinner, cx } from '@/components/ui';
import { ROWS1, ROWS2 } from './PoliceForm';
import { VoiceInput, hasVoice, useVoiceLang } from '@/components/VoiceInput';

/** Form row with the same Gujarati + English words as the printed police form (kept outside the dialog so inputs keep focus). */
function Row({ n, children, note }: { n: string; children: ReactNode; note?: string }) {
  const r = [...ROWS1, ...ROWS2].find((x) => x[0] === n)!;
  return (
    <div className="grid gap-2 border-t border-slate-200 py-3 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="flex gap-2">
        <span className="h-fit shrink-0 rounded bg-brand-600 px-1.5 py-0.5 text-xs font-bold text-white">{r[0]}</span>
        <div className="text-[13px] leading-snug"><div className="font-semibold text-slate-800">{r[1]}</div><div className="text-xs text-slate-500">{r[2]}</div></div>
      </div>
      <div className="space-y-2">{children}{note && <div className="text-[11px] text-slate-500">{note}</div>}</div>
    </div>
  );
}

const EMPTY = {
  police_company: '', work_text: '', employment_type: '', pay_scale: '',
  landlord_name: '', landlord_mobile: '', acquaintance1_name: '', acquaintance1_mobile: '', acquaintance2_name: '', acquaintance2_mobile: '',
};
type D = typeof EMPTY;

/**
 * Police form details common to all workers of an agency. Saved once on the agency and shown on the form of every
 * worker of that agency (now and later); change it here and every form changes. A worker's own value, if filled, wins.
 */
export function PoliceCommonDialog({ defaultAgency, counts, onClose }: { defaultAgency: string; counts: Map<string, number>; onClose: () => void }) {
  const agencies = useAgencies().data ?? [];
  const admin = useIsAdmin();
  const withWorkers = agencies.filter((a) => counts.has(a.id));
  const [agencyId, setAgencyId] = useState(defaultAgency || withWorkers[0]?.id || '');
  const agency = agencies.find((a) => a.id === agencyId) as (typeof agencies)[number] & { police_defaults?: Partial<D> } | undefined;
  const [f, setF] = useState<D>(EMPTY);
  const [ag, setAg] = useState({ contact_person: '', mobile: '', address: '', license_no: '' });
  const [clear, setClear] = useState(false);
  useEffect(() => {
    setF({ ...EMPTY, ...(agency?.police_defaults ?? {}) });
    setAg({ contact_person: agency?.contact_person ?? '', mobile: agency?.mobile ?? '', address: agency?.address ?? '', license_no: agency?.license_no ?? '' });
    setClear(false);
  }, [agencyId, agency?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useSave<{ message: string }>({ invalidate: ['agencies', 'worker', 'workers'], onSuccess: (r) => { alert(r.message); onClose(); } });
  const [lang, setLang] = useVoiceLang();
  const inp = (k: keyof D, ph = '', tel = false) => <VoiceInput lang={tel ? 'en-IN' : lang} tel={tel} placeholder={ph} value={f[k]} onChange={(v) => setF((p) => ({ ...p, [k]: v }))} />;
  const agInp = (k: keyof typeof ag, ph: string, tel = false) => <VoiceInput lang={tel ? 'en-IN' : lang} tel={tel} placeholder={ph} value={ag[k]} disabled={!admin} onChange={(v) => setAg((p) => ({ ...p, [k]: v }))} />;
  const submit = () => agency && save.mutate({ method: 'put', url: `/api/agencies/${agency.id}/police`, body: { defaults: f, agency: admin ? ag : undefined, clear_workers: clear } });
  return (
    <Modal open onClose={onClose} size="xl" title={<span>Police form — agency details <span className="text-sm font-normal text-white/80">· same for every worker of the agency</span></span>} footer={<>
      <button className="btn-secondary mr-auto" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!agency || save.isPending} onClick={submit}>{save.isPending && <Spinner />} Save for {agency ? `all ${counts.get(agency.id) ?? 0}+ workers of ${agency.name}` : '…'}</button>
    </>}>
      <Field label="Agency">
        <select className="input text-base font-semibold" value={agencyId} onChange={(e) => setAgencyId(e.target.value)}>
          {!agencyId && <option value="">Select…</option>}
          {withWorkers.map((a) => <option key={a.id} value={a.id}>{a.name} · {counts.get(a.id)} worker(s)</option>)}
        </select>
      </Field>
      {hasVoice && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">
          <span>🎤 Tap the mic in a box and speak. Speak in:</span>
          <span className="inline-flex overflow-hidden rounded-md text-xs font-semibold ring-1 ring-sky-300">
            {(['gu-IN', 'en-IN'] as const).map((l) => <button key={l} type="button" className={cx('px-2.5 py-1', lang === l ? 'bg-sky-600 text-white' : 'bg-white text-sky-800')} onClick={() => setLang(l)}>{l === 'gu-IN' ? 'ગુજરાતી' : 'English'}</button>)}
          </span>
          <span className="text-sky-700">Mobile numbers: say the digits — only numbers are kept.</span>
        </div>
      )}
      <p className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900">Fill once — it shows on the police form of <b>every worker of this agency</b>, also workers added later. Change it here and all forms change. Leave a box blank to use the worker's own detail.</p>
      {agency && (
        <div className="mt-2">
          <Row n="2." note="Blank → the site's company.">{inp('police_company', 'e.g. Gujarat J H M Hotel Pvt. Ltd.')}</Row>
          <Row n="3." note="Blank → the worker's work type.">{inp('work_text', 'e.g. Civil work / Shuttering')}</Row>
          <Row n="4.">
            <div className="flex flex-wrap items-center gap-4">
              {([['', "Worker's own"], ['permanent', 'કાયમી / Permanent'], ['contract', 'કૉન્ટ્રાક્ટ આધરીત / Contract based']] as const).map(([v, l]) => (
                <label key={v} className={cx('flex items-center gap-1.5 text-sm', f.employment_type === v && 'font-semibold')}><input type="radio" name="emp" checked={f.employment_type === v} onChange={() => setF((p) => ({ ...p, employment_type: v }))} /> {l}</label>
              ))}
            </div>
          </Row>
          <Row n="5." note="Blank → the worker's rate (₹ per day / hour).">
            {inp('pay_scale', 'e.g. Roj Upar')}
            <div className="flex flex-wrap gap-1.5">{['Roj Upar', 'Kalak Upar', 'Mahine Upar', 'Kaam Upar'].map((x) => <button key={x} type="button" className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold hover:bg-slate-200" onClick={() => setF((p) => ({ ...p, pay_scale: x }))}>{x}</button>)}</div>
          </Row>
          <Row n="6." note={admin ? `Saved in the agency master of ${agency.name}.` : 'Only admin can change these.'}>
            <div className="grid gap-2 sm:grid-cols-2">{agInp('contact_person', 'Contact person')}{agInp('mobile', 'Mobile', true)}</div>
            {agInp('address', 'Address')}
          </Row>
          <Row n="7.">{agInp('license_no', 'Registration / licence no.')}</Row>
          <Row n="E."><div className="grid gap-2 sm:grid-cols-2">{inp('landlord_name', 'Name')}{inp('landlord_mobile', 'Mobile', true)}</div></Row>
          <Row n="F.">
            <div className="grid gap-2 sm:grid-cols-2">{inp('acquaintance1_name', '1st name')}{inp('acquaintance1_mobile', '1st mobile', true)}</div>
            <div className="grid gap-2 sm:grid-cols-2">{inp('acquaintance2_name', '2nd name')}{inp('acquaintance2_mobile', '2nd mobile', true)}</div>
          </Row>
          <label className="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <input type="checkbox" className="mt-0.5" checked={clear} onChange={(e) => setClear(e.target.checked)} />
            <span>Also remove the workers' <b>own</b> values for the rows filled above, so this agency value shows for <b>all</b> its workers. (Leave unticked to keep a worker's own landlord, pay scale…)</span>
          </label>
        </div>
      )}
    </Modal>
  );
}
