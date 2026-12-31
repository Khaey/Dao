'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, ClipboardCheck, DraftingCompass, RotateCw } from 'lucide-react';
import ProjectHero from '../project-tabs/ProjectHero';
import SummaryTile, { summaryGrid } from '../project-tabs/SummaryTile';
import { Card, DataTable, StatusBadge, ToolButton, type DataColumn } from '../ui';
import { engineeringTasks, mandateLive, readEngineeringWork, type EngineeringTask, type EngineeringWork } from '../../lib/engineering-work';
import MandateProposal from './MandateProposal';

const day = (value: string | null) => value ? new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '—';
const columns: DataColumn<EngineeringTask>[] = [
  { id: 'work', header: 'Travail', cell: row => <Link href={row.href} className="block hover:text-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"><span className="block">{row.work}</span><span className="line-clamp-1 text-[13px] font-normal leading-snug text-[#5E584F]">{row.detail}</span></Link> },
  { id: 'kind', header: 'Mission', width: '20%', stackLabel: '', cell: row => row.kind },
  { id: 'due', header: 'Pour le', width: '12%', stackLabel: 'Pour le', cell: row => day(row.due) },
  { id: 'state', header: 'État', width: '16%', cell: row => <StatusBadge vivid tone={row.tone}>{row.state}</StatusBadge> },
  { id: 'open', header: '', width: '6%', align: 'right', cell: () => <span className="inline-flex text-teal max-[700px]:hidden"><ArrowRight size={18} aria-hidden="true" /></span> },
];

export default function EngineeringDashboard({ name }: { name: string }) {
  const [work, setWork] = useState<EngineeringWork | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setWork(await readEngineeringWork()); setError(''); } catch (problem) { setError(problem instanceof Error ? problem.message : 'Chargement impossible.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const activities = work?.activities.length === 2 ? 'plans et contrôle' : work?.activities[0] === 'control' ? 'contrôle des travaux' : work?.activities[0] === 'studies' ? 'plans et études' : '';
  const who = work?.practiceName || name;
  const hero = <ProjectHero slim as="h1" titleId="dashboard-title" photo="/simulateur/plans.webp" title="Tableau de bord"><>{who}{who && activities && ', '}{activities && <span>{activities}</span>}</></ProjectHero>;
  if (!work) return <section className="space-y-3.5">{hero}{error
    ? <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></Card>
    : <div aria-busy="true"><p role="status" className="sr-only">Chargement du tableau de bord…</p><div className="h-40 animate-pulse rounded-panel bg-black/[0.06]" /></div>}</section>;

  const tasks = engineeringTasks(work);
  const count = (state: string) => String(tasks.filter(task => task.state === state).length);
  const controls = tasks.filter(task => task.kind === 'Contrôle' && !['Visite prévue', 'À revérifier'].includes(task.state)).length;
  const studies = tasks.filter(task => task.kind === 'Plans et études').length;
  const proposals = work.mandates.filter(mandate => mandate.status === 'proposed' && (!mandate.ends_at || Date.parse(mandate.ends_at) > Date.now()));
  return <section className="space-y-3.5" aria-labelledby="dashboard-title">
    {hero}
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    <div className={summaryGrid}>
      <SummaryTile icon={<ClipboardCheck size={20} />} value={String(controls)} label={controls > 1 ? 'Travaux à contrôler' : 'Travail à contrôler'} mobileLabel="À contrôler" />
      <SummaryTile icon={<RotateCw size={20} />} value={count('À revérifier')} label={Number(count('À revérifier')) > 1 ? 'Corrections à revérifier' : 'Correction à revérifier'} mobileLabel="À revérifier" />
      <SummaryTile icon={<CalendarDays size={20} />} value={count('Visite prévue')} label="Visite prévue" mobileLabel="Visite" />
      <SummaryTile icon={<DraftingCompass size={20} />} value={String(studies)} label="Étude en cours" mobileLabel="Étude" />
    </div>
    {proposals.map(mandate => <MandateProposal key={mandate.id} mandate={mandate} work={work} onAnswered={load} onError={setError} />)}
    <Card className="space-y-3 p-4"><h2 className="text-lg font-bold tracking-tight text-ink">À faire</h2>
      {tasks.length ? <DataTable deck label="À faire" rows={tasks} columns={columns} rowKey={row => row.id} groupBy={row => ({ key: row.siteId, label: row.site })} groupNoun={['tâche', 'tâches']} />
        : <p className="text-sm text-black/60">{work.mandates.some(mandate => mandateLive(mandate)) ? 'Rien à faire pour le moment.' : proposals.length ? 'Répondez à la proposition ci-dessus pour commencer.' : 'Aucune mission pour le moment. Quand un Client vous ajoute à son chantier, sa proposition arrive ici.'}</p>}</Card>
  </section>;
}
