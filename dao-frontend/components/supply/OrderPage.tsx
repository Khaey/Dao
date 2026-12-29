'use client';
// Une commande, la même page des deux côtés : l'acheteur note ce qu'il reçoit et ce qu'il paie, le magasin répond et confirme.
import { useRef, useState } from 'react';
import { CalendarDays, MapPin, Phone } from 'lucide-react';
import ProjectHero from '../project-tabs/ProjectHero';
import { StaffButton } from '../backoffice/PageChrome';
import { ActionDialog, Card, DataTable, Input, StatusBadge, ToolButton, dialogAction, type DataColumn, type StatusTone } from '../ui';
import { tunisDay } from '../../lib/tunis-day';
import { answerIssue, answerSupplyPayment, daysBetween, longDay, message, noteDelivery, noteSupplyPayment, openIssue, orderState, paidOf, quantity, readAmount, tnd, type OrderLine, type SupplyIssue, type SupplyIssueKind, type SupplyOrder, type SupplyPayment } from '../../lib/supply';
import { Alert, Field, H, Row, choice, selectClass, shop, site, soft } from './parts';

const issueLabel: Record<SupplyIssueKind, string> = { missing: 'Il manque des articles', damaged: 'Des articles sont abîmés ou faux', price: 'Le prix ou le paiement n’est pas bon', cancel: 'Annuler ce qui reste à livrer' };
const cancelLabel = (rent: boolean) => rent ? 'Annuler la location' : issueLabel.cancel;
const methods = { transfer: 'Virement', cash: 'Espèces', cheque: 'Chèque', other: 'Autre' } as const;
const paymentState: Record<SupplyPayment['state'], string> = { declared: 'À confirmer par le fournisseur', confirmed: 'Confirmé par le fournisseur', disputed: 'Non reçu, dit le fournisseur' };
const issueState: Record<SupplyIssue['state'], [string, StatusTone]> = { open: ['Réponse attendue', 'waiting'], accepted: ['Accepté', 'success'], refused: ['Refusé', 'problem'], answered: ['Répondu', 'success'], closed: ['Réglé', 'neutral'] };
type Dialog = 'delivery' | 'issue' | 'payment' | SupplyIssue | null;

export default function OrderPage({ order, side, title, back, rental, reload }: { order: SupplyOrder; side: 'buyer' | 'supplier'; title: string; back: { href: string; label: string }; rental?: { from: string; to: string; depositMillimes: string } | null; reload: () => Promise<void> }) {
  const [dialog, setDialog] = useState<Dialog>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const buyer = side === 'buyer', rent = order.kind === 'rent', state = orderState(order), left = Number(order.totalMillimes) - paidOf(order);
  const act = async (work: () => Promise<unknown>) => { setBusy(true); setError(''); try { await work(); await reload(); setDialog(null); } catch (problem) { setError(message(problem)); } setBusy(false); };
  const show = (next: Dialog) => { setError(''); setDialog(next); };
  const toDeliver = !rent && !order.cancelled && order.lines.some(line => Number(line.leftMilli) > 0);
  const columns: DataColumn<OrderLine>[] = [
    { id: 'n', header: 'Article', cell: line => line.label },
    { id: 'a', header: 'Commandé', stackLabel: 'Commandé', align: 'right', cell: line => <><span className="whitespace-nowrap">{quantity(line.quantityMilli)} {line.unit}</span>{Number(line.cancelledMilli) > 0 && <span className="block text-[13px] text-[#5E584F]"><span>Annulé :</span> {quantity(line.cancelledMilli)}</span>}</> },
    { id: 'b', header: 'Livré', stackLabel: 'Livré', align: 'right', cell: line => quantity(line.deliveredMilli) },
    { id: 'c', header: 'Refusé', stackLabel: 'Refusé', align: 'right', cell: line => Number(line.refusedMilli) ? <b className="text-red-700">{quantity(line.refusedMilli)}</b> : '0' },
    { id: 'd', header: 'Reste à livrer', stackLabel: 'Reste', align: 'right', cell: line => <b>{quantity(line.leftMilli)}</b> },
    { id: 's', header: 'État', width: '17%', cell: line => { const done = Number(line.leftMilli) === 0; return <StatusBadge vivid tone={done ? 'success' : Number(line.deliveredMilli) ? 'waiting' : 'neutral'}>{done ? Number(line.deliveredMilli) ? 'Complet' : 'Annulé' : Number(line.deliveredMilli) ? 'En partie' : 'À livrer'}</StatusBadge>; } }];
  const heading = order.cancelled ? 'Commande annulée' : rent ? 'Location réservée' : !toDeliver ? 'Livraison complète' : order.deliveries.length ? 'Livraison en partie' : 'Livraison à venir';
  const last = order.deliveries[0];
  return <section className="mx-auto max-w-6xl space-y-3.5" aria-labelledby="supply-order-title">
    <ProjectHero slim as="h1" titleId="supply-order-title" back={back} photo={buyer ? site : shop} title={title}><span>{buyer ? 'Commandé à' : 'Commandé par'}</span> {buyer ? order.supplier : order.buyerName}</ProjectHero>
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><H hint={last ? <><span>Dernière livraison le</span> {longDay(last.on)}</> : undefined}>{heading}</H>
        <span className="flex gap-2 max-sm:w-full">{!order.cancelled && <ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" onClick={() => show('issue')}>Un problème ?</ToolButton>}{buyer && toDeliver && <StaffButton className="max-sm:flex-1" onClick={() => show('delivery')}>Noter une livraison</StaffButton>}</span></div>
      {!rent ? <DataTable deck label="Articles commandés" rows={order.lines} columns={columns} rowKey={line => line.itemId} />
        : rental && <p className="flex items-center gap-2.5 text-sm"><CalendarDays size={18} className="shrink-0 text-vif" aria-hidden="true" /><span>{shortPeriod(rental.from, rental.to)}</span></p>}
      <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-deck-line pt-3 text-sm"><p className="flex min-w-0 items-center gap-2.5"><MapPin size={18} className="shrink-0 text-vif" aria-hidden="true" /><span className="min-w-0 break-words">{order.address}</span></p>{order.phone && <p className="flex items-center gap-2.5"><Phone size={18} className="shrink-0 text-vif" aria-hidden="true" /><a href={`tel:${order.phone}`} dir="ltr" className="inline-flex min-h-11 items-center font-semibold text-teal">{order.phone}</a></p>}<p className="flex items-center sm:ml-auto"><StatusBadge vivid tone={state.tone}>{state.label}</StatusBadge></p></div>
    </Card>
    {order.issues.length > 0 && <Card className="p-0"><div className="p-4 pb-3"><H>Problèmes signalés</H></div>{order.issues.map(issue => { const [label, tone] = issueState[issue.state], mine = issue.openedBy === side; return <Row key={issue.id}><span className="min-w-0 flex-[1_1_220px]"><b className="block">{issue.kind === 'cancel' ? cancelLabel(rent) : issueLabel[issue.kind]}</b>{issue.note && <span className={soft}>{issue.note}</span>}{issue.answer && <span className="mt-0.5 block text-[13px]"><b>Réponse :</b> <span>{issue.answer}</span></span>}</span>
      <span className="flex items-center gap-2"><StatusBadge vivid tone={tone}>{label}</StatusBadge>{!mine && issue.state === 'open' && <ToolButton onClick={() => show(issue)}>Répondre</ToolButton>}{mine && (issue.state === 'open' || issue.state === 'answered') && <ToolButton disabled={busy} onClick={() => void act(() => answerIssue(issue.id, 'close'))}>{issue.state === 'open' ? 'Retirer' : 'C’est réglé'}</ToolButton>}</span></Row>; })}</Card>}
    <Card className="p-0">
      <Row className="border-t-0"><span><b className="block">{rent ? 'Total de la location, TTC' : 'Total de la commande, TTC'}</b><span className={soft}>{buyer ? 'Vous payez directement le fournisseur.' : 'Votre client vous paie directement.'}</span></span><b className="text-lg tabular-nums">{tnd(order.totalMillimes)}</b></Row>
      {rental && Number(rental.depositMillimes) > 0 && !order.cancelled && <Row><span><b className="block">Caution</b><span className={soft}>Rendue au retour, en plus du total</span></span><b className="tabular-nums">{tnd(rental.depositMillimes)}</b></Row>}
      {order.payments.map(payment => <Row key={payment.id}><span><b className="block"><span>Payé le</span> {longDay(payment.paidOn)}</b><span className={payment.state === 'disputed' ? 'text-[13px] font-semibold text-red-700' : soft}>{buyer || payment.state === 'confirmed' ? paymentState[payment.state] : payment.state === 'declared' ? 'Avez-vous reçu ce paiement ?' : 'Vous avez dit : pas reçu'}</span></span>
        <span className="flex flex-wrap items-center gap-2"><b className="tabular-nums">{tnd(payment.amountMillimes)}</b>{!buyer && payment.state !== 'confirmed' && <><StaffButton disabled={busy} onClick={() => void act(() => answerSupplyPayment(payment.id, 'confirm'))}>Reçu</StaffButton>{payment.state === 'declared' && <ToolButton disabled={busy} onClick={() => void act(() => answerSupplyPayment(payment.id, 'dispute'))}>Pas reçu</ToolButton>}</>}{buyer && payment.state !== 'confirmed' && <ToolButton disabled={busy} onClick={() => void act(() => answerSupplyPayment(payment.id, 'withdraw'))}>Retirer</ToolButton>}</span></Row>)}
      {(Number(order.totalMillimes) > 0 || left < 0) && <Row><b>{left < 0 ? 'Payé en trop' : left ? 'Reste à payer' : 'Tout est payé'}</b><span className="flex items-center gap-3">{left !== 0 && <b className="tabular-nums">{tnd(Math.abs(left))}</b>}{buyer && left > 0 && <ToolButton onClick={() => show('payment')}>Noter un paiement</ToolButton>}</span></Row>}
      {!dialog && error && <div className="px-4 pb-3"><Alert>{error}</Alert></div>}
    </Card>
    {dialog === 'delivery' && <DeliveryDialog order={order} busy={busy} error={error} onClose={() => setDialog(null)} onSend={(on, lines, key) => void act(() => noteDelivery(order.id, on, lines, key))} />}
    {dialog === 'issue' && <IssueDialog side={side} rent={rent} canCancel={rent || toDeliver} busy={busy} error={error} onClose={() => setDialog(null)} onSend={(kind, note) => void act(() => openIssue(order.id, side, kind, note))} />}
    {dialog === 'payment' && <PaymentDialog left={left} busy={busy} error={error} onClose={() => setDialog(null)} onSend={(amount, on, method, key) => void act(() => noteSupplyPayment(order.id, amount, on, method, key))} />}
    {dialog && typeof dialog === 'object' && <AnswerDialog issue={dialog} rent={rent} busy={busy} error={error} onClose={() => setDialog(null)} onSend={(action, text) => void act(() => answerIssue(dialog.id, action, text))} />}
  </section>;
}

export const shortPeriod = (from: string, to: string) => `Du ${longDay(from)} au ${longDay(to)}, ${daysBetween(from, to)} jour${daysBetween(from, to) > 1 ? 's' : ''}`;
type Sending = { busy: boolean; error: string; onClose: () => void };
const buttons = ({ busy, onClose }: Sending, label: string, send: () => void, ready = true) => <><button type="button" disabled={busy || !ready} className={dialogAction.main} onClick={send}>{label}</button><button type="button" disabled={busy} className={dialogAction.back} onClick={onClose}>Fermer</button></>;

function DeliveryDialog({ order, onSend, ...sending }: Sending & { order: SupplyOrder; onSend: (on: string, lines: { itemId: string; deliveredMilli: string; refusedMilli: string }[], key: string) => void }) {
  const lines = order.lines.filter(line => Number(line.leftMilli) > 0);
  const [on, setOn] = useState(tunisDay()); const [values, setValues] = useState<Record<string, [string, string]>>(() => Object.fromEntries(lines.map(line => [line.itemId, [quantity(line.leftMilli), '']])));
  const key = useRef(crypto.randomUUID());
  const read = lines.map(line => { const [got, bad] = values[line.itemId]; return { itemId: line.itemId, left: Number(line.leftMilli), got: got.trim() ? readAmount(got) ?? (/^0+$/.test(got.trim()) ? 0 : null) : 0, bad: bad.trim() ? readAmount(bad) ?? (/^0+$/.test(bad.trim()) ? 0 : null) : 0 }; });
  const ready = read.some(line => line.got) && read.every(line => line.got !== null && line.bad !== null && line.bad <= line.got && line.got - line.bad <= line.left);
  const set = (id: string, index: 0 | 1, value: string) => { key.current = crypto.randomUUID(); setValues(now => ({ ...now, [id]: index ? [now[id][0], value] : [value, now[id][1]] })); };
  return <ActionDialog title="Noter une livraison" busy={sending.busy} onClose={sending.onClose} actions={buttons(sending, 'Enregistrer', () => onSend(on, read.filter(line => line.got).map(line => ({ itemId: line.itemId, deliveredMilli: String(line.got), refusedMilli: String(line.bad) })), key.current), ready)}>
    <Field label="Reçue le"><Input type="date" className="bg-white" value={on} max={tunisDay()} onChange={event => setOn(event.target.value)} /></Field>
    <div className="space-y-2"><div className="grid grid-cols-[1fr_5.5rem_5.5rem] gap-2 text-[13px] font-semibold text-ink"><span>Article</span><span className="text-right">Livré</span><span className="text-right">Refusé</span></div>
      {lines.map(line => <div key={line.itemId} className="grid grid-cols-[1fr_5.5rem_5.5rem] items-center gap-2"><span className="min-w-0 text-sm"><b className="block break-words text-ink">{line.label}</b><span className={soft}>{quantity(line.leftMilli)} {line.unit}</span></span>
        <Input aria-label={`Livré : ${line.label}`} inputMode="decimal" className="bg-white text-right" value={values[line.itemId][0]} onChange={event => set(line.itemId, 0, event.target.value)} /><Input aria-label={`Refusé : ${line.label}`} inputMode="decimal" placeholder="0" className="bg-white text-right" value={values[line.itemId][1]} onChange={event => set(line.itemId, 1, event.target.value)} /></div>)}</div>
    <p className={soft}>Ce que vous refusez compte dans « Livré », puis reste à livrer.</p><Alert>{sending.error}</Alert></ActionDialog>;
}

function IssueDialog({ side, rent, canCancel, onSend, ...sending }: Sending & { side: 'buyer' | 'supplier'; rent: boolean; canCancel: boolean; onSend: (kind: SupplyIssueKind, note: string) => void }) {
  const kinds: SupplyIssueKind[] = [...(side === 'buyer' ? ['missing' as const, 'damaged' as const] : []), 'price', ...(canCancel ? ['cancel' as const] : [])];
  const [kind, setKind] = useState(kinds[0]); const [note, setNote] = useState('');
  return <ActionDialog title="Un problème ?" busy={sending.busy} onClose={sending.onClose} actions={buttons(sending, side === 'buyer' ? 'Envoyer au fournisseur' : 'Envoyer au client', () => onSend(kind, note), kind === 'cancel' || Boolean(note.trim()))}>
    <div className="space-y-2.5">{kinds.map(item => <label key={item} className={choice(kind === item)}><input type="radio" name="supply-issue" checked={kind === item} onChange={() => setKind(item)} className="h-4 w-4 accent-vif" />{item === 'cancel' ? cancelLabel(rent) : issueLabel[item]}</label>)}
      <Input aria-label="Explication" className="bg-white" maxLength={500} placeholder="Expliquez en une phrase" value={note} onChange={event => setNote(event.target.value)} />
      <p className={soft}>{side === 'buyer' ? 'Le fournisseur répond ici.' : 'Votre client répond ici.'} <span>D.A.O. garde les échanges et ne décide pas à votre place.</span></p><Alert>{sending.error}</Alert></div></ActionDialog>;
}

function AnswerDialog({ issue, rent, onSend, ...sending }: Sending & { issue: SupplyIssue; rent: boolean; onSend: (action: 'accept' | 'refuse' | 'answer', text: string) => void }) {
  const [text, setText] = useState(''); const cancel = issue.kind === 'cancel';
  return <ActionDialog title={cancel ? cancelLabel(rent) : issueLabel[issue.kind]} busy={sending.busy} onClose={sending.onClose} actions={cancel
    ? <><button type="button" disabled={sending.busy} className={dialogAction.main} onClick={() => onSend('accept', text)}>Accepter l’annulation</button><button type="button" disabled={sending.busy} className={dialogAction.back} onClick={() => onSend('refuse', text)}>Refuser</button></>
    : buttons(sending, 'Envoyer ma réponse', () => onSend('answer', text), Boolean(text.trim()))}>
    {issue.note && <p>{issue.note}</p>}{cancel && <p>{rent ? 'La location s’arrête et son total passe à zéro.' : 'Ce qui n’est pas encore livré est retiré, et le total baisse.'}</p>}
    <Input aria-label="Votre réponse" className="bg-white" maxLength={500} placeholder={cancel ? 'Un mot, si vous voulez' : 'Votre réponse'} value={text} onChange={event => setText(event.target.value)} /><Alert>{sending.error}</Alert></ActionDialog>;
}

function PaymentDialog({ left, onSend, ...sending }: Sending & { left: number; onSend: (amount: number, on: string, method: string, key: string) => void }) {
  const [amount, setAmount] = useState(quantity(left)); const [on, setOn] = useState(tunisDay()); const [method, setMethod] = useState('transfer');
  const key = useRef(crypto.randomUUID()), value = readAmount(amount), changed = <T,>(set: (value: T) => void) => (next: T) => { key.current = crypto.randomUUID(); set(next); };
  return <ActionDialog title="Noter un paiement" busy={sending.busy} onClose={sending.onClose} actions={buttons(sending, 'Enregistrer', () => value && onSend(value, on, method, key.current), Boolean(value && value <= left && on))}>
    <Field label="Montant (TND)"><Input inputMode="decimal" className="bg-white text-right font-bold" value={amount} onChange={event => changed(setAmount)(event.target.value)} /></Field>
    <div className="grid grid-cols-2 gap-2.5"><Field label="Payé le"><Input type="date" className="bg-white" value={on} max={tunisDay()} onChange={event => changed(setOn)(event.target.value)} /></Field><Field label="Moyen"><select className={selectClass} value={method} onChange={event => changed(setMethod)(event.target.value)}>{Object.entries(methods).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field></div>
    <p className={soft}>Le fournisseur confirme. Aucun argent ne passe par D.A.O.</p><Alert>{sending.error}</Alert></ActionDialog>;
}
