import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BookOpenCheck, UserPlus, Table2, HandCoins, Building2, Calculator, CalendarCheck, ClipboardList, ChevronDown, ChevronsLeft, ChevronsRight, Cpu, FileText, HardHat, History, Home, IndianRupee, KeyRound, LayoutGrid, LogOut, Menu, ScanFace, Settings2, Shield, UserCog, Users, Wallet, X } from 'lucide-react';
import { ROLE_NAMES, moduleOfPath, rolePerms } from '@afb/shared';
import { useAuth, useSite } from '@/lib/store';
import { api, queryClient } from '@/lib/api';
import { cx } from './ui';

export type Item = { to: string; label: string; icon: ReactNode; end?: boolean; admin?: boolean; write?: boolean; hot?: boolean };
export const NAV: { section: string; items: Item[] }[] = [
  {
    section: 'Daily',
    items: [
      { to: '/', label: 'Dashboard', icon: <Home className="h-4 w-4" />, end: true },
      { to: '/punch', label: 'Face attendance', icon: <ScanFace className="h-4 w-4" />, write: true },
      { to: '/board', label: 'Agency board', icon: <ClipboardList className="h-4 w-4" /> },
      { to: '/timesheet', label: 'Timesheet / bulk edit', icon: <Table2 className="h-4 w-4" />, hot: true },
      { to: '/attendance', label: 'Attendance', icon: <CalendarCheck className="h-4 w-4" /> },
      { to: '/diary', label: 'Site diary', icon: <BookOpenCheck className="h-4 w-4" /> },
      { to: '/workers', label: 'Workers', icon: <HardHat className="h-4 w-4" /> },
      { to: '/police', label: 'Police verification', icon: <Shield className="h-4 w-4" /> },
    ],
  },
  {
    section: 'Money',
    items: [
      { to: '/hisab', label: 'Agency hisab / khata', icon: <Calculator className="h-4 w-4" />, admin: true },
      { to: '/depart', label: 'Depart pay', icon: <HandCoins className="h-4 w-4" />, admin: true },
      { to: '/depart-register', label: 'Depart register', icon: <Table2 className="h-4 w-4" />, admin: true },
      { to: '/payouts', label: 'Payouts', icon: <IndianRupee className="h-4 w-4" />, admin: true },
      { to: '/ledger', label: 'Advances / Bills / Paid', icon: <Wallet className="h-4 w-4" />, admin: true },
      { to: '/payment-history', label: 'Payment history', icon: <History className="h-4 w-4" />, admin: true },
    ],
  },
  {
    section: 'Masters',
    items: [
      { to: '/agencies', label: 'Agencies', icon: <Users className="h-4 w-4" /> },
      { to: '/masters', label: 'Company / Client / Work', icon: <LayoutGrid className="h-4 w-4" /> },
    ],
  },
  {
    section: 'Admin',
    items: [
      { to: '/devices', label: 'Devices (eSSL)', icon: <Cpu className="h-4 w-4" />, admin: true },
      { to: '/users', label: 'Users', icon: <UserCog className="h-4 w-4" />, admin: true },
      { to: '/settings', label: 'Settings', icon: <Settings2 className="h-4 w-4" />, admin: true },
    ],
  },
];
const TITLES: [RegExp, string][] = [
  [/^\/$/, 'Dashboard'], [/^\/punch/, 'Face attendance'], [/^\/attendance/, 'Attendance'], [/^\/board/, 'Agency board'], [/^\/diary/, 'Site diary'], [/^\/timesheet/, 'Timesheet'], [/^\/hisab/, 'Agency hisab'], [/^\/depart-register/, 'Depart register'], [/^\/depart/, 'Depart pay'], [/^\/workers\/new/, 'New worker'], [/^\/workers\/spot/, 'Spot registration'], [/^\/workers\/[^/]+\/edit/, 'Edit worker'],
  [/^\/workers\/./, 'Worker'], [/^\/workers/, 'Workers'], [/^\/police/, 'Police verification'], [/^\/payouts\/statement/, 'Statement'], [/^\/payouts/, 'Payouts'], [/^\/ledger/, 'Advances / Bills / Paid'], [/^\/payment-history/, 'Payment history'],
  [/^\/agencies/, 'Agencies'], [/^\/sites/, 'Sites'], [/^\/masters/, 'Masters'], [/^\/devices/, 'Devices'], [/^\/users/, 'Users'], [/^\/settings/, 'Settings'], [/^\/account/, 'Account'],
];

// Coloured icons per menu group (text stays dark; only the icon takes the colour).
const ICON_TONE: Record<string, string> = {
  Daily: '[&_svg]:text-sky-600', Money: '[&_svg]:text-emerald-600', Masters: '[&_svg]:text-amber-600', Admin: '[&_svg]:text-violet-600',
};

/** Menus that can never be hidden (else Settings could not be reached again). */
export const ALWAYS_SHOWN = ['/settings'];

/** Menus hidden in Settings → Menu (for everyone). */
export function useHiddenMenus(): string[] {
  const { data } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Record<string, any>>('/api/settings'), staleTime: 60_000 });
  return ((data?.menu?.hidden ?? []) as string[]).filter((x) => !ALWAYS_SHOWN.includes(x));
}

/** Custom users: may this menu / page be opened? (pages not in the permission list stay admin-only) */
export function useMayOpen() {
  const u = useAuth((s) => s.session?.user);
  const perms = rolePerms(u?.role, u?.perms);
  return (path: string) => {
    if (u?.role !== 'custom') return true;
    if (path === '/account') return true;
    const m = moduleOfPath(path);
    return !!m && perms.includes(`${m.key}.view`);
  };
}

function useNav() {
  const role = useAuth((s) => s.session?.user.role);
  const hidden = useHiddenMenus();
  const may = useMayOpen();
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => (role === 'custom' ? may(i.to) : (!i.admin || role === 'admin') && (!i.write || role !== 'viewer')) && !hidden.includes(i.to)) })).filter((g) => g.items.length);
}

/** Custom user on a page not given to them. */
function NoAccess() {
  return (
    <div className="card mx-auto mt-10 max-w-md p-6 text-center">
      <div className="text-lg font-semibold">No access to this page</div>
      <p className="mt-1 text-sm text-slate-600">Ask the admin to give you this page in Users → Permissions.</p>
    </div>
  );
}

/** Sidebar folded to icons only (desktop), remembered in this browser. */
function useCollapsed(): [boolean, (v: boolean) => void] {
  const [c, setC] = useState(() => { try { return localStorage.getItem('sb-collapsed') === '1'; } catch { return false; } });
  useEffect(() => {
    document.documentElement.style.setProperty('--sbw', c ? '4rem' : '15rem');
    try { localStorage.setItem('sb-collapsed', c ? '1' : '0'); } catch { /* ignore */ }
  }, [c]);
  return [c, setC];
}

function Sidebar({ onNavigate, collapsed = false, onToggle }: { onNavigate?: () => void; collapsed?: boolean; onToggle?: () => void }) {
  const org = useAuth((s) => s.session?.org);
  return (
    <div className="flex h-full flex-col bg-slate-200 text-slate-700">
      <div className={cx('flex items-center gap-2.5 pb-3 pt-4', collapsed ? 'justify-center px-2' : 'px-4')}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-600 text-white"><HardHat className="h-5 w-5" /></span>
        {!collapsed && <div className="min-w-0">
          <div className="truncate text-[15px] font-bold text-slate-900">AvFast Labour</div>
          <div className="truncate text-[11px] text-slate-600">{org?.name ?? ''}</div>
        </div>}
      </div>
      <nav className={cx('flex-1 overflow-y-auto pb-4', collapsed ? 'px-2' : 'px-3')}>
        {useNav().map(({ section, items }) => (
          <div key={section}>
            {collapsed ? <div className="mx-2 my-2 border-t border-slate-300" /> : <div className="mx-3 mb-1 mt-4 text-[11px] font-semibold text-slate-500">{section}</div>}
            {items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.end} onClick={onNavigate} title={collapsed ? i.label : undefined} className={({ isActive }) => cx('relative my-0.5 flex items-center gap-3 rounded-md py-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-300 [&_svg]:stroke-[2.25]', collapsed ? 'justify-center px-0' : 'px-3', !i.hot && ICON_TONE[section],
                i.hot ? (isActive ? 'bg-brand-700 font-semibold text-white shadow-fluent' : 'bg-brand-600 font-semibold text-white shadow-sm hover:bg-brand-700')
                  : isActive ? cx('bg-white font-semibold text-brand-700 shadow-fluent', !collapsed && 'before:absolute before:bottom-2 before:left-0 before:top-2 before:w-[3px] before:rounded-full before:bg-brand-600') : 'hover:bg-white/60 hover:text-slate-900')}>
                {i.icon}
                {!collapsed && i.label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      {onToggle && (
        <button className={cx('m-2 flex items-center gap-2 rounded-md py-2 text-xs font-medium text-slate-600 hover:bg-white/70', collapsed ? 'justify-center' : 'px-3')} onClick={onToggle} title={collapsed ? 'Open menu' : 'Fold menu'}>
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Fold menu</>}
        </button>
      )}
    </div>
  );
}

/** Quick way to Spot registration from every screen (people who can add workers). */
function SpotButton() {
  const role = useAuth((s) => s.session?.user.role);
  const may = useMayOpen();
  if (!role || role === 'viewer' || !may('/workers/spot')) return null;
  return (
    <NavLink to="/workers/spot" title="Spot registration — add many workers at once" className={({ isActive }) => cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold shadow-sm transition', isActive ? 'bg-brand-700 text-white' : 'bg-brand-600 text-white hover:bg-brand-700')}>
      <UserPlus className="h-4 w-4" /><span className="hidden sm:inline">Spot registration</span>
    </NavLink>
  );
}

/** The site this app runs for (fixed; renamed in Settings → Site). */
function SiteName() {
  const name = useAuth((s) => s.session?.main_site?.name);
  return name ? <span className="hidden max-w-[220px] truncate rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-700 shadow-sm sm:inline-flex sm:items-center sm:gap-1.5"><Building2 className="h-3.5 w-3.5 text-brand-600" />{name}</span> : null;
}

/** Old site filter (kept for a future multi-site setup; not shown). */
export function SitePicker() {
  const sites = useAuth((s) => s.session?.sites ?? []);
  const { siteId, setSite } = useSite();
  useEffect(() => {
    if (siteId && sites.length && !sites.some((s) => s.id === siteId)) setSite('');
  }, [siteId, sites, setSite]);
  return (
    <select className="input !w-auto max-w-[150px] !py-1 text-sm sm:max-w-[220px]" value={siteId} onChange={(e) => { setSite(e.target.value); queryClient.invalidateQueries(); }}>
      <option value="">{sites.length === 1 ? sites[0].name : 'All sites'}</option>
      {sites.length > 1 && sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  );
}

function UserMenu() {
  const session = useAuth((s) => s.session);
  const logout = useAuth((s) => s.logout);
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  if (!session) return null;
  return (
    <div className="relative">
      <button className="flex items-center gap-1 rounded px-1.5 py-1 text-sm text-slate-700 hover:bg-white" onClick={() => setOpen(!open)}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">{(session.user.name || session.user.username).slice(0, 2).toUpperCase()}</span>
        <ChevronDown className="h-4 w-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-1 w-56 rounded-lg bg-white py-1 shadow-fluent28">
            <div className="border-b border-line px-3 py-2 text-xs text-slate-500">
              <b className="text-slate-700">{session.user.name}</b> ({session.user.username})<div>{ROLE_NAMES[session.user.role]}</div>
            </div>
            <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { setOpen(false); nav('/account'); }}><KeyRound className="h-4 w-4" /> Change password</button>
            <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50" onClick={() => { logout(); queryClient.clear(); nav('/login'); }}><LogOut className="h-4 w-4" /> Sign out</button>
          </div>
        </>
      )}
    </div>
  );
}

export function AppLayout() {
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useCollapsed();
  const loc = useLocation();
  const role = useAuth((s) => s.session?.user.role);
  const may = useMayOpen();
  const mayHere = may(loc.pathname);
  const nav = useNavigate();
  // Custom user without the dashboard: start on the first page they have.
  const first = NAV.flatMap((g) => g.items).find((i) => may(i.to))?.to;
  useEffect(() => { if (role === 'custom' && loc.pathname === '/' && !mayHere && first) nav(first, { replace: true }); }, [role, loc.pathname, mayHere, first]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setDrawer(false), [loc.pathname]);
  const title = TITLES.find(([re]) => re.test(loc.pathname))?.[1] ?? '';
  const item = (to: string, label: string, icon: ReactNode, end?: boolean) => (
    <NavLink to={to} end={end} className={({ isActive }) => cx('flex flex-1 flex-col items-center gap-0.5 py-2 text-[10.5px] font-medium', isActive ? 'text-brand-700' : 'text-slate-500')}>
      {icon}
      {label}
    </NavLink>
  );
  return (
    <div className="min-h-screen">
      <aside className={cx('fixed inset-y-0 left-0 z-20 hidden transition-[width] duration-150 lg:block print:hidden', collapsed ? 'w-16' : 'w-60')}><Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} /></aside>
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85%] shadow-xl">
            <button className="absolute right-2 top-4 z-10 rounded p-1.5 text-slate-500 hover:bg-white" onClick={() => setDrawer(false)}><X className="h-5 w-5" /></button>
            <Sidebar onNavigate={() => setDrawer(false)} />
          </div>
        </div>
      )}
      <div className={cx('min-h-screen bg-slate-200 transition-[padding] duration-150 print:bg-white print:pl-0', collapsed ? 'lg:pl-16' : 'lg:pl-60')}>
        <header className="sticky top-0 z-10 flex h-12 items-center justify-between gap-2 bg-slate-200 px-3 sm:px-5 print:hidden">
          <div className="flex min-w-0 items-center gap-1">
            <button className="rounded p-2 text-slate-700 hover:bg-white lg:hidden" onClick={() => setDrawer(true)} aria-label="Menu"><Menu className="h-5 w-5" /></button>
            <button className="hidden rounded p-1.5 text-slate-600 hover:bg-white lg:block" onClick={() => setCollapsed(!collapsed)} aria-label="Fold or open the menu" title={collapsed ? 'Open menu' : 'Fold menu'}><Menu className="h-5 w-5" /></button>
            <div className="truncate text-base font-bold text-slate-900">{title}</div>
          </div>
          <div className="flex items-center gap-1.5">
            <SpotButton />
            <SiteName />
            <UserMenu />
          </div>
        </header>
        <div className="min-h-[calc(100vh-3rem)] bg-canvas lg:rounded-tl-xl print:bg-white">
          <main className="mx-auto max-w-[1680px] px-3 pb-28 pt-4 sm:px-5 lg:pb-3 print:max-w-none print:p-0">
            {mayHere ? <Outlet /> : <NoAccess />}
          </main>
        </div>
      </div>
      {!/^\/punch/.test(loc.pathname) && (
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-20 flex items-end border-t border-slate-300 bg-slate-100 lg:hidden print:hidden">
          {item('/', 'Home', <Home className="h-5 w-5" />, true)}
          {item('/attendance', 'Attendance', <CalendarCheck className="h-5 w-5" />)}
          {role !== 'viewer' ? (
            <NavLink to="/punch" className="-mt-5 flex flex-1 flex-col items-center gap-0.5 pb-2 text-[10.5px] font-semibold text-brand-700">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-600 text-white shadow-fluent8 ring-4 ring-slate-100"><ScanFace className="h-6 w-6" /></span>
              Punch
            </NavLink>
          ) : item('/police', 'Police', <FileText className="h-5 w-5" />)}
          {role === 'admin' ? item('/workers', 'Workers', <HardHat className="h-5 w-5" />) : item('/diary', 'Diary', <BookOpenCheck className="h-5 w-5" />)}
          <button className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[10.5px] font-medium text-slate-500" onClick={() => setDrawer(true)}><Menu className="h-5 w-5" />More</button>
        </nav>
      )}
    </div>
  );
}
