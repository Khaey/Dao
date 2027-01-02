'use client';
import { Badge, Card, SectionHeading } from '../ui';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { CalendarDays, ClipboardCheck, Hourglass, Inbox } from 'lucide-react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { DecisionRow, formatDate, formatTnd } from './shared';
import { DirectOffersPanel } from '../private-offers/DirectOffersPanel';
import type { ProjectDetailContext } from './context';
import { ChosenFinishes } from '../material-choices/MaterialChoices';
import { useMaterialChoices } from '../../lib/material-choices';
import SummaryTile, { summaryGrid } from './SummaryTile';

// #619 C3 : lecture agrégée `project_decisions_v1` (lecture seule ; la décision reste prise dans l'écran source).
type TrackedDecision = { kind: 'scope_change' | 'scope_price' | 'direct_offer' | 'takeoff' | 'situation' | 'reserve' | 'payment' | 'material_choice'; id: string; title: string; detail: string | null; since: string; mine: boolean; target: string; effect?: 'plus_value' | 'moins_value' | null; amountMillimes?: string | null };
export type TrackedView = { projectId?: string; viewerRole?: 'client' | 'manager' | 'contractor'; total: number; mineCount: number; byKind: Record<string, { total: number; mine: number }>; truncated: boolean; items: TrackedDecision[] };
const kindLabels: Record<TrackedDecision['kind'], string> = { scope_change: 'Périmètre', scope_price: 'Prix', direct_offer: 'Offres directes', takeoff: 'Métrés', situation: 'Situations', reserve: 'Réserves', payment: 'Paiements', material_choice: 'Choix' };
const targetSection: Record<string, string> = { offers: 'offers', scope: 'perimetre', takeoffs: 'metres', situations: 'planning', reserves: 'planning', payments: 'versements' };

export type TrackedDecisionState = { status: 'loading' | 'ready' | 'error'; view: TrackedView | null; revision: number; reload: () => void };
export function useTrackedDecisions(projectId: string, enabled: boolean, decisionsOpen: boolean): TrackedDecisionState {
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision(n => n + 1), []);
  const [state, setState] = useState<{ projectId: string; status: 'loading' | 'ready' | 'error'; view: TrackedView | null }>({ projectId, status: 'loading', view: null });
  useEffect(() => {
    let live = true;
    setState({ projectId, status: 'loading', view: null });
    if (!enabled) return;
    void (async () => {
      try {
        const r = await supabaseBrowser().rpc('project_decisions_v1', { p_project_id: projectId });
        const view = r.data as TrackedView | null;
        if (r.error || !view || !Number.isInteger(view.mineCount) || view.mineCount < 0 || !Number.isInteger(view.total) || !Array.isArray(view.items) || !view.byKind) throw new Error('Invalid decisions response');
        if (live) setState({ projectId, status: 'ready', view });
      } catch {
        if (live) setState({ projectId, status: 'error', view: null });
      }
    })();
    return () => { live = false; };
  }, [projectId, enabled, decisionsOpen, revision]);
  return !enabled || state.projectId !== projectId ? { status: 'loading', view: null, revision, reload } : { status: state.status, view: state.view, revision, reload };
}

type UnifiedRow = { key: string; type: string; subject: string; detail: string | null; amount: string | null; mine: boolean; since: string | null; action: ReactNode };
const daysSince = (iso: string): number | null => { const t = Date.parse(iso); return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86_400_000)) : null; };

export default function DecisionsTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { canEdit, decisionRows, id, isClient, publishedLike, trackedDecisions } = ctx;
  const tracked = trackedDecisions.view;
  const materials = useMaterialChoices(id).data;
  const decisionsHome = { href: `/app/projects/${id}?tab=decisions`, label: 'Décisions' };
  // #619 maquette Décisions : une seule file (à traiter par vous, puis en attente de l'autre partie), deux compteurs, trois filtres.
  const [filter, setFilter] = useState<'all' | 'mine' | 'waiting'>('all');
  const rows: UnifiedRow[] = [
    ...decisionRows.map(row => ({ key: `row-${row.key}`, type: row.kind, subject: row.subject, detail: row.detail, amount: null as string | null, mine: true, since: null as string | null, action: row.action })),
    ...(tracked?.items ?? []).map(row => ({
      key: `${row.kind}-${row.id}`, type: kindLabels[row.kind], subject: row.title, detail: row.detail,
      amount: row.amountMillimes ? `${row.effect === 'moins_value' ? 'Moins-value ' : row.effect === 'plus_value' ? 'Plus-value ' : 'Montant '}${formatTnd(Number(row.amountMillimes))}` : null,
      mine: row.mine, since: row.since,
      action: <Link href={row.target === 'choice' ? `${decisionsHome.href}&choix=${row.id}` : row.target === 'offers' ? '#direct-offers' : `/app/native-execution/${id}?section=${targetSection[row.target] ?? 'planning'}`} className="whitespace-nowrap text-sm font-bold text-teal hover:underline">{row.mine && row.target === 'choice' && isClient ? 'Choisir →' : row.mine ? 'Traiter →' : 'Consulter →'}</Link>,
    })),
  ];
  // Comme la pastille du menu, compter toute la file, même si la liste est limitée.
  const mineCount = decisionRows.length + (tracked?.mineCount ?? 0);
  const totalCount = decisionRows.length + (tracked?.total ?? 0);
  const waitingCount = totalCount - mineCount;
  const oldest = (tracked?.items ?? []).reduce<number | null>((best, item) => { const days = daysSince(item.since); return days !== null && (best === null || days > best) ? days : best; }, null);
  const shown = rows.filter(row => filter === 'all' || (filter === 'mine' ? row.mine : !row.mine));
  const pills: [typeof filter, string, number][] = [['all', 'Toutes', totalCount], ['mine', 'À traiter', mineCount], ['waiting', 'En attente', waitingCount]];
  const emptyLabel = {
    all: 'Aucune décision en cours.',
    mine: 'Aucune décision n’attend votre réponse pour l’instant.',
    waiting: 'Aucune réponse attendue de l’autre partie.',
  };
  const filterCount = filter === 'all' ? totalCount : filter === 'mine' ? mineCount : waitingCount;
  const tile = (icon: ReactNode, value: string, label: string) => <SummaryTile icon={icon} value={value} label={label} testId="decision-tile-value" />;
  const decisionsPanel = <div className="space-y-3 lg:space-y-[14px]">
    {trackedDecisions.status === 'loading' && <p role="status" className="text-sm text-ink/65">Chargement des décisions du suivi…</p>}
    {trackedDecisions.status === 'error' && <Card className="p-5" data-testid="tracked-decisions-error"><p role="alert" className="text-sm text-ink">Les décisions du suivi sont indisponibles. Le nombre de décisions à traiter ne peut pas être confirmé.</p><button type="button" className={secondaryAction} onClick={trackedDecisions.reload}>Réessayer</button></Card>}
    {trackedDecisions.status === 'ready' && tracked?.total === 0 && filter === 'all' && <p role="status" className="text-sm text-ink/65">Aucune décision de suivi (travaux, quantités, conditions) en attente. Les actions du dossier restent listées plus bas.</p>}
    {trackedDecisions.status === 'ready' && <div className={summaryGrid} data-testid="decision-tiles">
      {tile(<ClipboardCheck size={20} />, String(mineCount), 'à traiter par vous')}
      {tile(<Hourglass size={20} />, String(waitingCount), 'en attente des autres')}
      {tile(<CalendarDays size={20} />, oldest === null ? '—' : `${oldest} j`, 'attente la plus ancienne')}
      {tile(<Inbox size={20} />, String(totalCount), 'au total')}
    </div>}
    {trackedDecisions.status === 'ready' && <section aria-label="Décisions" data-testid="tracked-decisions" className="rounded-panel border border-deck-line bg-deck-card p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]">
      <div className="flex flex-wrap gap-2">{pills.map(([id2, label, count]) => <button key={id2} type="button" aria-pressed={filter === id2} onClick={() => setFilter(id2)} className={`rounded-chip border px-3 py-1.5 text-[12.5px] font-semibold ${filter === id2 ? 'border-vif bg-vif text-white' : 'border-deck-line bg-transparent text-ink'}`}>{label} <span className={filter === id2 ? 'text-white/90' : 'text-ink/60'}>{count}</span></button>)}</div>
      <div role="table" aria-label="Décisions" className="mt-3">
        <div role="row" className="hidden grid-cols-[1.1fr_2.3fr_1fr_.5fr_.9fr] gap-2.5 border-b border-deck-line px-2 py-3 text-[13px] font-medium text-ink/55 min-[761px]:grid"><span role="columnheader">Type</span><span role="columnheader">Objet</span><span role="columnheader">Qui répond</span><span role="columnheader">Depuis</span><span role="columnheader">Action</span></div>
        {shown.length === 0 && <p role="status" className="py-6 text-center text-sm text-ink/60">{filterCount > 0 ? 'Les décisions de ce filtre ne figurent pas dans la liste affichée.' : emptyLabel[filter]}</p>}
        {shown.map(row => <div role="row" key={row.key} className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 border-b border-deck-line py-3.5 min-[761px]:grid min-[761px]:grid-cols-[1.1fr_2.3fr_1fr_.5fr_.9fr] min-[761px]:px-2">
          <span role="cell" className="basis-full min-[761px]:basis-auto"><span className="inline-block whitespace-nowrap rounded-pill border border-deck-line px-2.5 py-0.5 text-xs font-semibold text-ink/80">{row.type}</span></span>
          <span role="cell" className="basis-full text-sm font-bold text-ink min-[761px]:basis-auto">{row.subject}{row.amount && <span className="block text-xs font-normal text-ink/70">{row.amount}</span>}{row.detail && <span className="block text-xs font-normal text-ink/60">{row.detail}</span>}</span>
          <span role="cell" className="text-[13px] text-[#6f675d] min-[761px]:text-sm">{row.mine ? 'Vous' : 'L’autre partie'}</span>
          <span role="cell" className="text-[13px] text-[#6f675d] min-[761px]:text-sm">{row.since ? `${daysSince(row.since) ?? 0} j` : '—'}</span>
          <span role="cell" className="ml-auto min-[761px]:ml-0">{row.mine ? row.action : <span className="inline-block rounded-pill bg-amber-100 px-[9px] py-[2px] text-xs font-bold text-amber-900">En attente</span>}</span>
        </div>)}
      </div>
      {tracked?.truncated && <p className="mt-3 text-xs text-ink/60">Seule une partie des décisions est affichée. Les compteurs incluent toute la file.</p>}
    </section>}
    <ChosenFinishes data={materials} home={decisionsHome} />
    <div id="direct-offers"><DirectOffersPanel projectId={id} revision={trackedDecisions.revision} onChanged={() => { trackedDecisions.reload(); void ctx.load(true); }} /></div>
    {publishedLike && <Card className="p-5 sm:p-6"><SectionHeading title="Après attribution" description="Modifications des travaux, quantités réalisées et conditions se décident lot par lot dans le suivi." /><div className="mt-4 flex flex-wrap gap-2"><Link href={`/app/native-execution/${id}?section=perimetre`} className={secondaryAction}>Modifications des travaux</Link>{(isClient || canEdit) && <Link href={`/app/native-execution/${id}?section=metres`} className={secondaryAction}>Quantités réalisées</Link>}<Link href={`/app/native-execution/${id}?section=conditions`} className={secondaryAction}>Conditions par lot</Link>{materials?.canPropose && <Link href={`${decisionsHome.href}&choix=nouveau`} className={secondaryAction}>Faire choisir un matériau au Client</Link>}</div></Card>}
  </div>;
  return (
    decisionsPanel
  );
}
