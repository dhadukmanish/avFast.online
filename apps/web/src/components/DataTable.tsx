import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cx } from './ui';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Value used for sorting; numbers sort as numbers. Omit = not sortable. */
  sort?: (row: T) => string | number | null | undefined;
  className?: string;
  headClassName?: string;
}

/** Sortable table with row checkboxes (the TanStack-table look without the extra package). */
export function DataTable<T extends { id: string }>({ rows, columns, selected, onSelect, initialSort, onRowClick, empty }: {
  rows: T[]; columns: Column<T>[]; selected?: string[]; onSelect?: (ids: string[]) => void;
  initialSort?: { key: string; dir: 'asc' | 'desc' }; onRowClick?: (row: T) => void; empty?: ReactNode;
}) {
  const [sort, setSort] = useState(initialSort ?? null);
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort?.key);
    if (!col?.sort || !sort) return rows;
    const get = col.sort;
    return [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      if (x == null || x === '') return 1; // blanks always last
      if (y == null || y === '') return -1;
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' });
      return sort.dir === 'asc' ? r : -r;
    });
  }, [rows, columns, sort]);
  const sel = new Set(selected ?? []);
  const allOn = sorted.length > 0 && sorted.every((r) => sel.has(r.id));
  const toggleAll = () => onSelect?.(allOn ? [] : sorted.map((r) => r.id));
  const toggle = (id: string) => onSelect?.(sel.has(id) ? [...sel].filter((x) => x !== id) : [...sel, id]);
  const head = (c: Column<T>) => {
    if (!c.sort) return c.header;
    const on = sort?.key === c.key;
    const Icon = !on ? ArrowUpDown : sort!.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <button className={cx('inline-flex items-center gap-1 hover:text-slate-900', on && 'text-brand-700')} onClick={() => setSort(on && sort!.dir === 'asc' ? { key: c.key, dir: 'desc' } : { key: c.key, dir: 'asc' })}>
        {c.header}<Icon className="h-3 w-3" />
      </button>
    );
  };
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-white">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-[1]">
          <tr>
            {onSelect && <th className="w-10 border-b border-line bg-slate-50 px-3 py-2"><input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Select all" /></th>}
            {columns.map((c) => <th key={c.key} className={cx('whitespace-nowrap border-b border-line bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-600', c.headClassName)}>{head(c)}</th>)}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.id} className={cx('group', sel.has(r.id) ? 'bg-brand-50/70' : 'hover:bg-slate-50', onRowClick && 'cursor-pointer')} onClick={() => onRowClick?.(r)}>
              {onSelect && <td className="border-b border-slate-100 px-3 py-1.5" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label="Select row" /></td>}
              {columns.map((c) => <td key={c.key} className={cx('whitespace-nowrap border-b border-slate-100 px-3 py-1.5', c.className)}>{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {!sorted.length && empty}
    </div>
  );
}
