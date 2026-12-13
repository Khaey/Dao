'use client';
// #619 « Aujourd'hui » : où en est-on ? Synthèse en cartes (style Deck, composants F1 uniquement).
// Lecture seule via la RPC project_today_v1 ; le branchement dans page.tsx appartient au fil Navigation (C1).
import { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { formatMillimes } from '../../lib/money';
import { Card, SectionHeading, StatCard, StatusBadge, type StatusTone } from '../ui';
import { todayHeadline, todayProofLabel, todayStatusLabel, type ProjectToday, type TodayLot } from '../../../dao-backend/src/project-journey/today';

const statusTone: Record<TodayLot['status'], StatusTone> = { not_started: 'neutral', in_progress: 'action', completed: 'success' };
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });

export function TodayTab({ projectId }: { projectId: string }) {
  const [data, setData] = useState<ProjectToday | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    supabaseBrowser().rpc('project_today_v1', { p_project_id: projectId }).then(({ data: row, error: err }) => {
      if (!live) return;
      if (err) setError('La synthèse du chantier est indisponible pour le moment.'); else setData(row as ProjectToday);
    });
    return () => { live = false; };
  }, [projectId]);

  if (error) return <Card role="alert" className="text-sm text-red-700">{error}</Card>;
  if (!data) return <Card className="text-sm text-black/55" aria-busy="true">Chargement de la synthèse…</Card>;
  const lotNames = new Map(data.lots.map(l => [l.award_item_id, l.title]));
  return <div className="space-y-5">
    <section aria-label="Avancement global" className="flex flex-wrap items-center justify-between gap-5 rounded-panel bg-ink p-6 text-white sm:p-8">
      <div className="min-w-0">
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Aujourd’hui<span className="text-vif">.</span></h2>
        <p className="mt-2 max-w-xl text-base text-white/80">{todayHeadline(data)}</p>
      </div>
      <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-full border-4 border-vif text-2xl font-bold tabular-nums" role="img" aria-label={`Avancement global ${data.global_percent} %`}>{data.global_percent} %</div>
    </section>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard label="Lots en cours" value={data.lots_running} tone="action" />
      <StatCard label="Lots terminés" value={data.lots_done} tone="success" />
      <StatCard label="Retard maximal" value="—" hint="Disponible avec le suivi des retards" />
      <StatCard label="Décisions en attente" value={data.decisions_pending} tone={data.decisions_pending ? 'waiting' : 'neutral'} />
    </div>
    <Card className="space-y-4">
      <SectionHeading title="Avancement par lot" />
      {data.lots.length === 0 ? <p className="text-sm text-black/55">Aucun lot attribué : l’avancement apparaît dès la première attribution.</p> :
        <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-left text-sm">
          <thead><tr className="text-xs uppercase tracking-wide text-black/50"><th className="py-2 pr-3 font-semibold">Lot</th><th className="py-2 pr-3 font-semibold">Avancement</th><th className="py-2 pr-3 text-right font-semibold">%</th><th className="py-2 font-semibold">Preuve</th></tr></thead>
          <tbody className="divide-y divide-black/10">{data.lots.map(lot => {
            const proof = todayProofLabel(lot);
            return <tr key={lot.award_item_id}>
              <td className="py-3 pr-3"><p className="font-semibold text-ink">{lot.title}</p><p className="text-xs text-black/55">{lot.contractor_name} · {formatMillimes(lot.agreed_millimes)}</p></td>
              <td className="py-3 pr-3"><div className="h-2 w-32 overflow-hidden rounded-full bg-black/[0.07]" role="progressbar" aria-label={`Avancement ${lot.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={lot.percent}><span className="block h-full rounded-full bg-vif" style={{ width: `${lot.percent}%` }} /></div></td>
              <td className="py-3 pr-3 text-right tabular-nums">{lot.percent} %</td>
              <td className="py-3"><StatusBadge tone={proof ? statusTone[lot.status] : 'neutral'}>{proof ?? todayStatusLabel[lot.status]}</StatusBadge></td>
            </tr>; })}</tbody>
        </table></div>}
      <p className="border-l-2 border-black/10 pl-3 text-xs text-black/55">L’avancement global est pondéré par les montants attribués : un lot cher pèse davantage qu’un petit lot.</p>
    </Card>
    <Card className="space-y-4">
      <SectionHeading title="Dernières preuves" />
      {data.latest_proofs.length === 0 ? <p className="text-sm text-black/55">Aucun justificatif joint pour le moment.</p> :
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.latest_proofs.map(p => <li key={p.document_id} className="flex items-start gap-3 rounded-panel border border-black/10 bg-sand p-4">
          <FileText size={20} aria-hidden className="mt-0.5 shrink-0 text-teal" />
          <div className="min-w-0"><p className="truncate font-semibold text-ink" title={p.name}>{p.name}</p><p className="text-xs text-black/55">{lotNames.get(p.award_item_id) ?? 'Lot attribué'} · {day(p.created_at)}</p></div>
        </li>)}</ul>}
    </Card>
  </div>;
}
