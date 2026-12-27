'use client';
// #850 — Synthèse du chantier : engagé, payé et confirmé, reste à confirmer, solde. Mêmes droits que l'écran Versements ;
// rien n'est affiché si la personne n'est pas partie à un lot. Une lecture en échec est dite, jamais confondue avec « aucun versement ».
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { formatMillimes } from '../../lib/money';
import { balanceParts } from '../../../dao-backend/src/project-journey/balance';
import { WorkItemsError, workItemsApi } from '../work-items/workItemsApi';
import { overpaidNet } from './balance';
import { lotNeedsAnswer, paymentTotals, type PaymentsSnapshot } from './model';

export default function PaymentsSummary({ projectId, className }: { projectId: string; className?: string }) {
  const [data, setData] = useState<PaymentsSnapshot | null>(null);
  const [failed, setFailed] = useState(false); const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  useEffect(() => {
    let live = true;
    setData(null); setFailed(false);
    workItemsApi<PaymentsSnapshot>(`/api/projects/payments?project_id=${encodeURIComponent(projectId)}`).then(d => { if (live) setData(d); }).catch(cause => { if (live) setFailed(!(cause instanceof WorkItemsError && [401, 403].includes(cause.status))); });
    return () => { live = false; };
  }, [projectId, attempt]);
  if (failed) return <section aria-labelledby="money-title" className={className} data-testid="today-money-error">
    <h2 id="money-title" className="text-xl font-bold text-ink">Argent du chantier</h2>
    <p role="status" className="mt-2 text-sm text-ink">Les versements n’ont pas pu être chargés.</p>
    <button type="button" onClick={retry} className="min-h-11 text-sm font-semibold text-teal hover:underline">Réessayer</button>
  </section>;
  if (!data?.lots.length) return null;
  const t = paymentTotals(data.lots);
  const parts = balanceParts(data.lots.filter(lot => lot.active).map(lot => lot.summary.balanceMillimes));
  const over = parts !== null && parts.overpaidMillimes !== '0';
  const answers = data.lots.filter(lotNeedsAnswer).length;
  const rows: [string, string][] = [
    ['Engagé', formatMillimes(t.revisedMillimes)],
    ['Payé et confirmé', t.known || t.confirmedMillimes !== '0' ? formatMillimes(t.confirmedMillimes) : 'À préciser'],
    ...(t.pendingCount ? [['Déclaré, à confirmer', formatMillimes(t.pendingMillimes)] as [string, string]] : []),
    ...(t.disputedCount ? [['Contesté', formatMillimes(t.disputedMillimes)] as [string, string]] : []),
    ['Reste à payer', parts ? formatMillimes(parts.remainingMillimes) : 'À préciser'],
    ...(over ? [['Versé en trop', formatMillimes(parts!.overpaidMillimes)], ['Solde net', overpaidNet(parts!)]] as [string, string][] : []),
  ];
  return <section aria-labelledby="money-title" className={className} data-testid="today-money">
    <div className="flex items-baseline justify-between gap-3"><h2 id="money-title" className="text-xl font-bold text-ink">Argent du chantier</h2>
      <Link href={`/app/native-execution/${projectId}?section=versements`} className="shrink-0 text-sm font-semibold text-teal hover:underline">Versements →</Link></div>
    <dl className="mt-2 divide-y divide-black/[0.06] text-sm">{rows.map(([name, value], i) => <div key={name} className="flex items-baseline justify-between gap-3 py-2"><dt className="text-black/60">{name}</dt><dd className={`text-right font-bold tabular-nums text-ink ${name === 'Reste à payer' ? 'text-base' : ''}`}>{value}</dd></div>)}</dl>
    {answers > 0 && <p className="mt-1 text-sm font-semibold text-ink">{answers > 1 ? `${answers} lots attendent votre réponse.` : '1 lot attend votre réponse.'}</p>}
    <p className="mt-2 text-xs text-black/55">{t.known ? '' : `Historique complet sur ${t.complete}/${t.lots} lot${t.lots > 1 ? 's' : ''}. `}Suivi déclaratif : ce montant n’est pas une somme exigible.</p>
  </section>;
}
