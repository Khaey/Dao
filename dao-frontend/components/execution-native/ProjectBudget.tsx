'use client';

// #619 C6 — Budget consolidé : prévu (estimation privée), attribué, modifications nettes acceptées, situations.
// Cartes pour la synthèse, tableau pour la gestion par lot. Informatif : aucune facture, dette ni paiement.
// Une seule lecture du budget alimente les tuiles, le détail par lot et le consolidé.
import { useEffect, useMemo, useState } from 'react';
import { DataTable, type DataColumn } from '../ui/data-table';
import { StatCard, StatusBadge } from '../ui/layout';
import { Card, SectionHeading } from '../ui';
import { formatMillimes, paymentAmount } from '../../lib/money';
import { WorkItemsError, workItemsApi } from '../work-items/workItemsApi';

type Coverage = { totalItems: number; pricedItems: number; status: 'no_items' | 'complete' | 'partial' | 'unavailable' };
type BudgetLot = {
  requestId: string; title: string | null; status: string; clientBudgetMillimes: string | null; coverage: Coverage;
  awarded: null | { awardItemId: string; contractorName: string; amountMillimes: string; netChangesMillimes: string; acceptedPriceChanges: number; pendingScopeChanges: number; revisedMillimes: string };
};
export type BudgetSnapshot = {
  projectId: string; nonContractual: true;
  planned: { available: false } | { available: true; approved: boolean; mode: string; referenceDate: string; coverage: { status: string; pricedLines: number; totalLines: number }; totals: { htMinMinor: number | null; htMaxMinor: number | null; ttcMinMinor: number | null; ttcMaxMinor: number | null } };
  awarded: { count: number; amountMillimes: string }; acceptedChanges: { acceptedCount: number; netMillimes: string; plusMillimes: string; minusMillimes: string };
  // Montants explicites uniquement. L’échéancier précontractuel ne constate aucun versement.
  paidMillimes?: string | number | null;
  balanceMillimes?: string | number | null;
  revisedAwardedMillimes: string; situations: { byStatus: Record<string, number>; quantityOnly: true }; lots: BudgetLot[];
};
const COVERAGE: Record<Coverage['status'], { tone: 'success' | 'waiting' | 'problem' | 'neutral'; label: string }> = {
  complete: { tone: 'success', label: 'Chiffré' }, partial: { tone: 'waiting', label: 'Partiel' }, unavailable: { tone: 'problem', label: 'Sans tarif' }, no_items: { tone: 'neutral', label: 'Aucun ouvrage' },
};
const signed = (m: string) => `${BigInt(m) < BigInt(0) ? '−' : BigInt(m) > BigInt(0) ? '+' : ''}${formatMillimes(String(BigInt(m) < BigInt(0) ? -BigInt(m) : m)) || '0 TND'}`;

type BudgetRead = { state: 'loading' | 'forbidden' | 'error'; data: null } | { state: 'ready'; data: BudgetSnapshot };
const loading: BudgetRead = { state: 'loading', data: null };

export function useProjectBudget(projectId: string | null): BudgetRead {
  const [result, setResult] = useState<{ id: string; read: BudgetRead } | null>(null);
  useEffect(() => {
    if (!projectId) { setResult(null); return; }
    let live = true;
    const publish = (read: BudgetRead) => { if (live) setResult({ id: projectId, read }); };
    workItemsApi<BudgetSnapshot>(`/api/projects/budget?project_id=${encodeURIComponent(projectId)}`)
      .then(data => publish(data?.projectId === projectId ? { state: 'ready', data } : { state: 'error', data: null }))
      .catch(e => publish({ state: e instanceof WorkItemsError && (e.status === 403 || e.status === 401) ? 'forbidden' : 'error', data: null }));
    return () => { live = false; };
  }, [projectId]);
  return projectId && result?.id === projectId ? result.read : loading;
}

export default function ProjectBudget({ read }: { read: BudgetRead }) {
  const { state, data } = read;
  const columns = useMemo<DataColumn<BudgetLot>[]>(() => [
    { id: 'lot', header: 'Lot', cell: l => <span className="font-semibold text-ink">{l.title ?? 'Lot'}</span>, sortValue: l => l.title ?? '' },
    { id: 'coverage', header: 'Estimation', cell: l => <StatusBadge tone={COVERAGE[l.coverage.status].tone}>{COVERAGE[l.coverage.status].label}{l.coverage.totalItems ? ` · ${l.coverage.pricedItems}/${l.coverage.totalItems}` : ''}</StatusBadge>, sortValue: l => l.coverage.totalItems ? l.coverage.pricedItems / l.coverage.totalItems : -1 },
    { id: 'awarded', header: 'Attribué', align: 'right', cell: l => l.awarded ? formatMillimes(l.awarded.amountMillimes) : '—', sortValue: l => l.awarded ? Number(l.awarded.amountMillimes) : -1 },
    { id: 'changes', header: 'Modifications', align: 'right', hideBelow: 'md', cell: l => l.awarded && l.awarded.acceptedPriceChanges ? signed(l.awarded.netChangesMillimes) : '—', sortValue: l => l.awarded ? Number(l.awarded.netChangesMillimes) : 0 },
    { id: 'revised', header: 'Attribué révisé', align: 'right', cell: l => l.awarded ? <strong>{formatMillimes(l.awarded.revisedMillimes)}</strong> : '—', sortValue: l => l.awarded ? Number(l.awarded.revisedMillimes) : -1 },
    { id: 'holder', header: 'Titulaire', hideBelow: 'lg', cell: l => l.awarded?.contractorName ?? 'Non attribué' },
  ], []);
  const planned = data?.planned.available ? data.planned : null;
  const range = (min: number | null, max: number | null) => min == null || max == null ? 'Indisponible' : min === max ? formatMillimes(min) : `${formatMillimes(min)} – ${formatMillimes(max)}`;
  return <Card className="space-y-4 p-5 sm:p-6" data-testid="project-budget">
    <SectionHeading title="Budget du chantier" description="Prévu, attribué et modifications acceptées, côte à côte. Information non contractuelle : aucune facture, dette ni paiement n’en découle." />
    {state === 'loading' && <p role="status" className="text-sm text-ink/60">Chargement…</p>}
    {state === 'forbidden' && <p className="text-sm text-ink/60">Le budget est réservé au Client propriétaire et au gestionnaire du chantier.</p>}
    {state === 'error' && <p role="alert" className="text-sm text-red-700">Budget indisponible pour le moment.</p>}
    {state === 'ready' && data && <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Prévu (estimation privée)" value={planned ? range(planned.totals.ttcMinMinor, planned.totals.ttcMaxMinor) : 'Aucune estimation'} hint={planned ? `${planned.approved ? 'Approuvée' : 'Calculée'} · ${planned.coverage.pricedLines}/${planned.coverage.totalLines} lignes chiffrées · TTC` : 'Créez une estimation pour la comparer aux offres'} />
        <StatCard label="Attribué" value={data.awarded.count ? formatMillimes(data.awarded.amountMillimes) : 'Aucun lot attribué'} hint={data.awarded.count ? `${data.awarded.count} lot(s)` : undefined} />
        <StatCard label="Modifications acceptées" value={data.acceptedChanges.acceptedCount ? signed(data.acceptedChanges.netMillimes) : 'Aucune'} hint={data.acceptedChanges.acceptedCount ? `+ ${formatMillimes(data.acceptedChanges.plusMillimes) || '0 TND'} · − ${formatMillimes(data.acceptedChanges.minusMillimes) || '0 TND'}` : undefined} tone={data.acceptedChanges.acceptedCount ? 'waiting' : 'neutral'} />
        <StatCard label="Attribué révisé" value={data.awarded.count ? formatMillimes(data.revisedAwardedMillimes) : '—'} hint="Attribué + modifications acceptées" tone="action" />
      </div>
      <div className="rounded-xl bg-sand p-3 text-sm text-ink" data-testid="budget-payments">
        <dl className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
          <div className="flex gap-2"><dt>Payé</dt><dd className="font-semibold">{paymentAmount(data.paidMillimes)}</dd></div>
          <div className="flex gap-2"><dt>Solde</dt><dd className="font-semibold">{paymentAmount(data.balanceMillimes)}</dd></div>
        </dl>
        <p className="mt-1 text-xs text-ink/70">Une échéance autorisée ne confirme pas un paiement.</p>
      </div>
      <p className="text-xs text-ink/60" data-testid="budget-situations">Situations de travaux : quantités seulement, aucun montant. {Object.entries(data.situations.byStatus).length ? Object.entries(data.situations.byStatus).map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`).join(' · ') : 'Aucune situation.'}</p>
      <DataTable label="Budget par lot" rows={data.lots} columns={columns} rowKey={l => l.requestId} searchText={l => `${l.title ?? ''} ${l.awarded?.contractorName ?? ''}`} initialSort={{ columnId: 'lot', direction: 'asc' }} empty="Aucun lot sur ce chantier." />
    </>}
  </Card>;
}
