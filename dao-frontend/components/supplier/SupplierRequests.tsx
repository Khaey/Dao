'use client';
// #1088 — Demandes reçues et commandes du Fournisseur / Loueur. Il ne voit jamais le chantier, ni les autres prix.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import { ArrowRight, CalendarDays, FilePen, HardHat, MapPin, MessageCircle, UserRound, type LucideIcon } from 'lucide-react';
import ProjectHero from '../project-tabs/ProjectHero';
import { StaffButton } from '../backoffice/PageChrome';
import { Card, DataTable, Input, StatusBadge, ToolButton, useConfirm, type DataColumn } from '../ui';
import { cn } from '../../lib/utils';
import { tunisDay } from '../../lib/tunis-day';
import { claimRequests, daysBetween, inboxState, longDay, message, orderState, quantity, readAmount, readInbox, sendQuote, shortDay, tnd, withVat, type SupplierRequest, type SupplyQuote } from '../../lib/supply';
import { readSupplier, type SupplierProfile } from '../../lib/supplier';
import OrderPage, { shortPeriod } from '../supply/OrderPage';
import { Alert, Field, H, Waiting, selectClass, shop, soft, useRead } from '../supply/parts';

const home = { href: '/app', label: 'Tableau de bord' };
/** Les demandes envoyées à son adresse, ou par un lien, le rejoignent à l'ouverture. */
export const readRequests = async () => { await claimRequests(); return readInbox(); };
const who = (request: SupplierRequest) => request.buyer === 'client' ? 'Client' : 'Artisan';
const Buyer = ({ request }: { request: SupplierRequest }) => request.order?.buyerName ? <>{request.order.buyerName}</> : <><span>{who(request)}</span>{request.trade && <>, <span className="lowercase">{request.trade}</span></>}</>;
const when = (request: SupplierRequest) => request.kind === 'rent' && request.from && request.to ? `Du ${shortDay(request.from)} au ${shortDay(request.to)}` : request.preparing ? 'Pour préparer un devis' : `${request.items.length} article${request.items.length > 1 ? 's' : ''}`;
const due = (request: SupplierRequest) => request.order?.kind === 'rent' ? null : request.quote?.deliveredOn ?? request.neededOn;

export function RequestTable({ rows, label, empty, orders = false }: { rows: SupplierRequest[]; label: string; empty: string; orders?: boolean }) {
  const router = useRouter(), href = (request: SupplierRequest) => request.order ? `/app/fournisseur/commandes/${request.order.id}` : `/app/fournisseur/demandes/${request.id}`;
  const columns: DataColumn<SupplierRequest>[] = [
    { id: 'w', header: orders ? 'Commande' : 'Demande', cell: request => <><span className="block">{request.title}</span><span className={cn(soft, 'block font-normal')}>{when(request)}</span></> },
    { id: 'c', header: 'De', width: '25%', stackLabel: '', cell: request => <><span className="block"><Buyer request={request} /></span><span className={cn(soft, 'block font-normal')}>{request.place}</span></> },
    { id: 'k', header: 'Type', width: '12%', stackLabel: '', cell: request => request.kind === 'rent' ? 'Location' : 'Achat' },
    orders ? { id: 'p', header: 'Total, TTC', width: '14%', align: 'right', stackLabel: '', cell: request => <b className="whitespace-nowrap">{request.order && tnd(request.order.totalMillimes)}</b> }
      : { id: 'd', header: 'Pour le', width: '12%', stackLabel: 'Pour le', cell: request => { const date = request.kind === 'rent' ? request.from : due(request); return date ? shortDay(date) : '—'; } },
    { id: 's', header: 'État', width: '17%', cell: request => { const state = inboxState(request); return <StatusBadge vivid tone={state.tone}>{state.label}</StatusBadge>; } },
    { id: 'o', header: '', width: '6%', align: 'right', cell: request => <Link href={href(request)} aria-label={`Ouvrir ${request.title}`} className="inline-flex min-h-10 items-center text-teal"><ArrowRight size={18} aria-hidden="true" /></Link> }];
  return <DataTable deck label={label} rows={rows} columns={columns} rowKey={request => request.id} onRowActivate={request => router.push(href(request))} rowActionLabel={request => `Ouvrir ${request.title}`} empty={<p className="py-6 text-center text-sm text-ink/60">{empty}</p>} />;
}

export function RequestList({ orders = false }: { orders?: boolean }) {
  const { data, error, load } = useRead(readRequests), title = orders ? 'Commandes' : 'Demandes de prix';
  if (!data) return <Waiting title={title} photo={shop} error={error} retry={() => void load()} />;
  return <section className="mx-auto max-w-6xl space-y-3.5" aria-labelledby="supplier-list-title"><ProjectHero slim as="h1" titleId="supplier-list-title" photo={shop} title={title}>{orders ? 'Vos ventes et vos locations.' : 'Répondez avec votre prix.'}</ProjectHero>
    <Card className="p-4"><RequestTable orders={orders} label={title} rows={data.filter(request => Boolean(request.order) === orders)} empty={orders ? 'Aucune commande pour le moment.' : 'Aucune demande pour le moment. Vous serez prévenu dès qu’une demande arrive.'} /></Card></section>;
}

export function SupplierOrder({ orderId }: { orderId: string }) {
  const { data, error, load } = useRead(readInbox), back = { href: '/app/fournisseur/commandes', label: 'Commandes' };
  const request = data?.find(item => item.order?.id === orderId);
  if (!request?.order) return <Waiting title="Commande" back={back} photo={shop} error={data ? 'Cette commande n’existe pas ou n’est pas la vôtre.' : error} retry={() => void load()} />;
  const quote = request.quote;
  return <OrderPage side="supplier" order={request.order} title={request.title} back={back} reload={load} rental={quote?.from && quote.to ? { from: quote.from, to: quote.to, depositMillimes: quote.depositMillimes } : null} />;
}

export function SupplierRequestPage({ requestId }: { requestId: string }) {
  const { data, error, load } = useRead(useCallback(async () => { const [requests, profile] = await Promise.all([readInbox(), readSupplier()]); return { requests, profile }; }, []));
  const request = data?.requests.find(item => item.id === requestId);
  if (!data || !request) return <Waiting title="Demande de prix" back={home} photo={shop} error={data ? 'Cette demande n’existe pas ou ne vous est plus adressée.' : error} retry={() => void load()} />;
  if (request.order) return <SupplierOrder orderId={request.order.id} />;
  return <Reply key={request.quote?.id ?? 'new'} request={request} profile={data.profile} />;
}

const Pill = ({ on, children, set }: { on: boolean; children: string; set: () => void }) => <button type="button" aria-pressed={on} onClick={set} className={cn('min-h-10 rounded-chip border px-3 text-[13px] text-ink', on ? 'border-vif bg-deck-open font-semibold' : 'border-deck-line')}>{children}</button>;
const amount = (millimes?: string | null) => millimes && Number(millimes) ? quantity(millimes) : '';
/** Un champ vide vaut zéro ; un champ mal écrit bloque l'envoi au lieu d'être deviné. */
const optionalAmount = (text: string) => !text.trim() || /^0+$/.test(text.trim()) ? 0 : readAmount(text);
function Reply({ request, profile }: { request: SupplierRequest; profile: SupplierProfile }) {
  const rent = request.kind === 'rent', last: SupplyQuote | null = request.quote?.state === 'sent' ? request.quote : null, today = tunisDay(), router = useRouter(); const [ask, dialog] = useConfirm();
  const depots = profile.depots.filter(depot => rent ? depot.rents : depot.sells), future = (value: string | null | undefined) => value && value >= today ? value : '';
  const [ttc, setTtc] = useState(!last?.vatBps); const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(request.items.map(item => [item.id, amount(last?.lines[item.id]?.priceMillimes)])));
  const [free, setFree] = useState(!last || (last.from === request.from && last.to === request.to)); const [from, setFrom] = useState(last?.from ?? request.from ?? ''); const [to, setTo] = useState(last?.to ?? request.to ?? '');
  const [perDay, setPerDay] = useState(amount(last?.dayMillimes)); const [transport, setTransport] = useState(amount(last?.transportMillimes)); const [deposit, setDeposit] = useState(amount(last?.depositMillimes));
  const [on, setOn] = useState(future(last?.deliveredOn) || future(request.neededOn)); const [depot, setDepot] = useState(last?.depotId ?? depots[0]?.id ?? ''); const [until, setUntil] = useState(future(last?.validUntil));
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const vat = ttc ? 0 : 1900, start = free ? request.from ?? '' : from, end = free ? request.to ?? '' : to, days = start && end && end >= start ? daysBetween(start, end) : 0;
  const lines = request.items.filter(item => prices[item.id].trim()).map(item => ({ itemId: item.id, value: readAmount(prices[item.id]) })), carriage = optionalAmount(transport), held = optionalAmount(deposit), rate = readAmount(perDay);
  const priced = rent ? Boolean(rate && days) : lines.length > 0 && lines.every(line => line.value);
  const total = !priced || carriage === null ? null : (rent ? withVat(rate! * days, vat) : lines.reduce((sum, line) => sum + withVat(line.value!, vat), 0)) + withVat(carriage, vat);
  const ready = total !== null && held !== null && Boolean(until) && until >= today && (rent ? start >= today : Boolean(on) && on >= today), missing = rent ? 0 : request.items.length - lines.length;
  async function send(input: Record<string, unknown>) { setBusy(true); setError(''); try { await sendQuote({ requestId: request.id, ...input }); router.push('/app/fournisseur/demandes'); } catch (problem) { setError(message(problem)); setBusy(false); } }
  const submit = () => void send({ vatBps: vat, transportMillimes: String(carriage), validUntil: until, depotId: depot || null, ...(rent ? { dayMillimes: String(rate), depositMillimes: String(held), from: start, to: end } : { deliveredOn: on, lines: lines.map(line => ({ itemId: line.itemId, priceMillimes: String(line.value) })) }) });
  const facts: [LucideIcon, React.ReactNode][] = [...(rent && request.from && request.to ? [[CalendarDays, shortPeriod(request.from, request.to)] as [LucideIcon, string]] : []), ...(request.preparing ? [[FilePen, 'Pour préparer un devis'] as [LucideIcon, string]] : []), ...(request.neededOn ? [[CalendarDays, <><span>Vers le</span> {longDay(request.neededOn)}</>] as [LucideIcon, React.ReactNode]] : []),
    [MapPin, request.place], [request.buyer === 'client' ? UserRound : HardHat, <Buyer request={request} />], ...(request.note ? [[MessageCircle, request.note] as [LucideIcon, string]] : [])];
  const money = 'bg-white text-right font-bold', valid = <Field label="Prix valable jusqu’au"><Input type="date" min={today} className="bg-white" value={until} onChange={event => setUntil(event.target.value)} /></Field>;
  const taxes = <div className="flex items-center gap-2" role="group" aria-label="Mes prix sont"><span className={soft}>Mes prix sont</span><Pill on={!ttc} set={() => setTtc(false)}>HT</Pill><Pill on={ttc} set={() => setTtc(true)}>TTC</Pill></div>;
  const footer = <div className="space-y-2 border-t border-deck-line pt-3">{!ttc && <p className={soft}>La TVA de 19 % est ajoutée au total.</p>}{missing > 0 && lines.length > 0 && <p className={soft}>Un article sans prix sera montré « Pas de prix » : votre réponse sera incomplète.</p>}
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm"><span>{rent ? 'Total de la location, TTC' : 'Total livré, TTC'}</span> <b className="ml-1 whitespace-nowrap text-lg tabular-nums">{total === null ? '—' : tnd(total)}</b>{rent && Boolean(held) && <span className={cn(soft, 'block')}><span>Caution en plus, rendue au retour :</span> {tnd(held!)}</span>}</p>
      <div className="flex gap-2 max-sm:w-full"><ToolButton className="min-h-11 max-sm:flex-1 max-sm:justify-center" disabled={busy} onClick={() => void ask({ title: 'Refuser cette demande ?', text: 'Votre client sera prévenu. Vous pourrez encore envoyer un prix plus tard.', confirm: 'Je ne peux pas' }).then(yes => { if (yes) void send({ decline: true }); })}>Je ne peux pas</ToolButton><StaffButton className="max-sm:flex-1" disabled={busy || !ready} onClick={submit}>{last ? 'Changer mon prix' : 'Envoyer mon prix'}</StaffButton></div></div><Alert>{error}</Alert></div>;
  const depotField = depots.length > 1 && <Field label="Depuis"><select className={selectClass} value={depot} onChange={event => setDepot(event.target.value)}>{depots.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>;
  return <section className="mx-auto max-w-6xl space-y-3.5" aria-labelledby="supplier-reply-title"><ProjectHero slim as="h1" titleId="supplier-reply-title" back={{ href: '/app/fournisseur/demandes', label: 'Demandes de prix' }} photo={shop} title={request.title}><span>{rent ? 'Demande de location à' : 'Demande de prix à'}</span> {request.place}</ProjectHero>
    <div className="grid items-start gap-3.5 lg:grid-cols-[1fr_1.7fr]">
      <Card className="space-y-2.5 p-4"><H>La demande</H>{facts.map(([Icon, content], index) => <p key={index} className="flex items-center gap-2.5 text-sm"><Icon size={18} className="shrink-0 text-vif" aria-hidden="true" /><span className="min-w-0 break-words">{content}</span></p>)}
        {rent && <ul className="space-y-1 border-t border-deck-line pt-2.5 text-sm">{request.items.map(item => <li key={item.id} className="flex justify-between gap-3"><span className="min-w-0 break-words">{item.label}</span><b className="whitespace-nowrap">{quantity(item.quantityMilli)}</b></li>)}</ul>}
        <p className={soft}>Le nom, l’adresse et le téléphone apparaissent quand il commande.</p></Card>
      {request.closed ? <Card className="p-4"><H hint="Votre client ne prend plus de prix pour cette demande.">Demande fermée</H></Card>
      : rent ? <Card className="space-y-3.5 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><H>Votre prix</H>{taxes}</div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Disponibilité"><Pill on={free} set={() => setFree(true)}>Disponible à ces dates</Pill><Pill on={!free} set={() => setFree(false)}>Autres dates</Pill></div>
        {!free && <div className="grid grid-cols-2 gap-2"><Field label="Du"><Input type="date" min={today} className="bg-white" value={from} onChange={event => setFrom(event.target.value)} /></Field><Field label="Au"><Input type="date" min={from || today} className="bg-white" value={to} onChange={event => setTo(event.target.value)} /></Field></div>}
        <div className="grid grid-cols-2 items-end gap-2.5 lg:grid-cols-4"><Field label="Par jour (TND)"><Input inputMode="decimal" className={money} value={perDay} onChange={event => setPerDay(event.target.value)} /></Field><Field label="Aller-retour (TND)"><Input inputMode="decimal" className={money} placeholder="0" value={transport} onChange={event => setTransport(event.target.value)} /></Field><Field label="Caution (TND)"><Input inputMode="decimal" className={money} placeholder="0" value={deposit} onChange={event => setDeposit(event.target.value)} /></Field>{valid}{depotField}</div>{footer}</Card>
      : <Card className="p-0"><div className="flex flex-wrap items-center justify-between gap-2 p-4 pb-3"><H>Votre prix</H>{taxes}</div>
        {request.items.map(item => <div key={item.id} className="flex min-h-[54px] items-center gap-3 border-t border-deck-line px-4 py-1.5 text-sm"><span className="min-w-0 flex-1"><b className="block break-words">{item.label}</b><span className={soft}>{quantity(item.quantityMilli)} {item.unit}</span></span><Input aria-label={`Prix pour ${item.label}`} inputMode="decimal" placeholder="Prix total" className={cn(money, 'w-28 placeholder:font-normal')} value={prices[item.id]} onChange={event => setPrices(now => ({ ...now, [item.id]: event.target.value }))} /><span className="font-semibold">TND</span></div>)}
        <div className="space-y-3 border-t border-deck-line p-4"><div className="grid grid-cols-2 items-end gap-2.5 lg:grid-cols-4"><Field label="Transport (TND)"><Input inputMode="decimal" className={money} placeholder="0" value={transport} onChange={event => setTransport(event.target.value)} /></Field><Field label="Livré le"><Input type="date" min={today} className="bg-white" value={on} onChange={event => setOn(event.target.value)} /></Field>{depotField}{valid}</div>{footer}</div></Card>}
    </div>{dialog}
  </section>;
}
export const supplierCounts = (requests: SupplierRequest[]) => {
  const orders = requests.flatMap(request => request.order && !request.order.cancelled ? [{ order: request.order, to: request.quote?.to ?? null }] : []);
  return { toAnswer: requests.filter(request => inboxState(request).label === 'À répondre').length, sent: requests.filter(request => inboxState(request).label === 'Prix envoyé').length,
    toDeliver: orders.filter(({ order }) => order.kind === 'sale' && order.lines.some(line => Number(line.leftMilli) > 0)).length, rented: orders.filter(({ order, to }) => order.kind === 'rent' && (!to || to >= tunisDay())).length,
    toConfirm: orders.flatMap(({ order }) => order.payments).filter(payment => payment.state === 'declared').length, problems: orders.filter(({ order }) => orderState(order).tone === 'problem').length };
};
