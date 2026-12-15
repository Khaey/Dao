'use client';

// #619 E1 — « Ouvrages et quantités » : un seul écran pour créer et modifier lots, sous-lots, ouvrages et métrés.
// Tableau groupé par lot (DataTable F1) alimenté par les lectures paginées F2 (synthèse + pages à curseur),
// actions groupées E2 (déplacer, dupliquer, retirer : tout ou rien), panneau latéral par ouvrage. Les métrés,
// la validation, l'historique et le budget restent ceux du moteur existant (`btp_takeoffs`) : onglet « Métrés ».
// Aucune règle n'est dupliquée ici : droits, verrous (lot publié/attribué) et immuabilité sont appliqués en base.
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Coins, Copy, FolderInput, Layers, Lock, Network, PieChart, Plus, Ruler, Trash2, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { formatTnd } from '../project-tabs/shared';
import { DataTable, type DataColumn } from '../ui/data-table';
import { FilterBar, PageHeader, SidePanel, StatCard, StatusBadge, ToolButton } from '../ui/layout';
import { fieldClass, primaryAction } from '../../app/app/projects/_components/ProjectUi';
import { UNIT_SYMBOLS } from '../../../dao-backend/src/btp-takeoff-ui/presentation';
import ProjectTakeoffs from '../takeoffs/ProjectTakeoffs';
import { WorkPicker } from './LotWorksPanel';
import WorksImport from './WorksImport';
import QuantityEntry from './QuantityEntry';
import SubLotsQuickEdit from './SubLotsQuickEdit';
import NeedSearch from './NeedSearch';
import type { NeedGroup } from '../../../dao-backend/src/work-import/need-placement';
import { LOCK_LABELS, WorkItemsError, workItemKey, workItemsApi, type WorkItem, type WorkItemLot } from './workItemsApi';

type SummaryLot = Omit<WorkItemLot, 'items' | 'subLots'> & { itemCount: number; toConfirmCount: number; customCount: number; measuredCount: number; validatedCount: number; withoutSubLotCount: number;
  subLots: Array<{ id: string; title: string; ordinal: number; itemCount: number }> };
type Summary = { projectId: string; canEdit: boolean; catalogVersion: { id: string; code: string } | null; lots: SummaryLot[];
  totals: { items: number; toConfirm: number; custom: number; measured: number; validated: number }; removedCount: number };
type Page = { total: number; items: WorkItem[]; nextCursor: string | null };
type BulkResult = { counts: { created: number; updated: number; removed: number; unchanged: number }; items: WorkItem[] };

const sym = (unit?: string | null) => unit ? UNIT_SYMBOLS[unit] ?? unit : '—';
const PAGE = 200;
const bulk = (body: Record<string, unknown>) => workItemsApi<BulkResult>('/api/projects/work-items', { idempotencyKey: workItemKey(String(body.action)), ...body });

export default function ProjectWorksTable({ projectId, projectType, initialView = 'ouvrages', embedded = false, lotBudgetMillimes = 0, awardedMillimes = 0, globalPercent = null }: { lotBudgetMillimes?: number; awardedMillimes?: number; globalPercent?: number | null; projectId: string; projectType?: string | null; initialView?: 'ouvrages' | 'metres'; embedded?: boolean }) {
  const [view, setView] = useState(initialView);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [rows, setRows] = useState<WorkItem[]>([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'forbidden' | 'error'>('loading');
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [lotFilter, setLotFilter] = useState(''); const [subFilter, setSubFilter] = useState(''); const [confFilter, setConfFilter] = useState(''); const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const [need, setNeed] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [subLotsOf, setSubLotsOf] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const seq = useRef(0);

  useEffect(() => { const t = setTimeout(() => setDebounced(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const query = useMemo(() => {
    const p = new URLSearchParams({ project_id: projectId, view: 'page', limit: String(PAGE) });
    if (lotFilter) p.set('request_id', lotFilter); if (subFilter) p.set('sub_lot_id', subFilter); if (confFilter) p.set('confirmation', confFilter); if (debounced) p.set('q', debounced);
    return p;
  }, [projectId, lotFilter, subFilter, confFilter, debounced]);

  const load = useCallback(async (more = false) => {
    const mine = ++seq.current;
    try {
      const q = new URLSearchParams(query); if (more && cursor) q.set('cursor', cursor);
      const [sum, page] = await Promise.all([
        more ? Promise.resolve(null) : workItemsApi<Summary>(`/api/projects/work-items?project_id=${projectId}&view=summary`),
        workItemsApi<Page>(`/api/projects/work-items?${q}`),
      ]);
      if (mine !== seq.current) return;
      if (sum) setSummary(sum);
      setRows(prev => more ? [...prev, ...page.items] : page.items); setTotal(page.total); setCursor(page.nextCursor);
      if (!more) setSelected(new Set());
      setState('ready'); setError('');
    } catch (e: any) {
      if (mine !== seq.current) return;
      if (e instanceof WorkItemsError && (e.status === 401 || e.status === 403)) setState('forbidden');
      else { setState('error'); setError(e?.message ?? 'Ouvrages indisponibles.'); }
    }
  }, [query, cursor, projectId]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [query, projectId]);

  const lots = summary?.lots ?? [];
  const lotById = useMemo(() => new Map(lots.map(l => [l.requestId, l])), [lots]);
  const editableLot = (id: string) => Boolean(summary?.canEdit) && !lotById.get(id)?.lockReason;
  const picked = rows.filter(r => selected.has(r.id));
  const allEditable = picked.length > 0 && picked.every(r => editableLot(r.requestId));
  const subTitle = (item: WorkItem) => lotById.get(item.requestId)?.subLots.find(s => s.id === item.subLotId)?.title ?? (item.subLotId ? 'Sous-lot remplacé' : '—');

  async function run(body: Record<string, unknown>, message: (r: BulkResult) => string) {
    setBusy(true); setError(''); setNotice('');
    try { const result = await bulk(body); setNotice(message(result)); await load(); return true; }
    catch (e: any) { setError(e?.message ?? 'Opération refusée.'); if (e instanceof WorkItemsError && e.status === 409) await load(); return false; }
    finally { setBusy(false); }
  }
  // E6 : crée les lots manquants (un par métier ; un seul pour une réparation) puis ajoute les ouvrages, lot par lot.
  async function addByNeed(groups: NeedGroup[]) {
    setBusy(true); setError(''); setNotice('');
    let createdLots = 0, added = 0;
    try {
      for (const g of groups) {
        let requestId = g.target.kind === 'existing' ? g.target.requestId : '';
        if (g.target.kind === 'new') {
          const lot = await workItemsApi<{ id: string }>('/api/projects/requests', { project_id: projectId, trade_id: g.target.tradeId, title: g.target.title, scope: `Lot créé depuis le référentiel D.A.O. : ${g.target.title}.` });
          requestId = lot.id; createdLots++;
        }
        const r = await bulk({ action: 'add_many', requestId, items: g.workIds.map(workId => ({ workId, confirmation: 'selected' })) });
        added += r.counts.created;
      }
      setNotice(`${added} ouvrage(s) ajouté(s), sans dimension${createdLots ? ` ; ${createdLots} lot(s) créé(s)` : ''}.`); await load(); return true;
    } catch (e: any) { setError(`${e?.message ?? 'Opération refusée.'}${createdLots ? ` ${createdLots} lot(s) déjà créé(s) restent dans le chantier.` : ''}`); await load(); return false; }
    finally { setBusy(false); }
  }
  const toggle = (id: string) => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const list = (items: WorkItem[], withRevision = true) => items.map(i => withRevision ? { itemId: i.id, expectedRevision: i.revision } : { itemId: i.id });
  const remove = (items: WorkItem[]) => run({ action: 'remove_many', items: list(items) }, r => `${r.counts.removed} ouvrage(s) retiré(s) ; l’historique est conservé.`);
  const duplicate = (items: WorkItem[]) => run({ action: 'duplicate', items: list(items, false) }, r => `${r.counts.created} ouvrage(s) dupliqué(s), sans métré.`);
  const move = (items: WorkItem[]) => {
    const [requestId, subLotId] = target.split('|'); if (!requestId) return Promise.resolve(false);
    return run({ action: 'move_many', requestId, subLotId: subLotId || null, items: list(items) }, r => `${r.counts.created + r.counts.updated} ouvrage(s) déplacé(s).`);
  };

  const columns: DataColumn<WorkItem>[] = [
    { id: 'pick', width: '2.75rem', header: <span className="sr-only">Sélection</span>, cell: r => <input type="checkbox" aria-label={`Sélectionner ${r.label}`} className="h-5 w-5 accent-teal" checked={selected.has(r.id)}
        onClick={e => e.stopPropagation()} onChange={() => toggle(r.id)} disabled={!editableLot(r.requestId)} /> },
    { id: 'label', header: 'Ouvrage', sortValue: r => r.label, cell: r => <div className="min-w-0">
        <p className="break-words font-semibold text-ink">{r.label}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {r.confirmation === 'to_confirm' && <StatusBadge tone="waiting">À confirmer</StatusBadge>}
          {r.custom && <StatusBadge>Hors référentiel</StatusBadge>}
          {r.origin === 'import' && <StatusBadge>Importé</StatusBadge>}
          {r.validatedTakeoffs > 0 ? <StatusBadge tone="success">Métré validé</StatusBadge> : r.takeoffs > 0 ? <StatusBadge tone="action">Métré en cours</StatusBadge> : null}
        </div></div> },
    { id: 'unit', header: 'Unité', width: '5rem', hideBelow: 'sm', sortValue: r => r.unitCode, cell: r => sym(r.unitCode) },
    { id: 'sub', header: 'Sous-lot', hideBelow: 'md', sortValue: r => subTitle(r), cell: r => subTitle(r) },
    { id: 'takeoffs', header: 'Métrés', align: 'right', width: '6rem', hideBelow: 'md', sortValue: r => r.takeoffs, cell: r => r.takeoffs ? `${r.takeoffs}${r.validatedTakeoffs ? ` · ${r.validatedTakeoffs} validé(s)` : ''}` : '—' },
  ];
  const current = rows.find(r => r.id === open) ?? null;
  const pickerLot = picker ? lotById.get(picker) : undefined;

  if (state === 'forbidden') return <p role="alert" className="rounded-panel border border-black/10 bg-white p-5 text-sm text-ink/80">Les ouvrages et quantités sont réservés au Client propriétaire, au gestionnaire affecté et à l’administration.</p>;
  return <div className="space-y-5" data-testid="works-table">
    {!embedded && <PageHeader eyebrow="Chantier · Travaux" title="Ouvrages et quantités" description="Lots, sous-lots, ouvrages et métrés au même endroit. Les dimensions, métrés et prix restent privés : seuls les ouvrages retenus figurent dans la version publiée du lot." />}
    {embedded && view !== 'metres' && <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-[14px]" data-testid="works-tiles">
        {[
          [<Layers key="i" size={20} />, String(summary?.totals.items ?? '—'), 'Ouvrages'],
          [<Network key="i" size={20} />, String(lots.length), 'Lots'],
          [<Coins key="i" size={20} />, lotBudgetMillimes > 0 ? formatTnd(lotBudgetMillimes) : '—', awardedMillimes > 0 ? `${formatTnd(awardedMillimes)} attribués` : 'Montant des lots'],
          [<PieChart key="i" size={20} />, globalPercent === null ? '—' : `${globalPercent} %`, 'Avancement global, pondéré par les montants'],
        ].map(([icon, value, label], i) => <div key={i} className="flex items-center gap-2.5 rounded-panel border border-[#e7ded2] bg-[#fbf8f4] px-3 py-3 min-[701px]:gap-4 min-[701px]:px-[18px] min-[701px]:py-[18px]"><span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-vif/15 text-vif min-[701px]:h-11 min-[701px]:w-11">{icon}</span><div className="min-w-0"><p className="whitespace-nowrap text-[20px] font-bold leading-tight tabular-nums text-ink min-[701px]:text-[26px]">{/\sTND$/.test(String(value)) ? <>{String(value).replace(/\sTND$/, '')} <small className="text-xs font-semibold text-black/60 min-[701px]:text-sm">TND</small></> : value}</p><p className="mt-1 text-xs text-black/60 min-[701px]:text-sm">{label}</p></div></div>)}
      </div>}
    <div role="tablist" aria-label="Vue" className="flex gap-2">
      {([['ouvrages', 'Ouvrages'], ['metres', 'Métrés et budget']] as const).map(([id, label]) =>
        <button key={id} role="tab" type="button" aria-selected={view === id} onClick={() => setView(id)}
          className={cn('min-h-10 rounded-control px-4 text-sm font-semibold', view === id ? 'bg-ink text-white' : 'border border-black/10 bg-white text-ink hover:bg-sand')}>{label}</button>)}
    </div>
    {view === 'metres' ? <ProjectTakeoffs projectId={projectId} /> : <>
      {!embedded && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Ouvrages" value={summary?.totals.items ?? '—'} hint={`${lots.length} lot(s)`} />
        <StatCard label="À confirmer" value={summary?.totals.toConfirm ?? '—'} tone="waiting" />
        <StatCard label="Avec métré" value={summary?.totals.measured ?? '—'} tone="action" hint={summary ? `${summary.totals.validated} validé(s)` : undefined} />
        <StatCard label="Hors référentiel" value={summary?.totals.custom ?? '—'} hint="jamais chiffrés" />
      </div>}
      <FilterBar label="Filtrer les ouvrages"
        search={<label className="block"><span className="sr-only">Rechercher un ouvrage</span><input className={fieldClass} value={text} onChange={e => setText(e.target.value)} placeholder="Rechercher un ouvrage ou un code" aria-label="Rechercher un ouvrage" /></label>}
        filters={<>
          <label className="text-xs font-semibold text-ink/70">Lot<select className={cn(fieldClass, 'mt-1 w-full min-w-0 sm:w-auto sm:min-w-[10rem]')} value={lotFilter} onChange={e => { setLotFilter(e.target.value); setSubFilter(''); }}><option value="">Tous les lots</option>{lots.map(l => <option key={l.requestId} value={l.requestId}>{l.title}</option>)}</select></label>
          {lotFilter && <label className="text-xs font-semibold text-ink/70">Sous-lot<select className={cn(fieldClass, 'mt-1 w-full min-w-0 sm:w-auto sm:min-w-[9rem]')} value={subFilter} onChange={e => setSubFilter(e.target.value)}><option value="">Tous</option><option value="none">Sans sous-lot</option>{lotById.get(lotFilter)?.subLots.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>}
          <label className="text-xs font-semibold text-ink/70">État<select className={cn(fieldClass, 'mt-1 w-full min-w-0 sm:w-auto sm:min-w-[8rem]')} value={confFilter} onChange={e => setConfFilter(e.target.value)}><option value="">Tous</option><option value="to_confirm">À confirmer</option><option value="selected">Retenus</option></select></label>
        </>}
        actions={summary?.canEdit ? <label className="max-w-full min-w-0 text-xs font-semibold text-ink/70">Ajouter dans
          <select className={cn(fieldClass, 'mt-1 w-full min-w-0 max-w-full sm:w-auto sm:min-w-[10rem]')} value="" onChange={e => e.target.value && setPicker(e.target.value)} aria-label="Ajouter des ouvrages dans un lot">
            <option value="">Choisir un lot…</option>{lots.filter(l => !l.lockReason).map(l => <option key={l.requestId} value={l.requestId}>{l.title}</option>)}</select></label> : undefined} />
      {summary?.canEdit && lots.some(l => !l.lockReason) && <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink/70">
        <label className="block w-full sm:w-auto">Importer un tableur dans
          <select className={cn(fieldClass, 'mt-1 block w-full min-w-0 sm:ml-2 sm:mt-0 sm:inline-block sm:w-auto sm:min-w-[10rem]')} value="" onChange={e => e.target.value && setImporting(e.target.value)} aria-label="Importer des ouvrages dans un lot">
            <option value="">Choisir un lot…</option>{lots.filter(l => !l.lockReason).map(l => <option key={l.requestId} value={l.requestId}>{l.title}</option>)}</select></label></div>}
      {summary?.canEdit && lots.some(l => !l.lockReason) && <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink/70">
        <label className="block w-full sm:w-auto">Sous-lots de
          <select className={cn(fieldClass, 'mt-1 block w-full min-w-0 sm:ml-2 sm:mt-0 sm:inline-block sm:w-auto sm:min-w-[10rem]')} value={subLotsOf ?? ''} onChange={e => setSubLotsOf(e.target.value || null)} aria-label="Gérer les sous-lots d’un lot">
            <option value="">Choisir un lot…</option>{lots.filter(l => !l.lockReason).map(l => <option key={l.requestId} value={l.requestId}>{l.title}</option>)}</select></label></div>}
      {subLotsOf && lotById.get(subLotsOf) && <SubLotsQuickEdit key={subLotsOf} requestId={subLotsOf} lotTitle={lotById.get(subLotsOf)!.title}
        counts={Object.fromEntries(lotById.get(subLotsOf)!.subLots.map(x => [x.id, x.itemCount]))} onChanged={() => load()} />}
      {importing && lotById.get(importing) && <WorksImport lot={{ requestId: importing, title: lotById.get(importing)!.title, subLots: lotById.get(importing)!.subLots }} busy={busy} onClose={() => setImporting(null)}
        onImport={(items, source) => run({ action: 'add_many', requestId: importing, origin: 'import', source, items }, r => `${r.counts.created} ouvrage(s) importé(s), sans quantité ni prix.`)} />}
      {summary?.canEdit && (need
        ? <NeedSearch lots={lots.map(l => ({ requestId: l.requestId, title: l.title, tradeId: l.tradeId, locked: Boolean(l.lockReason) }))} projectType={projectType} busy={busy}
            canCreateLot={!lots.some(l => l.lockReason === 'project_not_draft' || l.lockReason === 'project_in_review')} onSubmit={addByNeed} onClose={() => setNeed(false)} />
        : <div><ToolButton onClick={() => setNeed(true)}><Plus size={15} aria-hidden="true" />Ajouter par le besoin</ToolButton></div>)}
      {pickerLot && <WorkPicker lot={{ ...pickerLot, items: [] } as WorkItemLot} projectType={projectType} busy={busy} onClose={() => setPicker(null)}
        onAdd={async (items, message) => { if (await run({ action: 'add_many', requestId: pickerLot.requestId, items }, () => message)) setPicker(null); }} />}
      {lots.filter(l => l.lockReason).map(l => <p key={l.requestId} className="flex items-start gap-2 text-xs text-ink/70"><Lock size={13} aria-hidden="true" className="mt-0.5 shrink-0" /><span><strong>{l.title}</strong> : {LOCK_LABELS[l.lockReason!]} Un nouvel ouvrage passe par une <Link className="font-semibold text-teal underline" href={`/app/projects/${projectId}`}>modification de périmètre</Link>.</span></p>)}
      {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <DataTable label="Ouvrages du chantier" rows={rows} columns={columns} rowKey={r => r.id} loading={state === 'loading'} selectedKey={open}
        groupBy={r => ({ key: r.requestId, label: <span className="font-semibold text-ink">{lotById.get(r.requestId)?.title ?? 'Lot'} <span className="font-normal text-ink/60">· {lotById.get(r.requestId)?.itemCount ?? 0} ouvrage(s)</span></span> })}
        onRowActivate={r => setOpen(r.id)} rowActionLabel={r => `Ouvrir ${r.label}`}
        empty={<p className="p-6 text-sm text-ink/70">{summary?.totals.items ? 'Aucun ouvrage ne correspond à ces filtres.' : 'Aucun ouvrage pour l’instant. Choisissez un lot, puis ajoutez des ouvrages depuis le référentiel D.A.O. ; les dimensions se renseignent ensuite dans « Métrés et budget ».'}</p>} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink/70" aria-live="polite">
        <span>{rows.length} affiché(s) sur {total}</span>
        {cursor && <ToolButton onClick={() => void load(true)}>Afficher les {PAGE} suivants</ToolButton>}
      </div>
      {picked.length > 0 && <div role="region" aria-label="Actions sur la sélection" className="sticky bottom-3 z-30 flex max-w-full flex-wrap items-center gap-2 overflow-hidden rounded-panel border border-black/10 bg-ink px-4 py-3 text-white shadow-xl">
        <span className="text-sm font-semibold">{picked.length} sélectionné(s)</span>
        <select className={cn(fieldClass, 'min-h-10 w-full min-w-0 max-w-full text-ink sm:w-auto sm:max-w-xs')} value={target} onChange={e => setTarget(e.target.value)} aria-label="Déplacer vers">
          <option value="">Déplacer vers…</option>
          {lots.filter(l => !l.lockReason).flatMap(l => [<option key={l.requestId} value={`${l.requestId}|`}>{l.title} — directement dans le lot</option>, ...l.subLots.map(s => <option key={s.id} value={`${l.requestId}|${s.id}`}>{l.title} › {s.title}</option>)])}
        </select>
        <ToolButton disabled={busy || !allEditable || !target} onClick={() => void move(picked)}><FolderInput size={15} aria-hidden="true" />Déplacer</ToolButton>
        <ToolButton disabled={busy || !allEditable} onClick={() => void duplicate(picked)}><Copy size={15} aria-hidden="true" />Dupliquer</ToolButton>
        <ToolButton disabled={busy || !allEditable} onClick={() => void remove(picked)}><Trash2 size={15} aria-hidden="true" />Retirer</ToolButton>
        <ToolButton className="ml-auto" onClick={() => setSelected(new Set())}><X size={15} aria-hidden="true" />Désélectionner</ToolButton>
      </div>}
    </>}
    <SidePanel open={Boolean(current)} onClose={() => setOpen(null)} label="Détail de l’ouvrage" title={<div><p className="text-xs font-bold uppercase tracking-wide text-teal">{current && lotById.get(current.requestId)?.title}</p><h2 className="mt-1 text-xl font-bold text-ink">{current?.label}</h2></div>}
      footer={current && editableLot(current.requestId) ? <div className="flex flex-wrap gap-2">
        <ToolButton disabled={busy} onClick={() => void duplicate([current])}><Copy size={15} aria-hidden="true" />Dupliquer</ToolButton>
        <ToolButton disabled={busy || current.takeoffs > 0} onClick={() => void remove([current]).then(ok => ok && setOpen(null))}><Trash2 size={15} aria-hidden="true" />Retirer</ToolButton></div> : undefined}>
      {current && <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-ink/60">Unité</dt><dd>{sym(current.unitCode)}</dd>
        <dt className="text-ink/60">Sous-lot</dt><dd>{subTitle(current)}</dd>
        <dt className="text-ink/60">Référentiel</dt><dd>{current.custom ? 'Hors référentiel (jamais chiffré)' : `${current.catalogPath?.lot ?? ''} › ${current.catalogPath?.subLot ?? ''} · ${current.catalogVersionCode ?? ''}`}</dd>
        <dt className="text-ink/60">Origine</dt><dd>{{ assistant: 'Assistant', manual: 'Saisie manuelle', import: 'Import' }[current.origin]}</dd>
        <dt className="text-ink/60">Métrés</dt><dd>{current.takeoffs ? `${current.takeoffs} (${current.validatedTakeoffs} validé(s))` : 'Aucun'}</dd>
        <dt className="text-ink/60">Dimensions</dt><dd>{{ available: 'Modèle de métré disponible', historical_unavailable: 'Modèle historique indisponible', no_model: 'Pas de modèle de métré', custom: 'Libre : à saisir comme quantité' }[current.modelState ?? 'no_model']}</dd>
      </dl>}
      {current && !current.custom && current.modelState === 'available' && current.takeoffs === 0 && editableLot(current.requestId) && <QuantityEntry projectId={projectId} item={current} onSaved={async () => { setNotice('Quantité enregistrée (saisie). Elle suit le même circuit de validation que les métrés.'); setError(''); setOpen(null); await load(); }} />}
      {current && <div className="space-y-2">
        <button type="button" className={primaryAction} onClick={() => { setOpen(null); setView('metres'); }}><Ruler size={15} aria-hidden="true" />Métrer cet ouvrage</button>
        <p className="text-xs text-ink/60">L’historique complet (ajout, déplacements, retrait) est conservé et ne s’efface jamais.</p>
        {current.takeoffs > 0 && <p className="text-xs text-ink/60">Cet ouvrage a des métrés : il ne peut être ni retiré ni déplacé vers un autre lot.</p>}
      </div>}
    </SidePanel>
  </div>;
}
