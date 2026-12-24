import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus, HardHat, Plus, ScanFace, X } from 'lucide-react';
import { useSave } from '@/lib/api';
import { useAgencies, useCan, useIsAdmin, useSiteId, useWorkTypes, useWorkers } from '@/lib/hooks';
import { downloadCsv } from '@/lib/files';
import { tone } from '@/lib/tones';
import { Avatar } from '@/components/Timesheet';
import { DataTable, type Column } from '@/components/DataTable';
import { DeleteWorkers } from '@/components/DeleteWorkers';
import { Empty, Field, Loading, Modal, PageHeader, SearchBox, Spinner, cx } from '@/components/ui';

const pinNum = (w: any) => (w.device_pin ? Number(String(w.device_pin).replace(/\D/g, '')) : null);
const POLICE: Record<string, string> = { approved: 'bg-emerald-100 text-emerald-800', pending: 'bg-amber-100 text-amber-800', submitted: 'bg-sky-100 text-sky-800', rejected: 'bg-red-100 text-red-700' };

export default function Workers() {
  const siteId = useSiteId();
  const [agency, setAgency] = useState('');
  const [status, setStatus] = useState('active');
  const [q, setQ] = useState('');
  const [fg, setFg] = useState({ gender: '', police: '', machine: '', face: '', group: '' });
  const [sel, setSel] = useState<string[]>([]);
  const [grpDlg, setGrpDlg] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [del, setDel] = useState(false);
  const [sendRes, setSendRes] = useState<{ message: string; sent: string[]; skipped: { name: string; reason: string }[] } | null>(null);
  const send = useSave({ invalidate: ['workers', 'devices'] });
  const gender = useSave({ invalidate: ['workers', 'worker'] });
  const ids = useSave({ invalidate: ['workers', 'worker', 'unlinked'], onSuccess: (r: any) => alert(r.message) });
  const { data, isLoading } = useWorkers({ site_id: siteId || undefined, agency_id: agency || undefined, status });
  const agencies = useAgencies().data ?? [];
  const can = useCan();
  const isAdmin = useIsAdmin();
  const nav = useNavigate();
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data ?? []).filter((w) => (!s || `${w.name} ${w.code} ${w.mobile ?? ''} ${w.device_pin ?? ''} ${w.agency_name ?? ''} ${w.work_type ?? ''}`.toLowerCase().includes(s))
      && (!fg.gender || (fg.gender === 'none' ? !w.gender : w.gender === fg.gender))
      && (!fg.police || w.police_status === fg.police)
      && (!fg.machine || (fg.machine === 'on' ? w.on_machines > 0 : fg.machine === 'off' ? !!w.device_pin && !w.on_machines : !w.device_pin))
      && (!fg.face || (fg.face === 'yes' ? w.has_face : !w.has_face))
      && (!fg.group || (fg.group === '__none' ? !w.group_name : w.group_name === fg.group)));
  }, [data, q, fg]);
  const all = data ?? [];
  const groups = [...new Set(all.map((w) => w.group_name).filter(Boolean) as string[])].sort();
  const stat = (f: (w: any) => boolean) => all.filter(f).length;

  const columns: Column<any>[] = [
    { key: 'pin', header: 'Device ID', sort: pinNum, text: (w) => w.device_pin ?? '', groupable: false, cell: (w) => (w.device_pin ? <span className="inline-block min-w-[2.2rem] rounded bg-slate-800 px-1.5 py-0.5 text-center text-[11px] font-bold tabular-nums text-white">{w.device_pin}</span> : <span className="text-[11px] font-semibold text-amber-700">no ID</span>), className: 'w-20 text-center' },
    { key: 'name', header: 'Worker', sort: (w) => w.name, text: (w) => w.name, groupable: false, cell: (w) => (
      <div className="flex items-center gap-2"><Avatar name={w.name} file={w.photo_file} size={28} /><div><div className="font-semibold text-slate-900">{w.name}</div><div className="text-[11px] text-slate-500">{w.code}{w.mobile ? ` · ${w.mobile}` : ''}</div></div></div>
    ) },
    { key: 'gender', header: 'M/F', sort: (w) => w.gender ?? '', text: (w) => (w.gender === 'female' ? 'F' : w.gender === 'male' ? 'M' : ''), cell: (w) => {
      const g = w.gender === 'female' ? 'F' : w.gender === 'male' ? 'M' : '';
      // Click to switch M ↔ F (blank → M).
      return (
        <button type="button" disabled={!can('write') || gender.isPending} title={can('write') ? 'Click to change M / F' : undefined}
          onClick={(e) => { e.stopPropagation(); gender.mutate({ method: 'post', url: '/api/workers/bulk', body: { ids: [w.id], set: { gender: w.gender === 'male' ? 'female' : 'male' } } }); }}
          className={cx('h-6 w-7 rounded-md text-xs font-bold', g === 'M' ? 'bg-sky-100 text-sky-800' : g === 'F' ? 'bg-pink-100 text-pink-800' : 'bg-slate-100 text-slate-400')}>{g || '?'}</button>
      );
    } },
    { key: 'mobile', header: 'Mobile', text: (w) => w.mobile ?? '', groupable: false, hidden: true, cell: (w) => w.mobile ? <a href={`tel:${w.mobile}`} onClick={(e) => e.stopPropagation()} className="tabular-nums text-brand-700 hover:underline">{w.mobile}</a> : <span className="text-slate-300">—</span> },
    { key: 'agency', header: 'Agency', sort: (w) => w.agency_name ?? '', text: (w) => w.agency_name ?? '(not set)', cell: (w) => (w.agency_name ? <span className={cx('rounded-md px-2 py-0.5 text-[11px] font-semibold', tone(w.agency_name))}>{w.agency_name}</span> : <span className="rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">not set</span>) },
    { key: 'group', header: 'Group', sort: (w) => w.group_name ?? '', text: (w) => w.group_name ?? '', cell: (w) => (w.group_name ? <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ring-black/5', tone(w.group_name))}>{w.group_name}</span> : <span className="text-slate-300">—</span>) },
    { key: 'work', header: 'Work', sort: (w) => w.work_type ?? '', text: (w) => w.work_type ?? '', cell: (w) => w.work_type ?? <span className="text-slate-400">—</span> },
    { key: 'site', header: 'Site', sort: (w) => w.site_name ?? '', text: (w) => w.site_name ?? '', hidden: true, cell: (w) => w.site_name ?? <span className="text-slate-400">—</span> },
    { key: 'joined', header: 'Joined', sort: (w) => w.joined_on ?? '', text: (w) => (w.joined_on ? String(w.joined_on).slice(0, 10) : ''), hidden: true, groupable: false, cell: (w) => (w.joined_on ? String(w.joined_on).slice(0, 10).split('-').reverse().join('-') : <span className="text-slate-300">—</span>) },
    ...(isAdmin ? [{ key: 'rate', header: 'Rate', sort: (w: any) => Number(w.rate), cell: (w: any) => (Number(w.rate) ? `₹${Number(w.rate)}/${w.rate_type === 'day' ? 'day' : 'hr'}` : <span className="text-slate-400">—</span>), className: 'text-right tabular-nums', headClassName: 'text-right' }] : []),
    { key: 'pay', header: 'Paid to', sort: (w) => w.pay_to, text: (w) => (w.pay_to === 'agency' ? 'Agency' : 'Worker'), cell: (w) => <span className={cx('rounded px-1.5 py-0.5 text-[11px] font-semibold', w.pay_to === 'agency' ? 'bg-indigo-50 text-indigo-800' : 'bg-teal-50 text-teal-800')}>{w.pay_to === 'agency' ? 'Agency' : 'Worker'}</span> },
    { key: 'status', header: 'Status', sort: (w) => w.status, text: (w) => w.status, hidden: status === 'active', cell: (w) => <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold', w.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-700')}>{w.status}</span> },
    { key: 'police', header: 'Police', sort: (w) => w.police_status, text: (w) => w.police_status, cell: (w) => <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold', POLICE[w.police_status])}>{w.police_status}</span> },
    { key: 'machine', header: 'Machine', sort: (w) => w.on_machines ?? 0, text: (w) => (!w.device_pin ? 'No ID' : w.on_machines ? `On ${w.on_machines}` : 'Not on machine'), cell: (w) => (!w.device_pin ? <span className="text-slate-300">—</span> : w.on_machines ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">On {w.on_machines}</span> : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Not on machine</span>) },
    { key: 'face', header: 'Face', className: 'text-center', sort: (w) => (w.has_face ? 1 : 0), text: (w) => (w.has_face ? 'Yes' : 'No'), cell: (w) => (w.has_face ? <ScanFace className="h-4 w-4 text-brand-600" /> : <span className="text-slate-300">—</span>) },
  ];

  return (
    <div>
      <PageHeader title="Workers" subtitle={`${list.length} shown${sel.length ? ` · ${sel.length} selected` : ''}`} actions={<>
        <button className="btn-secondary" onClick={() => downloadCsv('workers.csv', list, [{ key: 'device_pin', label: 'Device ID' }, { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'mobile', label: 'Mobile' }, { key: 'agency_name', label: 'Agency' }, { key: 'site_name', label: 'Site' }, { key: 'work_type', label: 'Work' }, { key: 'rate_type', label: 'Rate type' }, { key: 'rate', label: 'Rate' }, { key: 'pay_to', label: 'Paid to' }, { key: 'police_status', label: 'Police' }])}>Export</button>
        {can('write') && <Link to="/workers/spot" className="btn-secondary"><UserPlus className="h-4 w-4" /> Spot registration</Link>}
        {can('write') && <Link to="/workers/new" className="btn-primary"><Plus className="h-4 w-4" /> Add worker</Link>}
      </>} />
      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_200px_140px]">
        <SearchBox value={q} onChange={setQ} placeholder="Name, code, mobile, device ID…" />
        <select className="input" value={agency} onChange={(e) => { setAgency(e.target.value); setSel([]); }}>
          <option value="">All agencies</option>
          <option value="none">— No agency (direct) —</option>
          {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setSel([]); }}>
          <option value="active">Active</option><option value="left">Left</option><option value="all">All</option>
        </select>
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <select className="input !w-auto" value={fg.gender} onChange={(e) => setFg({ ...fg, gender: e.target.value })}><option value="">M + F</option><option value="male">Male</option><option value="female">Female</option><option value="none">M/F not set</option></select>
        <select className="input !w-auto" value={fg.police} onChange={(e) => setFg({ ...fg, police: e.target.value })}><option value="">Police: all</option>{Object.keys(POLICE).map((k) => <option key={k} value={k}>Police: {k}</option>)}</select>
        <select className="input !w-auto" value={fg.machine} onChange={(e) => setFg({ ...fg, machine: e.target.value })}><option value="">Machine: all</option><option value="on">On machine</option><option value="off">Not on machine</option><option value="noid">No Device ID</option></select>
        <select className="input !w-auto" value={fg.face} onChange={(e) => setFg({ ...fg, face: e.target.value })}><option value="">Face: all</option><option value="yes">Mobile face saved</option><option value="no">No mobile face</option></select>
        <select className="input !w-auto" value={fg.group} onChange={(e) => setFg({ ...fg, group: e.target.value })}><option value="">Group: all</option>{groups.map((g) => <option key={g} value={g}>Group: {g}</option>)}<option value="__none">No group</option></select>
        {Object.values(fg).some(Boolean) && <button className="btn-ghost btn-sm" onClick={() => setFg({ gender: '', police: '', machine: '', face: '', group: '' })}>Clear</button>}
      </div>
      <div className="mb-2 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 rounded-xl bg-white px-3 py-2 text-sm shadow-fluent">
        <span className="text-slate-600">Workers : <b className="text-slate-900">{all.length}</b></span>
        <span className="text-slate-600">Male : <b className="text-sky-800">{stat((w) => w.gender === 'male')}</b></span>
        <span className="text-slate-600">Female : <b className="text-pink-800">{stat((w) => w.gender === 'female')}</b></span>
        <span className="text-slate-600">On machine : <b className="text-emerald-800">{stat((w) => w.on_machines > 0)}</b></span>
        <span className="text-slate-600">Not on machine : <b className="text-amber-800">{stat((w) => !!w.device_pin && !w.on_machines)}</b></span>
        <span className="text-slate-600">No agency : <b className="text-red-700">{stat((w) => !w.agency_name)}</b></span>
        <span className="text-slate-600">Police approved : <b className="text-emerald-800">{stat((w) => w.police_status === 'approved')}</b></span>
      </div>

      {sel.length > 0 && can('write') && (
        <div className="sticky top-12 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-brand-600 px-3 py-2 text-white shadow-fluent8">
          <span className="text-sm font-semibold">{sel.length} selected</span>
          <button className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-brand-700" onClick={() => setBulk(true)}>Assign agency / work / rate…</button>
          <button className="rounded-full bg-amber-300 px-3 py-1 text-xs font-bold text-amber-950" onClick={() => setGrpDlg(true)}>Group…</button>
          {can('write') && list.some((w) => sel.includes(w.id) && !w.device_pin) && <button className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-brand-700" onClick={() => confirm('Give the next free Device IDs to the selected workers that have none?') && ids.mutate({ method: 'post', url: '/api/workers/assign-device-ids', body: { ids: sel } })}>Give Device IDs</button>}
          {isAdmin && <button className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-brand-700 disabled:opacity-60" disabled={send.isPending} onClick={() => confirm(`Send ${sel.length} worker(s) (ID + name) to the attendance machines of their site?`) && send.mutate({ method: 'post', url: '/api/workers/send-to-machines', body: { ids: sel } }, { onSuccess: (r: any) => { setSendRes(r); setSel([]); } })}>{send.isPending ? 'Sending…' : 'Send to machines'}</button>}
          {isAdmin && <button className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700" onClick={() => setDel(true)}>Delete…</button>}
          <button className="ml-auto rounded-full p-1 hover:bg-white/20" onClick={() => setSel([])} aria-label="Clear selection"><X className="h-4 w-4" /></button>
        </div>
      )}

      {isLoading ? <Loading /> : (
        <DataTable grid dense search storageKey="workers" rows={list} columns={columns} selected={can('write') ? sel : undefined} onSelect={can('write') ? setSel : undefined}
          initialSort={{ key: 'pin', dir: 'asc' }} onRowClick={(w) => nav(`/workers/${w.id}`)} found={(n) => `(${n}) workers found`}
          empty={<Empty icon={<HardHat className="h-10 w-10" />} title="No workers" text="Add workers, or use Attendance → Unlinked IDs → Add all as workers." />} />
      )}
      {sendRes && (
        <Modal open onClose={() => setSendRes(null)} title="Sent to machines" footer={<button className="btn-primary" onClick={() => setSendRes(null)}>OK</button>}>
          <p className="mb-2 text-sm font-semibold">{sendRes.message}</p>
          <p className="mb-3 text-xs text-slate-600">The machines take it within a minute. Then on each machine: Menu → User Mgt → find the ID → enroll Face. Tap “Read user list” on Devices later to see “On 2” here.</p>
          {sendRes.skipped.length > 0 && (
            <div className="max-h-60 overflow-y-auto rounded border border-amber-200 bg-amber-50 p-2 text-xs">
              <div className="mb-1 font-semibold text-amber-900">Not sent:</div>
              {sendRes.skipped.map((s, i) => <div key={i}>{s.name} — {s.reason}</div>)}
            </div>
          )}
        </Modal>
      )}
      {del && <DeleteWorkers ids={sel} label={`${sel.length} worker(s)`} onClose={() => setDel(false)} onDone={() => setSel([])} />}
      {grpDlg && <GroupDialog ids={sel} groups={groups} onClose={() => setGrpDlg(false)} onDone={() => { setGrpDlg(false); setSel([]); }} />}
      {bulk && <BulkEdit ids={sel} groups={groups} onClose={() => setBulk(false)} onDone={() => { setBulk(false); setSel([]); }} />}
    </div>
  );
}

/** Set agency / work type / site / pay for all selected workers. Only the fields you change are saved. */
function GroupDialog({ ids, groups, onClose, onDone }: { ids: string[]; groups: string[]; onClose: () => void; onDone: () => void }) {
  const [grp, setGrp] = useState('');
  const save = useSave({ invalidate: ['workers', 'worker'], onSuccess: onDone });
  const go = (g: string | null) => save.mutate({ method: 'post', url: '/api/workers/bulk', body: { ids, set: { group_name: g } } });
  return (
    <Modal open onClose={onClose} title={`Group for ${ids.length} worker(s)`} footer={<>
      <button className="btn-secondary mr-auto text-red-700" disabled={save.isPending} onClick={() => go(null)}>Remove group</button>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!grp.trim() || save.isPending} onClick={() => go(grp.trim())}>Save group</button>
    </>}>
      <Field label="Group name">
        <input autoFocus className="input" placeholder="e.g. Shuttering team, Night shift…" value={grp} onChange={(e) => setGrp(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && grp.trim()) go(grp.trim()); }} />
      </Field>
      {groups.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">
        <span className="w-full text-xs text-slate-500">Existing groups — tap to use:</span>
        {groups.map((g) => <button key={g} type="button" onClick={() => setGrp(g)} className={cx('rounded-full px-2.5 py-1 text-xs font-semibold ring-1', grp === g ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50')}>{g}</button>)}
      </div>}
    </Modal>
  );
}

function BulkEdit({ ids, groups, onClose, onDone }: { ids: string[]; groups: string[]; onClose: () => void; onDone: () => void }) {
  const agencies = useAgencies().data ?? [];
  const types = useWorkTypes().data ?? [];
  const isAdmin = useIsAdmin();
  const KEEP = '__keep';
  const [rm, setRm] = useState(false);
  const [grp, setGrp] = useState('');
  const [noGrp, setNoGrp] = useState(false);
  const [f, setF] = useState({ agency_id: KEEP, work_type_id: KEEP, site_id: KEEP, pay_to: KEEP, rate_type: KEEP, rate: '', employment_type: KEEP, status: KEEP, gender: KEEP });
  const save = useSave({ invalidate: ['workers', 'agencies', 'worker'], onSuccess: onDone });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const body: Record<string, unknown> = {};
  if (f.agency_id !== KEEP) body.agency_id = f.agency_id || null;
  if (f.work_type_id !== KEEP) body.work_type_id = f.work_type_id ? Number(f.work_type_id) : null;
  if (f.site_id !== KEEP) body.site_id = f.site_id;
  if (f.pay_to !== KEEP) body.pay_to = f.pay_to;
  if (f.rate_type !== KEEP) body.rate_type = f.rate_type;
  if (f.rate !== '') body.rate = Number(f.rate);
  if (f.employment_type !== KEEP) body.employment_type = f.employment_type;
  if (f.status !== KEEP) body.status = f.status;
  if (f.gender !== KEEP) body.gender = f.gender;
  if (noGrp) body.group_name = null;
  else if (grp.trim()) body.group_name = grp.trim();
  const keep = <option value={KEEP}>— keep as is —</option>;
  return (
    <Modal open onClose={onClose} title={`Change ${ids.length} worker(s)`} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!Object.keys(body).length || save.isPending} onClick={() => save.mutate({ method: 'post', url: '/api/workers/bulk', body: { ids, set: body, remove_from_devices: rm && f.status === 'left' } })}>{save.isPending && <Spinner />} Apply to {ids.length}</button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Agency" className="sm:col-span-2"><select className="input" value={f.agency_id} onChange={set('agency_id')}>{keep}<option value="">No agency (direct)</option>{agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <Field label="Type of work"><select className="input" value={f.work_type_id} onChange={set('work_type_id')}>{keep}<option value="">— none —</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        <Field label="Paid to" hint={f.agency_id !== KEEP && f.agency_id ? 'Choosing an agency sets this to Agency' : undefined}><select className="input" value={f.pay_to} onChange={set('pay_to')}>{keep}<option value="agency">Agency</option><option value="worker">Worker directly</option></select></Field>
        <Field label="Group name" hint="Blank = keep as is" className="sm:col-span-2">
          <div className="flex items-center gap-2">
            <input className="input" list="worker-groups" placeholder="e.g. Shuttering team, Night shift…" value={grp} disabled={noGrp} onChange={(e) => setGrp(e.target.value)} />
            <datalist id="worker-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
            <label className="flex shrink-0 items-center gap-1.5 text-xs"><input type="checkbox" checked={noGrp} onChange={(e) => setNoGrp(e.target.checked)} /> Remove group</label>
          </div>
        </Field>
        <Field label="Gender (M / F)"><select className="input" value={f.gender} onChange={set('gender')}>{keep}<option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></Field>
        <Field label="Employment"><select className="input" value={f.employment_type} onChange={set('employment_type')}>{keep}<option value="contract">Contract based</option><option value="permanent">Permanent</option></select></Field>
        {isAdmin && <>
          <Field label="Rate per"><select className="input" value={f.rate_type} onChange={set('rate_type')}>{keep}<option value="hour">Hour</option><option value="day">Day</option></select></Field>
          <Field label="Rate ₹ (blank = keep)"><input className="input" inputMode="decimal" value={f.rate} onChange={set('rate')} /></Field>
        </>}
        <Field label="Status"><select className="input" value={f.status} onChange={set('status')}>{keep}<option value="active">Active</option><option value="left">Left</option></select></Field>
        {isAdmin && f.status === 'left' && <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" className="mt-0.5" checked={rm} onChange={(e) => setRm(e.target.checked)} /><span>Also remove their IDs (face / finger) from both attendance machines</span></label>}
      </div>
    </Modal>
  );
}
