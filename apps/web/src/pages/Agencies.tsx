import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api, errText } from '@/lib/api';
import { toast } from '@/lib/store';
import { useQueryClient } from '@tanstack/react-query';
import { BASES, UNITS, basisShort, num, type RateLine } from '@/lib/payout';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Users } from 'lucide-react';
import { useSave } from '@/lib/api';
import { useAgencies, usePerm, useSites, useWorkTypes, type Agency } from '@/lib/hooks';
import { ImagePick } from '@/components/Upload';
import { Badge, Empty, Field, Loading, Modal, PageHeader, SearchBox, Spinner, Switch, cx } from '@/components/ui';

export const AGENCY_BLANK = { name: '', contact_person: '', mobile: '', address: '', gst_no: '', pan_no: '', license_no: '', license_file: null as string | null, contract_type: 'attendance', bank_name: '', account_no: '', ifsc_code: '', is_active: true, work_type_ids: [] as number[], is_depart: false, depart_pay: 'agency' as 'agency' | 'person', is_salaried: false, salary_basis: 'month' as 'month' | '30' | '26' };

export default function Agencies() {
  const { data, isLoading } = useAgencies();
  const may = usePerm();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<(typeof AGENCY_BLANK & { id?: string }) | null>(null);
  const list = (data ?? []).filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase()));
  const open = (a?: Agency) => setEdit(a ? { ...AGENCY_BLANK, ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v ?? (k === 'license_file' ? null : '')])), work_type_ids: a.work_types.map((t) => t.id), rates: (a as any).rates ?? [] } as any : { ...AGENCY_BLANK, rates: [] } as any);
  return (
    <div>
      <PageHeader title="Agencies" subtitle="Labour contractors / recruitment agencies" actions={may('agencies.add') && <button className="btn-primary" onClick={() => open()}><Plus className="h-4 w-4" /> Add agency</button>} />
      <SearchBox value={q} onChange={setQ} className="mb-3" />
      {isLoading ? <Loading /> : !list.length ? <div className="card"><Empty icon={<Users className="h-10 w-10" />} title="No agencies" /></div> : (
        <div className="card divide-y divide-line">
          {list.map((a) => (
            <div key={a.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{a.name} {a.contract_type === 'lumpsum' && <Badge className="!bg-amber-50 !text-amber-800">Lumpsum</Badge>}</div>
                <div className="truncate text-xs text-slate-500">{[a.contact_person, a.mobile, a.work_types.map((t) => t.name).join(', '), a.license_no ? `Licence ${a.license_no}` : 'no licence no.'].filter(Boolean).join(' · ')}</div>
                <div className="mt-0.5 flex flex-wrap gap-1">{(a as any).is_salaried && <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-teal-800">Salaried · monthly salary</span>}{(a as any).is_depart && <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800">Depart · {(a as any).depart_pay === 'person' ? 'pay per person' : 'pay to agency'}</span>}{(a as any).is_depart || (a as any).is_salaried ? null : (a as any).rates?.length ? (a as any).rates.map((r: any) => <span key={r.id} className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-800">{basisShort(r.basis)}: {r.name} ₹{num(r.rate)}/{r.unit}</span>) : <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800">No payout setting</span>}</div>
              </div>
              <Link to={`/workers`} className="text-xs text-slate-500">{a.workers} workers</Link>
              {may('agencies.edit') && <button className="btn-ghost btn-sm" onClick={() => open(a)} aria-label="Edit"><Pencil className="h-4 w-4" /></button>}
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
  const qc = useQueryClient();
  const sites = useSites().data ?? [];
  const [rates, setRates] = useState<RateLine[]>(((value as any).rates ?? []) as RateLine[]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof AGENCY_BLANK) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const { id, ...body } = f as any;
  for (const k of ['workers', 'work_types', 'created_at', 'ac_id', 'rates']) delete body[k];
  body.work_type_ids = (body.work_type_ids ?? []).filter((x: number) => !types.some((t) => t.id === x && /^depart/i.test(t.name)));
  const setRate = (i: number, patch: Partial<RateLine>) => setRates((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRate = (b: RateLine['basis']) => { const x = BASES.find((y) => y.value === b)!; setRates((p) => [...p, { site_id: null, name: x.short === 'Hajri' ? 'Labour (per person per day)' : x.short === 'Hours' ? 'Labour (by hours)' : x.short === 'Machine' ? 'JCB' : 'Work', basis: b, unit: x.unit, rate: '', total_qty: null, source: b === 'headcount' || b === 'hours' ? 'machine' : 'supervisor' }]); };
  const save = { isPending: busy, mutate: async () => {
    setBusy(true);
    try {
      const r: any = id ? await api.put(`/api/agencies/${id}`, body) : await api.post('/api/agencies', body);
      // Depart agencies are set up in Depart pay (rates, rules): their payout lines are left as they are.
      if (!f.is_depart && !f.is_salaried) await api.put(`/api/agencies/${r.id ?? id}/rates`, { rates: rates.filter((x) => x.name.trim()).map((x) => ({ ...x, rate: Number(x.rate) || 0, total_qty: x.total_qty === '' || x.total_qty == null ? null : Number(x.total_qty) })) });
      qc.invalidateQueries({ queryKey: ['agencies'] });
      toast.success('Saved');
      onClose();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  } };
  const may = usePerm();
  // Delete: removed when nothing uses it; with workers / bills / payments it is made inactive instead (history stays).
  const remove = async () => {
    if (!id || !confirm(`Delete agency "${f.name}"?\n\nIf it has workers, bills or payments it will be made INACTIVE instead (its history is kept).`)) return;
    setBusy(true);
    try {
      const r = await api.del<{ message: string }>(`/api/agencies/${id}`);
      qc.invalidateQueries({ queryKey: ['agencies'] });
      toast.success(r.message);
      onClose();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal size="lg" open onClose={onClose} title={f.id ? 'Edit agency' : 'New agency'} footer={<>
      {id && may('agencies.delete') && <button className="btn-secondary mr-auto text-red-700" disabled={busy} onClick={remove}><Trash2 className="h-4 w-4" /> Delete</button>}
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!f.name || save.isPending} onClick={() => save.mutate()}>{save.isPending && <Spinner />} Save</button>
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
          <div className="flex flex-wrap gap-1.5">{types.filter((t) => !/^depart/i.test(t.name)).map((t) => {
            const on = f.work_type_ids.includes(t.id);
            return <button type="button" key={t.id} className={on ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => setF((p) => ({ ...p, work_type_ids: on ? p.work_type_ids.filter((x) => x !== t.id) : [...p.work_type_ids, t.id] }))}>{t.name}</button>;
          })}</div>
        </div>
        <div className="rounded-xl border border-line p-3 sm:col-span-2">
          <Switch checked={!!f.is_salaried} onChange={(v) => setF((p) => ({ ...p, is_salaried: v, is_depart: v ? false : p.is_depart }))} label="Is Employee Salaried (fixed salary per month)" />
          {f.is_salaried && (
            <div className="mt-2 space-y-1.5 text-sm">
              <div className="text-xs text-slate-600">One day's pay = monthly salary ÷</div>
              <div className="flex flex-wrap gap-2">
                {([['month', 'Days in that month (28–31)'], ['30', '30 days'], ['26', '26 days (Sundays off)']] as const).map(([v, t]) => (
                  <label key={v} className={cx('flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5', f.salary_basis === v ? 'border-brand-500 bg-brand-50' : 'border-line')}>
                    <input type="radio" name="salary_basis" checked={f.salary_basis === v} onChange={() => setF((p) => ({ ...p, salary_basis: v }))} /> {t}
                  </label>
                ))}
              </div>
              <p className="text-xs text-slate-500">Pay = that day's pay × days present (from the attendance). Each person's salary is set in <b>Money → Depart pay → Set salary</b>.</p>
            </div>
          )}
        </div>
        <div className={cx('rounded-xl border border-line p-3 sm:col-span-2', f.is_salaried && 'hidden')}>
          <Switch checked={!!f.is_depart} onChange={(v) => setF((p) => ({ ...p, is_depart: v }))} label="Is Depart (labour supply agency)" />
          {f.is_depart && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {([['agency', 'Direct pay to agency', 'One payment to the agency for all its people'], ['person', 'Pay to per person', 'Each worker is paid himself (Depart pay / Payouts)']] as const).map(([v, t, h]) => (
                <label key={v} className={cx('flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-sm', f.depart_pay === v ? 'border-brand-500 bg-brand-50' : 'border-line')}>
                  <input type="radio" className="mt-1" name="depart_pay" checked={f.depart_pay === v} onChange={() => setF((p) => ({ ...p, depart_pay: v }))} />
                  <span><b>{t}</b><span className="block text-xs text-slate-500">{h}</span></span>
                </label>
              ))}
              <p className="text-xs text-slate-500 sm:col-span-2">Saving sets "Paid to" of all this agency's active workers to match.</p>
            </div>
          )}
        </div>
        <ImagePick label="Licence proof" pdf value={f.license_file} onChange={(v) => setF((p) => ({ ...p, license_file: v }))} />
        <div className="grid gap-3">
          <Field label="Bank"><input className="input" value={f.bank_name} onChange={set('bank_name')} /></Field>
          <Field label="Account no."><input className="input" value={f.account_no} onChange={set('account_no')} /></Field>
          <Field label="IFSC"><input className="input" value={f.ifsc_code} onChange={set('ifsc_code')} /></Field>
        </div>
        <Switch checked={f.is_active} onChange={(v) => setF((p) => ({ ...p, is_active: v }))} label="Active" />
        {f.is_depart || f.is_salaried ? (
          <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-3 text-sm text-violet-900 sm:col-span-2">
            <b>Depart agency:</b> rate per person, rate from a date and attendance rules are set in <b>Money → Depart pay</b> (⚙️ Rules / Set rate).
          </div>
        ) : (
        <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-3 sm:col-span-2">
          <div className="mb-1 font-semibold">Payout setting — how this agency is paid</div>
          <p className="mb-2 text-xs text-slate-500">Each line = quantity × rate. Add one or more lines (e.g. flooring per sq ft + helpers per day). The supervisor fills these in the Site diary. With a payout setting the agency is paid for <b>all</b> its workers (their own "Paid to" is ignored).</p>
          {rates.map((r, i) => (
            <div key={r.id ?? i} className="mb-2 grid grid-cols-2 gap-2 rounded-lg border border-line bg-white p-2 sm:grid-cols-12">
              <select className="input col-span-2 sm:col-span-3" value={r.basis} onChange={(e) => { const b = BASES.find((x) => x.value === e.target.value)!; setRate(i, { basis: b.value, unit: b.unit, source: b.value === 'headcount' || b.value === 'hours' ? r.source : 'supervisor' }); }}>
                {BASES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
              </select>
              <input className="input col-span-2 sm:col-span-3" placeholder="Name (e.g. Flooring)" value={r.name} onChange={(e) => setRate(i, { name: e.target.value })} />
              {r.basis === 'measure'
                ? <input className="input sm:col-span-2" list="units" placeholder="Unit" value={r.unit} onChange={(e) => setRate(i, { unit: e.target.value })} />
                : <div className="input flex items-center text-slate-500 sm:col-span-2">{r.unit}</div>}
              <input className="input sm:col-span-2" inputMode="decimal" placeholder="Rate ₹" value={r.rate} onChange={(e) => setRate(i, { rate: e.target.value })} />
              {r.basis === 'measure'
                ? <input className="input sm:col-span-2" inputMode="decimal" placeholder="Total work (opt.)" value={r.total_qty ?? ''} onChange={(e) => setRate(i, { total_qty: e.target.value })} />
                : r.basis === 'machine' ? <div className="sm:col-span-2" /> : (
                  <select className="input sm:col-span-2" value={r.source} onChange={(e) => setRate(i, { source: e.target.value as RateLine['source'] })}>
                    <option value="machine">From machine</option><option value="supervisor">Supervisor counts</option>
                  </select>
                )}
              <div className="col-span-1 sm:col-span-11" />
              <button type="button" className="btn-ghost btn-sm justify-self-end text-red-600" onClick={() => setRates(rates.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <datalist id="units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
          <div className="flex flex-wrap gap-1.5">{BASES.map((b) => <button type="button" key={b.value} className="btn-secondary btn-sm" title={b.hint} onClick={() => addRate(b.value)}><Plus className="h-3.5 w-3.5" /> {b.short}</button>)}</div>
        </div>
        )}
      </div>
    </Modal>
  );
}
