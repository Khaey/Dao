'use client';
// #1014, étape 3 — Prix accepté et paiements d'une mission, vus par le Client (il note) ou par l'architecte (il confirme).
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { DraftingCompass, ShieldCheck } from 'lucide-react';
import { StaffButton } from '../backoffice/PageChrome';
import { paymentMethod } from '../payments/model';
import { field } from '../payments/parts';
import { longDay, RoundIcon, soft } from '../technical-controls/parts';
import { Card, Input, StatusBadge, ToolButton, type StatusTone } from '../ui';
import { answerPayment, answerPrice, feeLines, notePayment, readAmount, showAmount, type EngineeringFee, type FeePayment } from '../../lib/engineering-fees';
import { formatMillimes } from '../../lib/money';
import { DAO_OFFICE, missionLabel } from '../../lib/technical-controls';
import { cn } from '../../lib/utils';
import { tunisCalendarDay } from '../../../dao-backend/src/project-journey/tunis-calendar';

const row = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-deck-line px-4 py-3 text-sm lg:px-5';
const today = () => tunisCalendarDay();
const paidState: Record<FeePayment['state'], [string, StatusTone]> = { declared: ['À confirmer', 'waiting'], confirmed: ['Payé', 'success'], disputed: ['Non reçu', 'problem'] };

export const Missions = ({ ids }: { ids: string[] }) => <>{ids.map((id, i) => <span key={id}>{i > 0 && ', '}<span>{missionLabel(id)}</span></span>)}</>;

function NoteForm({ fee, onDone, onCancel }: { fee: EngineeringFee; onDone: () => Promise<void>; onCancel: () => void }) {
  const open = feeLines(fee).filter(line => line.left > 0), visit = fee.offer!.kind === 'visit';
  const [no, setNo] = useState(open[0]?.no ?? 0); const [amount, setAmount] = useState(showAmount(visit ? fee.offer!.amountMillimes : open[0]?.left ?? 0));
  const [paidOn, setPaidOn] = useState(today()); const [method, setMethod] = useState('transfer'); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const key = useRef(crypto.randomUUID());
  async function submit(event: FormEvent) {
    event.preventDefault(); const value = readAmount(amount);
    if (!value) { setError('Écrivez un montant valide.'); return; }
    setBusy(true); setError('');
    try { await notePayment({ mandateId: fee.mandateId, installmentNo: visit ? null : no, amount: value, paidOn, method, key: key.current }); await onDone(); }
    catch (problem) { setError((problem as Error).message); setBusy(false); }
  }
  // Une saisie modifiée est un autre paiement : jamais la même clé que l'envoi précédent.
  const change = (update: () => void) => { key.current = crypto.randomUUID(); update(); };
  return <form onSubmit={submit} aria-label="Noter un paiement" className="space-y-3 border-t border-deck-line p-4 lg:p-5">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {!visit && <label className="text-sm font-semibold">Paiement<select className={field} value={no} onChange={event => { const line = open.find(item => item.no === Number(event.target.value))!; change(() => { setNo(line.no); setAmount(showAmount(line.left)); }); }}>{open.map(line => <option key={line.no} value={line.no}>{line.label}</option>)}</select></label>}
      <label className="text-sm font-semibold">Montant payé (TND)<input className={field} inputMode="decimal" value={amount} onChange={event => change(() => setAmount(event.target.value))} /></label>
      <label className="text-sm font-semibold">Date<input className={field} type="date" required max={today()} value={paidOn} onChange={event => change(() => setPaidOn(event.target.value))} /></label>
      <label className="text-sm font-semibold">Moyen<select className={field} value={method} onChange={event => change(() => setMethod(event.target.value))}>{(['transfer', 'cash', 'cheque', 'other'] as const).map(id => <option key={id} value={id}>{paymentMethod[id]}</option>)}</select></label>
    </div>
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2"><ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" disabled={busy} onClick={onCancel}>Annuler</ToolButton><StaffButton disabled={busy} className="min-h-11 max-sm:flex-1">{busy ? 'Envoi…' : 'Noter ce paiement'}</StaffButton></div>
  </form>;
}

function Payment({ payment, expected, role, dao, onDone }: { payment: FeePayment; expected: number; role: 'client' | 'architect'; dao?: boolean; onDone: () => Promise<void> }) {
  const [asking, setAsking] = useState(false); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function act(action: 'confirm' | 'dispute' | 'withdraw') {
    if (action === 'dispute' && reason.trim().length < 5) { setError('Expliquez en quelques mots (5 caractères au minimum).'); return; }
    setBusy(true); setError('');
    try { await answerPayment(payment.id, action, action === 'dispute' ? reason.trim() : null); await onDone(); } catch (problem) { setError((problem as Error).message); setBusy(false); }
  }
  const text = payment.state === 'confirmed' ? dao ? `Payé le ${longDay(payment.paidOn)}, confirmé par D.A.O.` : `Payé le ${longDay(payment.paidOn)}, confirmé par l’architecte` : payment.state === 'declared' ? `Noté payé le ${longDay(payment.paidOn)}` : dao ? 'D.A.O. n’a pas reçu ce paiement' : 'L’architecte n’a pas reçu ce paiement';
  return <div className="basis-full space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><p className={soft}><span>{role === 'architect' && payment.state === 'disputed' ? 'Vous n’avez pas reçu ce paiement' : text}</span>{Number(payment.amountMillimes) !== expected && <span>{' · '}{formatMillimes(payment.amountMillimes)}</span>}{payment.reason && <span className="block">« <span translate="no">{payment.reason}</span> »</span>}</p>
    {!asking && payment.state !== 'confirmed' && <div className="flex gap-2 max-sm:w-full">{role === 'client' ? <ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" disabled={busy} onClick={() => void act('withdraw')}>Retirer</ToolButton>
      : <>{payment.state === 'declared' && <ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" disabled={busy} onClick={() => setAsking(true)}>Pas reçu</ToolButton>}<ToolButton className="min-h-11 border-vif text-teal max-sm:flex-1 max-sm:justify-center" disabled={busy} onClick={() => void act('confirm')}>J’ai reçu</ToolButton></>}</div>}</div>
    {asking && <div className="flex flex-wrap gap-2"><Input autoFocus aria-label="Que s’est-il passé ?" placeholder="Que s’est-il passé ?" maxLength={500} className="min-w-0 flex-[1_1_240px] bg-white" value={reason} onChange={event => setReason(event.target.value)} /><ToolButton className="min-h-11" disabled={busy} onClick={() => setAsking(false)}>Annuler</ToolButton><ToolButton className="min-h-11" disabled={busy} onClick={() => void act('dispute')}>Prévenir le Client</ToolButton></div>}
    {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}</div>;
}

export default function FeeCard({ fee, role, state, hint, action, onChanged }: { fee: EngineeringFee; role: 'client' | 'architect'; state: [string, StatusTone]; hint?: ReactNode; action?: ReactNode; onChanged: () => Promise<void> }) {
  const [noting, setNoting] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const offer = fee.offer, accepted = offer?.state === 'accepted', lines = feeLines(fee);
  async function answer(accept: boolean) {
    setBusy(true); setError('');
    try { await answerPrice(offer!.id, accept); await onChanged(); } catch (problem) { setError((problem as Error).message); }
    setBusy(false);
  }
  const done = async () => { setNoting(false); await onChanged(); };
  const canNote = role === 'client' && accepted && (offer.kind === 'visit' || lines.some(line => line.left > 0));
  const dao = role === 'client' && fee.daoOffice, title = dao ? DAO_OFFICE : role === 'client' ? fee.name : fee.site;
  return <Card id={`engineering-mandate-${fee.mandateId}`} className="scroll-mt-24 p-0">
    <div className="flex flex-wrap items-center justify-between gap-3 p-4 lg:px-5"><div className="flex min-w-0 flex-[1_1_240px] items-center gap-3"><RoundIcon>{dao ? <ShieldCheck size={18} /> : <DraftingCompass size={18} />}</RoundIcon><div className="min-w-0"><h2 className="break-words text-[17px] font-bold" translate={dao ? undefined : 'no'}>{title}</h2><p className={soft}><Missions ids={fee.missions} /></p>{hint}</div></div>
      <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between"><StatusBadge vivid tone={state[1]}>{state[0]}</StatusBadge>{action}</div></div>
    {offer && offer.state !== 'refused' && <><div className={cn(row, 'bg-deck-open/50')}><b className="text-[15px]">{offer.kind === 'visit' ? 'Prix par visite' : 'Prix total'}</b><b className="text-lg tabular-nums">{formatMillimes(offer.amountMillimes)}</b></div>
      {lines.map(line => <div key={line.no} className={row}><b className="min-w-0 break-words">{line.label}</b><span className="flex items-center gap-3"><b className="whitespace-nowrap tabular-nums">{formatMillimes(line.amount)}</b>{accepted && <StatusBadge vivid tone={line.tone}>{line.state}</StatusBadge>}</span>{line.payments.map(payment => <Payment key={payment.id} expected={line.amount} payment={payment} role={role} dao={fee.daoOffice} onDone={onChanged} />)}</div>)}
      {offer.kind === 'visit' && fee.payments.map(payment => <div key={payment.id} className={row}><b>Visite</b><span className="flex items-center gap-3"><b className="tabular-nums">{formatMillimes(payment.amountMillimes)}</b><StatusBadge vivid tone={paidState[payment.state][1]}>{paidState[payment.state][0]}</StatusBadge></span><Payment expected={Number(payment.amountMillimes)} payment={payment} role={role} dao={fee.daoOffice} onDone={onChanged} /></div>)}</>}
    {error && <p role="alert" className="border-t border-deck-line px-4 py-3 text-sm font-semibold text-red-700 lg:px-5">{error}</p>}
    {noting ? <NoteForm fee={fee} onDone={done} onCancel={() => setNoting(false)} />
      : role === 'client' && offer?.state === 'open' ? <div className="flex flex-wrap items-center justify-between gap-3 border-t border-deck-line p-4 lg:px-5"><p className={cn(soft, 'max-w-xl flex-[1_1_240px]')}>{dao ? 'Le contrôle commence après votre accord. Avant, rien n’est à payer.' : 'Vous payez directement l’architecte. D.A.O. ne prend pas de commission sur cette somme.'}</p><div className="flex gap-2 max-sm:w-full"><ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" disabled={busy} onClick={() => void answer(false)}>Refuser</ToolButton><StaffButton type="button" className="min-h-11 max-sm:flex-1" disabled={busy} onClick={() => void answer(true)}>Accepter le prix</StaffButton></div></div>
      : role === 'client' && accepted ? <div className="flex flex-wrap items-center justify-between gap-3 border-t border-deck-line p-4 lg:px-5"><p className={cn(soft, 'max-w-xl flex-[1_1_240px]')}>{dao ? 'Vous payez D.A.O., puis vous le notez ici. Ces sommes ne comptent pas dans le budget des lots.' : 'Vous payez directement l’architecte, puis vous le notez ici. Ces sommes ne comptent pas dans le budget des lots.'}</p>{canNote && <ToolButton className="min-h-11 max-sm:w-full max-sm:justify-center" onClick={() => setNoting(true)}>Noter un paiement</ToolButton>}</div> : null}
  </Card>;
}
