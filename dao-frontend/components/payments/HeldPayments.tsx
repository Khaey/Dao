'use client';
// Argent gardé par un intermédiaire (D.A.O., une banque ou un prestataire, selon les Paramètres) : chaque mouvement est confirmé à la main.
// Le Client dépose, l'équipe confirme la réception, l'étape est vérifiée, puis l'équipe confirme que l'Artisan est payé.
import { useState } from 'react';
import Link from 'next/link';
import { Check, CheckCircle2, Landmark } from 'lucide-react';
import { formatMillimes } from '../../lib/money';
import { cn } from '../../lib/utils';
import { StatusBadge, ToolButton, type StatusTone } from '../ui';
import { CopyLine } from './CopyLine';
import { day, Primary, ReasonForm, type Run } from './parts';
import { showRib, type HeldDeposit, type HeldState, type PaymentLot } from './model';

const order: HeldState[] = ['to_deposit', 'declared', 'received', 'ready', 'verified', 'released'];
export const heldState: Record<HeldState, { label: string; tone: StatusTone }> = {
  to_deposit: { label: 'À déposer', tone: 'action' }, declared: { label: 'Dépôt à confirmer', tone: 'waiting' }, received: { label: 'Argent reçu', tone: 'success' },
  ready: { label: 'En vérification', tone: 'waiting' }, verified: { label: 'Artisan à payer', tone: 'action' }, released: { label: 'Artisan payé', tone: 'success' }, returned: { label: 'Rendu au Client', tone: 'neutral' },
};

function Steps({ deposit, holder }: { deposit: HeldDeposit; holder: string }) {
  const at = order.indexOf(deposit.state);
  const steps: Array<[string, number]> = [['Déposé par le Client', 1], [`Reçu par ${holder}`, 2], ['Étape vérifiée', 4], ['Artisan payé', 5]];
  const now = steps.findIndex(([, done]) => at < done);
  return <ol aria-label="Avancement du paiement" className="grid grid-cols-4 gap-1.5 text-xs sm:gap-2 sm:text-sm">{steps.map(([name, done], i) => <li key={name} aria-current={i === now ? 'step' : undefined}
    className={cn('border-t-4 pt-1.5 leading-tight', at >= done ? 'border-deck-green text-ink' : i === now ? 'border-vif font-bold text-ink' : 'border-deck-line text-ink/55')}>{at >= done && <Check size={14} aria-label="Fait :" className="mr-1 inline text-deck-green" />}{name}</li>)}</ol>;
}

export default function HeldPayments({ lot, projectId, busy, run }: { lot: PaymentLot; projectId: string; busy: boolean; run: Run }) {
  const held = lot.held; const [returning, setReturning] = useState(false);
  if (!held) return null;
  const { holder } = held, client = lot.viewerRole === 'client', artisan = lot.viewerRole === 'contractor';
  const current = held.deposits.find(d => !['released', 'returned'].includes(d.state));
  const text = (d: HeldDeposit) => ({
    to_deposit: client ? `Virez ce montant à ${holder.name}, avec la référence ci-dessous. L’Artisan sera payé quand l’étape sera vérifiée.` : `Le Client doit déposer ce montant chez ${holder.name}. Attendez la confirmation avant de commencer.`,
    declared: `Le Client a déclaré son dépôt le ${day(d.at)}. ${holder.name} doit confirmer que l’argent est arrivé.`,
    received: client ? `${holder.name} a reçu votre argent le ${day(d.at)}. L’Artisan peut travailler sur cette étape.` : `${holder.name} a reçu l’argent de cette étape le ${day(d.at)}. Vous pouvez commencer.`,
    ready: 'L’Artisan a terminé. L’équipe D.A.O. contrôle l’étape sur photos.',
    verified: `Étape vérifiée le ${day(d.at)}. ${holder.name} paie maintenant l’Artisan.`, released: '', returned: '' })[d.state];
  return <section aria-label="Argent confié" className="space-y-3 text-sm" data-testid="held-payments">
    <div><h3 className="font-bold text-ink">Argent confié à {holder.name}</h3><p className="mt-0.5 text-xs text-ink/65">Chaque dépôt et chaque paiement est confirmé ici, avec sa date et sa référence.</p></div>
    {current && <article className="space-y-3 rounded-field border border-deck-line border-l-4 border-l-vif p-3.5" data-testid="held-current" aria-label={`Argent confié : ${current.label}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2"><div className="min-w-0"><p className="text-xl font-bold tabular-nums text-ink">{formatMillimes(current.amountMillimes)}</p><p className="break-words text-ink/75">{current.label} · échéance {current.installmentNo}</p></div>
        <StatusBadge vivid tone={heldState[current.state].tone}>{heldState[current.state].label}</StatusBadge></div>
      <Steps deposit={current} holder={holder.name} />
      <p className="text-ink/75">{text(current)}</p>
      {client && current.state === 'to_deposit' && <dl className="divide-y divide-deck-line border-y border-deck-line">
        <CopyLine name="Titulaire du compte" value={holder.accountHolder} copy={holder.accountHolder} />
        <CopyLine name="RIB" value={showRib(holder.rib)} copy={holder.rib} />
        <CopyLine name="Référence à écrire dans le virement" value={current.reference} copy={current.reference} /></dl>}
      {returning ? <ReasonForm title="Pourquoi demandez-vous le retour de l’argent ?" submit="Demander le retour" busy={busy} onCancel={() => setReturning(false)}
        onSubmit={async reason => { if (await run({ action: 'held_return_request', depositId: current.id, reason }, 'Demande envoyée. L’Artisan doit donner son accord.')) setReturning(false); }} />
        : <div className="flex flex-wrap gap-2">
          {client && current.state === 'to_deposit' && <Primary type="button" disabled={busy} onClick={() => void run({ action: 'held_declare', depositId: current.id }, `Dépôt déclaré. ${holder.name} doit le confirmer.`)}><Landmark size={16} aria-hidden="true" />J’ai déposé l’argent</Primary>}
          {artisan && current.state === 'received' && <><Primary type="button" disabled={busy} onClick={() => void run({ action: 'held_ready', depositId: current.id }, 'Étape envoyée à D.A.O. pour vérification.')}><CheckCircle2 size={16} aria-hidden="true" />Étape terminée</Primary>
            <Link href={`/app/carnet/${projectId}`} className="inline-flex min-h-10 items-center px-1 font-semibold text-teal hover:underline">Ajouter des photos</Link></>}
          {client && ['received', 'ready'].includes(current.state) && <ToolButton disabled={busy} onClick={() => setReturning(true)}>Demander le retour de l’argent</ToolButton>}
        </div>}
    </article>}
  </section>;
}
