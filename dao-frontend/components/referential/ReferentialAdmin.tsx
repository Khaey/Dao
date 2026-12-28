'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Hammer, Layers, ListTree, Plus, Scale } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Badge, Button as BaseButton, Card, DataTable, Input, type DataColumn } from '../ui';
import { StatusBadge, ToolButton } from '../ui/layout';
import { formatMillimes } from '../../lib/money';
import { Chips, DeckCard, DetailPanel, LotTitle, openMark, SearchField, SelectField, Toolbar } from './DeckTools';
import { StaffHeader } from '../backoffice/PageChrome';
import TradesPanel from './TradesPanel';
import MarketPrices from './MarketPrices';
import { useWorksExcel } from './WorksExcel';
import { PriceBlock, priceUnit, usePrices, type Price, type Prices } from './WorkPrices';
import {
  abandonDraft, actionLabels, createDraft, dimensionLabels, fetchAdminCatalog, formulaText, kindLabels, normalize, projectTypeLabels, publishDraft, relationLabels, relevanceLabels,
  removeDependency, ruleTypeLabels, saveItem, severityLabels, statusLabels, validateDraft,
  type AdminCatalog, type BtpDependency, type BtpLot, type BtpMeasurement, type BtpRule, type BtpSubLot, type BtpVersion, type BtpWork, type ItemKind, type ProjectType, type Relevance, type Validation,
} from '../../lib/referential';

// Une seule page « Référentiel » (#547) : sept onglets internes, consultation de n'importe quelle
// version, modifications uniquement dans un brouillon, publication atomique côté base.
export const REFERENTIAL_TABS = [['metiers', 'Métiers'], ['lots', 'Lots & sous-lots'], ['ouvrages', 'Ouvrages'], ['marche', 'Prix du marché'], ['unites', 'Unités & métrés'], ['regles', 'Règles & dépendances'], ['versions', 'Versions']] as const;
export type ReferentialTab = (typeof REFERENTIAL_TABS)[number][0];
const isTab = (value: string | null): value is ReferentialTab => REFERENTIAL_TABS.some(([id]) => id === value);
const PROJECT_TYPES = Object.keys(projectTypeLabels) as ProjectType[];
const RELEVANCES = Object.keys(relevanceLabels) as Relevance[];
// Maquette 5 : action principale en orange vif, choix actif sur fond pêche à barre orange.
function Button({ className, ...props }: React.ComponentProps<typeof BaseButton>) { return <BaseButton className={cn('rounded-field bg-vif font-bold hover:bg-teal', className)} {...props} />; }
const select = 'mt-1 w-full rounded-field border border-deck-line bg-transparent p-3 text-sm';
const linkButton = 'min-h-10 rounded-xl px-3 text-sm font-semibold text-teal hover:bg-teal/5';

type Ctx = { catalog: AdminCatalog; draft: boolean; run: (action: () => Promise<unknown>, message: string) => Promise<boolean>; goto: (tab: ReferentialTab, item?: string) => void; selected: string | null; select: (id: string | null) => void };

export default function ReferentialAdmin() {
  const router = useRouter(), pathname = usePathname(), params = useSearchParams();
  const tab: ReferentialTab = isTab(params.get('tab')) ? params.get('tab') as ReferentialTab : 'metiers';
  const versionParam = params.get('version'), selected = params.get('item');
  const [catalog, setCatalog] = useState<AdminCatalog | null>(null), [error, setError] = useState(''), [denied, setDenied] = useState(false), [status, setStatus] = useState('');
  const navigate = useCallback((next: Record<string, string | null>) => {
    const query = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(next)) value ? query.set(key, value) : query.delete(key);
    router.replace(`${pathname}?${query.toString()}`, { scroll: false });
  }, [params, pathname, router]);
  const load = useCallback(async () => {
    try { setCatalog(await fetchAdminCatalog(versionParam)); setError(''); }
    catch (e: any) { if (e.code === '42501') setDenied(true); else setError(e.message || 'Chargement impossible.'); }
  }, [versionParam]);
  useEffect(() => { void load(); }, [load]);
  // Sur mobile, la rubrique active reste visible dans la barre défilante, sans déplacer la page.
  const tabBar = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = tabBar.current, active = bar?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (bar && active) bar.scrollLeft += active.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - active.clientWidth) / 2;
  }, [tab]);
  const run = useCallback(async (action: () => Promise<unknown>, message: string) => {
    setError(''); setStatus('');
    try { await action(); setStatus(message); await load(); return true; } catch (e: any) { setError(e.message || 'Action refusée.'); return false; }
  }, [load]);
  const draftVersion = catalog?.versions.find(v => v.status === 'draft') ?? null;
  const viewed = catalog?.version ?? null;
  const ctx: Ctx | null = catalog && { catalog, draft: viewed?.status === 'draft', run, selected,
    goto: (next, item) => navigate({ tab: next, item: item ?? null }), select: id => navigate({ item: id }) };

  // Le prix du marché ne dépend d'aucune version : ni compteurs ni gestion des versions au-dessus de son tableau (maquette validée).
  const market = tab === 'marche';
  if (denied) return <section className="space-y-6"><StaffHeader group="Gouvernance" title="Référentiel BTP" crumb="Référentiel" />
    <Card className="text-sm text-black/70">Réservé à l’Admin D.A.O. Le référentiel n’est pas délégable : les autres rôles le consultent seulement à travers les parcours (assistant, création de chantier).</Card></section>;

  return <section className="space-y-3.5" aria-labelledby="staff-page-title">
    <StaffHeader slim group="Gouvernance" title="Référentiel BTP" crumb="Référentiel"
      description={viewed && (market ? <>Version <strong>{viewed.code}</strong> {statusLabels[viewed.status].toLowerCase()}</> : <VersionLine viewed={viewed} />)} action={!market && catalog && <VersionActions catalog={catalog} viewed={viewed} draft={draftVersion} onView={id => navigate({ version: id, item: null })} onPrepare={() => navigate({ tab: 'versions', item: 'new' })} />} />
    {viewed && !market && <CatalogTiles version={viewed} />}
    <nav ref={tabBar} aria-label="Rubriques du référentiel" role="tablist" className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {REFERENTIAL_TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => navigate({ tab: id, item: null })}
        className={cn('inline-flex min-h-10 shrink-0 items-center rounded-chip border px-3.5 text-sm font-semibold transition', tab === id ? 'border-vif bg-vif text-white' : 'border-deck-line bg-deck-card text-ink hover:bg-sand')}>{label}</button>)}
    </nav>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}
    <p role="status" aria-live="polite" className={status ? 'rounded-field bg-teal/10 p-3 text-sm text-teal' : 'sr-only'}>{status}</p>
    {!ctx ? !error && <div aria-busy="true" className="space-y-2"><p role="status" className="sr-only">Chargement…</p>{[0, 1, 2].map(k => <div key={k} className="h-16 animate-pulse rounded-tile bg-black/5" />)}</div>
      : !viewed ? <Card className="text-sm text-black/60">Aucune version publiée pour ce pays.</Card> : <div role="tabpanel" aria-label={REFERENTIAL_TABS.find(([id]) => id === tab)?.[1]}>
        {tab === 'metiers' && <TradesTab ctx={ctx} onStatus={async m => { setStatus(m); await load(); }} onError={setError} />}
        {tab === 'lots' && <LotsTab ctx={ctx} />}
        {tab === 'ouvrages' && <WorksTab ctx={ctx} onReload={load} onDraft={id => navigate({ version: id, item: null })} />}
        {tab === 'marche' && <MarketPrices catalog={ctx.catalog} />}
        {tab === 'unites' && <UnitsTab ctx={ctx} />}
        {tab === 'regles' && <RulesTab ctx={ctx} />}
        {tab === 'versions' && <VersionsTab ctx={ctx} onView={id => navigate({ version: id, item: null })} />}
      </div>}
  </section>;
}

function CatalogTiles({ version }: { version: BtpVersion }) {
  const tiles = [['#F26B1D', Layers, version.counts.lots, 'Lots'], ['#14211F', ListTree, version.counts.subLots, 'Sous-lots'], ['#E8A317', Hammer, version.counts.works, 'Ouvrages'], ['#2E9E6B', Scale, version.counts.rules, 'Règles']] as const;
  return <dl aria-label={`Contenu de la version ${version.code}`} className="grid grid-cols-4 gap-1.5 lg:gap-[14px]">{tiles.map(([band, Icon, value, label]) => <div key={label} style={{ borderTopColor: band }} className="relative flex min-w-0 items-center gap-3.5 overflow-hidden rounded-tile border border-t-4 border-deck-line bg-deck-card px-2 py-2 min-[701px]:px-[18px] min-[701px]:py-2.5">
    <span aria-hidden="true" className="pointer-events-none absolute -right-[30px] -top-[30px] h-[90px] w-[90px] rounded-full border border-deck-arc/35" />
    <span aria-hidden="true" className="hidden h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#FFE3CF] text-vif min-[701px]:flex"><Icon size={20} /></span>
    <div className="flex min-w-0 flex-col-reverse"><dt className="truncate text-xs text-[#5E584F]">{label}</dt><dd className="text-lg font-extrabold leading-tight tabular-nums text-ink min-[701px]:text-[26px]">{value}</dd></div></div>)}</dl>;
}

/** Version consultée, dite dans le bandeau : aucune carte de plus au-dessus du tableau. */
function VersionLine({ viewed }: { viewed: BtpVersion }) {
  return <>Version <strong>{viewed.code}</strong> {statusLabels[viewed.status].toLowerCase()}{viewed.status === 'draft' ? ' : modifications enregistrées avec un motif, puis publiées en une fois.' : viewed.status === 'published' ? `, en vigueur depuis le ${date(viewed.effectiveFrom)}.` : viewed.effectiveTo ? ` le ${date(viewed.effectiveTo)}, lecture seule.` : ', lecture seule.'}</>;
}
function VersionActions({ catalog, viewed, draft, onView, onPrepare }: { catalog: AdminCatalog; viewed: BtpVersion | null; draft: BtpVersion | null; onView: (id: string | null) => void; onPrepare: () => void }) {
  const published = catalog.versions.find(v => v.status === 'published');
  return <div className="flex flex-wrap items-center gap-2">
    {catalog.versions.length > 1 && <select aria-label="Version du référentiel" className="min-h-10 rounded-field border-0 bg-white px-3 text-sm font-semibold text-ink" value={viewed?.id ?? ''} onChange={e => onView(e.target.value === published?.id ? null : e.target.value)}>
      {catalog.versions.map(v => <option key={v.id} value={v.id}>{v.code} · {statusLabels[v.status]}</option>)}</select>}
    {draft ? viewed?.id !== draft.id && <Button type="button" onClick={() => onView(draft.id)}>Ouvrir le brouillon {draft.code}</Button> : <Button type="button" onClick={onPrepare}>Préparer une nouvelle version</Button>}
  </div>;
}

const date = (value: string | null) => value ? new Date(value.length === 10 ? `${value}T00:00:00` : value).toLocaleDateString('fr-FR') : '—';
const dateTime = (value: string) => new Date(value).toLocaleString('fr-FR', { hourCycle: 'h23' });
function VersionBadge({ status }: { status: BtpVersion['status'] }) { return <span className={cn('inline-block rounded-pill px-[9px] py-[2px] text-xs font-bold', status === 'published' ? 'bg-[#1f7a4d] text-white' : status === 'draft' ? 'bg-[#FFF0C9] text-[#7a5a00]' : 'bg-[#E9E3DA] text-[#555]')}>{statusLabels[status]}</span>; }
function ActiveBadge({ active }: { active: boolean }) { return active ? null : <Badge tone="neutral">Inactif</Badge>; }
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid gap-1 border-t border-deck-line py-2 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]"><dt className="font-semibold text-black/55">{label}</dt><dd className="min-w-0 break-words">{children}</dd></div>;
}
const activeState = (active: boolean) => <StatusBadge vivid tone={active ? 'success' : 'neutral'}>{active ? 'Actif' : 'Inactif'}</StatusBadge>;
const typeOptions = PROJECT_TYPES.map(t => [t, projectTypeLabels[t]] as [string, string]);
const openColumn = { id: 'open', header: <span className="sr-only">Fiche</span>, width: '3rem', cell: () => openMark };
const link = 'font-semibold text-teal hover:underline';
const typesText = (types: ProjectType[]) => types.map(t => projectTypeLabels[t]).join(', ');

function Provenance({ catalog, sourceRef }: { catalog: AdminCatalog; sourceRef: string }) {
  return <Row label="Provenance">{sourceRef}<span className="block text-xs text-black/50">{String(catalog.version?.provenance?.label ?? '')} · version {catalog.version?.code}</span></Row>;
}

// ---- Formulaire générique d'un brouillon : seuls les champs modifiés partent, avec un motif.
type FieldDef = { key: string; label: string; type: 'text' | 'textarea' | 'select' | 'types' | 'list' | 'bool' | 'code'; options?: Array<[string, string]>; prefix?: string; required?: boolean };
type Values = Record<string, any>;
function DraftForm({ title, fields, initial, submit, onDone, submitLabel = 'Enregistrer dans le brouillon' }: { title: string; fields: FieldDef[]; initial: Values; submit: (changes: Values, reason: string) => Promise<boolean>; onDone?: () => void; submitLabel?: string }) {
  const [values, setValues] = useState<Values>(initial), [reason, setReason] = useState('');
  const resetKey = JSON.stringify(initial);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setValues(initial); setReason(''); }, [resetKey]);
  const changes = Object.fromEntries(fields.filter(f => JSON.stringify(values[f.key]) !== JSON.stringify(initial[f.key])).map(f => [f.key, values[f.key]]));
  const missing = fields.some(f => f.required && (values[f.key] === undefined || values[f.key] === '' || (Array.isArray(values[f.key]) && !values[f.key].length)));
  const set = (key: string, value: unknown) => setValues(v => ({ ...v, [key]: value }));
  return <form className="space-y-3 rounded-field border border-l-4 border-deck-line border-l-vif p-4" onSubmit={async e => { e.preventDefault(); if (await submit(changes, reason)) { setReason(''); onDone?.(); } }}>
    <h3 className="text-sm font-bold">{title}</h3>
    {fields.map(f => <div key={f.key}>{f.type === 'bool' ? <label className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={!!values[f.key]} onChange={e => set(f.key, e.target.checked)} />{f.label}</label>
      : f.type === 'types' ? <fieldset><legend className="text-xs font-semibold">{f.label}</legend><div className="mt-1 flex flex-wrap gap-2">{PROJECT_TYPES.map(t => <label key={t} className="flex min-h-10 items-center gap-1.5 rounded-chip border border-deck-line px-3 text-sm">
          <input type="checkbox" checked={(values[f.key] ?? []).includes(t)} onChange={e => set(f.key, e.target.checked ? [...(values[f.key] ?? []), t] : (values[f.key] ?? []).filter((x: string) => x !== t))} />{projectTypeLabels[t]}</label>)}</div></fieldset>
      : <label className="block text-xs font-semibold">{f.label}{f.type === 'select' ? <select aria-label={f.label} className={select} value={values[f.key] ?? ''} onChange={e => set(f.key, e.target.value)}>
          {!f.required && <option value="">—</option>}{f.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        : f.type === 'textarea' ? <textarea aria-label={f.label} className={`${select} min-h-20`} value={values[f.key] ?? ''} onChange={e => set(f.key, e.target.value)} />
        : f.type === 'list' ? <Input aria-label={f.label} className="mt-1" placeholder="Séparés par des virgules" value={(values[f.key] ?? []).join(', ')} onChange={e => set(f.key, e.target.value.split(',').map(x => x.trimStart()).filter((x, i, all) => x || i === all.length - 1))} />
        : <span className="mt-1 flex items-center gap-1">{f.prefix && <code className="text-xs text-black/50">{f.prefix}</code>}<Input aria-label={f.label} value={values[f.key] ?? ''} onChange={e => set(f.key, f.type === 'code' ? e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') : e.target.value)} /></span>}</label>}</div>)}
    <Input aria-label="Motif" placeholder="Motif (5 caractères minimum)" value={reason} onChange={e => setReason(e.target.value)} />
    <Button type="submit" disabled={reason.trim().length < 5 || !Object.keys(changes).length || missing}>{submitLabel}</Button>
  </form>;
}
const cleanList = (value: unknown) => Array.isArray(value) ? value.map(x => String(x).trim()).filter(Boolean) : value;
const toItem = (changes: Values) => Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, k === 'aliases' ? cleanList(v) : v]));
function save(ctx: Ctx, kind: ItemKind, id: string | null, changes: Values, reason: string, extra: Values = {}) {
  const item = { ...(id ? { id } : {}), ...extra, ...toItem(changes) };
  return ctx.run(() => saveItem(ctx.catalog.version!.id, kind, item, reason), `${kindLabels[kind]} ${id ? 'modifié' : 'ajouté'} dans le brouillon ${ctx.catalog.version!.code}.`);
}
const commonFields = (labelMax = 120): FieldDef[] => [
  { key: 'label', label: `Libellé (2 à ${labelMax} caractères)`, type: 'text', required: true },
  { key: 'description', label: 'Description', type: 'textarea' },
  { key: 'relevance', label: 'Pertinence par défaut', type: 'select', options: RELEVANCES.map(r => [r, relevanceLabels[r]]), required: true },
  { key: 'projectTypes', label: 'Types de chantier concernés', type: 'types', required: true },
  { key: 'sourceRef', label: 'Source (référence vérifiable)', type: 'text', required: true },
];
const editable = <T extends { label: string; description: string; relevance: Relevance; projectTypes: ProjectType[]; sourceRef: string; active: boolean }>(x: T): Values =>
  ({ label: x.label, description: x.description, relevance: x.relevance, projectTypes: x.projectTypes, sourceRef: x.sourceRef, active: x.active });

// ---- 1. Métiers
function TradesTab({ ctx, onStatus, onError }: { ctx: Ctx; onStatus: (m: string) => Promise<void>; onError: (m: string) => void }) {
  return <TradesPanel trades={ctx.catalog.trades} lots={ctx.catalog.lots} versionCode={ctx.catalog.version!.code} onLot={id => ctx.goto('lots', id)} onChanged={onStatus} onError={onError} />;
}

// ---- 2. Lots & sous-lots
type LotRow = { key: string; lot: BtpLot; sub: BtpSubLot | null };
function LotsTab({ ctx }: { ctx: Ctx }) {
  const { catalog } = ctx, adding = ctx.draft && ctx.selected === 'new';
  const [query, setQuery] = useState(''), [type, setType] = useState(''), [state, setState] = useState<'active' | 'inactive'>('active');
  // Un lot sans sous-lot garde sa ligne : il doit rester visible et modifiable.
  const all: LotRow[] = catalog.lots.flatMap(lot => { const subs = catalog.subLots.filter(s => s.lotId === lot.id); return subs.length ? subs.map((sub): LotRow => ({ key: sub.id, lot, sub })) : [{ key: lot.id, lot, sub: null }]; });
  const isActive = (r: LotRow) => r.lot.active && (r.sub?.active ?? true);
  const rows = all.filter(r => isActive(r) === (state === 'active') && (!type || (r.sub ?? r.lot).projectTypes.includes(type as ProjectType)));
  const works = (id: string) => catalog.works.filter(w => w.subLotId === id && w.active).length;
  const lot = catalog.lots.find(l => l.id === ctx.selected), subLot = catalog.subLots.find(s => s.id === ctx.selected), close = () => ctx.select(null);
  const columns: DataColumn<LotRow>[] = [
    { id: 'label', header: 'Sous-lot', cell: r => r.sub?.label ?? 'Aucun sous-lot' },
    { id: 'types', header: 'Types de chantier', cell: r => <span className="text-[#5E584F]">{typesText((r.sub ?? r.lot).projectTypes)}</span> },
    { id: 'relevance', header: 'Pertinence', hideBelow: 'md', cell: r => relevanceLabels[(r.sub ?? r.lot).relevance] },
    { id: 'works', header: 'Ouvrages', stackLabel: 'Ouvrages', align: 'right', cell: r => r.sub ? works(r.sub.id) : 0 },
    { id: 'state', header: 'Statut', width: '8rem', cell: r => activeState(isActive(r)) }, openColumn,
  ];
  return <DeckCard label="Lots et sous-lots">
    <Chips label="Afficher" value={state} onChange={setState} options={[['active', 'Actifs', all.filter(isActive).length], ['inactive', 'Inactifs', all.filter(r => !isActive(r)).length]]} />
    <Toolbar search={<SearchField label="Rechercher un lot ou sous-lot" value={query} onChange={setQuery} />} filters={<SelectField label="Type de chantier" all="Chantier : tous" value={type} onChange={setType} options={typeOptions} />}
      actions={ctx.draft && <ToolButton onClick={() => ctx.select('new')}><Plus size={16} aria-hidden="true" /><span>Ajouter<span className="hidden min-[701px]:inline"> un lot</span></span></ToolButton>} />
    <DataTable deck collapsible label="Lots et sous-lots" rows={rows} columns={columns} rowKey={r => r.key} query={query} searchText={r => `${r.lot.label} ${r.lot.code} ${r.sub?.label ?? ''} ${r.sub?.code ?? ''}`} groupNoun={['sous-lot', 'sous-lots']}
      groupBy={r => ({ key: r.lot.id, label: <LotTitle title={r.lot.label} />, action: <button type="button" className="whitespace-nowrap text-sm font-semibold text-teal hover:underline" aria-label={`Voir le lot ${r.lot.label}`} onClick={() => ctx.select(r.lot.id)}>Voir le lot →</button> })}
      selectedKey={ctx.selected} onRowActivate={r => ctx.select(r.key)} rowActionLabel={r => `Ouvrir ${r.sub?.label ?? r.lot.label}`} empty="Aucun lot ne correspond." />
    {adding && <DetailPanel kicker="Référentiel" title="Nouveau lot" onClose={close}><DraftForm title="Ajouter un lot" initial={{ relevance: 'conditional', projectTypes: [], active: true }} onDone={close}
      fields={[{ key: 'code', label: 'Code canonique (définitif)', type: 'code', prefix: 'btp_lot_', required: true }, { key: 'tradeId', label: 'Métier', type: 'select', required: true, options: catalog.trades.filter(t => t.active).map(t => [t.id, t.name]) }, ...commonFields()]}
      submit={(c, reason) => save(ctx, 'lot', null, { ...c, code: `btp_lot_${c.code ?? ''}` }, reason)} submitLabel="Ajouter au brouillon" /></DetailPanel>}
    {lot && <LotDetail key={lot.id} ctx={ctx} lot={lot} />}{subLot && <SubLotDetail key={subLot.id} ctx={ctx} subLot={subLot} />}
  </DeckCard>;
}

function RulesFor({ ctx, codes }: { ctx: Ctx; codes: string[] }) {
  const rules = ctx.catalog.rules.filter(r => r.subjects.some(s => codes.includes(s)));
  if (!rules.length) return <Row label="Règles">Aucune</Row>;
  return <Row label="Règles"><ul className="space-y-1">{rules.map(r => <li key={r.id}><button type="button" className="text-left font-semibold text-teal hover:underline" onClick={() => ctx.goto('regles', r.id)}>{r.explanation}</button> <Badge tone={r.severity === 'blocking' ? 'red' : r.severity === 'warning' ? 'waiting' : 'neutral'}>{severityLabels[r.severity]}</Badge></li>)}</ul></Row>;
}
function Common({ item }: { item: { code: string; description: string; relevance: Relevance; projectTypes: ProjectType[]; active: boolean } }) {
  return <><Row label="Code canonique"><code className="text-xs">{item.code}</code></Row>
    {item.description && <Row label="Description">{item.description}</Row>}
    <Row label="Pertinence">{relevanceLabels[item.relevance]}</Row>
    <Row label="Types de chantier">{item.projectTypes.map(t => projectTypeLabels[t]).join(', ')}</Row>
    <Row label="État">{item.active ? 'Actif' : 'Inactif (absent du catalogue publié)'}</Row></>;
}
function LotDetail({ ctx, lot }: { ctx: Ctx; lot: BtpLot }) {
  const { catalog } = ctx; const subLots = catalog.subLots.filter(s => s.lotId === lot.id);
  const workCodes = catalog.works.filter(w => subLots.some(s => s.id === w.subLotId)).map(w => w.code);
  const [adding, setAdding] = useState(false);
  return <DetailPanel kicker="Lot" title={lot.label} onClose={() => ctx.select(null)}>
    <dl><Common item={lot} /><Row label="Métier">{catalog.trades.find(t => t.id === lot.tradeId)?.name ?? '—'}</Row>
      <Row label="Sous-lots">{!subLots.length ? 'Aucun' : <ul>{subLots.map(s => <li key={s.id}><button type="button" className="font-semibold text-teal hover:underline" onClick={() => ctx.select(s.id)}>{s.label}</button> <ActiveBadge active={s.active} /></li>)}</ul>}</Row>
      <RulesFor ctx={ctx} codes={[lot.code, ...subLots.map(s => s.code), ...workCodes]} /><Provenance catalog={catalog} sourceRef={lot.sourceRef} /></dl>
    {ctx.draft && <>
      <DraftForm title="Modifier le lot" initial={{ ...editable(lot), tradeId: lot.tradeId }} fields={[{ key: 'tradeId', label: 'Métier', type: 'select', required: true, options: catalog.trades.filter(t => t.active || t.id === lot.tradeId).map(t => [t.id, t.name]) }, ...commonFields(), { key: 'active', label: 'Actif', type: 'bool' }]}
        submit={(c, reason) => save(ctx, 'lot', lot.id, c, reason)} />
      <button type="button" className={linkButton} onClick={() => setAdding(!adding)}>{adding ? 'Fermer' : '+ Ajouter un sous-lot'}</button>
      {adding && <DraftForm title="Nouveau sous-lot" initial={{ relevance: 'conditional', projectTypes: lot.projectTypes }} onDone={() => setAdding(false)} submitLabel="Ajouter au brouillon"
        fields={[{ key: 'code', label: 'Code canonique (définitif)', type: 'code', prefix: 'btp_sub_', required: true }, ...commonFields()]}
        submit={(c, reason) => save(ctx, 'sub_lot', null, { ...c, code: `btp_sub_${c.code ?? ''}`, projectTypes: c.projectTypes ?? lot.projectTypes }, reason, { lotId: lot.id })} />}
    </>}
  </DetailPanel>;
}
function SubLotDetail({ ctx, subLot }: { ctx: Ctx; subLot: BtpSubLot }) {
  const { catalog } = ctx; const lot = catalog.lots.find(l => l.id === subLot.lotId); const works = catalog.works.filter(w => w.subLotId === subLot.id);
  const [adding, setAdding] = useState(false);
  return <DetailPanel kicker="Sous-lot" title={subLot.label} onClose={() => ctx.select(null)}>
    <dl><Common item={subLot} /><Row label="Lot parent">{lot && <button type="button" className="font-semibold text-teal hover:underline" onClick={() => ctx.select(lot.id)}>{lot.label}</button>}</Row>
      <Row label="Ouvrages">{!works.length ? 'Aucun' : <ul>{works.map(w => <li key={w.id}><button type="button" className="font-semibold text-teal hover:underline" onClick={() => ctx.goto('ouvrages', w.id)}>{w.label}</button> <span className="text-xs text-black/50">({w.unitCode})</span> <ActiveBadge active={w.active} /></li>)}</ul>}</Row>
      <RulesFor ctx={ctx} codes={[subLot.code, ...works.map(w => w.code)]} /><Provenance catalog={catalog} sourceRef={subLot.sourceRef} /></dl>
    {ctx.draft && <>
      <DraftForm title="Modifier le sous-lot" initial={editable(subLot)} fields={[...commonFields(), { key: 'active', label: 'Actif', type: 'bool' }]} submit={(c, reason) => save(ctx, 'sub_lot', subLot.id, c, reason)} />
      <button type="button" className={linkButton} onClick={() => setAdding(!adding)}>{adding ? 'Fermer' : '+ Ajouter un ouvrage'}</button>
      {adding && <DraftForm title="Nouvel ouvrage" initial={{ relevance: 'conditional', projectTypes: subLot.projectTypes, aliases: [] }} onDone={() => setAdding(false)} submitLabel="Ajouter au brouillon"
        fields={[{ key: 'code', label: 'Code canonique (définitif)', type: 'code', prefix: 'btp_work_', required: true }, ...workFields(ctx).filter(f => f.key !== 'active')]}
        submit={(c, reason) => save(ctx, 'work', null, { ...c, code: `btp_work_${c.code ?? ''}`, projectTypes: c.projectTypes ?? subLot.projectTypes }, reason, { subLotId: subLot.id })} />}
    </>}
  </DetailPanel>;
}

// ---- 3. Ouvrages
const workFields = (ctx: Ctx): FieldDef[] => [...commonFields(160).slice(0, 2), { key: 'unitCode', label: 'Unité', type: 'select', required: true, options: ctx.catalog.units.filter(u => u.active).map(u => [u.code, `${u.label} (${u.symbol})`]) },
  ...commonFields(160).slice(2), { key: 'aliases', label: 'Synonymes (mots-clés de l’assistant)', type: 'list' }, { key: 'measurementNote', label: 'Note de métré', type: 'textarea' }, { key: 'active', label: 'Actif', type: 'bool' }];
type WorkRow = { key: string; label: string; code: string; unitCode: string; types: ProjectType[]; active: boolean; aliases: string[]; lot?: BtpLot; subLot?: BtpSubLot; price: Price | null };
const EXTRA_GROUP = 'Simulateur seulement';
function WorksTab({ ctx, onReload, onDraft }: { ctx: Ctx; onReload: () => Promise<void>; onDraft: (versionId: string) => void }) {
  const { catalog } = ctx, store = usePrices(), excel = useWorksExcel({ catalog, store, onDone: onReload, onDraft });
  const [query, setQuery] = useState(''), [lot, setLot] = useState(''), [unit, setUnit] = useState(''), [type, setType] = useState(''), [shown, setShown] = useState<'all' | 'priced' | 'unpriced' | 'inactive'>('all');
  const all = useMemo<WorkRow[]>(() => {
    const prices = store.prices ?? [], byCode = new Map(prices.map(p => [p.code, p])), subLots = new Map(catalog.subLots.map(s => [s.id, s])), order = new Map(catalog.lots.map((l, i) => [l.id, i]));
    const works = catalog.works.map((w): WorkRow => { const subLot = subLots.get(w.subLotId); return { key: w.id, label: w.label, code: w.code, unitCode: w.unitCode, types: w.projectTypes, active: w.active, aliases: w.aliases, subLot, lot: catalog.lots.find(l => l.id === subLot?.lotId), price: byCode.get(w.code) ?? null }; })
      .sort((a, b) => (order.get(a.lot?.id ?? '') ?? 999) - (order.get(b.lot?.id ?? '') ?? 999));
    // Quelques prix du simulateur ne correspondent à aucun ouvrage du catalogue : même tableau, à la fin.
    return [...works, ...prices.filter(p => !p.code.startsWith('btp_work_')).map((p): WorkRow => ({ key: p.code, label: p.label, code: p.code, unitCode: p.unitCode, types: [], active: true, aliases: [], price: p }))];
  }, [catalog, store.prices]);
  const inView = { all: (r: WorkRow) => r.active, priced: (r: WorkRow) => r.active && !!r.price, unpriced: (r: WorkRow) => r.active && !r.price, inactive: (r: WorkRow) => !r.active };
  const rows = all.filter(r => inView[shown](r) && (!lot || r.lot?.id === lot) && (!unit || r.unitCode === unit) && (!type || r.types.includes(type as ProjectType)));
  const count = (id: keyof typeof inView) => all.filter(inView[id]).length;
  const work = catalog.works.find(w => w.id === ctx.selected), row = all.find(r => r.key === ctx.selected);
  const symbol = (code: string) => catalog.units.find(u => u.code === code)?.symbol ?? priceUnit(code);
  const columns: DataColumn<WorkRow>[] = [
    { id: 'label', header: 'Ouvrage', sortValue: r => r.label, cell: r => r.label },
    { id: 'subLot', header: 'Sous-lot', sortValue: r => r.subLot?.label, cell: r => <span className="text-[#5E584F]">{r.subLot?.label ?? '—'}</span> },
    { id: 'unit', header: 'Unité', stackLabel: 'Unité', sortValue: r => symbol(r.unitCode), cell: r => symbol(r.unitCode) },
    { id: 'price', header: 'Prix HT', align: 'right', sortValue: r => r.price?.amount, cell: r => <strong className="whitespace-nowrap">{r.price ? formatMillimes(r.price.amount) : '—'}</strong> },
    { id: 'range', header: 'Fourchette', align: 'right', hideBelow: 'md', cell: r => <span className="whitespace-nowrap text-[#5E584F]">{r.price ? `${formatMillimes(r.price.min)} à ${formatMillimes(r.price.max)}` : '—'}</span> },
    { id: 'state', header: 'Statut', width: '8rem', cell: r => !r.active ? activeState(false) : !store.prices ? '…' : r.price ? <StatusBadge vivid tone="success">Prix estimé</StatusBadge> : <StatusBadge vivid tone="waiting">Sans prix</StatusBadge> }, openColumn,
  ];
  const messages = <>{store.error && <p role="alert" className="mb-3 rounded-field bg-red-50 p-3 text-sm text-red-800">{store.error}</p>}{excel.messages}</>;
  if (excel.preview) return <div>{messages}{excel.preview}</div>;
  return <DeckCard label="Ouvrages et prix">
    <div>{messages}<Chips label="Afficher" value={shown} onChange={setShown} options={[['all', 'Tout', count('all')], ['priced', 'Avec prix', count('priced')], ['unpriced', 'Sans prix', count('unpriced')], ['inactive', 'Inactifs', count('inactive')]]} /></div>
    <Toolbar search={<SearchField label="Rechercher un ouvrage ou un synonyme" value={query} onChange={setQuery} />} actions={excel.actions} filters={<>
      <SelectField label="Lot" all="Lot : tous" value={lot} onChange={setLot} options={catalog.lots.map(l => [l.id, l.label])} />
      <SelectField label="Unité" all="Unité : toutes" value={unit} onChange={setUnit} options={catalog.units.map(u => [u.code, u.symbol])} />
      <SelectField label="Type de chantier" all="Chantier : tous" value={type} onChange={setType} options={typeOptions} /></>} />
    <DataTable deck collapsible label="Ouvrages" rows={rows} columns={columns} rowKey={r => r.key} query={query} searchText={r => `${r.label} ${r.code} ${r.aliases.join(' ')}`} groupNoun={['ouvrage', 'ouvrages']}
      groupBy={r => ({ key: r.lot?.id ?? EXTRA_GROUP, label: <LotTitle title={r.lot?.label ?? EXTRA_GROUP} /> })}
      selectedKey={ctx.selected} onRowActivate={r => ctx.select(r.key)} rowActionLabel={r => `Ouvrir ${r.label}`} empty="Aucun ouvrage ne correspond." />
    <p className="text-xs text-[#5E584F]">Prix estimés hors taxes, utilisés par l’estimation d’un chantier et le simulateur.{ctx.draft && ' Pour ajouter un ouvrage, ouvrez son sous-lot dans « Lots & sous-lots ».'}</p>
    {work ? <WorkDetail key={work.id} ctx={ctx} work={work} parent={{ subLot: row?.subLot, lot: row?.lot }} store={store} />
      : row && <DetailPanel kicker={EXTRA_GROUP} title={row.label} onClose={() => ctx.select(null)}><PriceBlock key={row.code} store={store} code={row.code} /></DetailPanel>}
  </DeckCard>;
}
function WorkDetail({ ctx, work, parent, store }: { ctx: Ctx; work: BtpWork; parent: { subLot?: BtpSubLot; lot?: BtpLot }; store: Prices }) {
  const { catalog } = ctx; const unit = catalog.units.find(u => u.code === work.unitCode);
  const template = catalog.measurementTemplates.find(m => m.workId === work.id);
  const label = (id: string) => catalog.works.find(w => w.id === id)?.label ?? id;
  const before = catalog.dependencies.filter(d => d.successorWorkId === work.id), after = catalog.dependencies.filter(d => d.predecessorWorkId === work.id);
  const dep = (d: BtpDependency, other: string) => <li key={d.id}><button type="button" className="font-semibold text-teal hover:underline" onClick={() => ctx.select(other)}>{label(other)}</button> <span className="text-xs text-black/55">· {relationLabels[d.relationType]}{d.mandatory ? ' · obligatoire' : ''}</span></li>;
  return <DetailPanel kicker="Ouvrage" title={work.label} onClose={() => ctx.select(null)} sub={<>{parent.lot && <button type="button" className="hover:underline" onClick={() => ctx.goto('lots', parent.lot!.id)}>{parent.lot.label}</button>} › {parent.subLot && <button type="button" className="hover:underline" onClick={() => ctx.goto('lots', parent.subLot!.id)}>{parent.subLot.label}</button>}</>}>
    <PriceBlock key={work.id} store={store} code={work.code} />
    <dl><Common item={work} /><Row label="Unité">{unit ? `${unit.label} (${unit.symbol})` : work.unitCode} <span className="text-xs text-black/50">— aucune quantité n’est associée</span></Row>
      <Row label="Synonymes">{work.aliases.length ? work.aliases.join(', ') : '—'}</Row>
      <Row label="Données à saisir">{work.requiredInputs.length ? work.requiredInputs.join(', ') : '—'}</Row>
      {work.measurementNote && <Row label="Note de métré">{work.measurementNote}</Row>}
      <Row label="Modèle de métré">{template ? <><span>{formulaText(template.formulaAst)} → {template.outputUnitCode}</span> <ActiveBadge active={template.active} /><span className="block text-xs text-black/50">Saisies : {(template.inputSchema.required ?? []).join(', ')} · {template.assumptions.join(' ')}</span></> : 'Aucun'}</Row>
      <Row label="Dépend de">{before.length ? <ul>{before.map(d => dep(d, d.predecessorWorkId))}</ul> : 'Aucun ouvrage'}</Row>
      <Row label="Précède">{after.length ? <ul>{after.map(d => dep(d, d.successorWorkId))}</ul> : 'Aucun ouvrage'}</Row>
      <RulesFor ctx={ctx} codes={[work.code]} /><Provenance catalog={catalog} sourceRef={work.sourceRef} /></dl>
    {ctx.draft && <DraftForm title="Modifier l’ouvrage" initial={{ ...editable(work), unitCode: work.unitCode, aliases: work.aliases, measurementNote: work.measurementNote }}
      fields={workFields(ctx)} submit={(c, reason) => save(ctx, 'work', work.id, c, reason)} />}
  </DetailPanel>;
}

const unitColumns: DataColumn<AdminCatalog['units'][number]>[] = [
  { id: 'unit', header: 'Unité', sortValue: u => u.label, cell: u => <span className="font-semibold">{u.label} <code className="text-xs text-black/45">{u.code}</code></span> },
  { id: 'symbol', header: 'Symbole', stackLabel: 'Symbole', sortValue: u => u.symbol, cell: u => u.symbol },
  { id: 'dimension', header: 'Dimension', stackLabel: 'Dimension', sortValue: u => dimensionLabels[u.dimension] ?? u.dimension, cell: u => dimensionLabels[u.dimension] ?? u.dimension },
  { id: 'scale', header: 'Décimales', stackLabel: 'Décimales', align: 'right', sortValue: u => u.decimalScale, cell: u => u.decimalScale },
  { id: 'works', header: 'Ouvrages', stackLabel: 'Ouvrages', align: 'right', sortValue: u => u.workCount, cell: u => u.workCount },
  { id: 'templates', header: 'Métrés', stackLabel: 'Métrés', align: 'right', sortValue: u => u.templateCount, cell: u => u.templateCount },
  { id: 'state', header: 'Statut', width: '8rem', cell: u => activeState(u.active) },
];

// ---- 4. Unités & métrés
function UnitsTab({ ctx }: { ctx: Ctx }) {
  const { catalog } = ctx, [view, setView] = useState<'units' | 'templates'>('units'), [query, setQuery] = useState('');
  const work = (id: string) => catalog.works.find(w => w.id === id)?.label ?? id;
  const template = catalog.measurementTemplates.find(m => m.id === ctx.selected);
  const templateColumns: DataColumn<BtpMeasurement>[] = [
    { id: 'work', header: 'Ouvrage', sortValue: m => work(m.workId), cell: m => work(m.workId) },
    { id: 'formula', header: 'Formule', cell: m => <code className="text-xs">{formulaText(m.formulaAst)}</code> },
    { id: 'output', header: 'Résultat', stackLabel: 'Résultat', cell: m => m.outputUnitCode },
    { id: 'scale', header: 'Décimales', align: 'right', hideBelow: 'md', cell: m => m.roundingScale },
    { id: 'state', header: 'Statut', width: '8rem', cell: m => activeState(m.active) }, openColumn,
  ];
  return <DeckCard label="Unités et métrés">
    <Chips label="Afficher" value={template ? 'templates' : view} onChange={setView} options={[['units', 'Unités', catalog.units.length], ['templates', 'Modèles de métrés', catalog.measurementTemplates.length]]} />
    <Toolbar search={<SearchField label={view === 'units' ? 'Rechercher une unité' : 'Rechercher un modèle de métré'} value={query} onChange={setQuery} />} />
    {view === 'units' && !template ? <DataTable deck label="Unités" rows={catalog.units} rowKey={u => u.code} columns={unitColumns} query={query} searchText={u => `${u.label} ${u.code} ${u.symbol}`} initialSort={{ columnId: 'unit', direction: 'asc' }} empty="Aucune unité ne correspond." />
      : <DataTable deck label="Modèles de métrés" rows={catalog.measurementTemplates} rowKey={m => m.id} columns={templateColumns} query={query} searchText={m => work(m.workId)} selectedKey={ctx.selected} onRowActivate={m => { setView('templates'); ctx.select(m.id); }} rowActionLabel={m => `Ouvrir le métré ${work(m.workId)}`} empty="Aucun modèle de métré ne correspond." />}
    <p className="text-xs text-[#5E584F]">{view === 'units' ? 'Unités communes à toutes les versions, sans quantité ni prix ; elles ne se modifient pas ici.' : 'Toutes les dimensions sont saisies ou confirmées : aucune valeur par défaut.'}</p>
    {template && <DetailPanel key={template.id} kicker="Modèle de métré" title={work(template.workId)} onClose={() => ctx.select(null)}>
      <dl><Row label="Ouvrage"><button type="button" className={`text-left ${link}`} onClick={() => ctx.goto('ouvrages', template.workId)}>{work(template.workId)}</button></Row><Row label="Formule"><code className="text-xs">{formulaText(template.formulaAst)}</code> → {template.outputUnitCode}</Row>
        <Row label="Arrondi">{template.roundingScale} décimale(s)</Row><Row label="Saisies">{(template.inputSchema.required ?? []).join(', ') || '—'}</Row>{template.assumptions.length > 0 && <Row label="Hypothèses">{template.assumptions.join(' ')}</Row>}<Row label="Source">{template.sourceRef}</Row></dl>
      {ctx.draft && <DraftForm title={template.active ? 'Désactiver ce modèle' : 'Réactiver ce modèle'} initial={{ active: template.active }} fields={[{ key: 'active', label: 'Actif', type: 'bool' }]} submit={(c, reason) => save(ctx, 'measurement', template.id, c, reason)} />}
    </DetailPanel>}
  </DeckCard>;
}

// ---- 5. Règles & dépendances
const severityTone = { blocking: 'problem', warning: 'waiting', info: 'neutral' } as const;
function RulesTab({ ctx }: { ctx: Ctx }) {
  const { catalog } = ctx, [chosen, setView] = useState<'rules' | 'dependencies'>('rules'), [query, setQuery] = useState(''), [kind, setKind] = useState(''), [severity, setSeverity] = useState('');
  const nameOf = (code: string) => catalog.works.find(w => w.code === code) ?? catalog.subLots.find(s => s.code === code) ?? catalog.lots.find(l => l.code === code);
  const rule = catalog.rules.find(r => r.id === ctx.selected), dep = catalog.dependencies.find(d => d.id === ctx.selected), adding = ctx.draft && ctx.selected === 'new';
  const view = rule ? 'rules' : dep || adding ? 'dependencies' : chosen, open = (id: string) => { setView(view); ctx.select(id); }, close = () => { setView(view); ctx.select(null); };
  const work = (id: string) => catalog.works.find(w => w.id === id)?.label ?? id;
  const ruleColumns: DataColumn<BtpRule>[] = [
    { id: 'rule', header: 'Règle', sortValue: r => r.explanation, cell: r => r.explanation },
    { id: 'type', header: 'Type', sortValue: r => ruleTypeLabels[r.type] ?? r.type, cell: r => <span className="text-[#5E584F]">{ruleTypeLabels[r.type] ?? r.type}</span> },
    { id: 'severity', header: 'Sévérité', width: '9rem', cell: r => <StatusBadge vivid tone={severityTone[r.severity]}>{severityLabels[r.severity]}</StatusBadge> },
    { id: 'state', header: 'Statut', width: '8rem', cell: r => activeState(r.active) }, openColumn,
  ];
  const depColumns: DataColumn<BtpDependency>[] = [
    { id: 'before', header: 'Ouvrage précédent', sortValue: d => work(d.predecessorWorkId), cell: d => work(d.predecessorWorkId) },
    { id: 'after', header: 'Ouvrage suivant', stackLabel: 'puis', sortValue: d => work(d.successorWorkId), cell: d => <span className="font-semibold">{work(d.successorWorkId)}</span> },
    { id: 'relation', header: 'Nature', cell: d => <span className="text-[#5E584F]">{relationLabels[d.relationType]}</span> },
    { id: 'mandatory', header: 'Obligatoire', width: '8rem', cell: d => <StatusBadge vivid tone={d.mandatory ? 'action' : 'neutral'}>{d.mandatory ? 'Obligatoire' : 'Conseillée'}</StatusBadge> }, openColumn,
  ];
  const workOptions = catalog.works.filter(w => w.active).map(w => [w.id, w.label] as [string, string]);
  return <DeckCard label="Règles et dépendances">
    <Chips label="Afficher" value={view} onChange={setView} options={[['rules', 'Règles', catalog.rules.length], ['dependencies', 'Dépendances', catalog.dependencies.length]]} />
    <Toolbar search={<SearchField label={view === 'rules' ? 'Rechercher une règle' : 'Rechercher une dépendance'} value={query} onChange={setQuery} />}
      filters={view === 'rules' && <><SelectField label="Type" all="Type : tous" value={kind} onChange={setKind} options={Object.entries(ruleTypeLabels)} /><SelectField label="Sévérité" all="Sévérité : toutes" value={severity} onChange={setSeverity} options={Object.entries(severityLabels)} /></>}
      actions={ctx.draft && view === 'dependencies' && <ToolButton onClick={() => open('new')}><Plus size={16} aria-hidden="true" /><span>Ajouter<span className="hidden min-[701px]:inline"> une dépendance</span></span></ToolButton>} />
    {view === 'rules' ? <DataTable deck label="Règles" rows={catalog.rules.filter(r => (!kind || r.type === kind) && (!severity || r.severity === severity))} columns={ruleColumns} rowKey={r => r.id} query={query} searchText={r => `${r.explanation} ${r.code}`} selectedKey={ctx.selected} onRowActivate={r => open(r.id)} rowActionLabel={r => `Ouvrir ${r.explanation}`} empty="Aucune règle ne correspond." />
      : <DataTable deck label="Dépendances" rows={catalog.dependencies} columns={depColumns} rowKey={d => d.id} query={query} searchText={d => `${work(d.predecessorWorkId)} ${work(d.successorWorkId)}`} selectedKey={ctx.selected} onRowActivate={d => open(d.id)} rowActionLabel={d => `Ouvrir ${work(d.predecessorWorkId)} puis ${work(d.successorWorkId)}`} empty="Aucune dépendance ne correspond." />}
    {adding && <DetailPanel kicker="Référentiel" title="Nouvelle dépendance" onClose={close}><DraftForm title="Ajouter une dépendance" initial={{ relationType: 'finish_to_start', mandatory: false }} onDone={close} submitLabel="Ajouter au brouillon"
      fields={[{ key: 'predecessorWorkId', label: 'Ouvrage précédent', type: 'select', required: true, options: workOptions }, { key: 'successorWorkId', label: 'Ouvrage suivant', type: 'select', required: true, options: workOptions },
        { key: 'relationType', label: 'Nature', type: 'select', required: true, options: Object.entries(relationLabels) }, { key: 'mandatory', label: 'Obligatoire', type: 'bool' },
        { key: 'explanation', label: 'Explication (sans durée ni date)', type: 'textarea', required: true }, { key: 'sourceRef', label: 'Source', type: 'text', required: true }]}
      submit={(c, reason) => save(ctx, 'dependency', null, { relationType: 'finish_to_start', ...c }, reason)} /></DetailPanel>}
    {rule && <RuleDetail key={rule.id} ctx={ctx} rule={rule} nameOf={nameOf} />}{dep && <DependencyDetail key={dep.id} ctx={ctx} dep={dep} />}
  </DeckCard>;
}
function RuleDetail({ ctx, rule, nameOf }: { ctx: Ctx; rule: BtpRule; nameOf: (code: string) => { id: string; label: string } | undefined }) {
  return <DetailPanel kicker="Règle" title={rule.explanation} onClose={() => ctx.select(null)}>
    <dl><Row label="Code"><code className="text-xs">{rule.code}</code></Row><Row label="Type">{ruleTypeLabels[rule.type] ?? rule.type}</Row><Row label="Sévérité">{severityLabels[rule.severity]}</Row>
      <Row label="Concerne"><ul>{rule.subjects.map(code => { const target = nameOf(code); return <li key={code}>{target ? <button type="button" className="font-semibold text-teal hover:underline"
        onClick={() => ctx.goto(ctx.catalog.works.some(w => w.id === target.id) ? 'ouvrages' : 'lots', target.id)}>{target.label}</button> : <code className="text-xs">{code}</code>}</li>; })}</ul></Row>
      <Row label="Condition"><pre className="whitespace-pre-wrap rounded-lg bg-sand p-2 text-xs">{JSON.stringify(rule.condition, null, 2)}</pre></Row>
      <Row label="Effet"><pre className="whitespace-pre-wrap rounded-lg bg-sand p-2 text-xs">{JSON.stringify(rule.effect, null, 2)}</pre></Row>
      <Row label="État">{rule.active ? 'Active' : 'Inactive'}</Row><Provenance catalog={ctx.catalog} sourceRef={rule.sourceRef} /></dl>
    {ctx.draft && <DraftForm title="Modifier la règle" initial={{ severity: rule.severity, explanation: rule.explanation, active: rule.active }}
      fields={[{ key: 'severity', label: 'Sévérité', type: 'select', required: true, options: Object.entries(severityLabels) }, { key: 'explanation', label: 'Explication', type: 'textarea', required: true }, { key: 'active', label: 'Active', type: 'bool' }]}
      submit={(c, reason) => save(ctx, 'rule', rule.id, c, reason)} />}
    {ctx.draft && <p className="text-xs text-black/50">La condition et l’effet (logique interprétée par l’assistant) ne se modifient pas depuis l’écran.</p>}
  </DetailPanel>;
}
function DependencyDetail({ ctx, dep }: { ctx: Ctx; dep: BtpDependency }) {
  const work = (id: string) => ctx.catalog.works.find(w => w.id === id);
  const [reason, setReason] = useState('');
  return <DetailPanel kicker="Dépendance" title={`${work(dep.predecessorWorkId)?.label} → ${work(dep.successorWorkId)?.label}`} onClose={() => ctx.select(null)}>
    <dl><Row label="Nature">{relationLabels[dep.relationType]}</Row><Row label="Obligatoire">{dep.mandatory ? 'Oui' : 'Non'}</Row><Row label="Explication">{dep.explanation}</Row>
      <Row label="Ouvrages"><button type="button" className="font-semibold text-teal hover:underline" onClick={() => ctx.goto('ouvrages', dep.predecessorWorkId)}>{work(dep.predecessorWorkId)?.label}</button> puis <button type="button" className="font-semibold text-teal hover:underline" onClick={() => ctx.goto('ouvrages', dep.successorWorkId)}>{work(dep.successorWorkId)?.label}</button></Row>
      <Provenance catalog={ctx.catalog} sourceRef={dep.sourceRef} /></dl>
    <p className="text-xs text-black/50">Une dépendance n’impose aucune date ni durée au planning d’un chantier.</p>
    {ctx.draft && <>
      <DraftForm title="Modifier la dépendance" initial={{ mandatory: dep.mandatory, explanation: dep.explanation, sourceRef: dep.sourceRef }}
        fields={[{ key: 'mandatory', label: 'Obligatoire', type: 'bool' }, { key: 'explanation', label: 'Explication', type: 'textarea', required: true }, { key: 'sourceRef', label: 'Source', type: 'text', required: true }]}
        submit={(c, r) => save(ctx, 'dependency', dep.id, c, r)} />
      <form className="flex flex-wrap gap-2 rounded-xl bg-red-50/60 p-3" onSubmit={e => { e.preventDefault(); void ctx.run(() => removeDependency(ctx.catalog.version!.id, dep.id, reason), 'Dépendance retirée du brouillon.').then(ok => ok && ctx.select(null)); }}>
        <Input aria-label="Motif du retrait" placeholder="Motif (5 caractères minimum)" value={reason} onChange={e => setReason(e.target.value)} className="flex-1" />
        <Button type="submit" className="bg-white text-red-700 ring-1 ring-red-200 hover:bg-red-50" disabled={reason.trim().length < 5}>Retirer du brouillon</Button></form>
    </>}
  </DetailPanel>;
}

// ---- 6. Versions
function nextCode(catalog: AdminCatalog) {
  const year = new Date().getFullYear(); const same = catalog.versions.map(v => v.code.match(new RegExp(`^${catalog.countryCode}-${year}\\.(\\d+)$`))).filter(Boolean).map(m => Number(m![1]));
  return `${catalog.countryCode}-${year}.${same.length ? Math.max(...same) + 1 : 1}`;
}
type VersionEvent = AdminCatalog['events'][number];
const versionTone = { published: 'success', draft: 'waiting', retired: 'neutral' } as const;
const versionColumns: DataColumn<BtpVersion>[] = [
  { id: 'code', header: 'Version', cell: v => <span>{v.code}{v.basedOnCode && <span className="block text-xs font-normal text-[#5E584F]">issue de {v.basedOnCode}</span>}</span> },
  { id: 'date', header: 'Date', cell: v => <span className="text-[#5E584F]">{v.status === 'draft' || !v.publishedAt ? `Préparée le ${date(v.createdAt)}${v.createdBy ? ` par ${v.createdBy}` : ''}` : `Publiée le ${date(v.publishedAt)}${v.publishedBy ? ` par ${v.publishedBy}` : ''}`}</span> },
  ...([['lots', 'Lots'], ['works', 'Ouvrages'], ['rules', 'Règles'], ['dependencies', 'Dépendances'], ['measurementTemplates', 'Métrés']] as const).map(([key, header]): DataColumn<BtpVersion> => ({ id: key, header, align: 'right', stackLabel: header, hideBelow: key === 'lots' || key === 'works' ? undefined : 'md', cell: v => v.counts[key] })),
  { id: 'state', header: 'Statut', width: '8rem', cell: v => <StatusBadge vivid tone={versionTone[v.status]}>{statusLabels[v.status]}</StatusBadge> },
];
const eventColumns: DataColumn<VersionEvent>[] = [
  { id: 'action', header: 'Action', cell: e => <span>{actionLabels[e.action] ?? e.action}{e.entityKind && ` · ${kindLabels[e.entityKind as ItemKind] ?? e.entityKind}`}{e.entityCode && <code className="ml-1 text-xs font-normal text-black/50">{e.entityCode}</code>}
    {e.action === 'item_update' && e.before && e.after && <span className="block text-xs font-normal text-[#5E584F]">{Object.keys(e.after).filter(k => JSON.stringify(e.after![k]) !== JSON.stringify(e.before![k])).join(', ')}</span>}</span> },
  { id: 'reason', header: 'Motif', cell: e => e.reason }, { id: 'actor', header: 'Par', cell: e => e.actor ?? 'Équipe D.A.O.' },
  { id: 'date', header: 'Date', sortValue: e => e.createdAt, cell: e => <span className="whitespace-nowrap text-[#5E584F]">{dateTime(e.createdAt)}</span> },
];
function VersionsTab({ ctx, onView }: { ctx: Ctx; onView: (id: string | null) => void }) {
  const { catalog } = ctx, draft = catalog.versions.find(v => v.status === 'draft'), published = catalog.versions.find(v => v.status === 'published');
  const [view, setView] = useState<'versions' | 'events'>('versions'), [code, setCode] = useState(nextCode(catalog)), [reason, setReason] = useState(''), [report, setReport] = useState<Validation | null>(null), [confirm, setConfirm] = useState(false);
  const viewingDraft = ctx.draft && catalog.version?.id === draft?.id;
  useEffect(() => { setReport(viewingDraft ? catalog.validation : null); }, [viewingDraft, catalog.validation]);
  return <div className="space-y-4">
    {viewingDraft && draft && <DeckCard label={`Brouillon ${draft.code}`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">Brouillon {draft.code}</h2><ToolButton onClick={() => void ctx.run(async () => setReport(await validateDraft(draft.id)), 'Validation effectuée.')}>Vérifier le brouillon</ToolButton></div>
      {report && <div role="region" aria-label="Résultat de la validation" className={cn('rounded-field p-3 text-sm', report.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900')}>
        <p className="font-semibold">{report.ok ? 'Publiable' : 'Non publiable'} · {report.errors} erreur(s), {report.warnings} avertissement(s)</p>
        {report.issues.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">{report.issues.map((i, k) => <li key={k}><strong>{i.severity === 'error' ? 'Erreur' : 'Avertissement'} :</strong> {i.message}</li>)}</ul>}</div>}
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void ctx.run(async () => { await publishDraft(draft.id, reason); setReason(''); setConfirm(false); }, `Version ${draft.code} publiée${published ? ` ; ${published.code} archivée` : ''}.`).then(ok => ok && onView(null)); }}>
        <Input aria-label="Motif de publication ou d’abandon" placeholder="Motif (5 caractères minimum)" value={reason} onChange={e => setReason(e.target.value)} />
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 accent-teal" checked={confirm} onChange={e => setConfirm(e.target.checked)} />Je publie {draft.code} pour tous les nouveaux usages (assistant, création de chantier){published ? ` ; ${published.code} sera archivée et conservée` : ''}. Les chantiers existants ne sont pas modifiés.</label>
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={reason.trim().length < 5 || !confirm || report?.ok === false}>Publier {draft.code}</Button>
          <Button type="button" className="bg-white text-red-700 ring-1 ring-red-200 hover:bg-red-50" disabled={reason.trim().length < 5}
            onClick={() => void ctx.run(async () => { await abandonDraft(draft.id, reason); setReason(''); }, `Brouillon ${draft.code} abandonné (conservé dans l’historique).`).then(ok => ok && onView(null))}>Abandonner le brouillon</Button></div></form></DeckCard>}
    <DeckCard label="Versions du référentiel">
      <Chips label="Afficher" value={view} onChange={setView} options={[['versions', 'Versions', catalog.versions.length], ['events', `Historique de ${catalog.version?.code}`, catalog.events.length]]} />
      {view === 'versions' ? <DataTable deck label="Versions" rows={catalog.versions} columns={versionColumns} rowKey={v => v.id} selectedKey={catalog.version?.id ?? null} onRowActivate={v => onView(v.status === 'published' ? null : v.id)} rowActionLabel={v => `Consulter ${v.code}`} empty="Aucune version." />
        : <DataTable deck label="Historique de la version" rows={catalog.events} columns={eventColumns} rowKey={e => e.id} empty={catalog.version?.basedOnVersionId ? 'Aucun événement.' : 'Version initiale : aucun événement d’administration.'} />}
      <p className="text-xs text-[#5E584F]">{view === 'versions' ? 'Cliquez sur une version pour la consulter. Une version publiée ne se modifie jamais.' : <><Link className={link} href="/app/dao/history">Historique général</Link> pour les autres actions de la plateforme.</>}</p>
    </DeckCard>
    {ctx.selected === 'new' && !draft && published && <DetailPanel kicker="Référentiel" title="Préparer une nouvelle version" onClose={() => ctx.select(null)}>
      <p className="text-sm text-black/60">Copie de {published.code} en brouillon. {published.code} reste en vigueur jusqu’à la publication.</p>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); let created = ''; void ctx.run(async () => { created = (await createDraft(catalog.countryCode, code, reason)).versionId; setReason(''); }, `Brouillon ${code} préparé à partir de ${published.code}.`).then(ok => ok && onView(created)); }}>
        <label className="block text-sm font-semibold">Code de la nouvelle version<Input className="mt-1" value={code} onChange={e => setCode(e.target.value.toUpperCase())} /></label>
        <label className="block text-sm font-semibold">Motif<Input className="mt-1" placeholder="5 caractères minimum" value={reason} onChange={e => setReason(e.target.value)} /></label>
        <Button type="submit" disabled={reason.trim().length < 5 || !/^[A-Z]{2}-\d{4}\.\d+$/.test(code)}>Préparer le brouillon</Button></form></DetailPanel>}
  </div>;
}
