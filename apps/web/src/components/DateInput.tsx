import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { DayPicker, type DateRange } from 'react-day-picker';
import { gu } from 'date-fns/locale';
import 'react-day-picker/style.css';
import { CalendarDays, X } from 'lucide-react';
import { fmtDate, parseDmy, todayIST } from '@afb/shared';
import { cx } from './ui';

/**
 * The ONE date control of the app. Shows and accepts dd-mm-yyyy; value / onChange are yyyy-mm-dd.
 * Type the date (hyphens are added for you) or tap the calendar icon. Mobile: picker opens as a bottom sheet.
 */
const toDate = (iso?: string | null) => (iso ? new Date(`${iso}T00:00:00`) : undefined);
const toIso = (d?: Date) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '');

/** 12122026 → 12-12-2026 while typing. */
function mask(raw: string) {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('-');
}

function usePopover() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // The calendar is drawn outside the box (over everything), so clicks inside it must not close it.
    const h = (e: MouseEvent) => { const t = e.target as HTMLElement; if (box.current && !box.current.contains(t) && !t.closest?.('[data-date-pop]')) setOpen(false); };
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, [open]);
  return { open, setOpen, box };
}

const pickerClass = 'rdp-afb';

/**
 * Phone: bottom sheet. Tablet / desktop: a floating calendar placed under (or above) the field, drawn over the page,
 * so it never makes a popup or a table scroll.
 */
function Sheet({ open, onClose, children, title, anchor }: { open: boolean; onClose: () => void; children: React.ReactNode; title: string; anchor: RefObject<HTMLDivElement> }) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const h = 380, w = 320;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
      setPos(window.innerHeight - r.bottom < h && r.top > window.innerHeight - r.bottom ? { left, bottom: window.innerHeight - r.top + 4 } : { left, top: r.bottom + 4 });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, anchor]);
  if (!open) return null;
  return createPortal(
    <div data-date-pop="">
      <div className="fixed inset-0 z-[60] sm:hidden">
        <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
        <div className="absolute inset-x-0 bottom-0 rounded-t-xl bg-white p-3 pb-6 shadow-fluent28">
          <div className="mb-1 flex items-center justify-between px-1">
            <span className="text-sm font-semibold">{title}</span>
            <button type="button" className="rounded p-2 text-slate-500" onClick={onClose} aria-label="બંધ કરો">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex justify-center">{children}</div>
        </div>
      </div>
      {pos && <div className="fixed z-[60] hidden rounded-lg border border-line bg-white p-2 shadow-fluent28 sm:block" style={pos}>{children}</div>}
    </div>,
    document.body,
  );
}

export function DateInput({
  value,
  onChange,
  min,
  max,
  className,
  placeholder = 'dd-mm-yyyy',
  booked,
  autoFocus,
  id,
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  className?: string;
  placeholder?: string;
  /** dates to show as booked (red dot) in the picker */
  booked?: string[];
  autoFocus?: boolean;
  id?: string;
}) {
  const [text, setText] = useState(fmtDate(value));
  const [bad, setBad] = useState(false);
  const { open, setOpen, box } = usePopover();
  useEffect(() => {
    setText(fmtDate(value));
    setBad(false);
  }, [value]);

  const commit = (t: string) => {
    if (!t) return onChange('');
    const iso = parseDmy(t);
    const ok = !!iso && (!min || iso >= min) && (!max || iso <= max);
    setBad(!ok);
    if (ok) onChange(iso);
  };

  return (
    <div ref={box} className={cx('relative', className)}>
      <input
        id={id}
        className={cx('input pr-10 tabular-nums', bad && 'border-red-500 focus:border-red-500')}
        inputMode="numeric"
        placeholder={placeholder}
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => {
          const t = mask(e.target.value);
          setText(t);
          if (t.length === 10) commit(t);
        }}
        onBlur={() => text !== fmtDate(value) && commit(text)}
        aria-invalid={bad}
      />
      <button type="button" className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-brand-700" onClick={() => setOpen(!open)} aria-label="કેલેન્ડર ખોલો">
        <CalendarDays className="h-5 w-5" />
      </button>
      <Sheet open={open} anchor={box} onClose={() => setOpen(false)} title="તારીખ પસંદ કરો">
        <DayPicker
          className={pickerClass}
          mode="single"
          locale={gu}
          selected={toDate(value)}
          defaultMonth={toDate(value) ?? toDate(min) ?? toDate(todayIST())}
          onSelect={(d) => {
            if (!d) return;
            onChange(toIso(d));
            setOpen(false);
          }}
          disabled={[...(min ? [{ before: toDate(min)! }] : []), ...(max ? [{ after: toDate(max)! }] : [])]}
          modifiers={{ booked: (booked ?? []).map((b) => toDate(b)!) }}
          modifiersClassNames={{ booked: 'rdp-booked' }}
          captionLayout="dropdown"
          startMonth={new Date(2020, 0)}
          endMonth={new Date(new Date().getFullYear() + 3, 11)}
          footer={
            <button type="button" className="mt-2 w-full rounded py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50" onClick={() => { onChange(todayIST()); setOpen(false); }}>
              આજે ({fmtDate(todayIST())})
            </button>
          }
        />
      </Sheet>
    </div>
  );
}

/** From–to in one control: two typed boxes + one range calendar. */
export function DateRangeInput({
  from,
  to,
  onChange,
  min,
  booked,
  compact = false,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  min?: string;
  booked?: string[];
  /** One line only (for tool bars): no help line under the two boxes; the day count shows as a small badge. */
  compact?: boolean;
}) {
  const { open, setOpen, box } = usePopover();
  const [range, setRange] = useState<DateRange | undefined>({ from: toDate(from), to: toDate(to) });
  useEffect(() => setRange({ from: toDate(from), to: toDate(to) }), [from, to]);
  const days = from && to && to >= from ? Math.round((toDate(to)!.getTime() - toDate(from)!.getTime()) / 864e5) + 1 : 0;

  return (
    <div ref={box} className="relative">
      <div className={cx('grid gap-2', compact ? 'grid-cols-[1fr_auto_1fr] items-center' : 'grid-cols-2')}>
        <DateInput value={from} min={min} onChange={(f) => onChange(f, !to || to < f ? f : to)} />
        {compact && <button type="button" title="Pick from – to on the calendar" onClick={() => setOpen(!open)} className="rounded-md bg-brand-50 px-1.5 py-0.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-100">{days ? `${days}d` : '→'}</button>}
        <DateInput value={to} min={from || min} onChange={(t) => onChange(from && from <= t ? from : t, t)} />
      </div>
      <div className={cx('mt-1 flex items-center justify-between text-xs text-slate-500', compact && 'hidden')}>
        <span>{days ? `${days} દિવસ` : 'તારીખથી – તારીખ સુધી'}</span>
        <button type="button" className="font-semibold text-brand-700" onClick={() => setOpen(!open)}>
          કેલેન્ડરમાંથી પસંદ કરો
        </button>
      </div>
      <Sheet open={open} anchor={box} onClose={() => setOpen(false)} title="તારીખથી – સુધી પસંદ કરો">
        <DayPicker
          className={pickerClass}
          mode="range"
          locale={gu}
          selected={range}
          defaultMonth={toDate(from) ?? toDate(todayIST())}
          onSelect={(r) => {
            setRange(r);
            if (r?.from && r?.to) {
              onChange(toIso(r.from), toIso(r.to));
              if (r.from.getTime() !== r.to.getTime()) setOpen(false);
            }
          }}
          disabled={min ? { before: toDate(min)! } : undefined}
          modifiers={{ booked: (booked ?? []).map((b) => toDate(b)!) }}
          modifiersClassNames={{ booked: 'rdp-booked' }}
          numberOfMonths={1}
        />
      </Sheet>
    </div>
  );
}
