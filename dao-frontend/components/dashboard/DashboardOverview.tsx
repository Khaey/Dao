'use client';
// #619 Tableau de bord : synthèse globale des chantiers suivis (lecture seule), selon la maquette validée.
// Agrège les synthèses existantes (project_today_v1, schedule_delays_v1) via un module pur testé côté backend.
// Aucune valeur inventée : un retard non lu reste « — », jamais 0. Les chantiers sans lot attribué n'y figurent pas.
import Link from 'next/link';
import { CalendarClock, CircleCheck, Hammer, Inbox } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { Card } from '../ui';
import ProofThumb from './ProofThumb';
import { ProgressRing } from '../project-tabs/ProjectHero';
import { WorkspaceHeader } from '../WorkspaceChrome';
import { workspacePhoto } from '../../lib/workspace-photo';
import { DELAY_CAUSE_LABELS, type DelaysSnapshot } from '../execution-native/ScheduleDelays';
import { aggregateDashboard, type DashboardInput } from '../../../dao-backend/src/project-journey/dashboard';
import { todayProofLabel, type ProjectToday } from '../../../dao-backend/src/project-journey/today';

export type DashboardProject = { id: string; title: string; projectType?: string };
type Loaded = { id: string; title: string; projectType?: string; today: ProjectToday | null; delays: DelaysSnapshot | null };
const typeLabels: Record<string, string> = { construction: 'Construction', renovation: 'Rénovation', repair: 'Réparation', extension: 'Extension', other: 'Autre' };
const proofTone: Record<string, string> = { 'Justificatif joint': 'bg-emerald-700 text-white', 'Déclaré': 'bg-sand text-ink/75', 'Non démarré': 'bg-sand text-ink/75' };
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });

export default function DashboardOverview({ projects, aside }: { projects: DashboardProject[]; aside: ReactNode }) {
  const [loaded, setLoaded] = useState<Loaded[] | null>(null);
  const key = projects.map(p => p.id).join(',');
  useEffect(() => {
    let live = true;
    setLoaded(null);
    void Promise.all(projects.map(async project => {
      const supabase = supabaseBrowser();
      const [today, delays] = await Promise.all([
        supabase.rpc('project_today_v1', { p_project_id: project.id }),
        supabase.rpc('schedule_delays_v1', { p_project_id: project.id }),
      ]);
      return { id: project.id, title: project.title, projectType: project.projectType, today: today.error ? null : today.data as ProjectToday, delays: delays.error ? null : delays.data as DelaysSnapshot } satisfies Loaded;
    })).then(result => { if (live) setLoaded(result); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return <DashboardView loaded={loaded} aside={aside} />;
}

// The view receives an already authorised snapshot. Only the connected wrapper reads RPCs.
export function DashboardView({ loaded, aside, open, illustrations }: {
  loaded: Loaded[] | null; aside: ReactNode;
  open?: (tab: 'today' | 'proofs') => void; illustrations?: Record<string, string>;
}) {
  const [openIds, setOpenIds] = useState<Set<string> | null>(null);
  const overview = useMemo(() => {
    if (!loaded) return null;
    const inputs: DashboardInput[] = loaded.filter(item => item.today).map(item => ({
      projectId: item.id, title: item.title, projectType: item.projectType, today: item.today as ProjectToday,
      maxDelayDays: item.delays ? Math.max(0, ...item.delays.items.map(d => d.daysLate)) : null,
    }));
    return aggregateDashboard(inputs);
  }, [loaded]);
  const failed = loaded ? loaded.filter(item => !item.today).length : 0;
  const delayItems = useMemo(() => (loaded ?? []).flatMap(item => (item.delays?.items ?? []).map(d => ({ ...d, project: item.title }))).sort((a, b) => b.daysLate - a.daysLate).slice(0, 4), [loaded]);

  if (!overview) return <div className="space-y-5" aria-busy="true"><p role="status" className="sr-only">Chargement de la synthèse des chantiers…</p><div className="h-40 animate-pulse rounded-panel bg-black/[0.06]" /><div className="grid grid-cols-4 gap-2"><div className="h-20 animate-pulse rounded-2xl bg-black/[0.05]" /><div className="h-20 animate-pulse rounded-2xl bg-black/[0.05]" /><div className="h-20 animate-pulse rounded-2xl bg-black/[0.05]" /><div className="h-20 animate-pulse rounded-2xl bg-black/[0.05]" /></div>{aside}</div>;
  if (overview.projects === 0) return <div className="space-y-5">{failed > 0 && <Card role="alert" className="text-sm text-red-700">La synthèse des chantiers est indisponible pour le moment.</Card>}{aside}</div>;

  // Retard maximal : « — » tant qu'aucun report de date n'est enregistré ou lu (jamais « 0 j »), « +N j » sinon.
  const delayLabel = overview.maxDelayDays && overview.maxDelayDays > 0 ? `+${overview.maxDelayDays} j` : '—';
  // Tuiles claires, une couleur et une icône par sujet (pas de carré noir : retour du propriétaire, 23/12/2026).
  const tiles = [
    { value: overview.lotsRunning, label: overview.lotsRunning > 1 ? 'lots en cours' : 'lot en cours', Icon: Hammer, tone: 'bg-[#FFE7D8]', accent: 'text-[#A8410A]' },
    { value: overview.lotsDone, label: overview.lotsDone > 1 ? 'lots terminés' : 'lot terminé', Icon: CircleCheck, tone: 'bg-[#D8F2E5]', accent: 'text-[#17653F]' },
    { value: delayLabel, label: 'retard maximal', Icon: CalendarClock, ...(overview.maxDelayDays ? { tone: 'bg-[#FFE1DF]', accent: 'text-[#B3261E]' } : { tone: 'bg-sand', accent: 'text-ink' }) },
    { value: overview.decisions, label: overview.decisions > 1 ? 'décisions en attente' : 'décision en attente', Icon: Inbox, tone: 'bg-[#DCE9FF]', accent: 'text-[#1D4ED8]' },
  ];
  const firstId = overview.rows[0]?.projectId;
  const isOpen = (id: string) => openIds ? openIds.has(id) : id === firstId && typeof window !== 'undefined' && window.innerWidth > 700;
  const toggle = (id: string) => setOpenIds(() => { const next = new Set(openIds ?? (firstId && window.innerWidth > 700 ? [firstId] : [])); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const proofBadge = (label: string | null) => { const text = label ?? 'Non démarré'; return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${proofTone[text]}`}>{text}</span>; };
  const Bar = ({ value, label }: { value: number; label: string }) => <div className="h-2 w-full overflow-hidden rounded-full bg-[#e6ded3]" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}><span className="block h-full rounded-full bg-vif" style={{ width: `${value}%` }} /></div>;
  return <div className="space-y-3 lg:space-y-[14px]">
    <WorkspaceHeader photo="/simulateur/hero.webp" title="Tableau de bord" titleId="dashboard-title" badge={<ProgressRing light percent={overview.percent} />}>{overview.headline}</WorkspaceHeader>
    {failed > 0 && <p role="status" className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">{failed} chantier{failed > 1 ? 's' : ''} sans synthèse pour le moment : {failed > 1 ? 'ils sont exclus' : 'il est exclu'} des totaux.</p>}
    <div className="grid grid-cols-4 gap-2 lg:gap-[14px]" data-testid="dashboard-counters">
      {tiles.map(({ value, label, Icon, tone, accent }) => <div key={label} className={`rounded-2xl px-1.5 py-3 text-center lg:rounded-3xl min-[701px]:flex min-[701px]:items-center min-[701px]:gap-4 min-[701px]:px-5 min-[701px]:py-5 min-[701px]:text-left ${tone}`}>
        <span aria-hidden="true" className={`mx-auto mb-1.5 flex h-8 w-8 items-center justify-center rounded-xl bg-white min-[701px]:mx-0 min-[701px]:mb-0 min-[701px]:h-12 min-[701px]:w-12 min-[701px]:shrink-0 min-[701px]:rounded-2xl ${accent}`}><Icon size={20} /></span>
        <div className="min-w-0"><p className={`text-2xl font-extrabold leading-[1.1] tabular-nums lg:text-[38px] ${accent}`}>{value}</p><p className="text-[11.5px] leading-[1.2] text-ink/80 min-[701px]:text-[15px]">{label}</p></div>
      </div>)}
    </div>
    <div className="grid gap-3 lg:gap-[14px] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
        <section aria-labelledby="progress-title" className="lg:col-start-1 lg:row-start-1 rounded-panel border border-deck-line bg-deck-card p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]">
          <h2 id="progress-title" className="text-xl font-bold text-ink">Avancement par chantier</h2>
          <ul className="mt-3 space-y-3">{overview.rows.map(row => <li key={row.projectId} className="overflow-hidden rounded-3xl border border-deck-line bg-white">
            <div className="md:grid md:grid-cols-[220px_minmax(0,1fr)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={workspacePhoto(row.projectType, row.projectId)} alt="" aria-hidden="true" loading="eager" decoding="async" className="h-36 w-full object-cover md:h-full md:max-h-44" />
              <div className="min-w-0 space-y-3 p-4 md:px-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {open ? <button onClick={() => open('today')} className="block max-w-full truncate text-left text-lg font-extrabold text-ink hover:text-teal hover:underline">{row.title}</button> : <Link href={`/app/projects/${row.projectId}`} className="block truncate text-lg font-extrabold text-ink hover:text-teal hover:underline">{row.title}</Link>}
                    <p className="truncate text-sm text-black/60">{typeLabels[row.projectType ?? ''] ?? 'Chantier'} · <button type="button" aria-expanded={isOpen(row.projectId)} onClick={() => toggle(row.projectId)} className="font-semibold text-teal hover:underline">{row.lots.length} lot{row.lots.length > 1 ? 's' : ''} {isOpen(row.projectId) ? '▴' : '▾'}</button></p>
                  </div>
                  <p className="shrink-0 text-2xl font-extrabold tabular-nums text-ink">{row.percent} %</p>
                </div>
                <Bar value={row.percent} label={`Avancement ${row.title}`} />
                <div className="flex flex-wrap items-center gap-2">{proofBadge(row.proof)}{row.delayDays ? <span className="text-xs font-semibold text-red-700">+{row.delayDays} j</span> : null}</div>
              </div>
            </div>
            {isOpen(row.projectId) && <ul className="divide-y divide-deck-line border-t border-deck-line px-4 py-1 md:px-5">{row.lots.map(lot => <li key={lot.award_item_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2 text-sm md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_3.5rem_minmax(0,1.1fr)] md:gap-x-4">
              <div className="min-w-0"><p className="truncate font-semibold text-ink">{lot.title}</p><p className="truncate text-xs text-black/60">{lot.contractor_name}</p></div>
              <p className="text-right text-base font-semibold tabular-nums text-ink md:order-3">{lot.percent} %</p>
              <div className="col-span-2 md:order-2 md:col-span-1"><Bar value={lot.percent} label={`Avancement ${lot.title}`} /></div>
              <div className="col-span-2 md:order-4 md:col-span-1">{proofBadge(todayProofLabel(lot))}</div>
            </li>)}</ul>}
          </li>)}</ul>
          <p className="mt-3 border-l-2 border-black/10 pl-3 text-xs text-black/60">L’avancement global est pondéré par les montants des ouvrages : un lot cher pèse davantage qu’un petit lot.</p>
        </section>
        {/* Mobile : avancement, à faire, retards, puis dernières preuves (ordre de la maquette) ; PC : preuves sous l'avancement. */}
        <div className="space-y-3 lg:space-y-[14px] lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {aside}
        <section aria-labelledby="delays-title" className="rounded-panel border border-deck-line bg-deck-card p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]" data-testid="dashboard-delays">
          <h2 id="delays-title" className="text-xl font-bold text-ink">Retards et prochaines actions</h2>
          {delayItems.length === 0 ? <p className="mt-2 text-sm text-black/60">{overview.delayKnown ? 'Aucun report de date.' : 'Retards indisponibles pour le moment.'}</p> : <ul className="mt-2 divide-y divide-black/[0.06] text-sm">{delayItems.map(item => <li key={item.subjectKind + item.subjectId} className="py-2.5">
            <p className="font-bold text-ink">{item.project}{item.title ? ` — ${item.title}` : ''} <span className="text-xs font-semibold text-red-700">+{item.daysLate} j</span></p>
            <p className="text-black/60">Cause : {item.cause ? <strong className="text-ink">{DELAY_CAUSE_LABELS[item.cause] ?? item.cause}</strong> : 'à renseigner'}</p>
          </li>)}</ul>}
          <p className="mt-3 text-xs text-black/55">Reports de date et leur cause ; informatif, sans effet contractuel ni financier.</p>
        </section>
        </div>
        <section aria-labelledby="proofs-title" className="lg:col-start-1 lg:row-start-2 rounded-panel border border-deck-line bg-deck-card p-3.5 min-[701px]:px-5 min-[701px]:py-[18px]">
          <div className="flex items-baseline justify-between gap-3"><h2 id="proofs-title" className="text-xl font-bold text-ink">Dernières preuves</h2>{overview.proofs.length > 0 && (open ? <button onClick={() => open('proofs')} className="shrink-0 text-sm font-semibold text-teal hover:underline">Toutes les preuves →</button> : <Link href={`/app/projects/${overview.proofs[0].projectId}?tab=proofs`} className="shrink-0 text-sm font-semibold text-teal hover:underline">Toutes les preuves →</Link>)}</div>
          {overview.proofs.length === 0 ? <p className="mt-2 text-sm text-black/60">Aucun justificatif joint pour le moment.</p> : <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{overview.proofs.slice(0, 3).map((proof, index) => <li key={proof.document_id} className={`overflow-hidden rounded-field border border-deck-line bg-white ${index === 2 ? 'hidden sm:block' : ''}`}>
            <ProofThumb illustrations={illustrations} documentId={proof.document_id} mime={proof.mime_type} name={proof.name} />
            <div className="p-2.5 text-sm"><p className="truncate font-bold text-ink">{proof.name}</p><p className="truncate text-xs text-black/60">{proof.projectTitle}{proof.lotTitle ? ` · ${proof.lotTitle}` : ''} · {day(proof.created_at)}</p><span className="mt-1.5 inline-block">{proofBadge(proof.level)}</span></div>
          </li>)}</ul>}
        </section>
    </div>
  </div>;
}
