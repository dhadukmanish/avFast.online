import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, Columns3, FilterX, Layers, Maximize2, Minimize2, RefreshCw, Search, X } from 'lucide-react';
import { cx } from './ui';
import { useFitHeight } from '@/lib/fit';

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
  /** Grid mode: hidden until turned on in the column chooser. */
  hidden?: boolean;
  /** Grid mode: can be dragged to the group panel (default: when it has a text/sort value). */
  groupable?: boolean;
  /** Phone card view: false = leave this column out of the card (e.g. day-by-day columns). */
  card?: boolean;
}
type Filter = { key: string; label: string; op: 'eq' | 'ne' | 'has'; value: string };

/**
 * Sortable, filterable table with row checkboxes. Right-click a cell: keep only / hide that value, contains…, sort, copy.
 * `dense` = compact report rows.
 */
export function DataTable<T extends { id: string }>({ rows, columns: allColumns, selected, onSelect, initialSort, onRowClick, empty, dense, onVisible, search, actions, grid, storageKey, onRefresh, found, rowClass }: {
  /**
   * Grid mode (industry style): tool bar with group panel (drag a column header there), quick search over all columns,
   * column chooser, clear filters, refresh, zebra rows, column lines and a header that stays on top while scrolling.
   */
  grid?: boolean;
  /** Remember hidden columns and grouping in this browser under this name. */
  storageKey?: string;
  onRefresh?: () => void;
  /** Footer text, e.g. (n) => `${n} workers found`. */
  found?: (n: number) => ReactNode;
  rowClass?: (row: T) => string | undefined;
  /** Buttons shown above the table in full screen (e.g. Pay), since the page toolbar is hidden then. */
  actions?: ReactNode;
  rows: T[]; columns: Column<T>[]; selected?: string[]; onSelect?: (ids: string[]) => void;
  initialSort?: { key: string; dir: 'asc' | 'desc' }; onRowClick?: (row: T) => void; empty?: ReactNode; dense?: boolean;
  /** Called with the rows left after filters (for exports). */
  onVisible?: (rows: T[]) => void;
  /** A search box under every header (contains-match on that column). */
  search?: boolean;
}) {
  const saved = (() => { try { return storageKey ? JSON.parse(localStorage.getItem(`grid:${storageKey}`) ?? 'null') : null; } catch { return null; } })();
  const [hiddenCols, setHiddenCols] = useState<string[]>(() => saved?.hidden ?? allColumns.filter((c) => c.hidden).map((c) => c.key));
  const [groupKey, setGroupKey] = useState<string | null>(saved?.group ?? null);
  const [quick, setQuick] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [chooser, setChooser] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  useEffect(() => { if (storageKey) try { localStorage.setItem(`grid:${storageKey}`, JSON.stringify({ hidden: hiddenCols, group: groupKey })); } catch { /* ignore */ } }, [storageKey, hiddenCols.join(','), groupKey]);
  const columns = grid ? allColumns.filter((c) => !hiddenCols.includes(c.key)) : allColumns;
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
      const c = allColumns.find((x) => x.key === f.key);
      if (!c) continue;
      const q = f.value.toLowerCase();
      list = list.filter((r) => {
        const v = valueOf(c, r).toLowerCase();
        return f.op === 'eq' ? v === q : f.op === 'ne' ? v !== q : v.includes(q);
      });
    }
    for (const [k, q] of Object.entries(colQ)) {
      const c = allColumns.find((x) => x.key === k);
      const t = q.trim().toLowerCase();
      if (c && t) list = list.filter((r) => valueOf(c, r).toLowerCase().includes(t));
    }
    const qq = quick.trim().toLowerCase();
    if (qq) list = list.filter((r) => allColumns.some((c) => valueOf(c, r).toLowerCase().includes(qq)));
    const col = allColumns.find((c) => c.key === sort?.key);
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
  }, [rows, allColumns, sort, filters, colQ, quick]);
  useEffect(() => onVisible?.(shown), [shown]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); };
  }, [menu]);

  const groupCol = grid && groupKey ? allColumns.find((c) => c.key === groupKey) ?? null : null;
  const groups = useMemo(() => {
    if (!groupCol) return null;
    const m = new Map<string, T[]>();
    for (const r of shown) { const k = valueOf(groupCol, r); const x = m.get(k) ?? []; x.push(r); m.set(k, x); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
  }, [shown, groupCol]);
  const canGroup = (c: Column<T>) => c.groupable ?? !!(c.text || c.sort);

  useEffect(() => { if (!chooser) return; const c = () => setChooser(false); window.addEventListener('click', c); return () => window.removeEventListener('click', c); }, [chooser]);
  const sel = new Set(selected ?? []);
  const allOn = shown.length > 0 && shown.every((r) => sel.has(r.id));
  const toggleAll = () => onSelect?.(allOn ? [] : shown.map((r) => r.id));
  const toggle = (id: string) => onSelect?.(sel.has(id) ? [...sel].filter((x) => x !== id) : [...sel, id]);
  const head = (c: Column<T>) => {
    if (!c.sort) return c.header;
    const on = sort?.key === c.key;
    const Icon = !on ? ArrowUpDown : sort!.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <button className={cx('inline-flex items-center gap-1', grid ? 'hover:text-white' : 'hover:text-slate-900', right(c) && 'flex-row-reverse', on && (grid ? 'text-amber-300' : 'text-brand-700'))} onClick={() => setSort(on && sort!.dir === 'asc' ? { key: c.key, dir: 'desc' } : { key: c.key, dir: 'asc' })}>
        {c.header}<Icon className="h-3 w-3" />
      </button>
    );
  };
  const right = (c: Column<T>) => /\btext-right\b/.test(c.className ?? '');
  const line = grid ? 'border-r border-slate-300/70 last:border-r-0' : '';
  const headLine = grid ? 'border-r border-white/15 last:border-r-0' : '';
  const rowLine = grid ? 'border-slate-200' : 'border-slate-100';
  const label = (c: Column<T>) => (typeof c.header === 'string' ? c.header : c.key);
  const add = (f: Filter) => { setFilters((p) => [...p.filter((x) => !(x.key === f.key && x.op === f.op)), f]); setMenu(null); };
  const pad = grid ? 'px-2.5 py-[5px]' : dense ? 'px-3 py-1' : 'px-3 py-1.5';
  const hasTotals = columns.some((c) => c.total);
  // Full screen: the table alone over the whole screen (Esc to come back).
  const [full, setFull] = useState(false);
  const fit = useFitHeight(found || grid ? 40 : 16, !!grid && !full);
  // Phones: grid rows become cards (label : value), easier to read than a wide table.
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 767px)');
    const on = () => setMobile(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  const [cardLimit, setCardLimit] = useState(60);
  const cards = !!grid && mobile && !full;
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
      {grid && (
        <div className="mb-0 flex flex-wrap items-center gap-2 rounded-t-xl border border-b-0 border-line bg-white px-2 py-1.5 print:hidden">
          <div className={cx('hidden min-h-[30px] min-w-[220px] flex-1 items-center gap-2 rounded-md border border-dashed px-2 text-xs md:flex', dragOver ? 'border-brand-500 bg-brand-50' : 'border-slate-300 text-slate-400')}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); const k = e.dataTransfer.getData('text/col'); if (k) { setGroupKey(k); setClosed(new Set()); } }}>
            <Layers className="h-3.5 w-3.5 shrink-0" />
            {groupCol ? <span className="inline-flex items-center gap-1 rounded bg-brand-600 px-2 py-0.5 font-semibold text-white">Grouped by {label(groupCol)}<button onClick={() => setGroupKey(null)} aria-label="Remove grouping"><X className="h-3 w-3" /></button></span>
              : <span>Drag a column header here to group</span>}
            <select className="ml-auto rounded border-0 bg-transparent py-0 text-xs text-slate-500 focus:ring-0" value={groupKey ?? ''} onChange={(e) => { setGroupKey(e.target.value || null); setClosed(new Set()); }} title="Group by">
              <option value="">No group</option>{allColumns.filter(canGroup).map((c) => <option key={c.key} value={c.key}>{label(c)}</option>)}
            </select>
          </div>
          <label className="relative flex-1 md:flex-none"><Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" /><input className="h-[30px] w-full rounded-md border border-slate-300 pl-7 pr-2 text-xs outline-none focus:border-brand-400 md:w-52" placeholder="Quick search grid" value={quick} onChange={(e) => setQuick(e.target.value)} /></label>
          <div className="relative">
            <button type="button" className="grid-btn" title="Show / hide columns" onClick={(e) => { e.stopPropagation(); setChooser(!chooser); }}><Columns3 className="h-4 w-4" /></button>
            {chooser && (
              <div className="absolute right-0 top-full z-30 mt-1 max-h-80 w-56 overflow-auto rounded-lg border border-line bg-white p-1 text-sm shadow-lg" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-400"><span>Columns</span><button className="text-brand-700" onClick={() => setHiddenCols([])}>Show all</button></div>
                {allColumns.map((c) => <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-slate-50"><input type="checkbox" checked={!hiddenCols.includes(c.key)} onChange={() => setHiddenCols((h) => (h.includes(c.key) ? h.filter((x) => x !== c.key) : [...h, c.key]))} />{label(c) || c.key}</label>)}
              </div>
            )}
          </div>
          <button type="button" className="grid-btn" title="Clear all filters and searches" disabled={!filters.length && !quick && !Object.values(colQ).some(Boolean)} onClick={() => { setFilters([]); setQuick(''); setColQ({}); }}><FilterX className="h-4 w-4" /></button>
          {groups && <button type="button" className="grid-btn text-xs font-semibold" title="Open / close all groups" onClick={() => setClosed(closed.size ? new Set() : new Set(groups.map((g) => g[0])))}>{closed.size ? 'Open all' : 'Close all'}</button>}
          {onRefresh && <button type="button" className="grid-btn" title="Refresh" onClick={onRefresh}><RefreshCw className="h-4 w-4" /></button>}
          <button type="button" className="grid-btn" onClick={() => setFull(!full)} title={full ? 'Exit full screen (Esc)' : 'Full screen'}>{full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button>
          {full && actions && <span className="flex flex-wrap items-center gap-1.5">{actions}</span>}
        </div>
      )}
      {!grid && <div className="mb-1 flex items-center justify-end gap-2 text-xs text-slate-500 print:hidden">
        {selected && selected.length > 0 && <span className="mr-auto font-medium text-brand-700">{selected.length} ticked</span>}
        {full && actions && <span className="mr-auto flex flex-wrap items-center gap-1.5">{actions}</span>}
        <span>{shown.length} row(s)</span>
        <button type="button" className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-2 py-0.5 font-medium text-slate-600 hover:border-brand-300 hover:text-brand-700" onClick={() => setFull(!full)} title={full ? 'Back (Esc)' : 'Show this table on the whole screen'}>
          {full ? <><Minimize2 className="h-3.5 w-3.5" /> Exit full screen</> : <><Maximize2 className="h-3.5 w-3.5" /> Full screen</>}
        </button>
      </div>}
      {filters.length > 0 && (
        <div className={cx('flex flex-wrap items-center gap-1.5 text-xs', grid ? 'border-x border-line bg-white px-2 pb-1.5' : 'mb-1.5')}>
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
      {cards && <CardList rows={shown} columns={columns} limit={cardLimit} onMore={() => setCardLimit((n) => n + 60)} sel={sel} onToggle={onSelect ? toggle : undefined} onRowClick={onRowClick} label={label} rowClass={rowClass} empty={empty} />}
      <div ref={fit.ref} style={fit.style} className={cx('border border-line bg-white', cards && 'hidden', grid ? 'overflow-auto rounded-b-xl' : 'rounded-xl', full ? 'min-h-0 flex-1 overflow-auto' : grid ? (fit.style ? '' : 'max-h-[calc(100vh-250px)]') : 'overflow-x-auto')}>
        <table className={cx('border-separate border-spacing-0 tabular-nums text-slate-900', grid ? 'w-full text-[13px]' : dense ? 'w-full text-xs' : 'w-full text-sm')}>
          <thead className="sticky top-0 z-[1]">
            <tr>
              {onSelect && <th className={cx('w-8 border-b border-line', grid ? 'border-b-brand-900 bg-brand-700' : 'bg-slate-50', pad, headLine)}><input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Select all" /></th>}
              {columns.map((c) => <th key={c.key} draggable={grid && canGroup(c)} onDragStart={(e) => e.dataTransfer.setData('text/col', c.key)} title={grid && canGroup(c) ? 'Drag to the group panel to group by this' : undefined}
                className={cx('whitespace-nowrap border-b border-line text-xs font-semibold', grid ? 'border-b-brand-900 bg-brand-700 text-white/95' : 'bg-slate-50 text-slate-700', right(c) ? 'text-right' : 'text-left', pad, headLine, grid && canGroup(c) && 'cursor-grab', c.headClassName)}>{head(c)}</th>)}
              {dense && <th className={cx('w-full border-b border-line', grid ? 'border-b-brand-900 bg-brand-700' : 'bg-slate-50')} />}
            </tr>
            {search && (
              <tr>
                {onSelect && <th className={cx('border-b border-line', grid ? 'bg-brand-50' : 'bg-slate-50', line)} />}
                {columns.map((c) => (
                  <th key={c.key} className={cx('border-b border-line px-1 py-1', grid ? 'bg-brand-50' : 'bg-slate-50', line)}>
                    {(c.text || c.sort) && <input className={cx('w-full min-w-[3rem] rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-normal outline-none focus:border-brand-400', right(c) && 'text-right')} placeholder="Search" value={colQ[c.key] ?? ''} onChange={(e) => setColQ((p) => ({ ...p, [c.key]: e.target.value }))} />}
                  </th>
                ))}
                {dense && <th className={cx('border-b border-line', grid ? 'bg-brand-50' : 'bg-slate-50')} />}
              </tr>
            )}
          </thead>
          <tbody>
            {(groups ?? [['', shown] as [string, T[]]]).map(([g, list]) => (
              <Fragment key={g || '_'}>
                {groups && (
                  <tr className="cursor-pointer bg-amber-50 hover:bg-amber-100" onClick={() => setClosed((c) => { const n = new Set(c); n.has(g) ? n.delete(g) : n.add(g); return n; })}>
                    {onSelect && <td className={cx('border-b border-line', pad)} onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={list.every((r) => sel.has(r.id))} onChange={() => { const all = list.every((r) => sel.has(r.id)); onSelect?.(all ? [...sel].filter((id) => !list.some((r) => r.id === id)) : [...new Set([...sel, ...list.map((r) => r.id)])]); }} aria-label="Select group" /></td>}
                    {columns.map((c, i) => i === 0
                      ? <td key={c.key} className={cx('whitespace-nowrap border-b border-line font-semibold text-slate-800', pad)}>
                          <span className="inline-flex items-center gap-1">{closed.has(g) ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}{groupCol ? label(groupCol) : ''}: {g || '(blank)'} <span className="font-normal text-slate-500">({list.length})</span></span>
                        </td>
                      : <td key={c.key} className={cx('whitespace-nowrap border-b border-line font-semibold text-slate-700', pad, c.className)}>{c.total?.(list)}</td>)}
                    {dense && <td className="border-b border-line" />}
                  </tr>
                )}
                {!closed.has(g) && list.map((r, i) => (
                  <tr key={r.id} className={cx('group', sel.has(r.id) ? 'bg-brand-50/70' : grid ? cx(i % 2 ? 'bg-slate-100/70' : 'bg-white', 'hover:!bg-amber-50') : 'hover:bg-slate-50', onRowClick && 'cursor-pointer', rowClass?.(r))} onClick={() => onRowClick?.(r)}>
                    {onSelect && <td className={cx('border-b', rowLine, pad, line)} onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label="Select row" /></td>}
                    {columns.map((c) => (
                      <td key={c.key} className={cx('whitespace-nowrap border-b', rowLine, pad, line, c.className)}
                        onContextMenu={(e) => { e.preventDefault(); setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 260), col: c, value: valueOf(c, r) }); }}>
                        {c.cell(r)}
                      </td>
                    ))}
                    {dense && <td className={cx('border-b', rowLine)} />}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
          {hasTotals && shown.length > 0 && (
            <tfoot className={grid ? 'sticky bottom-0 z-[1]' : undefined}>
              <tr className={cx('font-semibold', grid ? 'text-brand-900' : 'bg-slate-50')}>
                {onSelect && <td className={cx('border-t', grid ? 'border-t-2 border-brand-300 bg-brand-100' : 'border-line bg-slate-50', pad)} />}
                {columns.map((c) => <td key={c.key} className={cx('whitespace-nowrap border-t', grid ? 'border-t-2 border-brand-300 bg-brand-100' : 'border-line bg-slate-50', pad, c.className)}>{c.total?.(shown)}</td>)}
                {dense && <td className="border-t border-line" />}
              </tr>
            </tfoot>
          )}
        </table>
        {!shown.length && empty}
      </div>
      {grid && <div className="py-1.5 text-center text-sm font-medium text-brand-700 print:hidden">{found ? found(shown.length) : `(${shown.length}) rows`}{shown.length !== rows.length && <span className="ml-1 text-slate-400">of {rows.length}</span>}</div>}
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

/** Phone view of a grid: one card per row; ID / name / date on top, the other columns as label : value. */
function CardList<T extends { id: string }>({ rows, columns, limit, onMore, sel, onToggle, onRowClick, label, rowClass, empty }: {
  rows: T[]; columns: Column<T>[]; limit: number; onMore: () => void; sel: Set<string>; onToggle?: (id: string) => void;
  onRowClick?: (r: T) => void; label: (c: Column<T>) => string; rowClass?: (r: T) => string | undefined; empty?: ReactNode;
}) {
  const HEAD = ['pin', 'name', 'worker', 'date', 'to'];
  const head = columns.filter((c) => HEAD.includes(c.key));
  const body = columns.filter((c) => !HEAD.includes(c.key) && c.card !== false && !/^d\d{4}-/.test(c.key) && c.key !== 'fix');
  const totals = columns.filter((c) => c.total && c.card !== false && !/^d\d{4}-/.test(c.key));
  if (!rows.length) return <div className="rounded-b-xl border border-line bg-white">{empty}</div>;
  return (
    <div className="space-y-2 rounded-b-xl border border-t-0 border-line bg-slate-100 p-2">
      {rows.slice(0, limit).map((r) => (
        <div key={r.id} onClick={() => onRowClick?.(r)} className={cx('rounded-xl border bg-white p-3 shadow-sm', sel.has(r.id) ? 'border-brand-400 ring-2 ring-brand-200' : 'border-slate-200', onRowClick && 'cursor-pointer active:bg-slate-50', rowClass?.(r))}>
          <div className="flex items-center gap-2">
            {onToggle && <input type="checkbox" className="h-5 w-5" checked={sel.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => onToggle(r.id)} aria-label="Select" />}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-[15px] font-semibold text-slate-900">{head.map((c) => <span key={c.key} className="min-w-0">{c.cell(r)}</span>)}</div>
          </div>
          {body.length > 0 && (
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-slate-100 pt-2 text-[13px]">
              {body.map((c) => (
                <div key={c.key} className="min-w-0">
                  <dt className="text-[11px] text-slate-500">{label(c)}</dt>
                  <dd className="truncate font-medium text-slate-900" onClick={(e) => e.stopPropagation()}>{c.cell(r)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ))}
      {rows.length > limit && <button className="btn-secondary w-full" onClick={onMore}>Show more ({rows.length - limit} left)</button>}
      {totals.length > 0 && (
        <div className="rounded-xl border-2 border-brand-300 bg-brand-100 p-3 text-brand-900">
          <div className="mb-1 text-xs font-semibold">Total · {rows.length}</div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[13px]">{totals.map((c) => <div key={c.key}><dt className="text-[11px] opacity-70">{label(c)}</dt><dd className="font-bold">{c.total!(rows)}</dd></div>)}</dl>
        </div>
      )}
    </div>
  );
}
