'use client';
import { type DataColumn, StatusBadge, Card, SectionHeading, DataTable } from '../ui';
import { AlertCircle, AlertTriangle, Coins, Layers, Network, Wallet } from 'lucide-react';
import { lotIcon } from '../ui/lot-icon';
import SummaryTile, { summaryGrid } from './SummaryTile';
import Link from 'next/link';
import { secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { BudgetRow, formatTnd } from './shared';
import type { ProjectDetailContext } from './context';

import { isReady } from '../client/CommercialProgress';
import ProjectBudget, { useProjectBudget } from '../execution-native/ProjectBudget';
import GlobalCost, { useDirectSpend } from '../supply/GlobalCost';
import { SupplyCard } from '../supply/BuyerPages';
import HolderLotFinances from './HolderLotFinances';
export default function BudgetTab({ ctx }: { ctx: ProjectDetailContext }) {
  const { activeRequests, budgetWarning, canEdit, commercial, id, isClient, lotName, lotStatus, project, requestCountLabel, toneOf, totalLotBudget } = ctx;
  // Le rôle concerne ce chantier. L’API Budget vérifie elle-même chaque lecture.
  const viewer = ctx.trackedDecisions.view;
  const manager = viewer?.projectId === id && viewer?.viewerRole === 'manager';
  const canRead = isClient || manager;
  const read = useProjectBudget(canRead ? id : null);
  const snapshot = read.data;
  const spend = useDirectSpend(isClient ? id : null);
  if (!canRead) return <HolderLotFinances projectId={id} />;
  const lots = new Map(snapshot?.lots.map(lot => [lot.requestId, lot]));
  const budgetRows: BudgetRow[] = activeRequests.map((request, index) => ({ request, index }));
  const agreedOf = (request: BudgetRow['request']) => {
    const amount = lots.get(request.id)?.awarded?.amountMillimes;
    return amount == null ? null : Number(amount);
  };
  const gapOf = (request: BudgetRow['request']) => {
    const agreed = agreedOf(request);
    const budget = lots.get(request.id)?.clientBudgetMillimes;
    return agreed === null || budget == null ? null : agreed - Number(budget);
  };
  const money = (value: number | null) => value === null ? <span className="text-ink/50">—</span> : <span className="whitespace-nowrap tabular-nums">{formatTnd(value)}</span>;
  const showAwarded = snapshot && (snapshot.awarded.count > 0 || (isClient && isReady(commercial) && commercial.publications.length > 0));
  const budgetColumns: DataColumn<BudgetRow>[] = [
    { id: 'lot', header: 'Lot', cell: ({ request, index }) => { const [Icon, color] = lotIcon(lotName(request, index)); return <span className="flex items-center gap-2.5"><Icon size={18} aria-hidden="true" className="flex-none" style={{ color }} /><span className="block min-w-0"><span className="block font-semibold text-ink">{lotName(request, index)}</span><span className="block text-xs text-ink/60">{request.trade_name ?? 'Métier à préciser'}</span>{ctx.workItems.state === 'ready' && ctx.workLots.get(request.id)?.items.length === 0 && <span className="block text-xs text-ink/65">Aucun ouvrage détaillé</span>}</span></span>; }, sortValue: ({ request, index }) => lotName(request, index) },
    { id: 'budget', header: 'Budget saisi', stackLabel: 'Budget', cell: ({ request }) => <span className="whitespace-nowrap tabular-nums">{formatTnd(request.budget_millimes)}</span>, sortValue: ({ request }) => Number(request.budget_millimes ?? -1), align: 'right', width: '6.5rem' },
    ...(showAwarded ? [
      { id: 'awarded', header: 'Attribué', stackLabel: 'Attribué', cell: ({ request }: BudgetRow) => money(agreedOf(request)), sortValue: ({ request }: BudgetRow) => agreedOf(request) ?? -1, align: 'right' as const, width: '6.5rem' },
      { id: 'gap', header: 'Écart', stackLabel: 'Écart', cell: ({ request }: BudgetRow) => { const gap = gapOf(request); return gap === null ? money(null) : <span className={`whitespace-nowrap font-semibold tabular-nums ${gap > 0 ? 'text-red-700' : 'text-deck-green'}`}>{gap > 0 ? '+' : ''}{formatTnd(gap)}</span>; }, sortValue: ({ request }: BudgetRow) => gapOf(request) ?? 0, align: 'right' as const, width: '6.5rem' },
    ] : []),
    { id: 'status', header: 'Statut', cell: ({ request }) => { const status = lotStatus(request); return <StatusBadge vivid tone={lots.get(request.id)?.awarded ? 'success' : toneOf[status.tone]}>{status.label}</StatusBadge>; }, sortValue: ({ request }) => lotStatus(request).label, hideBelow: 'sm' },
  ];
  const awardedCount = snapshot?.awarded.count ?? 0;
  const toAward = snapshot ? activeRequests.filter(request => !lots.get(request.id)?.awarded).length : null;
  // Un budget de lot absent ne représente pas zéro. Éviter un écart partiel ou fictif.
  const gaps = activeRequests.map(gapOf).filter((value): value is number => value !== null);
  const awardedGap = awardedCount > 0 && gaps.length === awardedCount ? gaps.reduce((sum, value) => sum + value, 0) : null;
  const budgetPanel = <div className="space-y-4">
    {spend && snapshot ? <GlobalCost contracts={Number(snapshot.revisedAwardedMillimes)} lots={snapshot.awarded.count} spend={spend} planned={project.indicative_budget_millimes == null ? null : Number(project.indicative_budget_millimes)} /> : <div className={summaryGrid} data-testid="budget-tiles">
      <SummaryTile icon={<Coins size={20} />} value={formatTnd(project.indicative_budget_millimes)} label="Budget projet" mobileLabel="Budget" hint={`Total des lots : ${formatTnd(totalLotBudget)}`} />
      <SummaryTile icon={<Layers size={20} />} testId="budget-awarded" value={showAwarded ? formatTnd(Number(snapshot.awarded.amountMillimes)) : '—'} label="Montant attribué" mobileLabel="Attribué" hint={showAwarded ? `${awardedCount}/${activeRequests.length} lot${activeRequests.length > 1 ? 's' : ''}` : null} />
      <SummaryTile icon={<AlertTriangle size={20} />} testId="budget-gap" value={awardedGap === null ? '—' : `${awardedGap > 0 ? '+' : ''}${formatTnd(awardedGap)}`} label="Écart attribué / budget saisi" mobileLabel="Écart" />
      <SummaryTile icon={<Network size={20} />} value={toAward === null ? requestCountLabel : String(toAward)} label={toAward === null ? 'lots' : toAward > 1 ? 'lots à attribuer' : 'lot à attribuer'} />
    </div>}
    {isClient && <SupplyCard projectId={id} />}
    {budgetWarning && <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900"><AlertCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0" /><span>Le total des budgets de lots ({formatTnd(totalLotBudget)}) s’écarte du budget projet ({formatTnd(project.indicative_budget_millimes)}).</span></p>}
    <Card className="p-3.5 sm:p-6"><SectionHeading title="Budget par lot" description={`${budgetRows.filter(({ request }) => request.budget_millimes != null).length}/${budgetRows.length} lots avec budget saisi. Montants indicatifs en TND. Rien ici ne déclenche de paiement, de facture ou d’engagement.`} action={isClient || canEdit ? <Link href={`/app/projects/${id}/estimate`} className={secondaryAction}><Wallet size={15} aria-hidden="true" />Budget prévisionnel détaillé</Link> : undefined} />
      <div className="mt-5"><DataTable label="Budget par lot" rows={budgetRows} columns={budgetColumns} rowKey={row => row.request.id} deck empty={<p className="py-6 text-center text-sm text-ink/60">Aucun lot actif : ajoutez un lot dans Travaux.</p>} /></div>
    </Card>
  </div>;
  return (
    <div className="space-y-4">{budgetPanel}{canRead && <ProjectBudget key={id} read={read} />}<Link href={`/app/projects/${id}/rapport`} className={secondaryAction}>Rapport de situation de la semaine</Link></div>
  );
}
