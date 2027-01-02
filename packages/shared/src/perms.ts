/**
 * Page (module) + action permissions for "Custom" users. A permission is "module.action", e.g. "police.print".
 * Admin has all; Supervisor / Viewer keep their fixed rights (see roles.ts). New modules / actions: add them here.
 */
export interface PermAction { key: string; label: string; gu: string }
export interface PermModule { key: string; label: string; gu: string; path: string; group: 'Daily' | 'Money' | 'Masters' | 'Admin'; money?: boolean; actions: PermAction[] }

const V: PermAction = { key: 'view', label: 'Open / view', gu: 'જોવું' };
const a = (key: string, label: string, gu: string): PermAction => ({ key, label, gu });

export const PERM_MODULES: PermModule[] = [
  { key: 'dashboard', label: 'Dashboard', gu: 'ડેશબોર્ડ', path: '/', group: 'Daily', actions: [V] },
  { key: 'punch', label: 'Face attendance (mobile)', gu: 'ફેસ હાજરી', path: '/punch', group: 'Daily', actions: [a('view', 'Open / punch', 'હાજરી પૂરવી')] },
  { key: 'board', label: 'Agency board', gu: 'એજન્સી બોર્ડ', path: '/board', group: 'Daily', actions: [V] },
  { key: 'timesheet', label: 'Timesheet / bulk edit', gu: 'ટાઇમશીટ', path: '/timesheet', group: 'Daily', actions: [V, a('edit', 'Edit attendance', 'હાજરી સુધારવી')] },
  { key: 'attendance', label: 'Attendance', gu: 'હાજરી', path: '/attendance', group: 'Daily', actions: [V, a('edit', 'Add / edit punches', 'પંચ ઉમેરવા / સુધારવા'), a('export', 'Download / print', 'ડાઉનલોડ / પ્રિન્ટ')] },
  { key: 'diary', label: 'Site diary', gu: 'સાઇટ ડાયરી', path: '/diary', group: 'Daily', actions: [V, a('edit', 'Write', 'લખવું')] },
  { key: 'workers', label: 'Workers', gu: 'વર્કર', path: '/workers', group: 'Daily', actions: [V, a('add', 'Add', 'નવા ઉમેરવા'), a('edit', 'Edit / documents / group', 'સુધારવા / દસ્તાવેજ / ગ્રુપ'), a('delete', 'Delete', 'કાઢી નાખવા'), a('machine', 'Machine: send / face / IDs', 'મશીન: મોકલવા / ફેસ / ID'), a('export', 'Export', 'એક્સપોર્ટ')] },
  { key: 'spot', label: 'Spot registration', gu: 'સ્પોટ રજીસ્ટ્રેશન', path: '/workers/spot', group: 'Daily', actions: [a('view', 'Register workers', 'વર્કર રજીસ્ટર કરવા')] },
  { key: 'police', label: 'Police verification', gu: 'પોલીસ વેરિફિકેશન', path: '/police', group: 'Daily', actions: [V, a('print', 'Open / print form', 'ફોર્મ જોવું / પ્રિન્ટ'), a('status', 'Mark submitted / approved', 'સબમિટ / મંજૂર કરવું'), a('stamp', 'Photo of stamped form', 'સિક્કાવાળા ફોર્મનો ફોટો'), a('agency_details', 'Agency form details', 'એજન્સી ફોર્મ વિગત')] },
  { key: 'hisab', label: 'Agency hisab / khata', gu: 'એજન્સી હિસાબ / ખાતું', path: '/hisab', group: 'Money', money: true, actions: [V, a('edit', 'Add bills / entries', 'બિલ / એન્ટ્રી ઉમેરવી')] },
  { key: 'depart', label: 'Depart pay', gu: 'ડિપાર્ટ પે', path: '/depart', group: 'Money', money: true, actions: [V, a('pay', 'Pay', 'ચૂકવણી'), a('rate', 'Change rate / salary', 'રેટ / પગાર બદલવો'), a('slips', 'Slips PDF / Excel', 'સ્લિપ PDF / Excel'), a('whatsapp', 'Send WhatsApp', 'WhatsApp મોકલવું'), a('group', 'Set group', 'ગ્રુપ આપવું')] },
  { key: 'depart_register', label: 'Depart register', gu: 'ડિપાર્ટ રજીસ્ટર', path: '/depart-register', group: 'Money', money: true, actions: [V] },
  { key: 'payouts', label: 'Payouts', gu: 'પેઆઉટ', path: '/payouts', group: 'Money', money: true, actions: [V, a('pay', 'Pay', 'ચૂકવણી')] },
  { key: 'ledger', label: 'Advances / Bills / Paid', gu: 'એડવાન્સ / બિલ / ચૂકવણી', path: '/ledger', group: 'Money', money: true, actions: [V, a('add', 'New bill / advance', 'નવું બિલ / એડવાન્સ'), a('edit', 'Edit / link bills', 'બિલ સુધારવું / જોડવું'), a('delete', 'Delete bills / payments', 'બિલ / ચૂકવણી કાઢવી'), a('pay', 'Pay', 'ચૂકવણી'), a('release', 'Release hold', 'રોકેલ રકમ છોડવી'), a('send', 'WhatsApp / PDF', 'WhatsApp / PDF')] },
  { key: 'payment_history', label: 'Payment history', gu: 'ચૂકવણી ઇતિહાસ', path: '/payment-history', group: 'Money', money: true, actions: [V, a('edit', 'Edit payments', 'ચૂકવણી સુધારવી'), a('delete', 'Delete payments', 'ચૂકવણી કાઢવી')] },
  { key: 'agencies', label: 'Agencies', gu: 'એજન્સી', path: '/agencies', group: 'Masters', actions: [V, a('add', 'Add', 'નવી ઉમેરવી'), a('edit', 'Edit / rates', 'સુધારવી / રેટ'), a('delete', 'Delete', 'કાઢી નાખવી')] },
  { key: 'masters', label: 'Company / Client / Work', gu: 'કંપની / ક્લાયન્ટ / કામ', path: '/masters', group: 'Masters', actions: [V, a('edit', 'Add / edit / delete', 'ઉમેરવું / સુધારવું / કાઢવું')] },
  { key: 'devices', label: 'Devices (eSSL)', gu: 'મશીન (eSSL)', path: '/devices', group: 'Admin', actions: [V, a('manage', 'Commands / faces / settings', 'કમાન્ડ / ફેસ / સેટિંગ')] },
];

export const ALL_PERMS = PERM_MODULES.flatMap((m) => m.actions.map((x) => `${m.key}.${x.key}`));

/** Rights a role has without a custom list (keeps Supervisor / Viewer as they were). */
export function rolePerms(role: string | null | undefined, custom: string[] | null | undefined): string[] {
  if (role === 'admin') return ALL_PERMS;
  if (role === 'custom') return (custom ?? []).filter((p) => ALL_PERMS.includes(p));
  const free = PERM_MODULES.filter((m) => !m.money && m.group !== 'Admin');
  if (role === 'supervisor') return free.flatMap((m) => m.actions.map((x) => `${m.key}.${x.key}`)).filter((p) => !['agencies.add', 'agencies.edit', 'agencies.delete', 'masters.edit', 'workers.delete'].includes(p));
  if (role === 'viewer') return [...free.filter((m) => m.key !== 'punch' && m.key !== 'spot').map((m) => `${m.key}.view`), 'police.print', 'attendance.export', 'workers.export'];
  return [];
}

/** The module a page path belongs to (longest path match). */
export function moduleOfPath(path: string): PermModule | undefined {
  return [...PERM_MODULES].sort((x, y) => y.path.length - x.path.length).find((m) => (m.path === '/' ? path === '/' : path === m.path || path.startsWith(`${m.path}/`)));
}
