/** admin = everything; supervisor = own sites (workers, attendance, forms), no payouts/settings; viewer = read only; custom = only the pages / actions ticked for the user. */
export type Role = 'admin' | 'supervisor' | 'viewer' | 'custom';
export const ROLE_NAMES: Record<Role, string> = { admin: 'Admin', supervisor: 'Supervisor', viewer: 'Viewer', custom: 'Custom (choose pages & actions)' };
export type Permission = 'settings' | 'write' | 'money';
export function can(role: string | null | undefined, p: Permission): boolean {
  if (role === 'admin') return true;
  if (role === 'supervisor') return p === 'write';
  if (role === 'viewer') return false;
  return false;
}
