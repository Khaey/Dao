'use client';

// #619 C6 — Budget consolidé : prévu (estimation privée), attribué, modifications nettes acceptées, situations.
// Cartes pour la synthèse, tableau pour la gestion par lot. Informatif : aucune facture, dette ni paiement.
// Une seule lecture du budget alimente les tuiles, le détail par lot et le consolidé.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Calculator, Coins, FilePen, Layers } from 'lucide-react';
import SummaryTile, { summaryGrid } from '../project-tabs/SummaryTile';
import { DataTable, type DataColumn } from '../ui/data-table';
import { StatusBadge } from '../ui/layout';
import { Card, SectionHeading } from '../ui';
import { lotIcon } from '../ui/lot-icon';
import { situationStatus } from './work-situation-model';
import { balanceParts } from '../../../dao-backend/src/project-journey/balance';
import { formatMillimes, paymentAmount } from '../../lib/money';
import { overpaidNet } from '../payments/balance';
import type { MoneySummary } from '../payments/model';
import { WorkItemsError, workItemsApi } from '../work-items/workItemsApi';
import { missingBudgetExplanation } from './budget-indicators';

type Coverage = { totalItems: number; pricedItems: number; status: 'no_items' | 'complete' | 'partial' | 'unavailable' };
type BudgetLot = {
  requestId: string; title: string | null; status: string; clientBudgetMillimes: string | null; coverage: Coverage;
  awarded: null | { awardItemId: string; contractorName: string; amountMillimes: string; netChangesMillimes: string; acceptedPriceChanges: number; pendingScopeChanges: number; revisedMillimes: string };
  payments?: MoneySummary | null;
};
export type BudgetSnapshot = {
  projectId: string; nonContractual: true;
  planned: { available: false } | { available: true; approved: boolean; mode: string; referenceDate: string; coverage: { status: string; pricedLines: number; totalLines: number }; totals: { htMinMinor: number | null; htMaxMinor: number | null; ttcMinMinor: number | null; ttcMaxMinor: number | null; daoEstimatedLines?: number } };
  awarded: { count: number; amountMillimes: string }; acceptedChanges: { acceptedCount: number; netMillimes: string; plusMillimes: string; minusMillimes: string };
  /** #850 : rapprochement des versements déclarés. Absent d'un budget sans suivi (démonstration). */
  payments?: { lots: number; completeLots: number; confirmedMillimes: string; advanceMillimes: string; pendingMillimes: string; pendingCount: number; disputedMillimes: string; disputedCount: number; maxBalanceMillimes: string; cancelledAwardsMillimes: string };
  // Montants explicites uniquement, null tant que l'historique n'est pas complet. L’échéancier précontractuel ne constate aucun versement.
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

export function useProjectBudget(projectId: string | null): BudgetRead & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ id: string; read: BudgetRead } | null>(null);
  useEffect(() => {
    if (!projectId) { setResult(null); return; }
    let live = true;
    const publish = (read: BudgetRead) => { if (live) setResult({ id: projectId, read }); };
    workItemsApi<BudgetSnapshot>(`/api/projects/budget?project_id=${encodeURIComponent(projectId)}`)
      .then(data => publish(data?.projectId === projectId ? { state: 'ready', data } : { state: 'error', data: null }))
      .catch(e => publish({ state: e instanceof WorkItemsError && (e.status === 403 || e.status === 401) ? 'forbidden' : 'error', data: null }));
    return () => { live = false; };
  }, [projectId, attempt]);
  return { ...(projectId && result?.id === projectId ? result.read : loading), retry: () => { setResult(null); setAttempt(n => n + 1); } };
}

export default function ProjectBudget({ read }: { read: BudgetRead & { retry?: () => void } }) {
  const { state, data } = read;
  const payments = data?.payments;
  const tracked = Boolean(payments);
  const parts = payments ? balanceParts((data?.lots ?? []).flatMap(l => l.payments ? [l.payments.balanceMillimes] : [])) : null;
  const columns = useMemo<DataColumn<BudgetLot>[]>(() => [
    { id: 'lot', header: 'Lot', cell: l => { const [Icon, color] = lotIcon(l.title ?? ''); return <span className="flex items-center gap-2.5 font-semibold text-ink"><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} />{l.title ?? 'Lot'}</span>; }, sortValue: l => l.title ?? '' },
    { id: 'coverage', header: 'Estimation', stackLabel: 'Estimation', cell: l => <StatusBadge vivid tone={COVERAGE[l.coverage.status].tone}>{COVERAGE[l.coverage.status].label}{l.coverage.totalItems ? ` · ${l.coverage.pricedItems}/${l.coverage.totalItems}` : ''}</StatusBadge>, sortValue: l => l.coverage.totalItems ? l.coverage.pricedItems / l.coverage.totalItems : -1 },
    { id: 'awarded', header: 'Attribué', stackLabel: 'Attribué', align: 'right', cell: l => l.awarded ? formatMillimes(l.awarded.amountMillimes) : '—', sortValue: l => l.awarded ? Number(l.awarded.amountMillimes) : -1 },
    { id: 'changes', header: 'Modifications', align: 'right', hideBelow: 'md', cell: l => l.awarded && l.awarded.acceptedPriceChanges ? signed(l.awarded.netChangesMillimes) : '—', sortValue: l => l.awarded ? Number(l.awarded.netChangesMillimes) : 0 },
    { id: 'revised', header: 'Attribué révisé', stackLabel: 'Révisé', align: 'right', cell: l => l.awarded ? <strong>{formatMillimes(l.awarded.revisedMillimes)}</strong> : '—', sortValue: l => l.awarded ? Number(l.awarded.revisedMillimes) : -1 },
    ...(tracked ? [
      { id: 'paid', header: 'Payé et confirmé', stackLabel: 'Payé', align: 'right' as const, cell: (l: BudgetLot) => !l.payments ? '—' : l.payments.paidMillimes === null && l.payments.confirmedCount === 0 ? 'À préciser' : formatMillimes(l.payments.confirmedMillimes), sortValue: (l: BudgetLot) => l.payments ? Number(l.payments.confirmedMillimes) : -1 },
      { id: 'balance', header: 'Reste à payer', stackLabel: 'Reste', align: 'right' as const, cell: (l: BudgetLot) => !l.payments ? '—' : l.payments.balanceMillimes === null ? 'À préciser' : l.payments.balanceMillimes.startsWith('-') ? `${formatMillimes(l.payments.balanceMillimes.slice(1))} versés en plus` : formatMillimes(l.payments.balanceMillimes), sortValue: (l: BudgetLot) => l.payments?.balanceMillimes == null ? null : Number(l.payments.balanceMillimes) },
    ] : []),
    { id: 'holder', header: 'Titulaire', hideBelow: 'lg', cell: l => l.awarded?.contractorName ?? 'Non attribué' },
  ], [tracked]);
  const planned = data?.planned.available ? data.planned : null;
  const explanation = data ? missingBudgetExplanation(data.planned.available, data.awarded.count > 0) : [];
  const range = (min: number | null, max: number | null) => min == null || max == null ? 'Indisponible' : min === max ? formatMillimes(min) : `${formatMillimes(min).replace(/\sTND$/, '')} – ${formatMillimes(max)}`;
  return <Card className="space-y-4 p-5 sm:p-6" data-testid="project-budget">
    <SectionHeading title="Budget du chantier" description="Prévu, attribué et modifications acceptées, côte à côte. Information non contractuelle : aucune facture, dette ni paiement n’en découle." />
    {state === 'loading' && <p role="status" className="text-sm text-ink/60">Chargement…</p>}
    {state === 'forbidden' && <p className="text-sm text-ink/60">Le budget est réservé au Client propriétaire et au gestionnaire du chantier.</p>}
    {state === 'error' && <div><p role="alert" className="text-sm text-red-700">Budget indisponible pour le moment.</p>{read.retry && <button type="button" className="mt-2 text-sm font-semibold text-teal underline" onClick={read.retry}>Réessayer</button>}</div>}
    {state === 'ready' && data && <>
      <div className={summaryGrid} data-testid="project-budget-tiles">
        <SummaryTile mobileReadable icon={<Calculator size={20} />} label="Prévu (estimation privée)" mobileLabel="Prévu" value={planned ? range(planned.totals.ttcMinMinor, planned.totals.ttcMaxMinor) : '—'} hint={planned ? `${planned.approved ? 'Approuvée' : 'Calculée'} · ${planned.coverage.pricedLines}/${planned.coverage.totalLines} lignes chiffrées · TTC${planned.totals.daoEstimatedLines ? ' · prix estimés par D.A.O.' : ''}` : null} />
        <SummaryTile mobileReadable icon={<Layers size={20} />} label="Attribué" value={data.awarded.count ? formatMillimes(data.awarded.amountMillimes) : '—'} hint={data.awarded.count ? `${data.awarded.count} lot(s)` : null} />
        <SummaryTile mobileReadable icon={<FilePen size={20} />} label={data.acceptedChanges.acceptedCount ? 'Modifications acceptées' : 'modification acceptée'} mobileLabel="Modifs." value={data.acceptedChanges.acceptedCount ? signed(data.acceptedChanges.netMillimes) : 'Aucune'} hint={data.acceptedChanges.acceptedCount ? `+ ${formatMillimes(data.acceptedChanges.plusMillimes) || '0 TND'} · − ${formatMillimes(data.acceptedChanges.minusMillimes) || '0 TND'}` : null} />
        <SummaryTile mobileReadable icon={<Coins size={20} />} label="Attribué révisé" mobileLabel="Révisé" value={data.awarded.count ? formatMillimes(data.revisedAwardedMillimes) : '—'} hint={data.awarded.count ? "Attribué + modifications acceptées" : null} />
      </div>
      {explanation.length > 0 && <p className="text-sm text-ink/75" data-testid="budget-missing-explanation">{explanation.map((text, index) => <span key={text}>{index ? ' ' : ''}{text}</span>)}</p>}
      <div className="rounded-xl bg-sand p-3 text-sm text-ink" data-testid="budget-payments">
        <dl className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
          <div className="flex gap-2"><dt>Payé</dt><dd className="font-semibold">{payments && data.paidMillimes == null ? 'À préciser' : paymentAmount(data.paidMillimes)}</dd></div>
          <div className="flex gap-2"><dt>Reste à payer</dt><dd className="font-semibold">{parts ? formatMillimes(parts.remainingMillimes) : payments && data.balanceMillimes == null ? 'À préciser' : paymentAmount(data.balanceMillimes)}</dd></div>
          {parts && parts.overpaidMillimes !== '0' && <><div className="flex gap-2"><dt>Versé en trop</dt><dd className="font-semibold">{formatMillimes(parts.overpaidMillimes)}</dd></div><div className="flex gap-2"><dt>Solde net</dt><dd className="font-semibold">{overpaidNet(parts)}</dd></div></>}
        </dl>
        {payments && payments.lots > 0 && <ul className="mt-2 space-y-0.5 text-sm text-ink/80" data-testid="budget-reconciliation">
          {data.paidMillimes == null && <li>Confirmé à ce jour : {formatMillimes(payments.confirmedMillimes)}. Historique complet sur {payments.completeLots}/{payments.lots} lot{payments.lots > 1 ? 's' : ''}.</li>}
          {payments.pendingCount > 0 && <li>Noté, à confirmer par l’Artisan : {formatMillimes(payments.pendingMillimes)}.</li>}
          {payments.disputedCount > 0 && <li>Contesté, non compté : {formatMillimes(payments.disputedMillimes)}.</li>}
          {payments.cancelledAwardsMillimes !== '0' && <li>Versé sur des attributions annulées, hors solde : {formatMillimes(payments.cancelledAwardsMillimes)}.</li>}
        </ul>}
        {payments && payments.lots > 0 && <Link href={`/app/native-execution/${data.projectId}?section=versements`} className="mt-1 inline-flex min-h-10 items-center text-sm font-semibold text-teal hover:underline">Paiements et justificatifs →</Link>}
        <p className="mt-1 text-xs text-ink/70">Une échéance autorisée ne confirme pas un paiement.</p>
      </div>
      <p className="text-xs text-ink/60" data-testid="budget-situations">Situations de travaux : quantités seulement, aucun montant. {Object.entries(data.situations.byStatus).length ? Object.entries(data.situations.byStatus).map(([k, n]) => `${((situationStatus as Record<string, string>)[k] ?? k.replace(/_/g, ' '))} : ${n}`).join(' · ') : 'Aucune situation.'}</p>
      <DataTable label="Budget par lot" rows={data.lots} columns={columns} rowKey={l => l.requestId} deck searchText={l => `${l.title ?? ''} ${l.awarded?.contractorName ?? ''}`} initialSort={{ columnId: 'lot', direction: 'asc' }} empty="Aucun lot sur ce chantier." />
    </>}
  </Card>;
}
