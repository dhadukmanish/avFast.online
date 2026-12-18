/** Each name (agency, work type…) gets its own soft colour, the same every time. */
const TONES = ['bg-sky-100 text-sky-900', 'bg-emerald-100 text-emerald-900', 'bg-violet-100 text-violet-900', 'bg-amber-100 text-amber-900', 'bg-rose-100 text-rose-900', 'bg-teal-100 text-teal-900', 'bg-indigo-100 text-indigo-900', 'bg-lime-100 text-lime-900', 'bg-orange-100 text-orange-900', 'bg-cyan-100 text-cyan-900', 'bg-fuchsia-100 text-fuchsia-900'];
export const tone = (s: string | null | undefined) => (s ? TONES[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length] : 'bg-slate-100 text-slate-600');
export const chip = 'inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold';
