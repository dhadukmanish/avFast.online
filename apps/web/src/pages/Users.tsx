import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { ROLE_NAMES, type Role } from '@afb/shared';
import { api, useSave } from '@/lib/api';
import { useSites } from '@/lib/hooks';
import { Badge, Field, Loading, Modal, PageHeader, Spinner, Switch } from '@/components/ui';

const BLANK = { username: '', name: '', mobile: '', role: 'supervisor' as Role, all_sites: false, is_active: true, password: '', site_ids: [] as string[] };

export default function Users() {
  const { data, isLoading } = useQuery({ queryKey: ['users'], queryFn: () => api.get<any[]>('/api/users') });
  const sites = useSites().data ?? [];
  const [edit, setEdit] = useState<(typeof BLANK & { id?: string }) | null>(null);
  return (
    <div>
      <PageHeader title="Users" subtitle="Supervisors see only their sites; admin sees everything incl. money" actions={<button className="btn-primary" onClick={() => setEdit({ ...BLANK })}><Plus className="h-4 w-4" /> Add user</button>} />
      {isLoading ? <Loading /> : (
        <div className="card divide-y divide-line">
          {data!.map((u) => (
            <div key={u.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{u.name} <span className="font-normal text-slate-500">· {u.username}</span> {!u.is_active && <Badge>disabled</Badge>}</div>
                <div className="truncate text-xs text-slate-500">{ROLE_NAMES[u.role as Role]} · {u.role === 'admin' || u.all_sites ? 'all sites' : sites.filter((s) => u.site_ids.includes(s.id)).map((s) => s.name).join(', ') || 'no site'}</div>
              </div>
              <button className="btn-ghost btn-sm" onClick={() => setEdit({ ...BLANK, ...u, mobile: u.mobile ?? '', password: '' })} aria-label="Edit"><Pencil className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}
      {edit && <UserForm value={edit} sites={sites} onClose={() => setEdit(null)} />}
    </div>
  );
}

function UserForm({ value, sites, onClose }: { value: typeof BLANK & { id?: string }; sites: { id: string; name: string }[]; onClose: () => void }) {
  const [f, setF] = useState(value);
  const save = useSave({ invalidate: ['users'], success: 'Saved', onSuccess: onClose });
  const body: Record<string, unknown> = { username: f.username, name: f.name, mobile: f.mobile, role: f.role, all_sites: f.all_sites, is_active: f.is_active, site_ids: f.site_ids };
  if (f.password) body.password = f.password;
  return (
    <Modal open onClose={onClose} title={f.id ? 'Edit user' : 'New user'} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={save.isPending} onClick={() => save.mutate({ method: f.id ? 'put' : 'post', url: f.id ? `/api/users/${f.id}` : '/api/users', body })}>{save.isPending && <Spinner />} Save</button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Username"><input className="input" autoCapitalize="none" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.trim() })} /></Field>
        <Field label="Mobile"><input className="input" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} /></Field>
        <Field label={f.id ? 'New password (blank = keep)' : 'Password'}><input className="input" type="text" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <Field label="Role"><select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{(Object.keys(ROLE_NAMES) as Role[]).map((r) => <option key={r} value={r}>{ROLE_NAMES[r]}</option>)}</select></Field>
        <div className="pt-5"><Switch checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label="Active" /></div>
        {f.role !== 'admin' && (
          <div className="sm:col-span-2">
            <Switch checked={f.all_sites} onChange={(v) => setF({ ...f, all_sites: v })} label="All sites" />
            {!f.all_sites && <div className="mt-2 flex flex-wrap gap-1.5">{sites.map((s) => {
              const on = f.site_ids.includes(s.id);
              return <button type="button" key={s.id} className={on ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'} onClick={() => setF({ ...f, site_ids: on ? f.site_ids.filter((x) => x !== s.id) : [...f.site_ids, s.id] })}>{s.name}</button>;
            })}</div>}
          </div>
        )}
      </div>
    </Modal>
  );
}
