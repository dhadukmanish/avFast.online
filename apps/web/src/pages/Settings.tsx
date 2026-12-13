import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, errText, useSave } from '@/lib/api';
import { toast, useAuth } from '@/lib/store';
import { Field, Loading, PageHeader, Spinner } from '@/components/ui';

export default function Settings() {
  const { data } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Record<string, any>>('/api/settings') });
  const [org, setOrg] = useState<Record<string, string>>({});
  const [att, setAtt] = useState<Record<string, string>>({});
  const save = useSave({ invalidate: ['settings'], success: 'Saved' });
  useEffect(() => {
    if (!data) return;
    setOrg(data.org ?? {});
    setAtt(Object.fromEntries(Object.entries(data.attendance ?? {}).map(([k, v]) => [k, String(v)])));
  }, [data]);
  if (!data) return <Loading />;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Settings" />
      <SiteSetting />
      <div className="card space-y-3 p-4">
        <div className="font-semibold">Organisation</div>
        <Field label="Name"><input className="input" value={org.name ?? ''} onChange={(e) => setOrg({ ...org, name: e.target.value })} /></Field>
        <Field label="Address"><textarea className="input" rows={2} value={org.address ?? ''} onChange={(e) => setOrg({ ...org, address: e.target.value })} /></Field>
        <Field label="Phone"><input className="input" value={org.phone ?? ''} onChange={(e) => setOrg({ ...org, phone: e.target.value })} /></Field>
        <button className="btn-primary" onClick={() => save.mutate({ method: 'put', url: '/api/settings/org', body: org })}>Save</button>
      </div>
      <div className="card space-y-3 p-4">
        <div className="font-semibold">Attendance rules</div>
        <Field label="Day changes at (hour, 0–8)" hint="Punches before this hour count for the previous day (night shift). Default 4."><input className="input" inputMode="numeric" value={att.cutoffHour ?? '4'} onChange={(e) => setAtt({ ...att, cutoffHour: e.target.value })} /></Field>
        <Field label="Ignore repeat scans within (minutes)" hint="Default 2"><input className="input" inputMode="numeric" value={att.dedupeMinutes ?? '2'} onChange={(e) => setAtt({ ...att, dedupeMinutes: e.target.value })} /></Field>
        <Field label="Hours in one working day" hint="Hours-based agencies: worked hours ÷ this = days. Default 10."><input className="input" inputMode="decimal" value={att.dayHours ?? '10'} onChange={(e) => setAtt({ ...att, dayHours: e.target.value })} /></Field>
        <Field label="Face match strictness (0.40 strict – 0.60 loose)" hint="Default 0.50"><input className="input" inputMode="decimal" value={att.faceThreshold ?? '0.5'} onChange={(e) => setAtt({ ...att, faceThreshold: e.target.value })} /></Field>
        <button className="btn-primary" onClick={() => save.mutate({ method: 'put', url: '/api/settings/attendance', body: { cutoffHour: Math.min(8, Math.max(0, Number(att.cutoffHour) || 0)), dedupeMinutes: Math.max(0, Number(att.dedupeMinutes) || 2), faceThreshold: Math.min(0.7, Math.max(0.3, Number(att.faceThreshold) || 0.5)), dayHours: Math.min(24, Math.max(1, Number(att.dayHours) || 10)) } })}>Save</button>
      </div>
      <WhatsappSettings />
    </div>
  );
}

/** Same WhatsApp gateway as AskForBooking (Mital Infosys): paste the API token from there. */
function WhatsappSettings() {
  const { data, refetch } = useQuery({ queryKey: ['wa-settings'], queryFn: () => api.get<any>('/api/settings/whatsapp') });
  const [f, setF] = useState<{ enabled: boolean; apiUrl: string; device: string; token: string }>({ enabled: false, apiUrl: '', device: '', token: '' });
  const [status, setStatus] = useState<any>(null);
  const [to, setTo] = useState('');
  const save = useSave({ success: 'WhatsApp saved', onSuccess: () => { setF((p) => ({ ...p, token: '' })); refetch(); } });
  const test = useSave({ onSuccess: (r: any) => (r.ok ? toast.success('Test message sent') : toast.error(r.error ?? 'Could not send')) });
  useEffect(() => { if (data) setF({ enabled: data.enabled, apiUrl: data.apiUrl, device: data.device, token: '' }); }, [data]);
  if (!data) return null;
  return (
    <div className="card space-y-3 p-4">
      <div className="font-semibold">WhatsApp API</div>
      <p className="text-xs text-slate-500">Same service as AskForBooking. Without it, the app still opens WhatsApp with the message ready (free).</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Send messages through the API</label>
      <Field label="API URL" hint="Base address, e.g. https://wa.example.in/api/v1 (a pasted …/send link also works)"><input className="input" value={f.apiUrl} onChange={(e) => setF({ ...f, apiUrl: e.target.value })} /></Field>
      <Field label="API token" hint={data.tokenSet ? `Saved: ${data.tokenMasked} — leave blank to keep` : 'Not saved yet'}><input className="input" type="password" autoComplete="off" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} /></Field>
      <Field label="Device (optional)"><input className="input" value={f.device} onChange={(e) => setF({ ...f, device: e.target.value })} /></Field>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={save.isPending} onClick={() => save.mutate({ method: 'put', url: '/api/settings/whatsapp', body: { enabled: f.enabled, apiUrl: f.apiUrl || undefined, device: f.device, token: f.token || undefined } })}>Save</button>
        <button className="btn-secondary" onClick={async () => { try { setStatus(await api.get('/api/settings/whatsapp/status')); } catch (e) { toast.error(errText(e)); } }}>Check connection</button>
      </div>
      {status && <pre className="overflow-x-auto rounded bg-slate-50 p-2 text-xs">{JSON.stringify(status, null, 1)}</pre>}
      <div className="flex gap-2">
        <input className="input" inputMode="tel" placeholder="Mobile for test message" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn-secondary" disabled={test.isPending || to.replace(/[^0-9]/g, '').length < 10} onClick={() => test.mutate({ method: 'post', url: '/api/settings/whatsapp/test', body: { to } })}>Send test</button>
      </div>
    </div>
  );
}

export function Account() {
  const [f, setF] = useState({ current: '', next: '' });
  const [busy, setBusy] = useState(false);
  const { session, setAuth } = useAuth();
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ token: string }>('/api/auth/change-password', f);
      if (session) setAuth(r.token, session);
      toast.success('Password changed');
      setF({ current: '', next: '' });
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-sm card space-y-3 p-4">
      <div className="font-semibold">Change password</div>
      <Field label="Current password"><input className="input" type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
      <Field label="New password"><input className="input" type="password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
      <button className="btn-primary w-full" disabled={busy || f.next.length < 6} onClick={submit}>{busy && <Spinner />} Save</button>
    </div>
  );
}

/** The one site this app runs for. The name shows on every screen and on forms; there is no site picker elsewhere. */
function SiteSetting() {
  const { data, refetch } = useQuery({ queryKey: ['main-site'], queryFn: () => api.get<{ id: string; name: string } | null>('/api/settings/site') });
  const [name, setName] = useState('');
  const session = useAuth((s) => s.session);
  const setSession = useAuth((s) => s.setSession);
  useEffect(() => { if (data) setName(data.name); }, [data]);
  const save = useSave({ success: 'Site name saved', onSuccess: (r: any) => { refetch(); if (session) setSession({ ...session, main_site: { id: r.id, name: r.name } }); } });
  return (
    <div className="card space-y-3 p-4">
      <div className="font-semibold">Site</div>
      <p className="text-xs text-slate-500">This app runs for one site. Every screen uses it — there is no site to choose anywhere else.</p>
      <Field label="Site name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. GUJARAT JHM HOTEL" /></Field>
      <button className="btn-primary" disabled={save.isPending || name.trim().length < 2 || name.trim() === data?.name} onClick={() => save.mutate({ method: 'put', url: '/api/settings/site', body: { name: name.trim() } })}>Save</button>
    </div>
  );
}
