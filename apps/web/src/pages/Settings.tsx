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
        <Field label="Face match strictness (0.40 strict – 0.60 loose)" hint="Default 0.50"><input className="input" inputMode="decimal" value={att.faceThreshold ?? '0.5'} onChange={(e) => setAtt({ ...att, faceThreshold: e.target.value })} /></Field>
        <button className="btn-primary" onClick={() => save.mutate({ method: 'put', url: '/api/settings/attendance', body: { cutoffHour: Math.min(8, Math.max(0, Number(att.cutoffHour) || 0)), dedupeMinutes: Math.max(0, Number(att.dedupeMinutes) || 2), faceThreshold: Math.min(0.7, Math.max(0.3, Number(att.faceThreshold) || 0.5)) } })}>Save</button>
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
