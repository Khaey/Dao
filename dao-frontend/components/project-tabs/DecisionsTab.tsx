'use client';
import { type DataColumn, Badge, Card, SectionHeading, DataTable } from '../ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { DecisionRow, formatDate, formatTnd } from './shared';
import { DirectOffersPanel } from '../private-offers/DirectOffersPanel';
import type { ProjectDetailContext } from './context';

// #619 C3 : lecture agrégée `project_decisions_v1` (lecture seule ; la décision reste prise dans l'écran source).
type TrackedDecision = { kind: 'scope_change' | 'scope_price' | 'direct_offer' | 'takeoff' | 'situation' | 'reserve'; id: string; title: string; detail: string | null; since: string; mine: boolean; target: string; effect?: 'plus_value' | 'moins_value' | null; amountMillimes?: string | null };
export type TrackedView = { total: number; mineCount: number; byKind: Record<string, { total: number; mine: number }>; truncated: boolean; items: TrackedDecision[] };
const kindLabels: Record<TrackedDecision['kind'], string> = { scope_change: 'Périmètre', scope_price: 'Prix', direct_offer: 'Offres directes', takeoff: 'Métrés', situation: 'Situations', reserve: 'Réserves' };
const targetSection: Record<string, string> = { offers: 'offers', scope: 'perimetre', takeoffs: 'metres', situations: 'planning', reserves: 'planning' };

export type TrackedDecisionState = { status: 'loading' | 'ready' | 'error'; view: TrackedView | null; reload: () => void };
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
  return !enabled || state.projectId !== projectId ? { status: 'loading', view: null, reload } : { status: state.status, view: state.view, reload };
}

export default function DecisionsTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { canEdit, decisionRows, id, isClient, publishedLike, trackedDecisions } = ctx;
  const tracked = trackedDecisions.view;
  const decisionColumns: DataColumn<DecisionRow>[] = [
    { id: 'kind', header: 'Type', cell: row => <Badge>{row.kind}</Badge>, sortValue: row => row.kind, width: '7rem', hideBelow: 'sm' },
    { id: 'subject', header: 'Décision', cell: row => <span className="block min-w-0"><span className="block font-semibold text-ink">{row.subject}</span><span className="block text-xs text-ink/60">{row.detail}</span></span>, sortValue: row => row.subject },
    { id: 'action', header: <span className="sr-only">Action</span>, cell: row => row.action, align: 'right', width: '10rem' },
  ];
  const trackedColumns: DataColumn<TrackedDecision>[] = [
    { id: 'kind', header: 'Type', cell: row => <Badge tone={row.mine ? 'teal' : 'neutral'}>{kindLabels[row.kind]}</Badge>, sortValue: row => row.kind, width: '7rem', hideBelow: 'sm' },
    { id: 'subject', header: 'Décision', cell: row => <span className="block min-w-0"><span className="block font-semibold text-ink">{row.title}</span>{row.amountMillimes && <span className="block text-xs font-medium text-ink/80">{row.effect === 'moins_value' ? 'Moins-value ' : row.effect === 'plus_value' ? 'Plus-value ' : 'Montant '}{formatTnd(Number(row.amountMillimes))}</span>}{row.detail && <span className="block text-xs text-ink/60">{row.detail}</span>}</span>, sortValue: row => row.title },
    { id: 'who', header: 'Qui répond', cell: row => <Badge tone={row.mine ? 'teal' : 'waiting'}>{row.mine ? 'Vous' : 'L’autre partie'}</Badge>, sortValue: row => (row.mine ? 0 : 1), width: '8rem', hideBelow: 'md' },
    { id: 'since', header: 'Depuis', cell: row => <span className="text-sm text-ink/70">{formatDate(row.since)}</span>, sortValue: row => row.since, width: '9rem', hideBelow: 'md' },
    { id: 'action', header: <span className="sr-only">Action</span>, cell: row => <Link href={row.target === 'offers' ? '#direct-offers' : `/app/native-execution/${id}?section=${targetSection[row.target] ?? 'planning'}`} className={secondaryAction}>{row.mine ? 'Traiter' : 'Consulter'}</Link>, align: 'right', width: '8rem' },
  ];
  const trackedPanel = tracked && tracked.total > 0 && <Card className="p-5 sm:p-6" data-testid="tracked-decisions">
    <SectionHeading title="À traiter dans le suivi" description="Ce qui attend une acceptation pendant les travaux. Rien n’est accepté d’ici : chaque réponse se donne dans l’écran concerné, sans effet juridique ou financier automatique." action={<Badge tone={tracked.mineCount > 0 ? 'teal' : 'neutral'}>{tracked.mineCount} pour vous</Badge>} />
    <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">{(Object.keys(kindLabels) as TrackedDecision['kind'][]).map(kind => { const c = tracked.byKind[kind]; return <div key={kind} className="rounded-xl border border-black/10 p-3" data-testid={`tracked-card-${kind}`}><p className="text-xs font-semibold text-ink/60">{kindLabels[kind]}</p><p className="mt-1 text-2xl font-bold text-ink">{c?.mine ?? 0}<span className="ml-1 text-sm font-medium text-ink/55">/ {c?.total ?? 0}</span></p><p className="text-xs text-ink/55">pour vous / en attente</p></div>; })}</div>
    <div className="mt-5"><DataTable label="Décisions du suivi" rows={tracked.items} columns={trackedColumns} rowKey={row => `${row.kind}-${row.id}`} searchText={row => `${kindLabels[row.kind]} ${row.title} ${row.detail ?? ''}`} initialSort={{ columnId: 'who', direction: 'asc' }} /></div>
    {tracked.truncated && <p className="mt-3 text-xs text-ink/60">Liste limitée aux plus anciennes décisions à traiter ; les compteurs restent exacts.</p>}
  </Card>;
  const decisionsPanel = <div className="space-y-4">
    {trackedDecisions.status === 'loading' && <p role="status" className="text-sm text-ink/65">Chargement des décisions du suivi…</p>}
    {trackedDecisions.status === 'error' && <Card className="p-5" data-testid="tracked-decisions-error"><p role="alert" className="text-sm text-ink">Les décisions du suivi sont indisponibles. Le nombre de décisions à traiter ne peut pas être confirmé.</p><button type="button" className={secondaryAction} onClick={trackedDecisions.reload}>Réessayer</button></Card>}
    {trackedDecisions.status === 'ready' && tracked?.total === 0 && <p role="status" className="text-sm text-ink/65">Aucune décision du suivi en attente.</p>}
    {trackedPanel}
    <div id="direct-offers"><DirectOffersPanel projectId={id} onChanged={trackedDecisions.reload} /></div>
    <Card className="p-5 sm:p-6"><SectionHeading title="Décisions en attente" description="Ce qui attend votre réponse sur ce chantier. Chaque action passe par l’écran habituel ; rien n’est accepté automatiquement." />
      <div className="mt-5"><DataTable label="Décisions en attente" rows={decisionRows} columns={decisionColumns} rowKey={row => row.key} empty={<p className="py-6 text-center text-sm text-ink/60">Aucune décision n’attend votre réponse pour l’instant.</p>} /></div>
    </Card>
    {publishedLike && <Card className="p-5 sm:p-6"><SectionHeading title="Après attribution" description="Modifications de périmètre, métrés d’exécution et conditions se décident lot par lot dans le suivi." /><div className="mt-4 flex flex-wrap gap-2"><Link href={`/app/native-execution/${id}?section=perimetre`} className={secondaryAction}>Modifications de périmètre</Link>{(isClient || canEdit) && <Link href={`/app/native-execution/${id}?section=metres`} className={secondaryAction}>Métrés d’exécution</Link>}<Link href={`/app/native-execution/${id}?section=conditions`} className={secondaryAction}>Conditions par lot</Link></div></Card>}
  </div>;
  return (
    decisionsPanel
  );
}
