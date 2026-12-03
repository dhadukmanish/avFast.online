/** admin = everything; supervisor = own sites (workers, attendance, forms), no payouts/settings; viewer = read only. */
export type Role = 'admin' | 'supervisor' | 'viewer';
export const ROLE_NAMES: Record<Role, string> = { admin: 'Admin', supervisor: 'Supervisor', viewer: 'Viewer' };
export type Permission = 'settings' | 'write' | 'money';
export function can(role: string | null | undefined, p: Permission): boolean {
  if (role === 'admin') return true;
  if (role === 'supervisor') return p === 'write';
  if (role === 'viewer') return false;
  return false;
}
