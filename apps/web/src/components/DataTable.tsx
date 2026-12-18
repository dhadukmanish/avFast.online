import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Maximize2, Minimize2, X } from 'lucide-react';
import { cx } from './ui';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Value used for sorting; numbers sort as numbers. Omit = not sortable. */
  sort?: (row: T) => string | number | null | undefined;
  /** Plain value for right-click filter / copy (defaults to the sort value). */
  text?: (row: T) => string | number | null | undefined;
  /** Footer (totals) for the visible rows. */
  total?: (rows: T[]) => ReactNode;
  className?: string;
  headClassName?: string;
}
type Filter = { key: string; label: string; op: 'eq' | 'ne' | 'has'; value: string };

/**
 * Sortable, filterable table with row checkboxes. Right-click a cell: keep only / hide that value, contains…, sort, copy.
 * `dense` = compact report rows.
 */
export function DataTable<T extends { id: string }>({ rows, columns, selected, onSelect, initialSort, onRowClick, empty, dense, onVisible, search, actions }: {
  /** Buttons shown above the table in full screen (e.g. Pay), since the page toolbar is hidden then. */
  actions?: ReactNode;
  rows: T[]; columns: Column<T>[]; selected?: string[]; onSelect?: (ids: string[]) => void;
  initialSort?: { key: string; dir: 'asc' | 'desc' }; onRowClick?: (row: T) => void; empty?: ReactNode; dense?: boolean;
  /** Called with the rows left after filters (for exports). */
  onVisible?: (rows: T[]) => void;
  /** A search box under every header (contains-match on that column). */
  search?: boolean;
}) {
  const [sort, setSort] = useState(initialSort ?? null);
  const [filters, setFilters] = useState<Filter[]>([]);
  const [colQ, setColQ] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<{ x: number; y: number; col: Column<T>; value: string } | null>(null);
  const valueOf = (c: Column<T>, r: T) => {
    const v = (c.text ?? c.sort)?.(r);
    return v == null ? '' : String(v);
  };
  const shown = useMemo(() => {
    let list = rows;
    for (const f of filters) {
      const c = columns.find((x) => x.key === f.key);
      if (!c) continue;
      const q = f.value.toLowerCase();
      list = list.filter((r) => {
        const v = valueOf(c, r).toLowerCase();
        return f.op === 'eq' ? v === q : f.op === 'ne' ? v !== q : v.includes(q);
      });
    }
    for (const [k, q] of Object.entries(colQ)) {
      const c = columns.find((x) => x.key === k);
      const t = q.trim().toLowerCase();
      if (c && t) list = list.filter((r) => valueOf(c, r).toLowerCase().includes(t));
    }
    const col = columns.find((c) => c.key === sort?.key);
    if (!col?.sort || !sort) return list;
    const get = col.sort;
    return [...list].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      if (x == null || x === '') return 1; // blanks always last
      if (y == null || y === '') return -1;
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' });
      return sort.dir === 'asc' ? r : -r;
    });
  }, [rows, columns, sort, filters, colQ]);
  useEffect(() => onVisible?.(shown), [shown]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); };
  }, [menu]);

  const sel = new Set(selected ?? []);
  const allOn = shown.length > 0 && shown.every((r) => sel.has(r.id));
  const toggleAll = () => onSelect?.(allOn ? [] : shown.map((r) => r.id));
  const toggle = (id: string) => onSelect?.(sel.has(id) ? [...sel].filter((x) => x !== id) : [...sel, id]);
  const head = (c: Column<T>) => {
    if (!c.sort) return c.header;
    const on = sort?.key === c.key;
    const Icon = !on ? ArrowUpDown : sort!.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <button className={cx('inline-flex items-center gap-1 hover:text-slate-900', right(c) && 'flex-row-reverse', on && 'text-brand-700')} onClick={() => setSort(on && sort!.dir === 'asc' ? { key: c.key, dir: 'desc' } : { key: c.key, dir: 'asc' })}>
        {c.header}<Icon className="h-3 w-3" />
      </button>
    );
  };
  const right = (c: Column<T>) => /\btext-right\b/.test(c.className ?? '');
  const label = (c: Column<T>) => (typeof c.header === 'string' ? c.header : c.key);
  const add = (f: Filter) => { setFilters((p) => [...p.filter((x) => !(x.key === f.key && x.op === f.op)), f]); setMenu(null); };
  const pad = dense ? 'px-3 py-1' : 'px-3 py-1.5';
  const hasTotals = columns.some((c) => c.total);
  // Full screen: the table alone over the whole screen (Esc to come back).
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.fixed.z-50') && setFull(false);
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [full]);
  return (
    <div className={full ? 'fixed inset-0 z-40 flex flex-col bg-canvas p-2 sm:p-3' : undefined}>
      <div className="mb-1 flex items-center justify-end gap-2 text-xs text-slate-500 print:hidden">
        {selected && selected.length > 0 && <span className="mr-auto font-medium text-brand-700">{selected.length} ticked</span>}
        {full && actions && <span className="mr-auto flex flex-wrap items-center gap-1.5">{actions}</span>}
        <span>{shown.length} row(s)</span>
        <button type="button" className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-2 py-0.5 font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700" onClick={() => setFull(!full)} title={full ? 'Back (Esc)' : 'Show this table on the whole screen'}>
          {full ? <><Minimize2 className="h-3.5 w-3.5" /> Exit full screen</> : <><Maximize2 className="h-3.5 w-3.5" /> Full screen</>}
        </button>
      </div>
      {filters.length > 0 && (
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          {filters.map((f, i) => (
            <span key={i} className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-brand-800">
              {f.label} {f.op === 'eq' ? '=' : f.op === 'ne' ? '≠' : '∋'} <b>{f.value || '(blank)'}</b>
              <button onClick={() => setFilters(filters.filter((_, j) => j !== i))} aria-label="Remove filter"><X className="h-3 w-3" /></button>
            </span>
          ))}
          <button className="text-slate-500 underline" onClick={() => setFilters([])}>Clear</button>
          <span className="text-slate-400">{shown.length} of {rows.length}</span>
        </div>
      )}
      <div className={cx('rounded-xl border border-line bg-white', full ? 'min-h-0 flex-1 overflow-auto' : 'overflow-x-auto')}>
        <table className={cx('border-separate border-spacing-0 tabular-nums', dense ? 'w-full text-xs' : 'w-full text-sm')}>
          <thead className="sticky top-0 z-[1]">
            <tr>
              {onSelect && <th className={cx('w-8 border-b border-line bg-slate-50', pad)}><input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Select all" /></th>}
              {columns.map((c) => <th key={c.key} className={cx('whitespace-nowrap border-b border-line bg-slate-50 text-xs font-semibold text-slate-600', right(c) ? 'text-right' : 'text-left', pad, c.headClassName)}>{head(c)}</th>)}
              {dense && <th className="w-full border-b border-line bg-slate-50" />}
            </tr>
            {search && (
              <tr>
                {onSelect && <th className="border-b border-line bg-slate-50" />}
                {columns.map((c) => (
                  <th key={c.key} className="border-b border-line bg-slate-50 px-1 py-1">
                    {(c.text || c.sort) && <input className={cx('w-full min-w-[3rem] rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-normal outline-none focus:border-brand-400', right(c) && 'text-right')} placeholder="Search" value={colQ[c.key] ?? ''} onChange={(e) => setColQ((p) => ({ ...p, [c.key]: e.target.value }))} />}
                  </th>
                ))}
                {dense && <th className="border-b border-line bg-slate-50" />}
              </tr>
            )}
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className={cx('group', sel.has(r.id) ? 'bg-brand-50/70' : 'hover:bg-slate-50', onRowClick && 'cursor-pointer')} onClick={() => onRowClick?.(r)}>
                {onSelect && <td className={cx('border-b border-slate-100', pad)} onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label="Select row" /></td>}
                {columns.map((c) => (
                  <td key={c.key} className={cx('whitespace-nowrap border-b border-slate-100', pad, c.className)}
                    onContextMenu={(e) => { e.preventDefault(); setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 260), col: c, value: valueOf(c, r) }); }}>
                    {c.cell(r)}
                  </td>
                ))}
                {dense && <td className="border-b border-slate-100" />}
              </tr>
            ))}
          </tbody>
          {hasTotals && shown.length > 0 && (
            <tfoot>
              <tr className="bg-slate-50 font-semibold">
                {onSelect && <td className={pad} />}
                {columns.map((c) => <td key={c.key} className={cx('whitespace-nowrap border-t border-line', pad, c.className)}>{c.total?.(shown)}</td>)}
                {dense && <td className="border-t border-line" />}
              </tr>
            </tfoot>
          )}
        </table>
        {!shown.length && empty}
      </div>
      {menu && (
        <div className="fixed z-50 w-56 overflow-hidden rounded-lg border border-line bg-white py-1 text-sm shadow-lg" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <div className="truncate px-3 py-1 text-xs text-slate-400">{label(menu.col)}: {menu.value || '(blank)'}</div>
          {(menu.col.text || menu.col.sort) && <>
            <Item onClick={() => add({ key: menu.col.key, label: label(menu.col), op: 'eq', value: menu.value })}>Only this value</Item>
            <Item onClick={() => add({ key: menu.col.key, label: label(menu.col), op: 'ne', value: menu.value })}>Hide this value</Item>
            <Item onClick={() => { const v = window.prompt(`${label(menu.col)} contains…`, menu.value); if (v != null) add({ key: menu.col.key, label: label(menu.col), op: 'has', value: v }); else setMenu(null); }}>Contains…</Item>
          </>}
          {menu.col.sort && <>
            <Item onClick={() => { setSort({ key: menu.col.key, dir: 'asc' }); setMenu(null); }}>Sort ascending</Item>
            <Item onClick={() => { setSort({ key: menu.col.key, dir: 'desc' }); setMenu(null); }}>Sort descending</Item>
          </>}
          <Item onClick={() => { void navigator.clipboard?.writeText(menu.value); setMenu(null); }}>Copy</Item>
          {filters.length > 0 && <Item onClick={() => { setFilters([]); setMenu(null); }}>Clear all filters</Item>}
        </div>
      )}
    </div>
  );
}

function Item({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button className="block w-full px-3 py-1.5 text-left hover:bg-slate-100" onClick={onClick}>{children}</button>;
}
