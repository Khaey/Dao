'use client';

// #619 E1 — « Ouvrages et quantités » : un seul écran pour créer et modifier lots, sous-lots, ouvrages et métrés.
// Tableau groupé par lot (DataTable F1) alimenté par les lectures paginées F2 (synthèse + pages à curseur),
// actions groupées E2 (déplacer, dupliquer, retirer : tout ou rien), panneau latéral par ouvrage. Les métrés,
// la validation, l'historique et le budget restent ceux du moteur existant (`btp_takeoffs`) : onglet « Métrés ».
// Aucune règle n'est dupliquée ici : droits, verrous (lot publié/attribué) et immuabilité sont appliqués en base.
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, BrickWall, Check, ChevronDown, Download, Droplet, List, Paintbrush, Pencil, Search, Zap, Coins, Copy, FolderInput, Layers, Lock, MoreHorizontal, Network, PieChart, Plus, Ruler, Trash2, X } from 'lucide-react';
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
import RoomModel from './RoomModel';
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
const STATUS_LABELS: Record<string, [string, string]> = {
  validated: ['Métré validé', 'bg-[#1f7a4d] text-white'], measuring: ['Métré en cours', 'bg-[#FDDCC4] text-[#8a3b07]'],
  confirm: ['À confirmer', 'bg-[#FFF0C9] text-[#7a5a00]'], quantify: ['À quantifier', 'bg-[#E9E3DA] text-[#555]'],
};
/** Icône du lot selon son corps d'état (maquette 5) ; icône générique sinon. */
const lotIcon = (title: string) => {
  const t = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/electric|courant|eclairage/.test(t)) return [Zap, '#D97706'] as const;
  if (/plomb|sanitaire|eau/.test(t)) return [Droplet, '#2563EB'] as const;
  if (/menuis|alu|fenetre|vitr/.test(t)) return [AppWindow, '#14211F'] as const;
  if (/gros|maconn|structure|beton|fondation/.test(t)) return [BrickWall, '#C1400B'] as const;
  if (/revet|peinture|carrel|enduit|finition/.test(t)) return [Paintbrush, '#7C3AED'] as const;
  return [Layers, '#F26B1D'] as const;
};
const statusKey = (r: WorkItem) => r.validatedTakeoffs > 0 ? 'validated' : r.takeoffs > 0 ? 'measuring' : r.confirmation === 'to_confirm' ? 'confirm' : 'quantify';
const statusOf = (r: WorkItem) => STATUS_LABELS[statusKey(r)];
const bulk = (body: Record<string, unknown>) => workItemsApi<BulkResult>('/api/projects/work-items', { idempotencyKey: workItemKey(String(body.action)), ...body });

export default function ProjectWorksTable({ projectId, projectType, initialView = 'ouvrages', embedded = false, lotBudgetMillimes = 0, awardedMillimes = 0, globalPercent = null, lotProgress }: { lotProgress?: Record<string, { percent: number; agreedMillimes: number }>; lotBudgetMillimes?: number; awardedMillimes?: number; globalPercent?: number | null; projectId: string; projectType?: string | null; initialView?: 'ouvrages' | 'metres'; embedded?: boolean }) {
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
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const revealQuantity = useRef(false);
  useEffect(() => {
    if (open !== null || !revealQuantity.current || !noticeRef.current) return;
    revealQuantity.current = false;
    // Le panneau restitue le focus à la ligne, parfois très loin du message.
    const element = noticeRef.current;
    const { top, bottom } = element.getBoundingClientRect();
    const margin = window.innerWidth < 1024 ? 80 : 0;
    if (top < margin || bottom > window.innerHeight - margin) {
      element.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  }, [notice, open]);
  const [picker, setPicker] = useState<string | null>(null);
  const [need, setNeed] = useState(false);
  const [roomModel, setRoomModel] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [subLotsOf, setSubLotsOf] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const seq = useRef(0);
  const [chip, setChip] = useState<'all' | 'quantify' | 'noloc' | 'noprice' | 'modified'>('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [expandAll, setExpandAll] = useState(false);
  const [openLot, setOpenLot] = useState<string | null>(null);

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
  const shownRows = useMemo(() => rows.filter(r => (chip !== 'quantify' || r.takeoffs === 0) && (chip !== 'modified' || r.revision > 1) && (!statusFilter || statusKey(r) === statusFilter)), [rows, chip, statusFilter]);
  const groups = useMemo(() => {
    const filtered = Boolean(lotFilter || debounced || statusFilter || chip !== 'all');
    return lots.map((lot, index) => ({ lot, index, rows: shownRows.filter(r => r.requestId === lot.requestId) })).filter(g => !filtered || g.rows.length > 0);
  }, [lots, shownRows, lotFilter, debounced, statusFilter, chip]);
  function exportCsv() {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = ['Lot;Ouvrage;Unité;Statut', ...shownRows.map(r => [lotById.get(r.requestId)?.title ?? '', r.label, sym(r.unitCode), statusOf(r)[0]].map(esc).join(';'))].join('\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'ouvrages.csv'; a.click(); URL.revokeObjectURL(url);
  }
  const editableLot = (id: string) => Boolean(summary?.canEdit) && !lotById.get(id)?.lockReason;
  const picked = rows.filter(r => selected.has(r.id));
  const [wide, setWide] = useState(false);
  const [flat, setFlat] = useState(false);
  useEffect(() => { const m = window.matchMedia('(min-width: 701px)'); const f = () => setWide(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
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
    {embedded && view !== 'metres' && <div className="grid grid-cols-4 gap-1.5 lg:grid-cols-4 lg:gap-[14px]" data-testid="works-tiles">
        {([
          ['#F26B1D', <Layers key="i" size={18} />, String(summary?.totals.items ?? '—'), 'Ouvrages', null, 'Ouvrages'],
          ['#14211F', <Network key="i" size={18} />, String(lots.length), 'Lots', null, 'Lots'],
          ['#E8A317', <Coins key="i" size={18} />, awardedMillimes > 0 ? formatTnd(awardedMillimes) : lotBudgetMillimes > 0 ? formatTnd(lotBudgetMillimes) : '—', awardedMillimes > 0 ? 'Montant attribué' : 'Montant des lots', 'top', awardedMillimes > 0 ? 'Attribué' : 'Lots TND'],
          ['#2E9E6B', null, globalPercent === null ? '—' : `${globalPercent} %`, 'Avancement global, pondéré par les montants', null, 'Avancement'],
        ] as const).map(([band, icon, value, label, labelTop, short], i) => <div key={i} style={{ borderTopColor: band }} className="relative flex min-w-0 flex-col items-start gap-1 overflow-hidden rounded-tile border border-t-4 border-deck-line bg-deck-card px-2 py-2 min-[701px]:flex-row min-[701px]:items-center min-[701px]:gap-3.5 min-[701px]:px-[18px] min-[701px]:py-4"><span aria-hidden="true" className="pointer-events-none absolute -right-[30px] -top-[30px] h-[90px] w-[90px] rounded-full border border-deck-arc/35" />{icon ? <span aria-hidden="true" className="hidden h-9 w-9 shrink-0 min-[701px]:flex items-center justify-center rounded-full bg-[#FFE3CF] text-vif min-[701px]:h-[42px] min-[701px]:w-[42px]">{icon}</span> : <span aria-hidden="true" className="hidden h-10 w-10 shrink-0 place-items-center min-[701px]:grid rounded-full min-[701px]:h-[46px] min-[701px]:w-[46px]" style={{ background: `conic-gradient(#F26B1D ${globalPercent ?? 0}%, #EADFD2 0)` }}><span className="h-[68%] w-[68%] rounded-full bg-deck-card" /></span>}<div className="min-w-0">{labelTop && <p className="hidden text-[12.5px] text-[#5E584F] min-[701px]:block">{label}</p>}<p className="whitespace-nowrap text-[14px] font-bold leading-tight tabular-nums text-ink min-[701px]:text-[26px]">{/\sTND$/.test(String(value)) ? <>{String(value).replace(/\sTND$/, '')} <small className="text-[10px] font-semibold text-black/60 min-[701px]:text-sm">TND</small></> : value}</p><p className="mt-0.5 truncate text-[10.5px] text-[#5E584F] min-[701px]:hidden">{short}</p>{!labelTop && <p className="mt-0.5 hidden text-[12.5px] text-[#5E584F] min-[701px]:block">{label}</p>}</div></div>)}
      </div>}
    {!embedded && <div role="tablist" aria-label="Vue" className="flex gap-2">
      {([['ouvrages', 'Ouvrages'], ['metres', 'Métrés et budget']] as const).map(([id, label]) =>
        <button key={id} role="tab" type="button" aria-selected={view === id} onClick={() => setView(id)}
          className={cn('min-h-10 rounded-control px-4 text-sm font-semibold', view === id ? 'bg-ink text-white' : 'border border-black/10 bg-white text-ink hover:bg-sand')}>{label}</button>)}
    </div>}
    {view === 'metres' ? <>{embedded && <ToolButton onClick={() => setView('ouvrages')}>← Retour aux ouvrages</ToolButton>}<ProjectTakeoffs projectId={projectId} /></> : <>
      {!embedded && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Ouvrages" value={summary?.totals.items ?? '—'} hint={`${lots.length} lot(s)`} />
        <StatCard label="À confirmer" value={summary?.totals.toConfirm ?? '—'} tone="waiting" />
        <StatCard label="Avec métré" value={summary?.totals.measured ?? '—'} tone="action" hint={summary ? `${summary.totals.validated} validé(s)` : undefined} />
        <StatCard label="Hors référentiel" value={summary?.totals.custom ?? '—'} hint="jamais chiffrés" />
      </div>}
      {!embedded && <>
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
      {summary?.canEdit && lots.some(l => !l.lockReason && l.subLots.length > 0) && <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink/70">
        <label className="block w-full sm:w-auto">Modèle de local dans
          <select className={cn(fieldClass, 'mt-1 block w-full min-w-0 sm:ml-2 sm:mt-0 sm:inline-block sm:w-auto sm:min-w-[10rem]')} value={roomModel ?? ''} onChange={e => setRoomModel(e.target.value || null)} aria-label="Appliquer un modèle de local dans un lot">
            <option value="">Choisir un lot…</option>{lots.filter(l => !l.lockReason && l.subLots.length > 0).map(l => <option key={l.requestId} value={l.requestId}>{l.title}</option>)}</select></label></div>}
      {roomModel && lotById.get(roomModel) && <RoomModel key={roomModel} projectId={projectId} lot={{ requestId: roomModel, title: lotById.get(roomModel)!.title, subLots: lotById.get(roomModel)!.subLots }}
        onApplied={async message => { if (message) { setNotice(message); setError(''); } await load(); }} onClose={() => setRoomModel(null)} />}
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
      {notice && <p ref={noticeRef} role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <DataTable label="Ouvrages du chantier" rows={rows} columns={columns} rowKey={r => r.id} loading={state === 'loading'} selectedKey={open}
        groupBy={r => ({ key: r.requestId, label: <span className="font-semibold text-ink">{lotById.get(r.requestId)?.title ?? 'Lot'} <span className="font-normal text-ink/60">· {lotById.get(r.requestId)?.itemCount ?? 0} ouvrage(s)</span></span> })}
        onRowActivate={r => setOpen(r.id)} rowActionLabel={r => `Ouvrir ${r.label}`}
        empty={<p className="p-6 text-sm text-ink/70">{summary?.totals.items ? 'Aucun ouvrage ne correspond à ces filtres.' : 'Aucun ouvrage pour l’instant. Choisissez un lot, puis ajoutez des ouvrages depuis le référentiel D.A.O. ; les dimensions se renseignent ensuite dans « Métrés et budget ».'}</p>} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink/70" aria-live="polite">
        <span>{rows.length} affiché(s) sur {total}</span>
        {cursor && <ToolButton onClick={() => void load(true)}>Afficher les {PAGE} suivants</ToolButton>}
      </div>
      </>}
      {embedded && <>
        <section className="rounded-panel border border-deck-line bg-deck-card p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]" aria-label="Ouvrages du chantier">
          <div className="mb-3 flex gap-2 overflow-x-auto [scrollbar-width:none] min-[701px]:flex-wrap [&::-webkit-scrollbar]:hidden">
            {([['all', 'Tout', summary?.totals.items ?? rows.length, false], ['quantify', 'À quantifier', rows.filter(r => r.takeoffs === 0).length, false], ['noloc', 'Sans emplacement', null, true], ['noprice', 'Sans prix vérifié', null, true], ['modified', 'Modifiés', rows.filter(r => r.revision > 1).length, false]] as const).map(([id, label, count, off]) =>
              <button key={id} type="button" disabled={off} aria-disabled={off} aria-pressed={chip === id} title={off ? 'Pas encore disponible pour ce chantier' : undefined} onClick={() => setChip(id as typeof chip)}
                className={cn('flex-none whitespace-nowrap rounded-lg border px-[11px] py-1.5 text-[13.5px] min-[701px]:px-3 min-[701px]:py-[4px] min-[701px]:text-[12.5px]', chip === id ? 'border-vif bg-vif font-semibold text-white' : 'border-deck-line bg-transparent text-ink', off && 'cursor-default text-ink/45')}>{label} <span className={chip === id ? 'text-white' : 'text-ink/55'}>{count ?? '—'}</span></button>)}
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 min-[701px]:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto_auto] min-[701px]:gap-2.5">
            <label className="relative block min-w-0"><Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/55" /><input className={cn(fieldClass, 'min-h-10 w-full min-w-0 rounded-field bg-transparent pl-9 text-sm min-[701px]:min-h-10 min-[701px]:text-sm')} value={text} onChange={e => setText(e.target.value)} placeholder="Rechercher un ouvrage, un lot, un emplacement" aria-label="Rechercher un ouvrage" /></label>
            <div role="group" aria-label="Affichage" className="hidden min-[701px]:order-last min-[701px]:inline-flex overflow-hidden rounded-field border border-black/10 bg-transparent"><button type="button" aria-label="Liste" aria-pressed={flat} title="Liste" onClick={() => setFlat(true)} className={cn('inline-flex min-h-11 w-11 items-center justify-center', flat ? 'bg-[#FDEEDF] text-vif' : 'text-ink/70 hover:bg-sand')}><List size={18} aria-hidden="true" /></button><button type="button" aria-label="Arborescence par lot" aria-pressed={!flat} title="Arborescence par lot" onClick={() => setFlat(false)} className={cn('inline-flex min-h-11 w-11 items-center justify-center', !flat ? 'bg-[#FDEEDF] text-vif' : 'text-ink/70 hover:bg-sand')}><Network size={18} aria-hidden="true" /></button></div>
            <button type="button" aria-label="Exporter" title="Exporter" className="inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-field border border-black/10 bg-transparent px-3 text-sm font-semibold text-ink hover:bg-sand min-[701px]:order-last min-[701px]:min-h-10 min-[701px]:px-4" onClick={exportCsv}><Download size={16} aria-hidden="true" className="min-[701px]:hidden" /><Download size={16} aria-hidden="true" className="hidden min-[701px]:block" /><span className="hidden min-[701px]:inline">Exporter</span></button>
            <div className="col-span-2 grid grid-cols-3 gap-2 min-[701px]:contents">
              <select className={cn(fieldClass, 'min-h-10 w-full min-w-0 max-w-full truncate rounded-field bg-transparent px-2 text-[12.5px] min-[701px]:min-h-10 min-[701px]:px-3 min-[701px]:text-sm')} value={lotFilter} onChange={e => { setLotFilter(e.target.value); setSubFilter(''); }} aria-label="Lot"><option value="">{wide ? 'Lot : tous' : 'Lot'}</option>{lots.map(l => <option key={l.requestId} value={l.requestId}>{l.title}</option>)}</select>
              <select className={cn(fieldClass, 'min-h-10 w-full min-w-0 max-w-full truncate rounded-field bg-transparent px-2 text-[12.5px] min-[701px]:min-h-10 min-[701px]:px-3 min-[701px]:text-sm')} disabled aria-label="Emplacement" title="Pas encore disponible pour ce chantier"><option>{wide ? 'Emplacement : tous' : 'Emplacement'}</option></select>
              <select className={cn(fieldClass, 'min-h-10 w-full min-w-0 max-w-full truncate rounded-field bg-transparent px-2 text-[12.5px] min-[701px]:min-h-10 min-[701px]:px-3 min-[701px]:text-sm')} value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Statut"><option value="">{wide ? 'Statut : tous' : 'Statut'}</option>{Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
            </div>
          </div>
          {notice && <p ref={noticeRef} role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</p>}
          {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          <div role="table" aria-label="Ouvrages du chantier" className="mt-4 overflow-hidden rounded-field border border-deck-line bg-transparent">
            <div role="row" className="hidden grid-cols-[30px_minmax(150px,2.2fr)_1fr_.9fr_.8fr_1fr_1.7fr_1.1fr_30px] items-center gap-2.5 border-b border-deck-line px-2.5 py-[11px] text-[12.5px] text-[#5E584F] min-[701px]:grid"><span><input type="checkbox" aria-label="Tout sélectionner" className="h-4 w-4 accent-teal" checked={shownRows.length > 0 && shownRows.filter(r => editableLot(r.requestId)).every(r => selected.has(r.id)) && shownRows.some(r => editableLot(r.requestId))} onChange={e => setSelected(e.target.checked ? new Set(shownRows.filter(r => editableLot(r.requestId)).map(r => r.id)) : new Set())} /></span><span role="columnheader">Ouvrage</span><span role="columnheader">Emplacement</span><span role="columnheader" className="text-right">Quantité</span><span role="columnheader" className="text-right">Prix unit.</span><span role="columnheader" className="text-right">Total (TND)</span><span role="columnheader">Avancement</span><span role="columnheader">Statut</span><span /></div>
            {state === 'loading' && <p className="py-6 text-center text-sm text-ink/60">Chargement des ouvrages…</p>}
            {state !== 'loading' && groups.length === 0 && <p className="py-6 text-center text-sm text-ink/70">{summary?.totals.items ? 'Aucun ouvrage ne correspond à ces filtres.' : 'Aucun ouvrage pour l’instant. Ajoutez des ouvrages depuis le référentiel D.A.O. ; les dimensions se renseignent ensuite dans « Métrés et budget ».'}</p>}
            {(flat ? [{ lot: lots[0], index: 0, rows: groups.flatMap(g => g.rows) }] : groups).map(g => { const isOpen = flat || expandAll || Boolean(debounced) || (openLot === null ? g.index === 0 : openLot === g.lot.requestId); const pct = lotProgress?.[g.lot.requestId]; const lotEditable = editableLot(g.lot.requestId);
              return <div key={g.lot.requestId} role="rowgroup">
                {!flat && <div role="row" tabIndex={0} aria-expanded={isOpen} onClick={e => { if ((e.target as HTMLElement).tagName !== 'INPUT') { setExpandAll(false); setOpenLot(isOpen ? '' : g.lot.requestId); } }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandAll(false); setOpenLot(isOpen ? '' : g.lot.requestId); } }}
                  className={cn('mt-1.5 grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1.5 rounded-sm border-l-4 border-vif px-2.5 py-[14px] min-[701px]:grid-cols-[30px_minmax(150px,2.2fr)_1fr_.9fr_.8fr_1fr_1.7fr_1.1fr_30px] min-[701px]:gap-2.5', isOpen ? 'bg-deck-open' : 'bg-deck-closed')}>
                  <span className="hidden min-[701px]:block"><input type="checkbox" aria-label={`Sélectionner le lot ${g.lot.title}`} className="h-4 w-4 accent-teal" disabled={!lotEditable || g.rows.length === 0} checked={g.rows.length > 0 && g.rows.every(r => selected.has(r.id))} onChange={() => setSelected(prev => { const n = new Set(prev); const all = g.rows.every(r => n.has(r.id)); g.rows.forEach(r => all ? n.delete(r.id) : n.add(r.id)); return n; })} /></span>
                  <span className="flex min-w-0 items-start gap-2 font-bold min-[701px]:col-span-5 min-[701px]:items-center min-[701px]:gap-2.5"><ChevronDown size={16} aria-hidden="true" className="mt-1 flex-none min-[701px]:mt-0" style={{ transform: isOpen ? 'rotate(180deg)' : undefined }} />{(() => { const [LotIcon, color] = lotIcon(g.lot.title); return <LotIcon size={18} aria-hidden="true" style={{ color }} className="mt-0.5 flex-none min-[701px]:mt-0" />; })()}<span className="flex min-w-0 flex-col items-start gap-1 min-[701px]:flex-row min-[701px]:items-center min-[701px]:gap-2.5"><span className="min-w-0 break-words">{g.lot.title}</span><span className="flex-none whitespace-nowrap rounded-lg border border-deck-line bg-white px-[9px] py-px text-[12.5px] font-medium">{g.lot.itemCount} ouvrage{g.lot.itemCount > 1 ? 's' : ''}</span></span></span>
                  <span className="text-right font-bold tabular-nums">{pct && pct.agreedMillimes > 0 ? formatTnd(pct.agreedMillimes) : '—'}</span>
                  <span className="col-span-2 flex items-center gap-2.5 min-[701px]:col-span-1"><span className="h-2 flex-1 overflow-hidden rounded-full bg-[#e6dccf]"><i className="block h-full rounded-full bg-vif" style={{ width: `${pct?.percent ?? 0}%` }} /></span><span className="text-sm tabular-nums">{pct ? `${pct.percent} %` : '—'}</span></span>
                  <span className="hidden min-[701px]:block" />
                </div>}
                {isOpen && g.rows.map(r => { const st = statusOf(r);
                  return <div key={r.id} role="row" className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 border-b border-deck-line bg-transparent px-2 py-3 min-[701px]:grid-cols-[30px_minmax(150px,2.2fr)_1fr_.9fr_.8fr_1fr_1.7fr_1.1fr_30px] min-[701px]:gap-2.5 min-[701px]:px-2.5 min-[701px]:py-[13px]">
                    <span className="hidden min-[701px]:block"><input type="checkbox" aria-label={`Sélectionner ${r.label}`} className="h-4 w-4 accent-teal" checked={selected.has(r.id)} onChange={() => toggle(r.id)} disabled={!editableLot(r.requestId)} /></span>
                    <button type="button" className="min-w-0 break-words text-left font-semibold text-ink hover:underline min-[701px]:text-sm" onClick={() => setOpen(r.id)} aria-label={`Ouvrir ${r.label}`}>{r.label}{r.custom && <span className="ml-2 text-xs font-medium text-ink/60">Hors référentiel</span>}</button>
                    <span className="order-3 col-span-2 text-[13px] text-[#6f675d] min-[701px]:order-none min-[701px]:col-span-1 min-[701px]:text-sm min-[701px]:text-ink">—</span>
                    <span className="hidden text-right tabular-nums min-[701px]:block">—</span>
                    <span className="hidden text-right tabular-nums min-[701px]:block">—</span>
                    <span className="hidden text-right tabular-nums min-[701px]:block">—</span>
                    <span className="hidden min-[701px]:block text-sm text-ink/55">—</span>
                    <span className="min-[701px]:order-none"><span className={cn('inline-block whitespace-nowrap rounded-pill px-[9px] py-[2px] text-xs font-bold', st[1])}>{st[0]}</span></span>
                    <button type="button" aria-label={`Détail de ${r.label}`} className="hidden h-7 w-7 items-center justify-center rounded text-ink/60 hover:bg-sand min-[701px]:inline-flex" onClick={() => setOpen(r.id)}><MoreHorizontal size={16} aria-hidden="true" /></button>
                  </div>; })}
              </div>; })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3.5 text-[13px] text-[#6f675d] min-[701px]:text-sm" aria-live="polite">
            <span><b>{summary?.totals.items ?? rows.length}</b> ouvrages · <b>{lots.length}</b> lots <button type="button" className="ml-1 rounded-lg border border-deck-line bg-transparent px-3 py-1.5 font-medium text-teal" onClick={() => setExpandAll(v => !v)}>{expandAll ? 'Tout replier' : 'Tout déplier'}</button></span>
            <span>{rows.length} affiché(s) sur {total}{cursor && <ToolButton className="ml-2" onClick={() => void load(true)}>Afficher les {PAGE} suivants</ToolButton>}</span>
          </div>
        </section>
        <p className="text-xs text-[#6f675d]">Montants sans TVA : D.A.O. ne fait pas de calcul fiscal. Les prix et totaux ne s’affichent que lorsqu’ils sont vérifiés, sinon « — ».</p>
        <section className="space-y-3 rounded-panel border border-deck-line bg-transparent p-3 min-[701px]:p-5" aria-label="Ajouter ou importer des ouvrages">
          <h3 className="text-base font-bold text-ink">Ajouter ou importer des ouvrages</h3>
          <div className="flex flex-wrap items-center gap-2"><ToolButton onClick={() => setView('metres')}><Ruler size={15} aria-hidden="true" />Métrés et budget</ToolButton></div>
      {summary?.canEdit && lots.some(l => !l.lockReason) && <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink/70"><label className="max-w-full min-w-0 text-xs font-semibold text-ink/70">Ajouter dans
          <select className={cn(fieldClass, 'mt-1 w-full min-w-0 max-w-full sm:w-auto sm:min-w-[10rem]')} value="" onChange={e => e.target.value && setPicker(e.target.value)} aria-label="Ajouter des ouvrages dans un lot">
            <option value="">Choisir un lot…</option>{lots.filter(l => !l.lockReason).map(l => <option key={l.requestId} value={l.requestId}>{l.title}</option>)}</select></label></div>}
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
        </section>
      </>}
      {picked.length > 0 && embedded && <div role="region" aria-label="Actions sur la sélection" className="sticky bottom-20 z-30 mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-[18px] border-2 border-vif bg-ink px-3.5 py-2.5 text-white shadow-xl min-[701px]:bottom-4 min-[701px]:rounded-full min-[701px]:px-4">
        <span className="inline-flex items-center gap-2.5 text-[15px] font-bold"><span aria-hidden="true" className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-vif"><Check size={15} strokeWidth={3} /></span>{picked.length} ouvrage{picked.length > 1 ? 's' : ''} sélectionné{picked.length > 1 ? 's' : ''}</span>
        <span aria-hidden="true" className="hidden h-6 w-px bg-white/25 min-[701px]:block" />
        {allEditable ? <>
          <select className="min-h-9 min-w-0 max-w-[14rem] rounded-control border border-white/25 bg-white px-2 text-[13px] text-ink" value={target} onChange={e => setTarget(e.target.value)} aria-label="Déplacer vers">
            <option value="">Déplacer vers…</option>
            {lots.filter(l => !l.lockReason).flatMap(l => [<option key={l.requestId} value={`${l.requestId}|`}>{l.title} — directement dans le lot</option>, ...l.subLots.map(s => <option key={s.id} value={`${l.requestId}|${s.id}`}>{l.title} › {s.title}</option>)])}
          </select>
          <button type="button" className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-white/25 px-3 text-[13px] font-semibold text-white hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40" disabled={busy || !target} onClick={() => void move(picked)}><FolderInput size={14} aria-hidden="true" />Déplacer</button>
          <button type="button" className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-white/25 px-3 text-[13px] font-semibold text-white hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40" disabled={busy} onClick={() => void duplicate(picked)}><Copy size={14} aria-hidden="true" />Dupliquer</button>
          <button type="button" className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-white/25 px-3 text-[13px] font-semibold text-white hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40" disabled={busy} onClick={() => void remove(picked)}><Trash2 size={14} aria-hidden="true" />Retirer</button>
        </> : <Link href={`/app/native-execution/${projectId}?section=perimetre`} className="inline-flex min-h-9 items-center gap-2 text-[14px] font-semibold text-white hover:underline"><Pencil size={15} aria-hidden="true" />Proposer une modification de périmètre</Link>}
        <button type="button" aria-label="Désélectionner" title="Désélectionner" className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/85 hover:bg-white/10" onClick={() => setSelected(new Set())}><X size={16} aria-hidden="true" /></button>
      </div>}
      {picked.length > 0 && !embedded && <div role="region" aria-label="Actions sur la sélection" className={cn('sticky bottom-3 z-30 flex max-w-full flex-wrap items-center gap-2 overflow-hidden rounded-panel border px-4 py-3 shadow-xl', 'border-black/10 bg-ink text-white')}>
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
      {current && !current.custom && current.modelState === 'available' && current.takeoffs === 0 && editableLot(current.requestId) && <QuantityEntry projectId={projectId} item={current} onSaved={async () => { revealQuantity.current = true; setNotice('Quantité enregistrée (saisie). Elle suit le même circuit de validation que les métrés.'); setError(''); setOpen(null); await load(); }} />}
      {current && <div className="space-y-2">
        <button type="button" className={primaryAction} onClick={() => { setOpen(null); setView('metres'); }}><Ruler size={15} aria-hidden="true" />Métrer cet ouvrage</button>
        <p className="text-xs text-ink/60">L’historique complet (ajout, déplacements, retrait) est conservé et ne s’efface jamais.</p>
        {current.takeoffs > 0 && <p className="text-xs text-ink/60">Cet ouvrage a des métrés : il ne peut être ni retiré ni déplacé vers un autre lot.</p>}
      </div>}
    </SidePanel>
  </div>;
}
