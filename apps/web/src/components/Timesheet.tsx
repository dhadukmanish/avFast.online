import { dateRange, fmtHours } from '@afb/shared';
import { useFitHeight } from '@/lib/fit';
import { fileUrl } from '@/lib/hooks';
import { cx } from './ui';

export interface SheetRow {
  worker: { id: string; code: string; name: string; agency_name: string | null; work_type: string | null; photo_file?: string | null; site_id: string | null };
  days: { date: string; first: string | null; last: string | null; hours: number; punches: number; missingOut: boolean; overridden?: boolean }[];
  total: { hours: number; days: number; amount: number | null };
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function Avatar({ name, file, size = 32 }: { name: string; file?: string | null; size?: number }) {
  const style = { width: size, height: size };
  return file ? <img src={fileUrl(file)} alt="" style={style} className="shrink-0 rounded-full object-cover ring-2 ring-white" loading="lazy" />
    : <span style={style} className="flex shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700 ring-2 ring-white">{name.slice(0, 1).toUpperCase()}</span>;
}

/**
 * Timesheet grid: one row per worker, one column per day showing IN → OUT and hours.
 * Green = full pair, amber = OUT missing, blue outline = corrected by hand, blank = absent. Click a cell to fix it.
 */
export function Timesheet({ rows, from, to, onCell, sel, onPick, onPickRow, onPickCol, scrollClass }: {
  /** Height limit of the scroll box, so the day header stays on top while scrolling down. */
  scrollClass?: string;
  rows: SheetRow[]; from: string; to: string; onCell?: (w: SheetRow['worker'], date: string) => void;
  /** Edit mode: selected cells (`workerId|date`), click / shift-click a cell, click a name (row) or a day (column). */
  sel?: Set<string>; onPick?: (workerId: string, date: string, shift: boolean) => void; onPickRow?: (workerId: string) => void; onPickCol?: (date: string) => void;
}) {
  const editing = !!sel;
  const days = dateRange(from, to);
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const fit = useFitHeight(16, !scrollClass);
  const dayTotal = (d: string) => rows.reduce((s, r) => s + (r.days.find((x) => x.date === d)?.hours ?? 0), 0);
  const dayCount = (d: string) => rows.filter((r) => r.days.some((x) => x.date === d)).length;
  return (
    <div ref={fit.ref} style={scrollClass ? undefined : fit.style} className={cx('overflow-auto overscroll-contain rounded-xl border border-line bg-white print:max-h-none print:overflow-visible print:rounded-none print:border-0', scrollClass ?? (fit.style ? '' : 'max-h-[calc(100vh-230px)]'))}>
      <table className="w-full border-separate border-spacing-0 text-xs print:text-[9px]">
        <thead>
          <tr>
            <th className="sticky left-0 top-0 z-[4] min-w-[190px] border-b border-line bg-slate-50 px-3 py-2 text-left print:min-w-[120px] text-[11px] font-semibold text-slate-600">Worker</th>
            {days.map((d) => {
              const dt = new Date(`${d}T00:00:00Z`);
              const sun = dt.getUTCDay() === 0;
              return (
                <th key={d} onClick={() => onPickCol?.(d)} title={editing ? 'Select this day for everyone' : undefined} className={cx('sticky top-0 z-[2] min-w-[78px] border-b border-l border-line px-1.5 py-2 text-center font-semibold print:min-w-0', editing && 'cursor-pointer hover:bg-brand-100', d === today ? 'bg-brand-50 text-brand-800' : sun ? 'bg-amber-50 text-amber-800' : 'bg-slate-50 text-slate-600')}>
                  <div className="text-[10px] font-medium opacity-70">{DOW[dt.getUTCDay()]}</div>
                  <div className="text-[13px]">{d.slice(8)}</div>
                </th>
              );
            })}
            <th className="sticky top-0 z-[2] min-w-[64px] border-b border-l border-line bg-slate-50 px-2 py-2 text-right text-[11px] font-semibold text-slate-600">Days</th>
            <th className="sticky top-0 z-[2] min-w-[72px] border-b border-l border-line bg-slate-50 px-2 py-2 text-right text-[11px] font-semibold text-slate-600">Hours</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.worker.id} className="group">
              <td onClick={() => onPickRow?.(r.worker.id)} title={editing ? 'Select all days of this worker' : undefined} className={cx('sticky left-0 z-[1] border-b border-line bg-white px-3 py-1.5 group-hover:bg-slate-50', editing && 'cursor-pointer')}>
                <div className="flex items-center gap-2">
                  <Avatar name={r.worker.name} file={r.worker.photo_file} size={28} />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-800">{r.worker.name}</div>
                    <div className="truncate text-[10.5px] text-slate-500">{[(r.worker as any).device_pin ? `ID ${(r.worker as any).device_pin}` : null, r.worker.code, r.worker.work_type].filter(Boolean).join(' · ')}</div>
                  </div>
                </div>
              </td>
              {days.map((d) => {
                const x = r.days.find((y) => y.date === d);
                const on = sel?.has(`${r.worker.id}|${d}`);
                const click = (e: { shiftKey: boolean }) => (editing ? onPick?.(r.worker.id, d, e.shiftKey) : onCell?.(r.worker, d));
                return (
                  <td key={d} className={cx('border-b border-l border-line p-1 text-center align-middle', d === today && 'bg-brand-50/40', on && '!bg-brand-100 outline outline-2 -outline-offset-2 outline-brand-500')}>
                    {x ? (
                      <button onClick={click} title={x.overridden ? `${x.hours ? 'Hours set by hand' : 'Marked absent by hand (machine punches are kept)'}${(x as any).note ? ` — ${(x as any).note}` : ''}${x.first ? ` · machine ${x.first} → ${x.last ?? '?'}` : ''}` : undefined}
                        className={cx('w-full rounded-md px-1 py-1 leading-tight transition hover:brightness-95',
                          x.missingOut ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-200' : 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200',
                          x.overridden && '!bg-brand-50 !text-brand-800 !ring-brand-200',
                          x.overridden && !x.hours && '!bg-red-50 !text-red-800 !ring-red-200')}>
                        {x.overridden && !x.hours ? <>
                          {/* Marked absent by hand: the machine punches stay saved but do not count. */}
                          <div className="text-[11px] font-bold">Absent</div>
                          <div className="text-[10px] opacity-75">(set)</div>
                        </> : <>
                          <div className="tabular-nums">{x.overridden && !x.first ? <span className="opacity-70">set by hand</span> : <>{x.first ?? '—'}<span className="opacity-50"> → </span>{x.last ?? (x.missingOut ? '?' : '—')}</>}</div>
                          <div className="text-[11px] font-bold tabular-nums">{fmtHours(x.hours)}</div>
                        </>}
                      </button>
                    ) : (
                      <button onClick={click} className="h-9 w-full rounded-md text-slate-300 hover:bg-slate-50">·</button>
                    )}
                  </td>
                );
              })}
              <td className="border-b border-l border-line px-2 text-right font-semibold tabular-nums">{r.total.days}</td>
              <td className="border-b border-l border-line px-2 text-right font-bold tabular-nums text-slate-900">{fmtHours(r.total.hours)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="text-[11px] font-semibold text-slate-700 [&>td]:sticky [&>td]:bottom-0 [&>td]:z-[2] [&>td]:border-t [&>td]:bg-slate-50 print:[&>td]:static">
            <td className="left-0 !z-[4] px-3 py-2">Present / hours</td>
            {days.map((d) => (
              <td key={d} className="border-l border-line px-1 py-2 text-center tabular-nums">{dayCount(d) ? <>{dayCount(d)}<div className="text-[10px] font-normal text-slate-500">{Math.round(dayTotal(d))}h</div></> : '—'}</td>
            ))}
            <td className="border-l border-line px-2 text-right tabular-nums">{rows.reduce((s, r) => s + r.total.days, 0)}</td>
            <td className="border-l border-line px-2 text-right tabular-nums">{fmtHours(rows.reduce((s, r) => s + r.total.hours, 0))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Small donut: value of total, with a coloured ring and a count bubble. */
export function Donut({ value, total, color, label, size = 112 }: { value: number; total: number; color: string; label: string; size?: number }) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const part = total ? Math.min(1, value / total) : 0;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" className="-rotate-90" style={{ width: size, height: size }}>
          <circle cx="50" cy="50" r={r} fill="none" stroke="#EEF0F3" strokeWidth="18" />
          <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="18" strokeDasharray={`${part * c} ${c}`} strokeLinecap={part > 0 && part < 1 ? 'round' : 'butt'} />
        </svg>
        <span className="absolute -left-1 -top-1 flex h-7 min-w-7 items-center justify-center rounded-full bg-white px-1.5 text-xs font-bold shadow-fluent" style={{ color }}>{value}</span>
        <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-slate-500">{total ? Math.round(part * 100) : 0}%</span>
      </div>
      <span className="text-xs font-medium" style={{ color }}>{label}</span>
    </div>
  );
}
