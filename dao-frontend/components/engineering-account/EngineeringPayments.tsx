'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCheck, Clock, Wallet } from 'lucide-react';
import ProjectHero from '../project-tabs/ProjectHero';
import SummaryTile from '../project-tabs/SummaryTile';
import { Card, ToolButton, type StatusTone } from '../ui';
import { feeReceived, feeToConfirm, readFees, type EngineeringFee } from '../../lib/engineering-fees';
import { formatMillimes } from '../../lib/money';
import FeeCard from './FeeCard';

const total = (values: number[]) => formatMillimes(values.reduce((all, value) => all + value, 0));
const stateOf = (fee: EngineeringFee): [string, StatusTone] => feeToConfirm(fee).length ? ['Paiement à confirmer', 'waiting'] : fee.status === 'active' ? ['Mission en cours', 'success'] : ['Mission arrêtée', 'neutral'];

/** « Mes paiements » de l'architecte : ce que ses Clients ont noté, à confirmer d'un geste. */
export default function EngineeringPayments() {
  const [fees, setFees] = useState<EngineeringFee[] | null>(null); const [error, setError] = useState('');
  const load = useCallback(async () => { try { setFees(await readFees()); setError(''); } catch (problem) { setError((problem as Error).message); } }, []);
  useEffect(() => { void load(); }, [load]);
  const ready = Boolean(fees);
  useEffect(() => { if (ready && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [ready]);
  const agreed = (fees ?? []).filter(fee => fee.offer?.state === 'accepted').sort((a, b) => feeToConfirm(b).length - feeToConfirm(a).length);
  const left = agreed.filter(fee => fee.offer!.kind === 'fixed' && fee.status === 'active').map(fee => Number(fee.offer!.amountMillimes) - feeReceived(fee));
  return <section className="space-y-3.5" aria-labelledby="payments-title"><ProjectHero slim as="h1" titleId="payments-title" photo="/simulateur/plans.webp" title="Mes paiements">Vos prix acceptés et ce que vos Clients ont payé.</ProjectHero>
    {error && <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></Card>}
    {!fees ? !error && <div aria-busy="true"><p role="status" className="sr-only">Chargement de vos paiements…</p><div className="h-40 animate-pulse rounded-panel bg-black/[0.06]" /></div>
      : agreed.length ? <><div className="grid grid-cols-3 gap-2 lg:gap-3.5"><SummaryTile icon={<CheckCheck size={20} />} value={total(agreed.map(feeReceived))} label="Reçu" mobileLabel="Reçu" /><SummaryTile icon={<Clock size={20} />} value={total(agreed.flatMap(fee => feeToConfirm(fee).map(payment => Number(payment.amountMillimes))))} label="À confirmer" mobileLabel="À confirmer" /><SummaryTile icon={<Wallet size={20} />} value={total(left)} label="Reste à recevoir" mobileLabel="Reste" /></div>
        {agreed.map(fee => <FeeCard key={fee.mandateId} fee={fee} role="architect" state={stateOf(fee)} onChanged={load} />)}</>
      : <Card className="p-4"><p className="text-sm text-ink/75">Aucun prix accepté pour le moment. Quand un Client accepte votre prix, ses paiements arrivent ici.</p></Card>}
  </section>;
}
