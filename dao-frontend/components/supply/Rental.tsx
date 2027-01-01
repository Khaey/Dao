'use client';
// Suivre une location, la même page des deux côtés : chaque étape est notée par l'un, confirmée par l'autre. D.A.O. ne calcule ni retard ni retenue.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, MessageCircleQuestion } from 'lucide-react';
import { StaffButton } from '../backoffice/PageChrome';
import { ActionDialog, Card, Input, ToolButton, dialogAction } from '../ui';
import { cn } from '../../lib/utils';
import { tunisDay } from '../../lib/tunis-day';
import { answerExtension, answerRental, askExtension, daysBetween, longDay, message, noteRental, quantity, readAmount, readRentalPhotos, sendRentalPhoto, tnd, withVat, type RentalPhoto, type RentalStep, type RentalStepName, type SupplyOrder, type SupplyRental } from '../../lib/supply';
import { Alert, Field, H, Row, buttons, choice, soft, type Sending } from './parts';

type Side = 'buyer' | 'supplier';
type Props = { order: SupplyOrder; rental: SupplyRental; side: Side; reload: () => Promise<void> };
const plural = (count: number) => count > 1 ? 's' : '';
export const rentalDays = (rental: SupplyRental) => { const days = daysBetween(rental.from, rental.to); return `Location, ${days} jour${plural(days)}`; };
export function rentalHeading({ steps, to, depositMillimes }: SupplyRental): string {
  if (steps.returned) return (steps.deposit && steps.deposit.state !== 'disputed') || Number(depositMillimes) === 0 ? 'Location terminée' : 'Matériel rendu';
  if (!steps.received) return 'Location réservée';
  const left = daysBetween(tunisDay(), to) - 1;
  return left > 0 ? `Retour dans ${left} jour${plural(left)}` : left === 0 ? 'Retour aujourd’hui' : `Retour prévu il y a ${-left} jour${plural(-left)}`;
}
function useAct(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const act = async (work: () => Promise<unknown>) => { setBusy(true); setError(''); try { await work(); await reload(); setBusy(false); return true; } catch (problem) { setError(message(problem)); setBusy(false); return false; } };
  return { busy, error, act, clear: () => setError('') };
}

export function RentalProgress({ order, rental, side, reload }: Props) {
  const { busy, error, act, clear } = useAct(reload); const [open, setOpen] = useState<'more' | 'step' | null>(null);
  const { steps, extension } = rental, buyer = side === 'buyer', deposit = Number(rental.depositMillimes) > 0;
  const names = ['Réservé', 'Reçu', 'Rendu', ...(deposit ? ['Caution rendue'] : [])], done = steps.deposit ? 4 : steps.returned ? 3 : steps.received ? 2 : 1;
  const next: RentalStepName | null = !steps.received ? 'received' : !steps.returned ? 'returned' : deposit && !steps.deposit && !buyer ? 'deposit' : null;
  const label = next === 'received' ? buyer ? 'J’ai reçu le matériel' : 'J’ai remis le matériel' : next === 'returned' ? buyer ? 'Je rends le matériel' : 'Le matériel est revenu' : 'Rendre la caution';
  const waiting = extension?.state === 'open', canExtend = buyer && !steps.returned && !waiting;
  return <div className="space-y-3">
    <ol className={cn('grid gap-1.5', deposit ? 'grid-cols-4' : 'grid-cols-3')}>{names.map((name, at) => <li key={name} aria-current={at === done ? 'step' : undefined} className="text-center text-[12.5px] font-semibold lg:text-sm"><span className={cn('mb-1.5 block h-1.5 rounded-full', at < done ? 'bg-deck-green' : at === done ? 'bg-vif' : 'bg-[#EADFD2]')} />{name}</li>)}</ol>
    {(next || canExtend) && <div className="flex justify-end gap-2 border-t border-deck-line pt-3">{canExtend && <ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" aria-expanded={open === 'more'} onClick={() => { clear(); setOpen(open === 'more' ? null : 'more'); }}>Prolonger</ToolButton>}{next && <StaffButton className="max-sm:flex-1" onClick={() => { clear(); setOpen('step'); }}>{label}</StaffButton>}</div>}
    {open === 'more' && canExtend && <Extend rental={rental} busy={busy} onSend={to => void act(() => askExtension(order.id, to)).then(ok => ok && setOpen(null))} />}
    {extension && !steps.returned && extension.state !== 'accepted' && <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-tile bg-deck-open/60 p-3 text-sm"><p className="min-w-0 flex-[1_1_220px]"><b className="block">{waiting ? buyer ? 'Prolongation demandée' : 'Votre client veut prolonger' : 'Prolongation refusée'}</b><span><span>Jusqu’au</span> {longDay(extension.to)}</span><span>, </span><span>{`${extension.days} jour${plural(extension.days)} de plus`}</span><span> : </span><b className="tabular-nums">{tnd(extension.amountMillimes)}</b></p>
      {waiting && (buyer ? <ToolButton disabled={busy} onClick={() => void act(() => answerExtension(extension.id, 'withdraw'))}>Retirer</ToolButton> : <span className="flex gap-2"><ToolButton disabled={busy} onClick={() => void act(() => answerExtension(extension.id, 'refuse'))}>Refuser</ToolButton><StaffButton disabled={busy} onClick={() => void act(() => answerExtension(extension.id, 'accept'))}>Accepter</StaffButton></span>)}</div>}
    {open !== 'step' && <Alert>{error}</Alert>}
    {open === 'step' && next && <StepDialog title={label} step={next} rental={rental} busy={busy} error={error} onClose={() => setOpen(null)} onSend={(on, note, amount) => void act(() => noteRental(order.id, side, next, on, note, amount)).then(ok => ok && setOpen(null))} />}
  </div>;
}

function Extend({ rental, busy, onSend }: { rental: SupplyRental; busy: boolean; onSend: (to: string) => void }) {
  const [to, setTo] = useState(''), today = tunisDay(), after = new Date(Date.parse(`${rental.to}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10), min = after > today ? after : today;
  const days = to && to >= min ? daysBetween(rental.to, to) - 1 : 0;
  return <div className="flex flex-wrap items-end gap-2.5 rounded-tile bg-deck-open/60 p-3"><Field label="Nouvelle fin"><Input type="date" className="bg-white" min={min} value={to} onChange={event => setTo(event.target.value)} /></Field>
    <p className="flex-[1_1_180px] pb-2.5 text-sm">{days > 0 ? <><span>{`${days} jour${plural(days)} de plus`}</span><span> : </span><b className="tabular-nums">{tnd(withVat(Number(rental.dayMillimes) * days, rental.vatBps))}</b></> : <span className={soft}>Au même prix par jour. Le loueur doit accepter.</span>}</p>
    <StaffButton className="max-sm:w-full" disabled={busy || !days} onClick={() => onSend(to)}>Demander</StaffButton></div>;
}

function StepDialog({ title, step, rental, before, onSend, ...sending }: Sending & { title: string; step: RentalStepName; rental: SupplyRental; before?: RentalStep; onSend: (on: string, note: string, amount: number | null) => void }) {
  const [on, setOn] = useState(before?.on ?? tunisDay()); const [bad, setBad] = useState(Boolean(before?.note)); const [note, setNote] = useState(before?.note ?? '');
  const [amount, setAmount] = useState(quantity(before?.amountMillimes ?? rental.depositMillimes));
  const isDeposit = step === 'deposit', full = Number(rental.depositMillimes), value = /^0+$/.test(amount.trim()) ? 0 : readAmount(amount), part = isDeposit && value !== null && value < full, needNote = isDeposit ? part : bad;
  const ready = Boolean(on) && (!isDeposit || (value !== null && value <= full)) && (!needNote || Boolean(note.trim()));
  return <ActionDialog title={title} busy={sending.busy} onClose={sending.onClose} actions={buttons(sending, 'Enregistrer', () => onSend(on, needNote ? note : '', isDeposit ? value : null), ready)}>
    <div className="space-y-3"><Field label={step === 'received' ? 'Remis le' : 'Rendu le'}><Input type="date" className="bg-white" value={on} max={tunisDay()} onChange={event => setOn(event.target.value)} /></Field>
      {isDeposit ? <Field label="Montant rendu (TND)"><Input inputMode="decimal" className="bg-white text-right font-bold" value={amount} onChange={event => setAmount(event.target.value)} /></Field>
        : <div className="grid grid-cols-2 gap-2.5">{[false, true].map(item => <label key={String(item)} className={choice(bad === item)}><input type="radio" name="rental-state" checked={bad === item} onChange={() => setBad(item)} className="h-4 w-4 accent-vif" />{item ? 'Il y a un défaut' : 'Bon état'}</label>)}</div>}
      {needNote && <Input aria-label="Explication" className="bg-white" maxLength={500} placeholder={isDeposit ? 'Pourquoi pas toute la caution ?' : 'Quel défaut ?'} value={note} onChange={event => setNote(event.target.value)} />}
      <p className={soft}>{isDeposit ? 'Votre client confirme. Aucun argent ne passe par D.A.O.' : 'L’autre partie confirme. Vous pourrez ajouter des photos.'}</p><Alert>{sending.error}</Alert></div></ActionDialog>;
}

/** Une note : « confirmé », « à confirmer », ou « pas d'accord » avec la raison. L'auteur corrige, l'autre répond. */
function StepAnswer({ order, rental, side, reload, step, title }: Props & { step: RentalStepName; title: string }) {
  const { busy, error, act, clear } = useAct(reload); const [open, setOpen] = useState<'dispute' | 'edit' | null>(null); const [text, setText] = useState('');
  const row = rental.steps[step]; if (!row) return null; const mine = row.by === side, close = () => { clear(); setOpen(null); };
  return <><span className={cn('block text-[13px]', row.state === 'disputed' ? 'font-semibold text-red-700' : row.state === 'confirmed' ? 'font-semibold text-[#1F6B4A]' : soft)}>{row.state === 'confirmed' ? 'Noté par les deux' : row.state === 'disputed' ? <><span>Pas d’accord :</span> <span>{row.answer}</span></> : mine ? 'L’autre partie doit confirmer' : 'À vous de confirmer'}</span>
    {row.state !== 'confirmed' && <span className="flex flex-wrap gap-2 pt-1">{mine ? row.state === 'disputed' && <ToolButton onClick={() => setOpen('edit')}>Corriger</ToolButton> : <><ToolButton disabled={busy} onClick={() => void act(() => answerRental(row.id, 'confirm'))}>Confirmer</ToolButton>{row.state === 'noted' && <ToolButton disabled={busy} onClick={() => setOpen('dispute')}>Pas d’accord</ToolButton>}</>}</span>}
    {!open && <Alert>{error}</Alert>}
    {open === 'edit' && <StepDialog title={title} step={step} rental={rental} before={row} busy={busy} error={error} onClose={close} onSend={(on, note, amount) => void act(() => noteRental(order.id, side, step, on, note, amount)).then(ok => ok && setOpen(null))} />}
    {open === 'dispute' && <ActionDialog title="Pas d’accord" busy={busy} onClose={close} actions={<><button type="button" disabled={busy || !text.trim()} className={dialogAction.main} onClick={() => void act(() => answerRental(row.id, 'dispute', text)).then(ok => ok && setOpen(null))}>Envoyer</button><button type="button" disabled={busy} className={dialogAction.back} onClick={close}>Fermer</button></>}>
      <Input aria-label="Explication" className="bg-white" maxLength={500} placeholder="Expliquez en une phrase" value={text} onChange={event => setText(event.target.value)} /><Alert>{error}</Alert></ActionDialog>}</>;
}

export function RentalCondition(props: Props) {
  const { order, rental, side } = props; const [photos, setPhotos] = useState<RentalPhoto[]>([]); const [error, setError] = useState('');
  const load = useCallback(async () => { try { setPhotos(await readRentalPhotos(order.id)); } catch (problem) { setError(message(problem)); } }, [order.id]);
  useEffect(() => { void load(); }, [load]);
  return <div data-supply-rental-condition><Card className="space-y-3 p-4"><div className="flex items-center justify-between gap-2"><H>État du matériel</H><button type="button" aria-label="Aide D.A.O." aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event('dao:open-assistant'))} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-teal transition hover:bg-ink/5 focus:outline-none focus-visible:ring-4 focus-visible:ring-teal/25 lg:hidden"><MessageCircleQuestion aria-hidden="true" size={19} /></button></div><div className="grid grid-cols-2 gap-3">{(['received', 'returned'] as const).map(step => { const row = rental.steps[step], own = photos.filter(photo => photo.step === step);
    return <div key={step} className="min-w-0 space-y-1.5"><p className="text-sm font-semibold">{step === 'received' ? 'Au départ' : 'Au retour'}</p>
      {own.length > 0 && <div className={cn('grid gap-1.5', own.length > 1 && 'grid-cols-2')}>{own.map((photo, at) => photo.url && <a key={photo.id} href={photo.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-field focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={photo.url} alt={`${step === 'received' ? 'Au départ' : 'Au retour'} ${at + 1}`} className="h-20 w-full object-cover" /></a>)}</div>}
      {rental.steps.deposit?.state !== 'confirmed' && own.filter(photo => photo.by === side).length < 6 && <AddPhoto small={own.length > 0} onPick={async file => { setError(''); try { await sendRentalPhoto(order.id, side, step, file); await load(); } catch (problem) { setError(message(problem)); } }} />}
      {row && <p className={cn(soft, 'break-words')}><span>{row.note ?? 'Bon état'}</span><span>, </span><span>le</span> {longDay(row.on)}</p>}
      <StepAnswer {...props} step={step} title={step === 'received' ? 'Au départ' : 'Au retour'} /></div>; })}</div><Alert>{error}</Alert></Card></div>;
}
function AddPhoto({ small, onPick }: { small: boolean; onPick: (file: File) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false);
  return <><input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) { setBusy(true); void onPick(file).finally(() => setBusy(false)); } }} />
    <button type="button" disabled={busy} onClick={() => input.current?.click()} className={cn('flex w-full items-center justify-center gap-1 rounded-field border border-dashed border-deck-line bg-sand text-[13px] font-semibold text-teal', small ? 'min-h-11' : 'h-20 flex-col')}><Camera size={small ? 16 : 20} aria-hidden="true" />{busy ? 'Envoi…' : 'Ajouter une photo'}</button></>;
}

export function RentalDeposit(props: Props) {
  const { rental, side } = props, row = rental.steps.deposit; if (Number(rental.depositMillimes) === 0) return null;
  return <Row><span className="min-w-0 flex-[1_1_200px]"><b className="block">Caution</b>{row ? <><span className={soft}><span>Rendue le</span> {longDay(row.on)}{row.note && <><span> : </span><span>{row.note}</span></>}</span><StepAnswer {...props} step="deposit" title="Rendre la caution" /></> : <span className={soft}>{side === 'buyer' ? 'Notée ici, gardée par le loueur' : 'Notée ici, gardée par vous'}</span>}</span>
    <span className="text-right"><b className="block tabular-nums">{tnd(rental.depositMillimes)}</b>{row && row.amountMillimes !== rental.depositMillimes && <span className={soft}><span>Rendu :</span> {tnd(row.amountMillimes ?? 0)}</span>}</span></Row>;
}
