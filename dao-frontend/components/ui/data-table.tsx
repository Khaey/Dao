'use client';
// #619 F1 — Tableau de gestion commun (règle d'Ahmed : cartes pour la synthèse, tableaux pour la gestion).
// Une seule implémentation pour tous les écrans, aux jetons de l'identité du deck (#612) :
// recherche, tri, regroupement, sélection de ligne, navigation au clavier (rôle grid), défilement
// virtualisé au-delà de `virtualizeAbove` lignes. Aucun défilement horizontal de page : le tableau
// défile dans son propre cadre et les colonnes secondaires se masquent sur petit écran.
import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, ChevronsUpDown } from 'lucide-react';
import { cn } from '../../lib/utils';

export type SortDirection = 'asc' | 'desc';
export type DataColumn<T> = {
  id: string;
  header: ReactNode;
  /** Contenu de la cellule. */
  cell: (row: T) => ReactNode;
  /** Valeur de tri ; sans elle la colonne n'est pas triable. */
  sortValue?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right' | 'center';
  /** Largeur CSS facultative (ex. '8rem'). */
  width?: string;
  /** Colonne secondaire masquée sous ce point de rupture. */
  hideBelow?: 'sm' | 'md' | 'lg';
};

export type DataTableProps<T> = {
  /** Nom accessible du tableau. */
  label: string;
  rows: T[];
  columns: DataColumn<T>[];
  rowKey: (row: T) => string;
  /** Texte utilisé par la recherche intégrée ; sans lui, pas de filtre local. */
  searchText?: (row: T) => string;
  /** Filtre externe (ex. FilterBar) : texte déjà saisi ailleurs. */
  query?: string;
  /** Regroupement facultatif : clé et en-tête de groupe. */
  groupBy?: (row: T) => { key: string; label: ReactNode };
  initialSort?: { columnId: string; direction: SortDirection };
  onRowActivate?: (row: T) => void;
  /** Nom accessible de l'action de ligne, ex. « Ouvrir le dossier de ». */
  rowActionLabel?: (row: T) => string;
  selectedKey?: string | null;
  empty?: ReactNode;
  loading?: boolean;
  /** Virtualise au-delà de ce nombre de lignes (hauteur fixe `rowHeight`). */
  virtualizeAbove?: number;
  rowHeight?: number;
  maxHeight?: number;
  className?: string;
};

const hide = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell' } as const;
const alignClass = { left: 'text-left', right: 'text-right', center: 'text-center' } as const;
const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtre et trie sans toucher à la source ; exporté pour les tests de performance. */
export function filterAndSort<T>(rows: T[], columns: DataColumn<T>[], opts: { query?: string; searchText?: (row: T) => string; sort?: { columnId: string; direction: SortDirection } | null }) {
  const q = opts.query?.trim() ? normalize(opts.query.trim()) : '';
  let out = q && opts.searchText ? rows.filter(row => normalize(opts.searchText!(row)).includes(q)) : rows.slice();
  const column = opts.sort ? columns.find(c => c.id === opts.sort!.columnId) : undefined;
  if (column?.sortValue) {
    const value = column.sortValue; const sign = opts.sort!.direction === 'asc' ? 1 : -1;
    const keyed = out.map(row => ({ row, v: value(row) }));
    keyed.sort((a, b) => {
      if (a.v == null && b.v == null) return 0; if (a.v == null) return 1; if (b.v == null) return -1;
      return sign * (typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : collator.compare(String(a.v), String(b.v)));
    });
    out = keyed.map(k => k.row);
  }
  return out;
}

export function DataTable<T>(props: DataTableProps<T>) {
  const { label, rows, columns, rowKey, searchText, query, groupBy, onRowActivate, rowActionLabel, selectedKey, empty, loading,
    virtualizeAbove = 200, rowHeight = 52, maxHeight = 640, className } = props;
  const [sort, setSort] = useState(props.initialSort ?? null);
  const [focus, setFocus] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const frame = useRef<HTMLDivElement>(null);

  const visible = useMemo(() => filterAndSort(rows, columns, { query, searchText, sort }), [rows, columns, query, searchText, sort]);
  type Line = { kind: 'group'; key: string; label: ReactNode; count: number } | { kind: 'row'; key: string; row: T };
  const lines = useMemo<Line[]>(() => {
    if (!groupBy) return visible.map(row => ({ kind: 'row' as const, key: rowKey(row), row }));
    const groups = new Map<string, { label: ReactNode; rows: T[] }>();
    for (const row of visible) { const g = groupBy(row); const entry = groups.get(g.key) ?? { label: g.label, rows: [] }; entry.rows.push(row); groups.set(g.key, entry); }
    return [...groups].flatMap(([key, g]) => [{ kind: 'group' as const, key: 'g:' + key, label: g.label, count: g.rows.length }, ...g.rows.map(row => ({ kind: 'row' as const, key: rowKey(row), row }))]);
  }, [visible, groupBy, rowKey]);
  const rowLines = useMemo(() => lines.flatMap((l, i) => l.kind === 'row' ? [i] : []), [lines]);

  const virtual = lines.length > virtualizeAbove;
  const overscan = 8;
  const start = virtual ? Math.max(0, Math.floor(scrollTop / rowHeight) - overscan) : 0;
  const end = virtual ? Math.min(lines.length, Math.ceil((scrollTop + maxHeight) / rowHeight) + overscan) : lines.length;

  const toggleSort = (column: DataColumn<T>) => {
    if (!column.sortValue) return;
    setSort(s => s?.columnId === column.id ? (s.direction === 'asc' ? { columnId: column.id, direction: 'desc' } : null) : { columnId: column.id, direction: 'asc' });
  };
  const focusRow = useCallback((index: number) => {
    const target = Math.max(0, Math.min(rowLines.length - 1, index)); setFocus(target);
    const line = rowLines[target]; if (line == null) return;
    if (virtual && frame.current) {
      const top = line * rowHeight; const el = frame.current;
      if (top < el.scrollTop) el.scrollTop = top; else if (top + rowHeight > el.scrollTop + el.clientHeight - rowHeight) el.scrollTop = top - el.clientHeight + rowHeight * 2;
    }
    const now = frame.current?.querySelector<HTMLElement>(`[data-row-index="${target}"]`);
    if (now) now.focus(); else requestAnimationFrame(() => frame.current?.querySelector<HTMLElement>(`[data-row-index="${target}"]`)?.focus());
  }, [rowLines, virtual, rowHeight]);
  const onKey = (event: KeyboardEvent<HTMLElement>, index: number, row: T) => {
    const keys: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: rowLines.length - 1, PageDown: index + 10, PageUp: index - 10 };
    if (event.key in keys) { event.preventDefault(); focusRow(keys[event.key]); }
    else if ((event.key === 'Enter' || event.key === ' ') && onRowActivate && event.target === event.currentTarget) { event.preventDefault(); onRowActivate(row); }
  };

  const ariaSort = (column: DataColumn<T>) => sort?.columnId === column.id ? (sort.direction === 'asc' ? 'ascending' : 'descending') : column.sortValue ? 'none' : undefined;
  const rowIndexOf = new Map(rowLines.map((line, i) => [line, i]));

  return <div className={cn('overflow-hidden rounded-field border border-deck-line bg-transparent', className)}>
    <div ref={frame} className="overflow-auto" style={{ maxHeight }} onScroll={virtual ? e => setScrollTop(e.currentTarget.scrollTop) : undefined}>
      <table role="grid" aria-label={label} aria-rowcount={visible.length + 1} aria-busy={loading || undefined} className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10 bg-sand">
          <tr>{columns.map(column => <th key={column.id} scope="col" aria-sort={ariaSort(column)} style={column.width ? { width: column.width } : undefined}
            className={cn('border-b border-black/10 px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-black/55', alignClass[column.align ?? 'left'], column.hideBelow && hide[column.hideBelow])}>
            {column.sortValue ? <button type="button" onClick={() => toggleSort(column)} className="inline-flex items-center gap-1 rounded-control hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-teal/40">
              {column.header}{sort?.columnId === column.id ? (sort.direction === 'asc' ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />) : <ChevronsUpDown size={14} aria-hidden className="opacity-40" />}
            </button> : column.header}
          </th>)}</tr>
        </thead>
        <tbody>
          {virtual && start > 0 && <tr aria-hidden="true"><td colSpan={columns.length} style={{ height: start * rowHeight, padding: 0 }} /></tr>}
          {lines.slice(start, end).map((line, offset) => {
            if (line.kind === 'group') return <tr key={line.key} className="bg-sand/70" style={virtual ? { height: rowHeight } : undefined}>
              <th scope="rowgroup" colSpan={columns.length} className="border-b border-black/5 px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-ink/70">{line.label} <span className="font-semibold text-black/45">· {line.count}</span></th>
            </tr>;
            const index = rowIndexOf.get(start + offset) ?? 0; const key = line.key; const selected = selectedKey === key;
            return <tr key={key} data-row-index={index} tabIndex={index === focus ? 0 : -1} aria-selected={selectedKey !== undefined ? selected : undefined}
              aria-label={rowActionLabel ? rowActionLabel(line.row) : undefined}
              onKeyDown={e => onKey(e, index, line.row)} onFocus={() => setFocus(index)} onClick={onRowActivate ? () => onRowActivate(line.row) : undefined}
              style={virtual ? { height: rowHeight } : undefined}
              className={cn('group outline-none focus-visible:bg-teal/5 focus-visible:shadow-[inset_3px_0_0_theme(colors.teal)]', onRowActivate && 'cursor-pointer hover:bg-sand/60', selected && 'bg-teal/5 shadow-[inset_3px_0_0_theme(colors.teal)]')}>
              {columns.map(column => <td key={column.id} className={cn('border-b border-black/5 px-3 py-2.5 align-middle text-ink', alignClass[column.align ?? 'left'], column.align === 'right' && 'tabular-nums', column.hideBelow && hide[column.hideBelow])}>{column.cell(line.row)}</td>)}
            </tr>;
          })}
          {virtual && end < lines.length && <tr aria-hidden="true"><td colSpan={columns.length} style={{ height: (lines.length - end) * rowHeight, padding: 0 }} /></tr>}
        </tbody>
      </table>
      {!loading && visible.length === 0 && <div className="px-4 py-10 text-center text-sm text-black/55">{empty ?? 'Aucun résultat.'}</div>}
    </div>
  </div>;
}
