'use client';
import { tunisDay } from '../../lib/tunis-day';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarDays, CheckSquare, Clock, Camera, ChevronDown } from 'lucide-react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import ProjectTracking from '../ProjectTracking';
import OcePlanningSection from '../OcePlanningSection';
import ScheduleDelays, { type DelaysSnapshot } from '../execution-native/ScheduleDelays';
import { buildGanttModel, type GanttRow } from '../execution-native/gantt-model';
import { NativePlanReadError, readNativeExecutionPlan } from '../execution-native/read-native-plan';
import type { ProjectDetailContext } from './context';
import PlanningGantt, { dayMonth } from './PlanningGantt';
import SummaryTile, { summaryGrid } from './SummaryTile';

const card = 'rounded-panel border border-deck-line bg-deck-card p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]';
const link = 'whitespace-nowrap text-sm font-bold text-teal hover:underline';

function Fold({ id, title, hint, open, onToggle, children }: { id: string; title: string; hint: string; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }) {
  return <details id={id} open={open} onToggle={event => onToggle((event.currentTarget as HTMLDetailsElement).open)} className="group border-b border-deck-line px-1">
    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-bold text-ink [&::-webkit-details-marker]:hidden"><span>{title}<span className="ml-2 hidden text-sm font-medium text-[#6b6f6e] sm:inline">{hint}</span></span><ChevronDown size={18} aria-hidden="true" className="shrink-0 text-ink/50 transition group-open:rotate-180" /></summary>
    <div className="space-y-3 pb-4">{children}</div>
  </details>;
}

/** Pastilles et diagramme de la maquette validée : composant d'affichage pur, sans accès réseau. */
export function PlanningOverview({ id, publishedLike, rows, planError, maxDelay, today }: { id: string; publishedLike: boolean; rows: GanttRow[] | null; planError: false | 'failed' | 'refused'; maxDelay: number | null; today: string }) {
  const dated = (rows ?? []).filter(row => row.bar);
  const next = dated.filter(row => row.bar!.start >= today).sort((a, b) => a.bar!.start.localeCompare(b.bar!.start))[0];
  const done = (rows ?? []).filter(row => (row.progress?.percent ?? 0) >= 100).length;
  const loading = publishedLike && rows === null;
  return <>
    <div className={summaryGrid} data-testid="planning-tiles">
      <SummaryTile icon={<CalendarDays size={20} />} value={loading ? '…' : String(dated.length)} label={dated.length === 1 ? 'lot planifié' : 'lots planifiés'} />
      <SummaryTile icon={<AlertTriangle size={20} />} value={maxDelay === null ? '—' : maxDelay > 0 ? `+${maxDelay} j` : '0 j'} label="retard maximal" alert={!!maxDelay && maxDelay > 0} />
      <SummaryTile icon={<Clock size={20} />} value={next ? dayMonth(next.bar!.start) : '—'} label="prochain démarrage" hint={next?.title} />
      <SummaryTile icon={<CheckSquare size={20} />} value={loading ? '…' : String(done)} label={done === 1 ? 'lot terminé' : 'lots terminés'} />
    </div>
    <section aria-labelledby="planning-lots-title" className={card}>
      <h2 id="planning-lots-title" className="mb-3.5 text-[19px] font-bold leading-normal text-ink">Planning des lots attribués</h2>
      {!publishedLike && <p className="text-sm text-[#6b6f6e]">Aucun lot attribué : le planning apparaît dès la première attribution.</p>}
      {loading && <p role="status" className="text-sm text-[#6b6f6e]">Chargement du planning…</p>}
      {planError === 'refused' && <p className="text-sm text-ink">Le planning s’ouvre aux entreprises une fois un lot attribué.</p>}
      {planError === 'failed' && <p role="alert" className="text-sm text-ink">Le planning est momentanément indisponible. Le suivi du chantier reste accessible par le lien ci-dessus.</p>}
      {rows && rows.length > 0 && <PlanningGantt rows={rows} today={today} />}
      {publishedLike && rows && rows.length === 0 && !planError && <p className="text-sm text-[#6b6f6e]">Aucun lot attribué ne porte encore de dates.</p>}
      {publishedLike && <p className="mt-3 text-right"><Link href={`/app/native-execution/${id}?section=planning`} className={link}>Ouvrir le suivi du chantier →</Link></p>}
    </section>
  </>;
}

export default function PlanningTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { canEdit, id, project, publishedLike, requests, selectTab, setProject } = ctx;
  const [rows, setRows] = useState<GanttRow[] | null>(null);
  const [planError, setPlanError] = useState<false | 'failed' | 'refused'>(false);
  const [delays, setDelays] = useState<DelaysSnapshot | null>(null);
  const [delaysOpen, setDelaysOpen] = useState(false);
  const [trackingOpen, setTrackingOpen] = useState(false);
  const today = useMemo(() => tunisDay(), []);

  useEffect(() => {
    if (!publishedLike) { setRows([]); return; }
    const controller = new AbortController();
    setRows(null); setPlanError(false);
    readNativeExecutionPlan(id, controller.signal).then(plan => {
      const awarded = new Set(plan.lots.filter(lot => lot.award).map(lot => lot.requestId));
      setRows(buildGanttModel(plan).rows.filter(row => row.kind === 'lot' && awarded.has(row.requestId)));
    }, reason => { if (!controller.signal.aborted) { setRows([]); setPlanError(reason instanceof NativePlanReadError && reason.status === 403 ? 'refused' : 'failed'); } });
    supabaseBrowser().rpc('schedule_delays_v1', { p_project_id: id }).then(({ data, error }) => { if (!controller.signal.aborted) setDelays(error ? null : (data as DelaysSnapshot)); }, () => undefined);
    return () => controller.abort();
  }, [id, publishedLike]);

  return <div className="space-y-3 min-[701px]:space-y-[14px]">
    <PlanningOverview id={id} publishedLike={publishedLike} rows={rows} planError={planError} maxDelay={delays ? Math.max(0, ...delays.items.map(item => item.daysLate)) : null} today={today} />
    <section aria-labelledby="planning-journal-title" className={card}>
      <h2 id="planning-journal-title" className="text-[19px] font-bold text-ink">Carnet de chantier</h2>
      <div className="mt-2 flex items-center justify-between gap-3 border-t border-deck-line pt-2.5"><p className="text-sm text-[#6b6f6e]">Interventions, avancement déclaré et observations sont rangés dans Preuves.</p><button type="button" className={`${link} inline-flex items-center gap-1.5`} onClick={() => selectTab('proofs')}><Camera size={15} aria-hidden="true" />Ouvrir →</button></div>
    </section>

    {publishedLike && <Fold id="planning-delays" title="Retards et leurs causes" hint="Cause de chaque report de date, sans effet contractuel" open={delaysOpen} onToggle={setDelaysOpen}><ScheduleDelays projectId={id} /></Fold>}
    <Fold id="planning-tracking" title="Suivi déclaratif du chantier" hint="Avancement des travaux et situation du paiement" open={trackingOpen} onToggle={setTrackingOpen}><ProjectTracking project={project} canEdit={canEdit} onChange={setProject} /></Fold>
    <OcePlanningSection projectId={id} lots={requests.filter(request => request.status !== 'withdrawn').map(request => ({ id: request.id, title: request.title }))} canEdit={canEdit} />
  </div>;
}
