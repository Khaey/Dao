'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { NativeExecutionPlanDTO } from '../../../dao-backend/src/native-tracking/contract';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { Card, SectionHeading } from '../ui';
import { lotIcon } from '../ui/lot-icon';
import { adaptNativeExecutionPlan, workspaceLabels, type ExecutionTableNode, type ExecutionTableLot } from './native-plan-adapter';
import { readNativeExecutionPlan, NativePlanReadError } from './read-native-plan';
import NativeActivityPanel from './NativeActivityPanel';
import NativeGantt from './NativeGantt';
import NativeLotDatesForm from './NativeLotDatesForm';
import NativeInstallmentScopes from './NativeInstallmentScopes';
import NativeDependencies, { lotDependencyLinks } from './NativeDependencies';
import NativeMilestones from './NativeMilestones';
import NativeTechnicalQuality from './NativeTechnicalQuality';
import NativeWorkSituations from './NativeWorkSituations';

const outline = 'inline-flex min-h-10 items-center justify-center rounded-field border border-deck-line bg-transparent px-3.5 py-2.5 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal';

function prettyDate(raw: string) {
  const value = new Date(raw.slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(value.getTime())
    ? value.toLocaleDateString('fr-TN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : 'Non renseignée';
}
function rangeText(dates: { start: string | null; end: string | null }) {
  return dates.start && dates.end ? prettyDate(dates.start) + ' – ' + prettyDate(dates.end)
    : dates.start ? 'À partir du ' + prettyDate(dates.start)
      : 'Jusqu’au ' + prettyDate(dates.end!);
}
function varianceText(days: number) {
  if (days === 0) return 'démarrage à la date prévue';
  const n = Math.abs(days);
  return `démarrage ${n} jour${n > 1 ? 's' : ''} ${days > 0 ? 'après' : 'avant'} la date prévue`;
}
function displayDates(node: ExecutionTableNode) {
  const { dates, dateSource, observed, startVarianceDays } = node;
  const hasReference = Boolean(dates && (dates.start || dates.end));
  const observedLine = observed && (observed.start || observed.end)
    ? <span className="mt-1 block text-xs text-black/60" data-testid="observed-dates">Constatées : {rangeText(observed)}
      {startVarianceDays !== null && hasReference && <span className="block">{varianceText(startVarianceDays)}</span>}</span>
    : null;
  if (!hasReference) return observedLine ? <span>Non renseignées{observedLine}</span> : <span>Non renseignées</span>;
  return <span>{rangeText(dates!)}<span className="block text-xs text-black/45">{dateSource}</span>{observedLine}</span>;
}
function Progress({ node }: { node: ExecutionTableNode }) {
  return <span>{node.progress === null ? 'Non renseignée' : <><span aria-hidden="true" className="mb-1 block h-2 max-w-[9rem] overflow-hidden rounded-full bg-[#e6dccf]"><i className="block h-full rounded-full bg-vif" style={{ width: `${Math.max(0, Math.min(100, node.progress))}%` }} /></span>{node.progress} % déclaré</>}
    {node.progressAt && <span className="block text-xs text-black/45">Déclaration du {prettyDate(node.progressAt)}</span>}
  </span>;
}
function stateLabel(lot: ExecutionTableLot) {
  if (!lot.awardId) return { tone: 'bg-[#FFF0C9] text-[#7a5a00]', text: 'Sans attribution active' };
  if (lot.progressStatus === 'completed') return { tone: 'bg-[#1f7a4d] text-white', text: 'Terminé (déclaré)' };
  if (lot.progressStatus === 'in_progress') return { tone: 'bg-vif text-white', text: 'En cours (déclaré)' };
  return { tone: 'bg-[#1f7a4d] text-white', text: 'Lot attribué' };
}
function Row({ node, lot, expanded, onToggle, onOptions, subLot = false }: {
  node: ExecutionTableNode;
  lot: ExecutionTableLot;
  expanded?: boolean;
  onToggle?: () => void;
  onOptions?: () => void;
  subLot?: boolean;
}) {
  const badge = stateLabel(lot);
  const [LotIcon, iconColor] = lotIcon(lot.title);
  const hasChildren = !subLot && lot.subLots.length > 0;
  return <div className={'rounded-sm border-l-4 border-vif ' + (subLot ? 'ml-3 border-y border-r border-y-deck-line border-r-deck-line lg:ml-7' : expanded ? 'bg-deck-open' : 'bg-deck-closed')}>
    <div className="grid gap-3 p-4 text-sm lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_9.5rem] lg:items-center">
      <div className="min-w-0">
        {hasChildren && <button className="mr-2 inline-flex size-8 items-center justify-center rounded-lg border border-black/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"
          type="button" onClick={onToggle} aria-expanded={Boolean(expanded)} aria-label={(expanded ? 'Masquer' : 'Afficher') + ' les sous-lots de ' + lot.title}>
          {expanded ? '−' : '+'}
        </button>}
        {!subLot && <LotIcon size={18} aria-hidden="true" className="mr-2 inline-block align-[-3px]" style={{ color: iconColor }} />}<span className={subLot ? 'font-semibold text-ink' : 'text-[15px] font-bold text-ink'}>{subLot ? '↳ ' : ''}{node.title}</span>
        <span className="block text-xs text-black/50">{subLot ? 'Sous-lot de l’offre retenue' : hasChildren ? 'Détaillé en sous-lots' : 'Suivi au niveau du lot'}</span>
      </div>
      <div className="text-ink/75"><span className="block text-xs text-black/45 lg:hidden">Titulaire</span>{subLot ? 'Même attributaire' : lot.awardId ? lot.contractor || 'Attributaire (nom non communiqué)' : 'Non attribué'}</div>
      <div className="text-ink/75"><span className="block text-xs text-black/45 lg:hidden">Dates</span>{displayDates(node)}</div>
      <div className="text-ink/75"><span className="block text-xs text-black/45 lg:hidden">Avancement déclaré</span><Progress node={node} /></div>
      <div><span className="block text-xs text-black/45 lg:hidden">Statut</span>{subLot
        ? <span className="text-xs text-black/65">Détail d’exécution</span>
        : <span className={'inline-block whitespace-nowrap rounded-pill px-[9px] py-[2px] text-xs font-bold ' + badge.tone}>{badge.text}</span>}</div>
      <div>{!subLot && <button type="button" onClick={onOptions} className={outline + ' w-full lg:w-auto'}>Options</button>}</div>
    </div>
    {hasChildren && expanded && <div className="space-y-2 border-t border-deck-line bg-deck-card p-2">
      {lot.subLots.map(sub => <Row key={sub.id} node={sub} lot={lot} subLot />)}
    </div>}
  </div>;
}

/** Vraie lecture N1 du backend DEV 3, sans modifier les pages #346/#356. */
export default function NativeExecutionLiveTable({ projectId, onOpenJournal }: { projectId: string; onOpenJournal?: () => void }) {
  const [state, setState] = useState<{ phase: 'loading' | 'ready' | 'error' | 'denied'; dto: NativeExecutionPlanDTO | null; message: string }>({
    phase: 'loading', dto: null, message: '',
  });
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Tableau par défaut ; le Gantt est une vue alternative du même DTO (?view=gantt), jamais une étape obligatoire.
  const [view, setView] = useState<'table' | 'gantt'>('table');
  useEffect(() => { if (new URLSearchParams(window.location.search).get('view') === 'gantt') setView('gantt'); }, []);
  const changeView = (next: 'table' | 'gantt') => {
    setView(next);
    try { const url = new URL(window.location.href); if (next === 'gantt') url.searchParams.set('view', 'gantt'); else url.searchParams.delete('view'); window.history.replaceState(window.history.state, '', url.pathname + url.search); } catch { /* history indisponible */ }
  };
  const reload = useCallback(() => { setRevision(value => value + 1); }, []);
  useEffect(() => {
    // A↔B : supprimer l'ancien chantier affiché immédiatement au changement d'identité.
    // Supabase redit SIGNED_IN à l'ouverture et à chaque retour sur l'onglet : même personne, rien à relire.
    let known: string | null | undefined;
    const { data: { subscription } } = supabaseBrowser().auth.onAuthStateChange((event, session) => {
      const person = session?.user.id ?? null, changed = known !== undefined && known !== person;
      known = person;
      if (changed || event === 'USER_UPDATED') {
        setState({ phase: 'loading', dto: null, message: '' });
        setSelectedId(null);
        setRevision(value => value + 1);
      }
    });
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => { setSelectedId(null); }, [projectId]);
  useEffect(() => {
    const ctrl = new AbortController();
    // Actualisation du même chantier : garder le panneau ouvert ; tout autre chantier repart de zéro.
    setState(previous => ({ phase: 'loading', dto: previous.dto?.projectId === projectId ? previous.dto : null, message: '' }));
    void readNativeExecutionPlan(projectId, ctrl.signal)
      .then(dto => { if (!ctrl.signal.aborted) setState({ phase: 'ready', dto, message: '' }); })
      .catch(error => {
        if (ctrl.signal.aborted) return;
        const message = error instanceof NativePlanReadError ? error.message : 'Lecture temporairement impossible.';
        // Un refus de droits (403) n'est pas une panne : pas de « Réessayer » ni d'alerte « À corriger ».
        const denied = error instanceof NativePlanReadError && error.status === 403;
        setState({ phase: denied ? 'denied' : 'error', dto: null, message });
      });
    return () => ctrl.abort();
  }, [projectId, revision]);

  const dto = state.dto;
  // Le lien de guidage ouvre uniquement un lot présent dans le suivi autorisé.
  useEffect(() => {
    if (!dto) return;
    const requestId = new URLSearchParams(window.location.search).get('request_id');
    if (requestId && dto.lots.some(lot => lot.requestId === requestId)) setSelectedId(requestId);
  }, [dto]);
  function openSelectedJournal(requestId: string) {
    const url = new URL(window.location.href);
    url.searchParams.set('request_id', requestId);
    url.searchParams.delete('event_id');
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
    onOpenJournal?.();
  }
  function selectLot(requestId: string) {
    setSelectedId(requestId);
    const url = new URL(window.location.href);
    url.searchParams.set('request_id', requestId);
    url.searchParams.delete('event_id');
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
  }
  const lots = dto ? adaptNativeExecutionPlan(dto) : [];
  const selected = lots.find(lot => lot.id === selectedId) ?? null;
  const role = dto?.viewer.workspace ?? null;
  return <section className="mx-auto w-full max-w-7xl space-y-5" aria-label="Suivi natif du chantier">
    <Card className="space-y-3">
      <SectionHeading title="Lots et planning" description="Où en est chaque lot, avec ses dates." action={role === 'contractor' && onOpenJournal && lots.some(lot => lot.awardId && lot.canDeclareProgress) ? <button type="button" onClick={() => {
        const url = new URL(window.location.href);
        url.searchParams.delete('request_id'); url.searchParams.delete('event_id');
        window.history.replaceState(window.history.state, '', url.pathname + url.search);
        onOpenJournal();
      }} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal px-5 text-base font-semibold text-white hover:bg-tealdark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal">Déclarer l’avancement</button> : undefined} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-black/60">{role && <>Vue <strong>{workspaceLabels[role]}</strong> · </>}Lecture de vos lots autorisés</div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Vue du suivi" className="inline-flex overflow-hidden rounded-field border border-deck-line bg-transparent">
            {(['table', 'gantt'] as const).map(item => <button key={item} type="button" aria-pressed={view === item} onClick={() => changeView(item)}
              className={'min-h-10 px-4 text-sm font-semibold ' + (view === item ? 'bg-deck-open text-teal' : 'text-ink/70 hover:bg-sand')}>{item === 'table' ? 'Tableau' : 'Gantt'}</button>)}
          </div>
          <button type="button" className={outline} onClick={reload}>Actualiser</button>
        </div>
      </div>
    </Card>
    <Card className="space-y-3">
      {state.phase === 'loading' && <div aria-busy="true" role="status" className="rounded-xl bg-sand p-5 text-sm">Chargement des lots autorisés…</div>}
      {state.phase === 'error' && <div role="alert" className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        <p>{state.message}</p><button className={outline} onClick={reload} type="button">Réessayer</button>
      </div>}
      {state.phase === 'denied' && <div role="status" data-testid="native-access-denied" className="space-y-1 rounded-xl bg-sand p-5 text-sm text-ink">
        <p className="font-semibold">Accès réservé</p>
        <p className="text-black/60">Ce suivi est réservé au Client du chantier, aux Artisans attributaires et au staff D.A.O. affecté à ce dossier.</p>
      </div>}
      {state.phase === 'ready' && lots.length === 0 && <p role="status" className="rounded-xl bg-sand p-5 text-sm">Aucun lot accessible dans ce chantier. Aucun avancement n’a été inventé.</p>}
      {state.phase === 'ready' && view === 'gantt' && dto && lots.length > 0 && <NativeGantt plan={dto} />}
      {state.phase === 'ready' && view === 'table' && lots.length > 0 && <>
        <div className="hidden gap-3 border-l-4 border-transparent px-4 text-[12.5px] text-[#5E584F] lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_9.5rem]">
          <span>Intitulé</span><span>Titulaire</span><span>Dates</span><span>Progression</span><span>Statut</span><span>Action</span>
        </div>
        <div className="space-y-2">{lots.map(lot => <Row key={lot.id} node={lot} lot={lot}
          expanded={expanded.includes(lot.id)}
          onToggle={() => setExpanded(ids => ids.includes(lot.id) ? ids.filter(id => id !== lot.id) : [...ids, lot.id])}
          onOptions={() => selectLot(lot.requestId)} />)}</div>
      </>}
    </Card>
    {view === 'table' && selected && dto && <Card className="space-y-4">
      <SectionHeading title={'Options : ' + selected.title} description="Tout est facultatif. Ouvrez seulement ce dont vous avez besoin." />
      <div className="flex flex-wrap gap-2">
        {selected.awardId && (selected.canDeclareProgress || selected.canReviewProgress) && onOpenJournal && <button type="button" className={outline + ' hover:bg-sand'} onClick={() => openSelectedJournal(selected.requestId)}>{role === 'contractor' ? 'Déclarer l’avancement' : 'Voir l’avancement'}</button>}
        {selected.awardId && role !== 'dao_manager' && selected.canRead && <Link className={outline + ' hover:bg-sand'} href={'/app/awards/' + encodeURIComponent(selected.awardId) + '/conditions'}>{'Conditions — ' + selected.title}</Link>}
      </div>
      {(role === 'client' || role === 'dao_manager') && <NativeLotDatesForm key={selected.requestId} projectId={projectId} lotId={selected.requestId} onSaved={reload} />}
      {(() => {
        const raw = dto.lots.find(lot => lot.requestId === selected.requestId);
        return raw?.award ? <>
          <NativeMilestones key={'m' + raw.award.awardItemId} lot={raw} onUpdated={reload} />
          <NativeDependencies key={'d' + raw.requestId} plan={dto} requestId={raw.requestId} canEdit={role === 'client' || role === 'dao_manager'} onUpdated={reload} />
          <NativeInstallmentScopes key={raw.award.awardId} plan={dto} lot={raw} onUpdated={reload} />
          <NativeTechnicalQuality key={'q' + raw.award.awardItemId} plan={dto} lot={raw} />
        </> : null;
      })()}
      {selected.awardItemId && <NativeActivityPanel key={selected.awardItemId} plan={dto} lot={selected} onUpdated={reload} />}
      <p className="text-xs text-black/55">Le contrat n’est pas signé ici ; aucune échéance ne déclenche un paiement. Le Gestionnaire ne consent jamais au nom des parties.</p>
    </Card>}
    {state.phase === 'ready' && dto && <NativeWorkSituations key={dto.projectId} plan={dto} />}
    <p className="text-xs text-black/50">Suivi natif D.A.O. sans OCE · les dates portent leur provenance · aucune progression calculée ni date inventée.</p>
  </section>;
}
