'use client';
import { type DataColumn, StatusBadge, StatCard, Card, SectionHeading, DataTable } from '../ui';
import { AlertCircle, Wallet } from 'lucide-react';
import Link from 'next/link';
import { secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { BudgetRow, formatTnd } from './shared';
import type { ProjectDetailContext } from './context';

import { isReady } from '../client/CommercialProgress';
import ProjectBudget from '../execution-native/ProjectBudget';
export default function BudgetTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { activeRequests, awardedTotal, budgetWarning, canEdit, commercial, id, isClient, lotName, lotStatus, project, requestCountLabel, toneOf, totalLotBudget } = ctx;
  const commercialReady = isReady(commercial);
  const budgetRows: BudgetRow[] = activeRequests.map((request, index) => ({ request, index }));
  const budgetColumns: DataColumn<BudgetRow>[] = [
    { id: 'lot', header: 'Lot', cell: ({ request, index }) => <span className="block min-w-0"><span className="block font-semibold text-ink">{lotName(request, index)}</span><span className="block text-xs text-ink/60">{request.trade_name ?? 'Métier à préciser'}</span></span>, sortValue: ({ request, index }) => lotName(request, index) },
    { id: 'status', header: 'État', cell: ({ request }) => { const status = lotStatus(request); return <StatusBadge tone={toneOf[status.tone]}>{status.label}</StatusBadge>; }, sortValue: ({ request }) => lotStatus(request).label, hideBelow: 'sm' },
    { id: 'budget', header: 'Budget indicatif', cell: ({ request }) => <span className="tabular-nums">{formatTnd(request.budget_millimes)}</span>, sortValue: ({ request }) => Number(request.budget_millimes ?? -1), align: 'right' },
    ...(isClient && commercialReady && commercial.publications.length ? [{ id: 'awarded', header: 'Montant retenu', cell: ({ request }: BudgetRow) => commercial.byLot[request.id] ? <span className="font-semibold tabular-nums">{formatTnd(commercial.byLot[request.id].agreedMillimes)}</span> : <span className="text-ink/50">—</span>, sortValue: ({ request }: BudgetRow) => commercial.byLot[request.id]?.agreedMillimes ?? -1, align: 'right' as const }] : []),
  ];
  const budgetPanel = <div className="space-y-4">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Budget du projet" value={formatTnd(project.indicative_budget_millimes)} hint="Indicatif, saisi par le Client" />
      <StatCard label="Total des lots" value={formatTnd(totalLotBudget)} hint={requestCountLabel} tone={budgetWarning ? 'waiting' : 'neutral'} />
      {isClient && commercialReady && commercial.publications.length > 0 && <StatCard label="Montant retenu" value={formatTnd(awardedTotal)} hint={`${commercial.awarded}/${commercial.lots} lot${commercial.lots > 1 ? 's' : ''} attribué${commercial.awarded > 1 ? 's' : ''} · non signé`} tone="action" progress={commercial.lots ? commercial.awarded / commercial.lots * 100 : 0} />}
    </div>
    {budgetWarning && <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900"><AlertCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0" /><span>Le total des budgets de lots ({formatTnd(totalLotBudget)}) s’écarte du budget projet ({formatTnd(project.indicative_budget_millimes)}).</span></p>}
    <Card className="p-5 sm:p-6"><SectionHeading title="Budget par lot" description="Montants indicatifs en TND. Rien ici ne déclenche de paiement, de facture ou d’engagement." action={isClient || canEdit ? <Link href={`/app/projects/${id}/estimate`} className={secondaryAction}><Wallet size={15} aria-hidden="true" />Budget prévisionnel détaillé</Link> : undefined} />
      <div className="mt-5"><DataTable label="Budget par lot" rows={budgetRows} columns={budgetColumns} rowKey={row => row.request.id} empty={<p className="py-6 text-center text-sm text-ink/60">Aucun lot actif : ajoutez un lot dans Travaux.</p>} /></div>
    </Card>
  </div>;
  return (
    <div className="space-y-4">{budgetPanel}{(isClient || canEdit) && <ProjectBudget projectId={id} />}</div>
  );
}
