import { create } from 'zustand';

export interface Session {
  user: { id: string; name: string; username: string; role: 'admin' | 'supervisor' | 'viewer' | 'custom'; perms?: string[] };
  sites: { id: string; name: string }[];
  org: { name?: string; address?: string; phone?: string };
  /** The one site this installation runs for (no site pickers in the app). */
  main_site?: { id: string; name: string } | null;
}
const TOKEN = 'avf.token';
const SITE = 'avf.site';

interface AuthState {
  token: string | null;
  session: Session | null;
  setAuth: (token: string, session: Session) => void;
  setSession: (s: Session) => void;
  logout: () => void;
}
export const useAuth = create<AuthState>((set) => ({
  token: localStorage.getItem(TOKEN),
  session: null,
  setAuth: (token, session) => {
    localStorage.setItem(TOKEN, token);
    set({ token, session });
  },
  setSession: (session) => set({ session }),
  logout: () => {
    localStorage.removeItem(TOKEN);
    set({ token: null, session: null });
  },
}));

/** Site picked in the header; '' = all my sites. Remembered on this phone. */
export const useSite = create<{ siteId: string; setSite: (id: string) => void }>((set) => ({
  siteId: localStorage.getItem(SITE) ?? '',
  setSite: (siteId) => {
    localStorage.setItem(SITE, siteId);
    set({ siteId });
  },
}));

type ToastKind = 'success' | 'error' | 'info';
interface ToastState {
  toasts: { id: number; kind: ToastKind; text: string }[];
  push: (kind: ToastKind, text: string) => void;
  remove: (id: number) => void;
}
export const useToast = create<ToastState>((set) => ({
  toasts: [],
  push: (kind, text) => {
    const id = Date.now() + Math.random();
    set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 6000 : 3000);
  },
  remove: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
export const toast = {
  success: (t: string) => useToast.getState().push('success', t),
  error: (t: string) => useToast.getState().push('error', t),
  info: (t: string) => useToast.getState().push('info', t),
};
