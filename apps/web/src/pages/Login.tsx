import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { HardHat } from 'lucide-react';
import { api, errText } from '@/lib/api';
import { useAuth, type Session } from '@/lib/store';
import { Field, Spinner } from '@/components/ui';

export default function Login() {
  const [username, setU] = useState('');
  const [password, setP] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const setAuth = useAuth((s) => s.setAuth);
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await api.post<Session & { token: string }>('/api/auth/login', { username, password });
      const { token, ...s } = r;
      setAuth(token, s);
      nav(loc.state?.from ?? '/', { replace: true });
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-200 p-4">
      <form onSubmit={submit} className="card w-full max-w-sm p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand-600 text-white"><HardHat className="h-6 w-6" /></span>
          <div>
            <div className="text-lg font-bold">AvFast Labour</div>
            <div className="text-xs text-slate-500">Site attendance · workers · payouts</div>
          </div>
        </div>
        <Field label="Username" className="mb-3"><input className="input" autoCapitalize="none" autoComplete="username" value={username} onChange={(e) => setU(e.target.value)} autoFocus /></Field>
        <Field label="Password" className="mb-4"><input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setP(e.target.value)} /></Field>
        {err && <div className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
        <button className="btn-primary w-full" disabled={busy || !username || !password}>{busy && <Spinner />} Sign in</button>
      </form>
    </div>
  );
}
