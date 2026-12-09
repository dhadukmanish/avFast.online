import { fmtDate, money } from '@afb/shared';

export type Basis = 'headcount' | 'hours' | 'machine' | 'measure';
export interface RateLine { id?: string; site_id: string | null; name: string; basis: Basis; unit: string; rate: number | string; total_qty: number | string | null; source: 'machine' | 'supervisor' }

/** How an agency is paid — each rate line is "quantity × rate"; the basis says where the quantity comes from. */
export const BASES: { value: Basis; label: string; short: string; unit: string; hint: string }[] = [
  { value: 'headcount', label: 'Per person per day (hajri)', short: 'Hajri', unit: 'man-day', hint: 'People present each day × rate' },
  { value: 'hours', label: 'By hours (day-hours = 1 day)', short: 'Hours', unit: 'day', hint: 'Worked hours ÷ day-hours = days × rate' },
  { value: 'machine', label: 'Machine on rent (per hour)', short: 'Machine', unit: 'hour', hint: 'Running hours × rate (JCB, crane…)' },
  { value: 'measure', label: 'Measured work (sq ft / meter / nos…)', short: 'Measure', unit: 'sq ft', hint: 'Work done × rate; give total work to see balance' },
];
export const UNITS = ['sq ft', 'sq m', 'meter', 'running ft', 'cu m', 'cu ft', 'nos', 'point', 'kg', 'ton', 'trip', 'lumpsum'];
export const basisShort = (b: string) => BASES.find((x) => x.value === b)?.short ?? b;
export const num = (v: unknown, d = 2) => (Number(v) || 0).toLocaleString('en-IN', { maximumFractionDigits: d });
/** Always 2 decimals (aligned numbers in reports). */
export const n2 = (v: unknown) => (Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const waLink = (mobile?: string | null, text = '') => {
  const d = String(mobile ?? '').replace(/\D/g, '').replace(/^0+/, '');
  const n = d.length === 10 ? `91${d}` : d;
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
};

/** WhatsApp text of an agency hisab. */
export function hisabMessage(h: any, org?: string) {
  const lines = (h.lines as any[]).filter((l) => l.qty > 0).map((l) => `• ${l.name}: ${num(l.qty)} ${l.unit} × ₹${num(l.rate)} = ${money(l.amount)}`);
  return [
    `*${h.agency.name}* — hisab ${fmtDate(h.from)} to ${fmtDate(h.to)}`,
    h.summary.people ? `People: ${h.summary.people} · Man-days: ${h.summary.man_days} · Hours: ${num(h.summary.hours)}` : '',
    ...lines,
    `*Total: ${money(h.total)}*`,
    `Khata — billed ${money(h.khata.billed)}, paid ${money(h.khata.paid + h.khata.advances)}, *balance ${money(h.khata.balance)}*`,
    org ? `— ${org}` : '',
  ].filter(Boolean).join('\n');
}
