import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Pencil, Plus } from 'lucide-react';
import { PERM_MODULES, ROLE_NAMES, type Role } from '@afb/shared';
import { api, useSave } from '@/lib/api';
import { useSites } from '@/lib/hooks';
import { Badge, Field, Loading, Modal, PageHeader, Spinner, Switch, cx } from '@/components/ui';

const BLANK = { username: '', name: '', mobile: '', role: 'supervisor' as Role, all_sites: false, is_active: true, password: '', site_ids: [] as string[], perms: [] as string[] };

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
                <div className="truncate text-xs text-slate-500">{u.role === 'custom' ? `Custom · ${PERM_MODULES.filter((m) => (u.perms ?? []).includes(`${m.key}.view`)).map((m) => m.label).join(', ') || 'no page'}` : ROLE_NAMES[u.role as Role]} · {u.role === 'admin' || u.all_sites ? 'all sites' : sites.filter((s) => u.site_ids.includes(s.id)).map((s) => s.name).join(', ') || 'no site'}</div>
              </div>
              <button className="btn-ghost btn-sm" onClick={() => setEdit({ ...BLANK, ...u, mobile: u.mobile ?? '', password: '', perms: u.perms ?? [] })} aria-label="Edit"><Pencil className="h-4 w-4" /></button>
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
  const body: Record<string, unknown> = { username: f.username, name: f.name, mobile: f.mobile, role: f.role, all_sites: f.all_sites, is_active: f.is_active, site_ids: f.site_ids, perms: f.role === 'custom' ? f.perms : [] };
  if (f.password) body.password = f.password;
  return (
    <Modal open onClose={onClose} size={f.role === 'custom' ? 'xl' : undefined} title={f.id ? 'Edit user' : 'New user'} footer={<>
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
        {f.role === 'custom' && <div className="sm:col-span-2"><PermPicker value={f.perms} onChange={(perms) => setF({ ...f, perms })} /></div>}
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

/** Pages (modules) and their actions for a Custom user: tick the page, then the actions inside it. */
function PermPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const has = (p: string) => value.includes(p);
  const setMod = (key: string, on: boolean) => onChange(on ? [...new Set([...value, `${key}.view`])] : value.filter((p) => !p.startsWith(`${key}.`)));
  const toggle = (key: string, act: string) => {
    const p = `${key}.${act}`;
    if (has(p)) onChange(value.filter((x) => x !== p));
    else onChange([...new Set([...value, p, `${key}.view`])]); // an action needs the page
  };
  const groups = [...new Set(PERM_MODULES.map((m) => m.group))];
  const TONE: Record<string, string> = { Daily: 'bg-sky-600', Money: 'bg-emerald-600', Masters: 'bg-amber-600', Admin: 'bg-violet-600' };
  const count = PERM_MODULES.filter((m) => has(`${m.key}.view`)).length;
  return (
    <div className="rounded-xl border border-line bg-slate-50 p-2 sm:p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="font-semibold">Permissions</span><span className="text-xs text-slate-500">{count} page(s) · {value.length} right(s)</span>
        <span className="ml-auto flex gap-1.5">
          <button type="button" className="btn-secondary btn-sm" onClick={() => onChange(PERM_MODULES.flatMap((m) => m.actions.map((a) => `${m.key}.${a.key}`)))}>All</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => onChange(PERM_MODULES.map((m) => `${m.key}.view`))}>View only</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => onChange([])}>None</button>
        </span>
      </div>
      <div className="space-y-3">
        {groups.map((g) => (
          <div key={g}>
            <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-600"><span className={cx('h-2 w-2 rounded-full', TONE[g])} />{g}</div>
            <div className="grid gap-2 md:grid-cols-2">
              {PERM_MODULES.filter((m) => m.group === g).map((m) => {
                const on = has(`${m.key}.view`);
                const extra = m.actions.filter((a) => a.key !== 'view');
                return (
                  <div key={m.key} className={cx('rounded-lg border bg-white p-2 transition', on ? 'border-brand-400 shadow-sm' : 'border-slate-200 opacity-80')}>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input type="checkbox" className="h-4 w-4" checked={on} onChange={(e) => setMod(m.key, e.target.checked)} />
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{m.label}</span><span className="block truncate text-[11px] text-slate-500">{m.gu}{m.actions[0].key === 'view' ? '' : ` · ${m.actions[0].label}`}</span></span>
                      {on && extra.length > 0 && <button type="button" className="text-[11px] font-semibold text-brand-700 hover:underline" onClick={(e) => { e.preventDefault(); const all = extra.every((a) => has(`${m.key}.${a.key}`)); onChange(all ? value.filter((p) => !extra.some((a) => p === `${m.key}.${a.key}`)) : [...new Set([...value, ...extra.map((a) => `${m.key}.${a.key}`)])]); }}>{extra.every((a) => has(`${m.key}.${a.key}`)) ? 'None' : 'All'}</button>}
                    </label>
                    {extra.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5 pl-6">
                        {extra.map((a) => {
                          const y = has(`${m.key}.${a.key}`);
                          return (
                            <button key={a.key} type="button" title={a.gu} onClick={() => toggle(m.key, a.key)}
                              className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition', y ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50')}>
                              {y && <Check className="h-3 w-3" />}{a.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-slate-500">Only ticked pages show in the menu; only ticked actions show as buttons and are allowed. Users, Settings and the money of pages not ticked stay with admin.</p>
    </div>
  );
}
