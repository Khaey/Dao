'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { formatMillimes } from '../../lib/money';
import { Card, SectionHeading } from '../ui';
import { WorkItemsError, workItemsApi } from '../work-items/workItemsApi';
import { historyState, type PaymentsSnapshot, type PaymentLot } from '../payments/model';
import { holderSummary } from './holder-summary';


type Read = { projectId: string; state: 'ready'; lots: PaymentLot[] } |
  { projectId: string; state: 'forbidden' | 'error' };

export default function HolderLotFinances({ projectId }: { projectId: string }) {
  const [read, setRead] = useState<Read | null>(null);
  useEffect(() => {
    let live = true;
    void workItemsApi<PaymentsSnapshot>('/api/projects/payments?project_id=' + encodeURIComponent(projectId))
      .then(data => {
        if (data.projectId !== projectId || !Array.isArray(data.lots)) throw new Error('Lecture indisponible.');
        // Le serveur limite déjà les lots aux parties. Une réponse de tiers ou d’observateur
        // ne doit jamais alimenter cette vue destinée au titulaire.
        const lots = data.lots.filter(lot => lot.viewerRole === 'contractor' && lot.summary);
        if (live) setRead({ projectId, state: 'ready', lots });
      })
      .catch(error => {
        if (live) setRead({ projectId, state: error instanceof WorkItemsError && [401, 403].includes(error.status) ? 'forbidden' : 'error' });
      });
    return () => { live = false; };
  }, [projectId]);
  const current = read?.projectId === projectId ? read : null;
  return <Card className="space-y-4 p-5 sm:p-6" data-testid="holder-lot-finances">
    <SectionHeading title="Finances de mes lots" description="Lecture des montants de chaque attribution dont vous êtes titulaire." />
    {!current && <p role="status">Chargement…</p>}
    {current?.state === 'forbidden' && <p role="status">Aucun lot attribué accessible avec votre accès.</p>}
    {current?.state === 'error' && <p role="alert">Paiements indisponibles pour le moment.</p>}
    {current?.state === 'ready' && (current.lots.length ? current.lots.map(lot => {
      const s = lot.summary;
      const display = holderSummary(s);
      const amount = (value: string | null) => value === null ? 'À préciser' : formatMillimes(value);
      const rows: Array<[string, string, number?]> = [
        ['Montant attribué', amount(s.agreedMillimes)],
        ['Modifications acceptées', s.acceptedChanges ? amount(s.netChangesMillimes) : 'Aucune', s.acceptedChanges],
        ['Attribué révisé', amount(s.revisedMillimes)],
        ['Confirmé à ce jour', amount(s.confirmedMillimes), s.confirmedCount],
        ['Avances confirmées', amount(s.advanceMillimes)],
        ['Règlements confirmés', amount(s.settlementMillimes)],
        ['En attente', amount(s.pendingMillimes), s.pendingCount],
        ['Contesté', amount(s.disputedMillimes), s.disputedCount],
        ['Historique', historyState[s.history.state].label],
        ['Payé', amount(display.paid)],
        ['Reste à payer', display.balance !== null && display.balance.startsWith('-') ? '0 TND' : amount(display.balance)],
        ...(display.overpaid ? [['Versé en trop', amount(display.overpaid)] as [string, string]] : []),
      ];
      return <section key={lot.awardItemId} className="rounded-xl border border-deck-line p-4" data-testid="holder-lot" aria-label={lot.title ?? 'Lot attribué'}>
        <h3 className="font-semibold text-ink">{lot.title ?? 'Lot attribué'}</h3>
        <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {rows.map(([label, value, count]) => <div key={label} className="flex flex-wrap justify-between gap-2 text-sm"><dt>{label}{count !== undefined && <span className="ms-1 text-ink/60">({count})</span>}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}
        </dl>
        <Link href={'/app/native-execution/' + encodeURIComponent(projectId) + '?section=versements'} className="mt-3 inline-flex min-h-11 items-center font-semibold text-teal hover:underline">Paiements et justificatifs →</Link>
      </section>;
    }) : <p>Aucun lot attribué accessible avec votre accès.</p>)}
  </Card>;
}
