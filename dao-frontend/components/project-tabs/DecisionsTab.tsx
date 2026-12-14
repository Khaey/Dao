'use client';
import { type DataColumn, Badge, Card, SectionHeading, DataTable } from '../ui';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { CalendarDays, ClipboardCheck } from 'lucide-react';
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

type UnifiedRow = { key: string; type: string; subject: string; detail: string | null; amount: string | null; mine: boolean; since: string | null; action: ReactNode };
const daysSince = (iso: string): number | null => { const t = Date.parse(iso); return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86_400_000)) : null; };

export default function DecisionsTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { canEdit, decisionRows, id, isClient, publishedLike, trackedDecisions } = ctx;
  const tracked = trackedDecisions.view;
  // #619 maquette Décisions : une seule file (à traiter par vous, puis en attente de l'autre partie), deux compteurs, trois filtres.
  const [filter, setFilter] = useState<'all' | 'mine' | 'waiting'>('all');
  const rows: UnifiedRow[] = [
    ...decisionRows.map(row => ({ key: `row-${row.key}`, type: row.kind, subject: row.subject, detail: row.detail, amount: null as string | null, mine: true, since: null as string | null, action: row.action })),
    ...(tracked?.items ?? []).map(row => ({
      key: `${row.kind}-${row.id}`, type: kindLabels[row.kind], subject: row.title, detail: row.detail,
      amount: row.amountMillimes ? `${row.effect === 'moins_value' ? 'Moins-value ' : row.effect === 'plus_value' ? 'Plus-value ' : 'Montant '}${formatTnd(Number(row.amountMillimes))}` : null,
      mine: row.mine, since: row.since,
      action: <Link href={row.target === 'offers' ? '#direct-offers' : `/app/native-execution/${id}?section=${targetSection[row.target] ?? 'planning'}`} className="whitespace-nowrap text-sm font-bold text-teal hover:underline">{row.mine ? 'Traiter →' : 'Consulter →'}</Link>,
    })),
  ];
  const mineCount = rows.filter(row => row.mine).length;
  const waitingCount = rows.length - mineCount;
  const oldest = (tracked?.items ?? []).reduce<number | null>((best, item) => { const days = daysSince(item.since); return days !== null && (best === null || days > best) ? days : best; }, null);
  const shown = rows.filter(row => filter === 'all' || (filter === 'mine' ? row.mine : !row.mine));
  const pills: [typeof filter, string, number][] = [['all', 'Toutes', rows.length], ['mine', 'À traiter', mineCount], ['waiting', 'En attente', waitingCount]];
  const unifiedColumns: DataColumn<UnifiedRow>[] = [
    { id: 'type', header: 'Type', cell: row => <span className="font-bold text-ink">{row.type}</span>, sortValue: row => row.type, width: '11rem', hideBelow: 'sm' },
    { id: 'subject', header: 'Objet', cell: row => <span className="block min-w-0"><span className="block font-semibold text-ink">{row.subject}</span>{row.amount && <span className="block text-xs font-medium text-ink/80">{row.amount}</span>}{row.detail && <span className="block text-xs text-ink/60">{row.detail}</span>}<span className="mt-1 block text-xs text-ink/60 md:hidden">{row.type} · {row.mine ? 'Vous' : 'L’autre partie'}{row.since ? ` · ${daysSince(row.since) ?? 0} j` : ''}</span></span>, sortValue: row => row.subject },
    { id: 'who', header: 'Qui répond', cell: row => <span className="text-sm text-ink/80">{row.mine ? 'Vous' : 'L’autre partie'}</span>, sortValue: row => (row.mine ? 0 : 1), width: '9rem', hideBelow: 'md' },
    { id: 'since', header: 'Depuis', cell: row => <span className="text-sm text-ink/70">{row.since ? `${daysSince(row.since) ?? 0} j` : '—'}</span>, sortValue: row => row.since ?? '', width: '6rem', hideBelow: 'md' },
    { id: 'action', header: <span className="sr-only">Action</span>, cell: row => (row.mine ? row.action : <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">En attente</span>), align: 'right', width: '9rem' },
  ];
  const tile = (icon: ReactNode, value: string, label: string) => <div className="flex items-center gap-2.5 rounded-panel border border-[#e7ded2] bg-[#fbf8f4] px-3 py-3 min-[701px]:gap-4 min-[701px]:px-[18px] min-[701px]:py-[18px]"><span aria-hidden="true" className="flex h-9 w-9 shrink-0 min-[701px]:h-11 min-[701px]:w-11 items-center justify-center rounded-full bg-vif/15 text-vif">{icon}</span><div><p className="text-[24px] font-bold leading-none tabular-nums min-[701px]:text-[32px] text-ink" data-testid="decision-tile-value">{value}</p><p className="mt-1 text-sm text-black/60">{label}</p></div></div>;
  const decisionsPanel = <div className="space-y-3 lg:space-y-[14px]">
    {trackedDecisions.status === 'loading' && <p role="status" className="text-sm text-ink/65">Chargement des décisions du suivi…</p>}
    {trackedDecisions.status === 'error' && <Card className="p-5" data-testid="tracked-decisions-error"><p role="alert" className="text-sm text-ink">Les décisions du suivi sont indisponibles. Le nombre de décisions à traiter ne peut pas être confirmé.</p><button type="button" className={secondaryAction} onClick={trackedDecisions.reload}>Réessayer</button></Card>}
    {trackedDecisions.status === 'ready' && tracked?.total === 0 && <p role="status" className="text-sm text-ink/65">Aucune décision du suivi en attente.</p>}
    {trackedDecisions.status === 'ready' && <div className="grid grid-cols-2 gap-2.5 lg:gap-[14px]" data-testid="decision-tiles">
      {tile(<ClipboardCheck size={20} />, String(mineCount), 'à traiter par vous')}
      {tile(<CalendarDays size={20} />, oldest === null ? '—' : `${oldest} j`, 'attente la plus ancienne')}
    </div>}
    {trackedDecisions.status === 'ready' && <section aria-label="Décisions" data-testid="tracked-decisions" className="rounded-panel border border-[#e7ded2] bg-[#fbf8f4] p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]">
      <div className="flex flex-wrap gap-2">{pills.map(([id2, label, count]) => <button key={id2} type="button" aria-pressed={filter === id2} onClick={() => setFilter(id2)} className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${filter === id2 ? 'border-vif bg-vif text-white' : 'border-[#e7ded2] bg-white text-ink'}`}>{label} <span className={filter === id2 ? 'text-white/90' : 'text-ink/60'}>{count}</span></button>)}</div>
      <div className="mt-4"><DataTable label="Décisions" rows={shown} columns={unifiedColumns} rowKey={row => row.key} initialSort={{ columnId: 'who', direction: 'asc' }} empty={<p className="py-6 text-center text-sm text-ink/60">Aucune décision n’attend votre réponse pour l’instant.</p>} /></div>
      {tracked?.truncated && <p className="mt-3 text-xs text-ink/60">Liste limitée aux plus anciennes décisions à traiter ; les compteurs restent exacts.</p>}
    </section>}
    <div id="direct-offers"><DirectOffersPanel projectId={id} onChanged={trackedDecisions.reload} /></div>
    {publishedLike && <Card className="p-5 sm:p-6"><SectionHeading title="Après attribution" description="Modifications de périmètre, métrés d’exécution et conditions se décident lot par lot dans le suivi." /><div className="mt-4 flex flex-wrap gap-2"><Link href={`/app/native-execution/${id}?section=perimetre`} className={secondaryAction}>Modifications de périmètre</Link>{(isClient || canEdit) && <Link href={`/app/native-execution/${id}?section=metres`} className={secondaryAction}>Métrés d’exécution</Link>}<Link href={`/app/native-execution/${id}?section=conditions`} className={secondaryAction}>Conditions par lot</Link></div></Card>}
  </div>;
  return (
    decisionsPanel
  );
}
