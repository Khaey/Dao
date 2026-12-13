'use client';
// #619 Tableau de bord : synthèse globale des chantiers suivis (lecture seule), selon la maquette validée.
// Agrège les synthèses existantes (project_today_v1, schedule_delays_v1) via un module pur testé côté backend.
// Aucune valeur inventée : un retard non lu reste « — », jamais 0. Les chantiers sans lot attribué n'y figurent pas.
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { Card, SectionHeading, StatusBadge } from '../ui';
import { DELAY_CAUSE_LABELS, type DelaysSnapshot } from '../execution-native/ScheduleDelays';
import { aggregateDashboard, type DashboardInput } from '../../../dao-backend/src/project-journey/dashboard';
import type { ProjectToday } from '../../../dao-backend/src/project-journey/today';

export type DashboardProject = { id: string; title: string };
type Loaded = { id: string; title: string; today: ProjectToday | null; delays: DelaysSnapshot | null };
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
      return { id: project.id, title: project.title, today: today.error ? null : today.data as ProjectToday, delays: delays.error ? null : delays.data as DelaysSnapshot } satisfies Loaded;
    })).then(result => { if (live) setLoaded(result); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const overview = useMemo(() => {
    if (!loaded) return null;
    const inputs: DashboardInput[] = loaded.filter(item => item.today).map(item => ({
      projectId: item.id, title: item.title, today: item.today as ProjectToday,
      maxDelayDays: item.delays ? Math.max(0, ...item.delays.items.map(d => d.daysLate)) : null,
    }));
    return aggregateDashboard(inputs);
  }, [loaded]);
  const failed = loaded ? loaded.filter(item => !item.today).length : 0;
  const delayItems = useMemo(() => (loaded ?? []).flatMap(item => (item.delays?.items ?? []).map(d => ({ ...d, project: item.title }))).sort((a, b) => b.daysLate - a.daysLate).slice(0, 4), [loaded]);

  if (!overview) return <div className="space-y-5" aria-busy="true"><p role="status" className="sr-only">Chargement de la synthèse des chantiers…</p><div className="h-40 animate-pulse rounded-panel bg-black/[0.06]" /><div className="grid grid-cols-4 gap-2"><div className="h-20 animate-pulse rounded-2xl bg-black/[0.05]" /><div className="h-20 animate-pulse rounded-2xl bg-black/[0.05]" /><div className="h-20 animate-pulse rounded-2xl bg-black/[0.05]" /><div className="h-20 animate-pulse rounded-2xl bg-black/[0.05]" /></div>{aside}</div>;
  if (overview.projects === 0) return <div className="space-y-5">{failed > 0 && <Card role="alert" className="text-sm text-red-700">La synthèse des chantiers est indisponible pour le moment.</Card>}{aside}</div>;

  const delayLabel = overview.maxDelayDays === null ? '—' : overview.maxDelayDays > 0 ? `+${overview.maxDelayDays} j` : '0 j';
  const tiles: [string | number, string, string][] = [
    [overview.lotsRunning, overview.lotsRunning > 1 ? 'lots en cours' : 'lot en cours', 'text-vif'],
    [overview.lotsDone, overview.lotsDone > 1 ? 'lots terminés' : 'lot terminé', 'text-vif'],
    [delayLabel, 'retard maximal', overview.maxDelayDays ? 'text-red-700' : 'text-vif'],
    [overview.decisions, overview.decisions > 1 ? 'décisions en attente' : 'décision en attente', 'text-vif'],
  ];
  return <div className="space-y-5">
    <section aria-label="Synthèse des chantiers" className="flex items-center justify-between gap-4 rounded-panel bg-ink p-5 text-white sm:gap-5 sm:p-8">
      <div className="min-w-0">
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Tableau de bord<span className="text-vif">.</span></h2>
        <p className="mt-2 line-clamp-3 max-w-xl text-sm text-white/80 sm:text-base">{overview.headline}</p>
      </div>
      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-4 border-vif text-base font-bold tabular-nums sm:h-24 sm:w-24 sm:text-2xl" role="img" aria-label={`Avancement global ${overview.percent} %`}>{overview.percent} %</div>
    </section>
    {failed > 0 && <p role="status" className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">{failed} chantier{failed > 1 ? 's' : ''} sans synthèse pour le moment : {failed > 1 ? 'ils sont exclus' : 'il est exclu'} des totaux.</p>}
    <div className="grid grid-cols-4 gap-2 sm:gap-3" data-testid="dashboard-counters">
      {tiles.map(([value, label, tone]) => <div key={label} className="rounded-2xl border border-black/[0.06] bg-white px-1.5 py-3 text-center sm:p-4 sm:text-left">
        <p className={`text-xl font-bold tabular-nums sm:text-3xl ${tone}`}>{value}</p><p className="mt-0.5 text-[11px] leading-tight text-black/65 sm:text-sm">{label}</p>
      </div>)}
    </div>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
      <div className="space-y-5">
        <Card className="space-y-4">
          <SectionHeading title="Avancement par chantier" />
          <ul className="divide-y divide-black/[0.06]">{overview.rows.map(row => <li key={row.projectId} className="py-3">
            <Link href={`/app/projects/${row.projectId}`} className="group block">
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 truncate font-semibold text-ink group-hover:text-teal">{row.title}</p>
                <p className="shrink-0 text-sm font-bold tabular-nums text-ink">{row.percent} %</p>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/[0.07]" role="progressbar" aria-label={`Avancement ${row.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.percent}><span className="block h-full rounded-full bg-vif" style={{ width: `${row.percent}%` }} /></div>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-black/60">
                <span>{row.lots.length} lot{row.lots.length > 1 ? 's' : ''}</span>
                {row.delayDays ? <span className="font-semibold text-red-700">+{row.delayDays} j</span> : null}
                {row.decisions > 0 && <span>{row.decisions} décision{row.decisions > 1 ? 's' : ''}</span>}
              </p>
            </Link>
          </li>)}</ul>
        </Card>
        <Card className="space-y-3">
          <SectionHeading title="Dernières preuves" />
          {overview.proofs.length === 0 ? <p className="text-sm text-black/60">Aucun justificatif joint pour le moment.</p> : <ul className="divide-y divide-black/[0.06]">{overview.proofs.map(proof => <li key={proof.document_id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{proof.name}</p><p className="truncate text-xs text-black/60">{proof.projectTitle}{proof.lotTitle ? ` · ${proof.lotTitle}` : ''} · {day(proof.created_at)}</p></div>
            <StatusBadge tone="success">{proof.level}</StatusBadge>
          </li>)}</ul>}
        </Card>
      </div>
      <div className="space-y-5">
        {aside}
        <Card className="space-y-3" data-testid="dashboard-delays">
          <SectionHeading title="Retards" description="Reports de date et leur cause ; informatif, sans effet contractuel ni financier." />
          {delayItems.length === 0 ? <p className="text-sm text-black/60">{overview.delayKnown ? 'Aucun report de date.' : 'Retards indisponibles pour le moment.'}</p> : <ul className="divide-y divide-black/[0.06] text-sm">{delayItems.map(item => <li key={item.subjectKind + item.subjectId} className="py-2.5">
            <p className="font-semibold text-ink">{item.project}{item.title ? ` — ${item.title}` : ''} <span className="text-red-700">+{item.daysLate} j</span></p>
            <p className="text-black/60">Cause : {item.cause ? <strong className="text-ink">{DELAY_CAUSE_LABELS[item.cause] ?? item.cause}</strong> : 'à renseigner'}</p>
          </li>)}</ul>}
        </Card>
      </div>
    </div>
  </div>;
}
