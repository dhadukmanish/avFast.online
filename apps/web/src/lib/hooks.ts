import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { addDays, can, moduleOfPath, rolePerms, todayIST, type Permission } from '@afb/shared';
import { api, qs } from './api';
import { useAuth, useSite } from './store';

/** The rights ("module.action") of the signed-in user. */
export const usePerms = () => {
  const u = useAuth((s) => s.session?.user);
  return rolePerms(u?.role, u?.perms);
};
/** usePerm()('police.print') → may this user do it? */
export const usePerm = () => {
  const perms = usePerms();
  return (p: string) => perms.includes(p);
};
/**
 * can('write') etc. For Custom users 'write' means: any action (besides view) on the page that is open now,
 * and "module.action" asks for one right.
 */
export const useCan = () => {
  const u = useAuth((s) => s.session?.user);
  const perms = rolePerms(u?.role, u?.perms);
  const path = useLocation().pathname;
  return (p: Permission | `${string}.${string}`) => {
    if (p.includes('.')) return perms.includes(p);
    if (u?.role !== 'custom') return can(u?.role, p as Permission);
    if (p !== 'write') return false;
    const m = moduleOfPath(path);
    return !!m && perms.some((x) => x.startsWith(`${m.key}.`) && x !== `${m.key}.view`);
  };
};
export const useIsAdmin = () => useAuth((s) => s.session?.user.role === 'admin');

export interface Site { id: string; name: string; company_id: string | null; company_name: string | null; company_address: string | null; client_name: string | null; address: string | null; city: string | null; police_station: string | null; contact_person: string | null; contact_mobile: string | null; latitude: number | null; longitude: number | null; geofence_m: number; is_active: boolean; workers: number }
export interface Agency { id: string; name: string; contact_person: string | null; mobile: string | null; address: string | null; gst_no: string | null; pan_no: string | null; license_no: string | null; license_file: string | null; contract_type: 'attendance' | 'lumpsum'; bank_name: string | null; account_no: string | null; ifsc_code: string | null; is_active: boolean; workers: number; work_types: { id: number; name: string }[] }
export interface Named { id: string; name: string; [k: string]: any }

export const useSites = (all = false) => useQuery({ queryKey: ['sites', all], queryFn: () => api.get<Site[]>('/api/sites-full').then((r) => (all ? r : r.filter((s) => s.is_active))) });
export const useAgencies = () => useQuery({ queryKey: ['agencies'], queryFn: () => api.get<Agency[]>('/api/agencies') });
export const useWorkTypes = () => useQuery({ queryKey: ['work-types'], queryFn: () => api.get<{ id: number; name: string }[]>('/api/work-types') });
export const useCompanies = () => useQuery({ queryKey: ['companies'], queryFn: () => api.get<Named[]>('/api/companies?all=1') });
export const useClients = () => useQuery({ queryKey: ['clients'], queryFn: () => api.get<Named[]>('/api/clients?all=1') });
export const useWorkers = (f: { site_id?: string; agency_id?: string; status?: string } = {}) =>
  useQuery({ queryKey: ['workers', f], queryFn: () => api.get<any[]>(`/api/workers${qs(f)}`) });

/** Header site picker value. */
// One-site installation: every screen works on the main site (Settings → Site); the old header picker is gone.
export const useSiteId = () => {
  const main = useAuth((s) => s.session?.main_site?.id);
  const picked = useSite((s) => s.siteId);
  return main ?? picked;
};
export const useMainSite = () => useAuth((s) => s.session?.main_site ?? null);

/** Uploaded file URL usable in <img src>. */
export const fileUrl = (key?: string | null) => (key ? `/api/files/${key}?t=${encodeURIComponent(useAuth.getState().token ?? '')}` : '');

export type Preset = 'today' | 'week' | 'lastweek' | 'month' | 'lastmonth' | 'year' | 'custom';
/** Date ranges: week starts Monday; year = Indian financial year (Apr–Mar). */
export function presetRange(p: Preset): { from: string; to: string } {
  const t = todayIST();
  const d = new Date(`${t}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  const ym = t.slice(0, 7);
  const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  switch (p) {
    case 'today': return { from: t, to: t };
    case 'week': return { from: addDays(t, -dow), to: t };
    case 'lastweek': return { from: addDays(t, -dow - 7), to: addDays(t, -dow - 1) };
    case 'month': return { from: `${ym}-01`, to: t };
    case 'lastmonth': {
      const pm = m === 1 ? 12 : m - 1;
      const py = m === 1 ? y - 1 : y;
      return { from: `${py}-${String(pm).padStart(2, '0')}-01`, to: monthEnd(py, pm) };
    }
    case 'year': return { from: `${m >= 4 ? y : y - 1}-04-01`, to: t };
    default: return { from: `${ym}-01`, to: t };
  }
}
export const PRESETS: { value: Preset; label: string }[] = [
  { value: 'today', label: 'Today' }, { value: 'week', label: 'This week' }, { value: 'lastweek', label: 'Last week' },
  { value: 'month', label: 'This month' }, { value: 'lastmonth', label: 'Last month' }, { value: 'year', label: 'This year (FY)' }, { value: 'custom', label: 'Custom' },
];
