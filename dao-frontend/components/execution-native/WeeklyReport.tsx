'use client';

// #619 C8 — Rapport de situation hebdomadaire : budget consolidé (C6) et reports de dates avec leurs causes (C5)
// pour une semaine choisie, imprimable ou enregistrable en PDF par le navigateur. Informatif : aucun engagement,
// aucune facture ni paiement. Lecture seule, sans nouvelle donnée : les droits sont ceux des lectures existantes.
import { useEffect, useMemo, useState } from 'react';
import { DataTable, type DataColumn } from '../ui/data-table';
import { StatCard, StatusBadge } from '../ui/layout';
import { Card, SectionHeading } from '../ui';
import { formatMillimes } from '../../lib/money';
import { WorkItemsError, workItemsApi } from '../work-items/workItemsApi';
import { DELAY_CAUSE_LABELS, type DelayItem, type DelaysSnapshot } from './ScheduleDelays';
import type { BudgetSnapshot } from './ProjectBudget';

const DAY = 86_400_000;
const mondayOf = (d: Date) => { const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x; };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const label = (d: Date) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const day = (v: string) => new Date(v).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const signed = (m: string) => `${BigInt(m) < BigInt(0) ? '−' : BigInt(m) > BigInt(0) ? '+' : ''}${formatMillimes(String(BigInt(m) < BigInt(0) ? -BigInt(m) : m)) || '0 TND'}`;
type Load<T> = { state: 'loading' | 'ready' | 'forbidden' | 'error'; data: T | null };

function useRead<T>(path: string): Load<T> {
  const [r, setR] = useState<Load<T>>({ state: 'loading', data: null });
  useEffect(() => {
    let live = true;
    workItemsApi<T>(path).then(data => { if (live) setR({ state: 'ready', data }); })
      .catch(e => { if (live) setR({ state: e instanceof WorkItemsError && (e.status === 403 || e.status === 401) ? 'forbidden' : 'error', data: null }); });
    return () => { live = false; };
  }, [path]);
  return r;
}

export default function WeeklyReport({ projectId }: { projectId: string }) {
  const [monday, setMonday] = useState(() => mondayOf(new Date()));
  const q = `project_id=${encodeURIComponent(projectId)}`;
  const budget = useRead<BudgetSnapshot>(`/api/projects/budget?${q}`);
  const delays = useRead<DelaysSnapshot>(`/api/projects/schedule-delays?${q}`);
  const end = new Date(monday.getTime() + 7 * DAY);
  const thisWeek = useMemo(() => (delays.data?.items ?? []).filter(i => { const t = new Date(i.at).getTime(); return t >= monday.getTime() && t < end.getTime(); }), [delays.data, monday, end]);
  const open = (delays.data?.items ?? []).filter(i => !i.cause);
  const columns = useMemo<DataColumn<DelayItem>[]>(() => [
    { id: 'title', header: 'Élément', cell: i => <span className="font-semibold text-ink">{i.title ?? (i.subjectKind === 'milestone_event' ? 'Jalon' : 'Activité')}</span>, sortValue: i => i.title ?? '' },
    { id: 'dates', header: 'Report', cell: i => `${day(i.previousDate)} → ${day(i.newDate)}`, sortValue: i => i.newDate },
    { id: 'days', header: 'Retard', align: 'right', cell: i => `+${i.daysLate} j`, sortValue: i => i.daysLate },
    { id: 'cause', header: 'Cause', cell: i => i.cause ? <span>{DELAY_CAUSE_LABELS[i.cause] ?? i.cause}{i.comment ? <span className="text-ink/60"> · {i.comment}</span> : null}</span> : <StatusBadge tone="waiting">Cause à renseigner</StatusBadge> },
  ], []);
  const forbidden = budget.state === 'forbidden' && delays.state === 'forbidden';
  const b = budget.data;
  return <div className="space-y-4" data-testid="weekly-report">
    <style>{'@media print { nav, aside, header[role="banner"], [data-print-hide] { display: none !important; } [data-testid="weekly-report"] { color: #000; } }'}</style>
    <Card className="space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeading title={`Semaine du ${label(monday)} au ${label(new Date(end.getTime() - DAY))}`} description="Rapport de situation. Information non contractuelle : aucune facture, dette ni paiement n’en découle." />
        <div className="flex gap-2" data-print-hide>
          <button type="button" className="min-h-11 rounded-xl border border-black/10 px-4 text-sm font-semibold" onClick={() => setMonday(new Date(monday.getTime() - 7 * DAY))}>Semaine précédente</button>
          <button type="button" className="min-h-11 rounded-xl border border-black/10 px-4 text-sm font-semibold" disabled={iso(monday) >= iso(mondayOf(new Date()))} onClick={() => setMonday(new Date(monday.getTime() + 7 * DAY))}>Semaine suivante</button>
          <button type="button" className="min-h-11 rounded-xl bg-teal px-4 text-sm font-semibold text-white" onClick={() => window.print()}>Imprimer ou enregistrer en PDF</button>
        </div>
      </div>
      {forbidden && <p className="text-sm text-ink/60">Le rapport est réservé au Client propriétaire, aux titulaires de lots attribués et au gestionnaire du chantier.</p>}
      {(budget.state === 'error' || delays.state === 'error') && <p role="alert" className="text-sm text-red-700">Une partie du rapport est indisponible pour le moment.</p>}
    </Card>
    {b && <Card className="space-y-3 p-5 sm:p-6" data-testid="report-budget">
      <SectionHeading title="Budget" description="État à la date du rapport." />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Attribué" value={b.awarded.count ? formatMillimes(b.awarded.amountMillimes) : 'Aucun lot attribué'} hint={b.awarded.count ? `${b.awarded.count} lot(s)` : undefined} />
        <StatCard label="Modifications acceptées" value={b.acceptedChanges.acceptedCount ? signed(b.acceptedChanges.netMillimes) : 'Aucune'} />
        <StatCard label="Attribué révisé" value={b.awarded.count ? formatMillimes(b.revisedAwardedMillimes) : '—'} tone="action" />
      </div>
    </Card>}
    {delays.data && <Card className="space-y-3 p-5 sm:p-6" data-testid="report-delays">
      <SectionHeading title="Reports de dates" description={`${thisWeek.length} report(s) cette semaine · ${open.length} sans cause renseignée au total.`} />
      {thisWeek.length === 0 ? <p className="text-sm text-ink/60" data-testid="report-no-delay">Aucun report de date cette semaine.</p>
        : <DataTable label="Reports de la semaine" rows={thisWeek} columns={columns} rowKey={i => i.subjectId} searchText={i => `${i.title ?? ''}`} initialSort={{ columnId: 'days', direction: 'desc' }} />}
    </Card>}
  </div>;
}
