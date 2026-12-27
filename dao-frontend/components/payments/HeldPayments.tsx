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
import { day, field, label, Primary, ReasonForm, type Run } from './parts';
import { heldOpen, showRib, validRib, type HeldDeposit, type HeldState, type PaymentLot } from './model';

export const heldState: Record<HeldState, { label: string; tone: StatusTone }> = {
  covered: { label: 'Déjà payée', tone: 'success' }, to_deposit: { label: 'À déposer', tone: 'action' }, declared: { label: 'Dépôt à confirmer', tone: 'waiting' }, received: { label: 'Argent reçu', tone: 'success' },
  ready: { label: 'En vérification', tone: 'waiting' }, to_fix: { label: 'À corriger', tone: 'problem' }, verified: { label: 'Artisan à payer', tone: 'action' }, released: { label: 'Artisan payé', tone: 'success' },
};
const done: Record<HeldState, number> = { covered: 4, to_deposit: 0, declared: 1, received: 2, ready: 2, to_fix: 2, verified: 3, released: 4 };
const events: Record<string, string> = { declared: 'Dépôt déclaré', received: 'Argent reçu', ready: 'Étape terminée', to_fix: 'Correction demandée', verified: 'Étape vérifiée', released: 'Artisan payé', return_requested: 'Retour demandé', return_accepted: 'Retour accepté', return_refused: 'Retour refusé' };

function Steps({ deposit, holder }: { deposit: HeldDeposit; holder: string }) {
  const at = done[deposit.state], names = ['Déposé par le Client', `Reçu par ${holder}`, deposit.kind === 'advance' ? 'Avance demandée' : 'Étape vérifiée', 'Artisan payé'];
  return <ol aria-label="Avancement du paiement" className="grid grid-cols-4 gap-1.5 text-xs sm:gap-2 sm:text-sm">{names.map((name, i) => <li key={name} aria-current={i === at ? 'step' : undefined}
    className={cn('border-t-4 pt-1.5 leading-tight', i < at ? 'border-deck-green text-ink' : i > at ? 'border-deck-line text-ink/55' : deposit.state === 'to_fix' ? 'border-red-600 font-bold text-red-700' : 'border-vif font-bold text-ink')}>{i < at && <Check size={14} aria-label="Fait :" className="mr-1 inline text-deck-green" />}{name}</li>)}</ol>;
}

/** L'Artisan dit où il veut être payé : son dernier RIB est déjà rempli. */
function ReadyForm({ lot, deposit, busy, run, onClose }: { lot: PaymentLot; deposit: HeldDeposit; busy: boolean; run: Run; onClose: () => void }) {
  const [holder, setHolder] = useState(lot.lastAccount?.holder ?? ''), [rib, setRib] = useState(lot.lastAccount ? showRib(lot.lastAccount.rib) : '');
  const ok = holder.trim().length >= 2 && validRib(rib), advance = deposit.kind === 'advance';
  return <form className="space-y-3" aria-label="Où être payé" onSubmit={async e => { e.preventDefault(); if (!ok || busy) return;
    if (await run({ action: 'held_ready', depositId: deposit.id, accountHolder: holder.trim(), rib: rib.replace(/\s/g, '') }, advance ? 'Avance demandée. L’équipe D.A.O. est prévenue.' : 'Étape envoyée à D.A.O. pour vérification.')) onClose(); }}>
    <div className="grid gap-3 sm:grid-cols-2"><label className={label}>Titulaire du compte<input className={field} maxLength={120} autoComplete="name" value={holder} disabled={busy} onChange={e => setHolder(e.target.value)} /></label>
      <label className={label}>RIB (20 chiffres)<input className={cn(field, 'tabular-nums')} inputMode="numeric" autoComplete="off" maxLength={30} value={rib} disabled={busy} aria-invalid={rib !== '' && !validRib(rib)} onChange={e => setRib(e.target.value)} /></label></div>
    <div className="flex flex-wrap gap-2"><Primary type="submit" disabled={busy || !ok}>{advance ? 'Demander l’avance' : 'Envoyer pour vérification'}</Primary><ToolButton disabled={busy} onClick={onClose}>Annuler</ToolButton></div>
  </form>;
}

function HeldCard({ lot, deposit: d, projectId, busy, run }: { lot: PaymentLot; deposit: HeldDeposit; projectId: string; busy: boolean; run: Run }) {
  const [form, setForm] = useState<'ready' | 'return' | 'refuse' | null>(null);
  const { holder, open } = lot.held!, client = lot.viewerRole === 'client', artisan = lot.viewerRole === 'contractor', advance = d.kind === 'advance';
  const act = (action: string, message: string, extra: object = {}) => run({ action, depositId: d.id, ...extra }, message);
  const text: Record<HeldState, string> = {
    to_deposit: client ? `Virez ce montant à ${holder.name}, avec la référence ci-dessous. L’Artisan sera payé ${advance ? 'dès qu’il demande son avance' : 'quand l’étape sera vérifiée'}.` : `Le Client doit déposer ce montant chez ${holder.name}. Attendez la confirmation avant de commencer.`,
    declared: `Le Client a déclaré son dépôt le ${day(d.at)}. L’équipe D.A.O. confirme quand l’argent est arrivé chez ${holder.name}.`,
    received: client ? `${holder.name} a reçu votre argent le ${day(d.at)}. ${advance ? 'L’Artisan peut demander son avance.' : 'L’Artisan peut travailler sur cette étape.'}` : `${holder.name} a reçu l’argent le ${day(d.at)}. ${advance ? 'Vous pouvez demander votre avance.' : 'Vous pouvez commencer.'}`,
    ready: 'L’Artisan a terminé. L’équipe D.A.O. contrôle l’étape sur photos.', to_fix: 'À corriger, selon l’équipe D.A.O. :',
    verified: `${advance ? 'Avance demandée' : 'Étape vérifiée'} le ${day(d.at)}. ${holder.name} paie maintenant l’Artisan.`, covered: '', released: '' };
  return <article className="space-y-3 rounded-field border border-deck-line border-l-4 border-l-vif p-3.5" data-testid="held-current" aria-label={`Argent confié : ${d.label}`}>
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2"><div className="min-w-0"><p className="text-xl font-bold tabular-nums text-ink">{formatMillimes(d.amountMillimes)}</p><p className="break-words text-ink/75">{d.label} · échéance {d.installmentNo}</p></div>
      <StatusBadge vivid tone={d.returning ? 'problem' : heldState[d.state].tone}>{d.returning ? d.returning === 'asked' ? 'Retour demandé' : 'Retour accepté' : heldState[d.state].label}</StatusBadge></div>
    <Steps deposit={d} holder={holder.name} />
    {d.returning ? <p className="text-ink/75" data-testid="held-return">{d.returning === 'agreed' ? `Vous êtes d’accord tous les deux. ${holder.name} rend l’argent au Client.` : <>{client ? 'Vous demandez le retour de l’argent. L’Artisan doit répondre.' : 'Le Client demande le retour de l’argent.'} {d.returnReason && <strong className="break-words text-ink">{d.returnReason}</strong>}</>}</p>
      : <p className="text-ink/75">{text[d.state]} {d.state === 'to_fix' && <strong className="break-words text-ink">{d.note}</strong>}</p>}
    {d.state === 'to_deposit' && d.note && <p role="alert" className="rounded-field border border-red-200 bg-red-50 px-3 py-2.5 text-red-700">Votre dernier virement n’a pas été trouvé. <span className="break-words">{d.note}</span></p>}
    {client && d.state === 'to_deposit' && holder.rib && <dl className="divide-y divide-deck-line border-y border-deck-line">
      <CopyLine name="Titulaire du compte" value={holder.accountHolder} copy={holder.accountHolder} /><CopyLine name="RIB" value={showRib(holder.rib)} copy={holder.rib} />
      <CopyLine name="Référence à écrire dans le virement" value={d.reference} copy={d.reference} /></dl>}
    {open && (form === 'ready' ? <ReadyForm lot={lot} deposit={d} busy={busy} run={run} onClose={() => setForm(null)} />
      : form ? <ReasonForm title={form === 'return' ? 'Pourquoi demandez-vous le retour de l’argent ?' : 'Pourquoi refusez-vous de rendre l’argent ?'} submit={form === 'return' ? 'Demander le retour' : 'Refuser le retour'} busy={busy} onCancel={() => setForm(null)}
        onSubmit={async note => { if (await act(form === 'return' ? 'held_return_request' : 'held_return_refuse', form === 'return' ? 'Demande envoyée. L’Artisan doit donner son accord.' : 'Refus envoyé au Client.', { note })) setForm(null); }} />
      : <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {client && d.state === 'to_deposit' && <Primary type="button" disabled={busy} onClick={() => void run({ action: 'held_declare', awardId: lot.awardId, installmentNo: d.installmentNo, amountMillimes: d.amountMillimes, reference: d.reference }, 'Dépôt déclaré. L’équipe D.A.O. confirme dès que l’argent est arrivé.')}><Landmark size={16} aria-hidden="true" />J’ai déposé l’argent</Primary>}
        {client && d.state === 'declared' && <ToolButton disabled={busy} onClick={() => void act('held_withdraw', 'Déclaration retirée.')}>Je n’ai pas fait ce virement</ToolButton>}
        {artisan && !d.returning && ['received', 'to_fix'].includes(d.state) && <><Primary type="button" disabled={busy} onClick={() => setForm('ready')}><CheckCircle2 size={16} aria-hidden="true" />{advance ? 'Demander l’avance' : d.state === 'to_fix' ? 'J’ai corrigé, revérifier' : 'Étape terminée'}</Primary>
          {!advance && <Link href={`/app/carnet/${projectId}`} className="inline-flex min-h-10 items-center px-1 font-semibold text-teal hover:underline">Ajouter des photos</Link>}</>}
        {artisan && d.returning === 'asked' && <><Primary type="button" disabled={busy} onClick={() => void act('held_return_accept', 'Retour accepté. L’équipe D.A.O. est prévenue.')}>Accepter le retour</Primary><ToolButton disabled={busy} onClick={() => setForm('refuse')}>Refuser</ToolButton></>}
        {client && !d.returning && ['received', 'ready', 'to_fix'].includes(d.state) && <ToolButton disabled={busy} onClick={() => setForm('return')}>Demander le retour de l’argent</ToolButton>}
      </div>)}
    {d.history.length > 0 && <details><summary className="inline-flex min-h-10 cursor-pointer items-center font-semibold text-teal">Historique</summary><ol className="space-y-1.5 border-l-2 border-deck-line pl-3 text-ink/75">{d.history.map((e, i) => <li key={i}><strong className="text-ink">{events[e.event] ?? e.event}</strong> · {day(e.movedOn ?? e.at)}{e.reference && ` · ${e.reference}`}{e.note && <span className="block break-words">{e.note}</span>}</li>)}</ol></details>}
  </article>;
}

export default function HeldPayments({ lot, projectId, busy, run }: { lot: PaymentLot; projectId: string; busy: boolean; run: Run }) {
  const current = lot.held?.deposits.filter(heldOpen) ?? [];
  if (!lot.held || !current.length) return null;
  return <section aria-label="Argent confié" className="space-y-3 text-sm" data-testid="held-payments">
    <div><h3 className="font-bold text-ink">Argent confié à {lot.held.holder.name}</h3><p className="mt-0.5 text-xs text-ink/65">Chaque dépôt et chaque paiement est confirmé ici, avec sa date et sa référence.</p></div>
    {current.map(d => <HeldCard key={d.id ?? `next-${d.installmentNo}`} lot={lot} deposit={d} projectId={projectId} busy={busy} run={run} />)}
  </section>;
}
