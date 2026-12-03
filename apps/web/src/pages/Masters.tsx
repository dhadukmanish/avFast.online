import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useSave } from '@/lib/api';
import { useClients, useCompanies, useIsAdmin, useWorkTypes } from '@/lib/hooks';
import { Badge, Empty, Field, Loading, Modal, Spinner, Switch, Tabs } from '@/components/ui';

type Tab = 'companies' | 'clients' | 'work-types';
export default function Masters() {
  const [tab, setTab] = useState<Tab>('companies');
  return (
    <div>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'companies', label: 'Companies' }, { value: 'clients', label: 'Clients' }, { value: 'work-types', label: 'Work types' }]} />
      {tab === 'work-types' ? <WorkTypes /> : <Simple key={tab} kind={tab} />}
    </div>
  );
}

function Simple({ kind }: { kind: 'companies' | 'clients' }) {
  const q = kind === 'companies' ? useCompanies() : useClients();
  const isAdmin = useIsAdmin();
  const [edit, setEdit] = useState<Record<string, any> | null>(null);
  const save = useSave({ invalidate: [kind], success: 'Saved', onSuccess: () => setEdit(null) });
  const fields: [string, string][] = kind === 'companies' ? [['name', 'Name'], ['address', 'Address'], ['gst_no', 'GST no.'], ['phone', 'Phone']] : [['name', 'Name'], ['mobile', 'Mobile'], ['address', 'Address'], ['gst_no', 'GST no.']];
  if (q.isLoading) return <Loading />;
  return (
    <>
      {isAdmin && <button className="btn-primary mb-3" onClick={() => setEdit({ name: '', is_active: true })}><Plus className="h-4 w-4" /> Add</button>}
      {!q.data?.length ? <div className="card"><Empty title="Nothing yet" /></div> : (
        <div className="card divide-y divide-line">
          {q.data.map((c) => (
            <div key={c.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1"><div className="truncate font-semibold">{c.name} {!c.is_active && <Badge>inactive</Badge>}</div><div className="truncate text-xs text-slate-500">{[c.address, c.gst_no, c.phone ?? c.mobile].filter(Boolean).join(' · ')}</div></div>
              {isAdmin && <button className="btn-ghost btn-sm" onClick={() => setEdit(c)} aria-label="Edit"><Pencil className="h-4 w-4" /></button>}
            </div>
          ))}
        </div>
      )}
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? 'Edit' : 'Add'} footer={<>
          {edit.id && <button className="btn-danger mr-auto" onClick={() => save.mutate({ method: 'del', url: `/api/${kind}/${edit.id}` })}>Delete</button>}
          <button className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button>
          <button className="btn-primary" disabled={!edit.name || save.isPending} onClick={() => save.mutate({ method: edit.id ? 'put' : 'post', url: edit.id ? `/api/${kind}/${edit.id}` : `/api/${kind}`, body: Object.fromEntries([...fields.map(([k]) => [k, edit[k] ?? '']), ['is_active', edit.is_active ?? true]]) })}>{save.isPending && <Spinner />} Save</button>
        </>}>
          <div className="grid gap-3">
            {fields.map(([k, l]) => <Field key={k} label={l}><input className="input" value={edit[k] ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>)}
            <Switch checked={edit.is_active ?? true} onChange={(v) => setEdit({ ...edit, is_active: v })} label="Active" />
          </div>
        </Modal>
      )}
    </>
  );
}

function WorkTypes() {
  const { data, isLoading } = useWorkTypes();
  const [name, setName] = useState('');
  const save = useSave({ invalidate: ['work-types'], onSuccess: () => setName('') });
  if (isLoading) return <Loading />;
  return (
    <div className="card p-3">
      <div className="mb-3 flex gap-2"><input className="input" placeholder="e.g. Mason, Helper, Carpenter, Bar bender" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn-primary" disabled={!name.trim()} onClick={() => save.mutate({ method: 'post', url: '/api/work-types', body: { name } })}>Add</button></div>
      <div className="flex flex-wrap gap-2">{(data ?? []).map((t) => <span key={t.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-sm">{t.name}<button onClick={() => save.mutate({ method: 'del', url: `/api/work-types/${t.id}` })} aria-label="Delete"><Trash2 className="h-3 w-3 text-slate-500" /></button></span>)}</div>
    </div>
  );
}
