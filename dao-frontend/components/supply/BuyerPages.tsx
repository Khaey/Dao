'use client';
// Acheteur : l'Artisan qui prépare son devis ou réalise son lot, et le Client qui achète pour son chantier. Mêmes écrans.
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, EyeOff, Link2, Mail, Plus, ShoppingCart, X } from 'lucide-react';
import ProjectHero from '../project-tabs/ProjectHero';
import { StaffButton } from '../backoffice/PageChrome';
import { primaryAction, secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import { ActionDialog, Card, DataTable, Input, StatusBadge, ToolButton, dialogAction, useConfirm, type DataColumn } from '../ui';
import { cn } from '../../lib/utils';
import { tunisDay } from '../../lib/tunis-day';
import { askPrice, cheapest, closeRequest, invitationLink, inviteSupplier, keepQuote, longDay, message, orderQuote, orderState, quantity, readAmount, readBuyer, readSuppliers, requestState, shortDay, tnd, type BuyerRequest, type SupplyBuyer, type SupplyKind, type SupplyOrder, type SupplyQuote } from '../../lib/supply';
import OrderPage, { shortPeriod } from './OrderPage';
import { Alert, Field, H, Waiting, choice, selectClass, site, soft, textLink, useRead } from './parts';

const useBuyer = (projectId: string) => useRead(useCallback(() => readBuyer(projectId), [projectId]));
const awarded = (buyer: SupplyBuyer, request: BuyerRequest) => request.role === 'client' ? buyer.role === 'client' : buyer.lots.some(lot => lot.id === request.lotId && lot.awarded);
const purpose = (buyer: SupplyBuyer) => buyer.role === 'contractor' && !buyer.lots.some(lot => lot.awarded) ? 'Pour préparer mon devis' : buyer.site;
const listOf = (projectId: string) => ({ href: `/app/achats/${projectId}`, label: 'Achats et locations' });

/** Entrée discrète, dans le devis, le suivi ou le budget. Rien ne s'affiche tant que le service est fermé et que rien n'a été demandé. */
export function SupplyCard({ projectId, className }: { projectId: string; className?: string }) {
  const [buyer, setBuyer] = useState<SupplyBuyer | null>(null);
  useEffect(() => { let live = true; readBuyer(projectId).then(data => { if (live) setBuyer(data?.requests ? data : null); }, () => undefined); return () => { live = false; }; }, [projectId]);
  if (!buyer || (!buyer.canAsk && !buyer.requests.length)) return null;
  const waiting = buyer.requests.filter(request => !request.closed && !request.orders.length && request.quotes.some(quote => quote.state === 'sent'));
  const latest = waiting[0], best = latest && cheapest(latest), prices = latest?.quotes.filter(quote => quote.state === 'sent').length ?? 0;
  return <Card className={cn('flex flex-wrap items-center justify-between gap-3 p-4', className)}>
    <div className="flex min-w-0 flex-[1_1_240px] items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-field bg-[#FFE3CF] text-vif"><ShoppingCart size={20} aria-hidden="true" /></span>
      {latest ? <div className="min-w-0"><p className="font-bold"><span>{latest.title}</span> : <span>{prices} prix reçu{prices > 1 ? 's' : ''}</span></p>{best && <p className={soft}><span>Le moins cher, livré et taxes comprises :</span> <b className="whitespace-nowrap text-ink">{tnd(best.totalMillimes)}</b></p>}</div>
        : <div className="min-w-0"><p className="font-bold">Achats et locations</p><p className={soft}>{buyer.requests.length ? 'Vos demandes de prix et vos commandes.' : 'Demandez le prix de vos matériaux ou d’un matériel à louer.'}</p></div>}</div>
    <span className="flex gap-2 max-sm:w-full">{buyer.requests.length > 0 && <Link href={`/app/achats/${projectId}`} className={cn(secondaryAction, 'max-sm:flex-1')}>{latest ? 'Tout voir' : 'Ouvrir'}</Link>}
      {latest ? <Link href={`/app/achats/${projectId}/demande/${latest.id}`} className={cn(primaryAction, 'max-sm:flex-1')}>Comparer</Link> : buyer.canAsk && <Link href={`/app/achats/${projectId}/nouveau`} className={cn(secondaryAction, 'max-sm:flex-1')}>Demander un prix</Link>}</span>
  </Card>;
}

type ListRow = { id: string; request: BuyerRequest; order: SupplyOrder | null; quote: SupplyQuote | null };
export function SupplyList({ projectId }: { projectId: string }) {
  const { data, error, load } = useBuyer(projectId); const router = useRouter();
  const [ordering, setOrdering] = useState<ListRow | null>(null);
  const rows = useMemo<ListRow[]>(() => (data?.requests ?? []).flatMap((request): ListRow[] => request.orders.length ? request.orders.map(order => ({ id: order.id, request, order, quote: null })) : [{ id: request.id, request, order: null, quote: request.quotes.find(quote => quote.id === request.keptQuoteId) ?? null }]), [data]);
  const back = data?.role === 'client' ? { href: `/app/projects/${projectId}?tab=budget`, label: 'Budget' } : data?.lots.some(lot => lot.awarded) ? { href: `/app/native-execution/${projectId}`, label: 'Suivi du chantier' } : { href: '/app/artisan', label: 'DAO disponibles' };
  if (!data) return <Waiting title="Achats et locations" photo={site} error={error} retry={() => void load()} />;
  const columns: DataColumn<ListRow>[] = [
    { id: 'n', header: 'Achat ou location', cell: ({ request, order, quote }) => <><span className="block">{request.title}</span><span className={cn(soft, 'block font-normal')}>{order ? order.supplier : quote ? <>{quote.supplier}{quote.validUntil && <>, <span>prix valable jusqu’au</span> {longDay(quote.validUntil)}</>}</> : answers(request)}</span></> },
    { id: 'k', header: 'Type', width: '12%', stackLabel: '', cell: ({ request }) => request.kind === 'rent' ? 'Location' : 'Achat' },
    { id: 'p', header: 'Livré, TTC', stackLabel: '', align: 'right', width: '15%', cell: ({ request, order, quote }) => <b className="whitespace-nowrap">{order ? tnd(order.totalMillimes) : quote ? tnd(quote.totalMillimes) : request.quotes.some(item => item.state === 'sent') ? 'À comparer' : '—'}</b> },
    { id: 'e', header: 'État', width: '17%', cell: ({ request, order }) => { const state = order ? orderState(order) : requestState(request); return <StatusBadge vivid tone={state.tone}>{state.label}</StatusBadge>; } },
    { id: 'o', header: '', width: '14%', align: 'right', cell: row => row.quote && !row.quote.expired && !row.request.closed && awarded(data, row.request) ? <StaffButton onClick={() => setOrdering(row)}>Commander</StaffButton> : <Link href={row.order ? `/app/achats/${projectId}/commande/${row.order.id}` : `/app/achats/${projectId}/demande/${row.request.id}`} aria-label={`Ouvrir ${row.request.title}`} className="inline-flex min-h-10 items-center rounded-field border border-deck-line px-3 text-sm font-semibold text-ink hover:bg-sand">Ouvrir</Link> }];
  return <section className="mx-auto max-w-6xl space-y-3.5" aria-labelledby="supply-title">
    <ProjectHero slim as="h1" titleId="supply-title" back={back} photo={site} title="Achats et locations">{purpose(data)}</ProjectHero>
    <Card className="space-y-3 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className={cn(soft, 'flex items-center gap-2')}><EyeOff size={16} className="shrink-0" aria-hidden="true" />Vos prix d’achat ne sont visibles que par vous.</p>{data.canAsk && <Link href={`/app/achats/${projectId}/nouveau`} className={cn(secondaryAction, 'max-sm:w-full')}><Plus size={16} aria-hidden="true" />Demander un prix</Link>}</div>
      <DataTable deck label="Achats et locations" rows={rows} columns={columns} rowKey={row => row.id} empty={<p className="py-6 text-center text-sm text-ink/60">Rien pour le moment. Demandez un prix pour commencer.</p>} /></Card>
    {ordering?.quote && <OrderDialog place={data.place} request={ordering.request} quote={ordering.quote} onClose={() => setOrdering(null)} onDone={id => router.push(`/app/achats/${projectId}/commande/${id}`)} />}
  </section>;
}
const answers = (request: BuyerRequest) => { const prices = request.quotes.filter(quote => quote.state === 'sent').length; return prices ? `${prices} prix reçu${prices > 1 ? 's' : ''}` : request.asked ? `Demandé à ${request.asked} fournisseur${request.asked > 1 ? 's' : ''}` : 'Aucun fournisseur invité'; };

type Draft = { key: number; label: string; quantity: string; unit: string };
let draftKey = 0;
const draft = (unit = ''): Draft => ({ key: ++draftKey, label: '', quantity: '', unit });
export function SupplyAsk({ projectId }: { projectId: string }) {
  const { data, error, load } = useBuyer(projectId); const router = useRouter(); const wanted = useSearchParams().get('lot');
  const [kind, setKind] = useState<SupplyKind>('sale'); const [items, setItems] = useState<Draft[]>(() => [draft()]); const [place, setPlace] = useState<string | null>(null);
  const [lotId, setLotId] = useState<string | null>(null); const [more, setMore] = useState(false); const [neededOn, setNeededOn] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [note, setNote] = useState('');
  const [suppliers, setSuppliers] = useState<{ id: string; name: string; depot: string; used: boolean }[] | null>(null); const [chosen, setChosen] = useState<string[]>([]);
  const [emails, setEmails] = useState<string[]>([]); const [email, setEmail] = useState(''); const [asking, setAsking] = useState(false); const [link, setLink] = useState(false);
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState(''); const [created, setCreated] = useState<{ id: string; link: string | null; failed: string[] } | null>(null);
  const governorateId = data?.governorateId;
  useEffect(() => { if (!governorateId || !data?.canAsk) return; let live = true; setSuppliers(null); setChosen([]);
    readSuppliers(projectId, kind, governorateId).then(list => { if (live) setSuppliers(list); }, () => { if (live) setSuppliers([]); }); return () => { live = false; }; }, [projectId, kind, governorateId, data?.canAsk]);
  const back = listOf(projectId);
  if (!data) return <Waiting title="Demander un prix" back={back} photo={site} error={error} retry={() => void load()} />;
  if (!data.canAsk) return <Waiting title="Demander un prix" back={back} photo={site} error="Les demandes de prix ne sont pas ouvertes pour le moment." retry={() => void load()} />;
  const rent = kind === 'rent', today = tunisDay(), lot = lotId ?? data.lots.find(item => item.id === wanted)?.id ?? data.lots[0]?.id ?? null, where = place ?? data.place;
  const written = items.filter(item => item.label.trim() || item.quantity.trim() || (!rent && item.unit.trim()));
  const pendingEmail = email.trim().toLowerCase(), validEmail = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(pendingEmail), invited = [...new Set([...emails, ...(validEmail ? [pendingEmail] : [])])];
  const count = chosen.length + invited.length + (link ? 1 : 0);
  const ready = written.length > 0 && written.every(item => item.label.trim() && readAmount(item.quantity) && (rent || item.unit.trim())) && Boolean(where.trim()) && (!rent || (from && to && to >= from)) && count > 0 && (!pendingEmail || validEmail);
  const change = (key: number, field: 'label' | 'quantity' | 'unit', value: string) => setItems(now => now.map(item => item.key === key ? { ...item, [field]: value } : item));
  const open = (id: string) => router.push(`/app/achats/${projectId}/demande/${id}`);
  async function send() {
    setBusy(true); setProblem('');
    try {
      const id = await askPrice({ projectId, lotId: data!.role === 'contractor' ? lot : null, kind, governorateId: data!.governorateId, place: where.trim(), neededOn: rent ? null : neededOn || null, from: rent ? from : null, to: rent ? to : null, note: note.trim(), supplierIds: chosen,
        items: written.map(item => ({ label: item.label.trim(), quantityMilli: String(readAmount(item.quantity)), unit: rent ? 'pièces' : item.unit.trim() })) });
      const failed: string[] = []; let url: string | null = null;
      for (const address of invited) await inviteSupplier(id, address).then(result => { if (result.sent === false) failed.push(address); }, () => { failed.push(address); });
      if (link) url = await inviteSupplier(id, null).then(result => result.token ? invitationLink(result.token) : null, () => null);
      if (failed.length || link) setCreated({ id, link: url, failed }); else open(id);
    } catch (reason) { setProblem(message(reason)); }
    setBusy(false);
  }
  return <section className="mx-auto max-w-6xl space-y-3.5" aria-labelledby="supply-ask-title">
    <ProjectHero slim as="h1" titleId="supply-ask-title" back={back} photo={site} title="Demander un prix">{purpose(data)}</ProjectHero>
    <div className="grid items-start gap-3.5 lg:grid-cols-[1.5fr_1fr]">
      <Card className="space-y-3 p-4"><H>De quoi avez-vous besoin ?</H>
        <div className="grid grid-cols-2 gap-2">{([['sale', 'Acheter'], ['rent', 'Louer']] as const).map(([id, label]) => <label key={id} className={choice(kind === id)}><input type="radio" name="supply-kind" checked={kind === id} onChange={() => setKind(id)} className="h-4 w-4 accent-vif" />{label}</label>)}</div>
        {data.lots.length > 1 && <Field label="Pour le lot"><select className={selectClass} value={lot ?? ''} onChange={event => setLotId(event.target.value)}>{data.lots.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></Field>}
        <div className="space-y-2">{items.map((item, index) => <div key={item.key} className={cn('grid items-center gap-2', rent ? 'grid-cols-[1fr_4.5rem_2.25rem]' : 'grid-cols-[1.7fr_.7fr_.8fr_2.25rem]')}>
          <Input aria-label={rent ? 'Matériel' : 'Article'} className="bg-white" maxLength={160} placeholder={rent ? 'Bétonnière' : 'Ciment'} value={item.label} onChange={event => change(item.key, 'label', event.target.value)} />
          <Input aria-label="Quantité" inputMode="decimal" className="bg-white px-2.5 text-right" placeholder={rent ? '1' : '60'} value={item.quantity} onChange={event => change(item.key, 'quantity', event.target.value)} />
          {!rent && <Input aria-label="Unité" className="bg-white px-2.5" maxLength={30} placeholder="sacs" value={item.unit} onChange={event => change(item.key, 'unit', event.target.value)} />}
          {items.length > 1 ? <button type="button" aria-label={`Retirer l’article ${index + 1}`} onClick={() => setItems(now => now.filter(other => other.key !== item.key))} className="flex h-10 w-9 items-center justify-center rounded-field text-ink/60 hover:bg-sand"><X size={16} aria-hidden="true" /></button> : <span />}</div>)}
          {items.length < 40 && <button type="button" onClick={() => setItems(now => [...now, draft()])} className={textLink}><Plus size={16} aria-hidden="true" />{rent ? 'Ajouter un matériel' : 'Ajouter un article'}</button>}</div>
        {rent && <div className="grid grid-cols-2 gap-2"><Field label="Du"><Input type="date" min={today} className="bg-white" value={from} onChange={event => setFrom(event.target.value)} /></Field><Field label="Au"><Input type="date" min={from || today} className="bg-white" value={to} onChange={event => setTo(event.target.value)} /></Field></div>}
        <Field label="Livraison à"><Input className="bg-white" maxLength={160} value={where} onChange={event => setPlace(event.target.value)} /></Field>
        {more ? <div className={cn('grid gap-2.5', !rent && 'sm:grid-cols-2')}>{!rent && <Field label="Vers le" optional><Input type="date" min={today} className="bg-white" value={neededOn} onChange={event => setNeededOn(event.target.value)} /></Field>}<Field label="Message" optional><Input className="bg-white" maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></Field></div>
          : <button type="button" onClick={() => setMore(true)} className={cn(textLink, 'flex')}><Plus size={16} aria-hidden="true" />{rent ? 'Ajouter un message' : 'Préciser une date ou un message'}</button>}</Card>
      <Card className="space-y-2 p-4"><H hint={suppliers?.length ? 'Ils livrent dans ce gouvernorat' : undefined}>À qui demander ?</H>
        {!suppliers ? <div className="h-14 animate-pulse rounded-tile bg-black/[0.06]"><p role="status" className="sr-only">Chargement…</p></div>
          : suppliers.length ? <div className="max-h-[320px] space-y-2 overflow-y-auto">{suppliers.map(item => { const on = chosen.includes(item.id); return <label key={item.id} className={cn('flex min-h-[52px] cursor-pointer items-center gap-3 rounded-tile border px-3 py-1.5 text-sm', on ? 'border-vif bg-deck-open/60' : 'border-deck-line')}><input type="checkbox" checked={on} disabled={!on && chosen.length >= 10} onChange={() => setChosen(now => on ? now.filter(id => id !== item.id) : [...now, item.id])} className="h-5 w-5 shrink-0 accent-vif" /><span className="min-w-0"><b className="block break-words font-semibold text-ink">{item.name}</b><span className={soft}>{item.depot}{item.used && <>, <span>déjà utilisé</span></>}</span></span></label>; })}</div>
          : <p className={soft}>Aucun fournisseur inscrit ici pour le moment. Invitez le vôtre.</p>}
        <div className="space-y-2 border-t border-deck-line pt-2.5"><p className="text-sm font-semibold">Inviter mon fournisseur habituel</p>
          <div className="grid grid-cols-2 gap-2"><ToolButton aria-expanded={asking} className={cn('min-h-11 justify-center', asking && 'border-vif bg-deck-open/60')} onClick={() => setAsking(value => !value)}><Mail size={16} aria-hidden="true" />E-mail</ToolButton><ToolButton aria-pressed={link} className={cn('min-h-11 justify-center', link && 'border-vif bg-deck-open/60')} onClick={() => setLink(value => !value)}><Link2 size={16} aria-hidden="true" />Lien à envoyer</ToolButton></div>
          {asking && <div className="flex gap-2"><Input type="email" aria-label="Adresse e-mail du fournisseur" className="bg-white" maxLength={320} placeholder="magasin@exemple.tn" value={email} onChange={event => setEmail(event.target.value)} /><ToolButton className="min-h-11" disabled={!validEmail} onClick={() => { setEmails(invited); setEmail(''); }}>Ajouter</ToolButton></div>}
          {emails.map(address => <p key={address} className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 break-all">{address}</span><button type="button" aria-label={`Retirer ${address}`} onClick={() => setEmails(now => now.filter(other => other !== address))} className="flex h-10 w-10 shrink-0 items-center justify-center text-ink/60"><X size={16} aria-hidden="true" /></button></p>)}
          {link && <p className={soft}>Le lien s’affiche après l’envoi : vous le partagez par message.</p>}</div>
        <p className={cn(soft, 'flex items-start gap-2')}><EyeOff size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{data.role === 'client' ? 'Il ne voit ni votre nom, ni votre budget, ni les autres prix.' : 'Il ne voit ni le Client, ni votre devis, ni les autres prix.'}</span></p>
        <Alert>{problem}</Alert>
        <StaffButton className="w-full" disabled={busy || !ready} onClick={() => void send()}>{count ? `Envoyer à ${count} fournisseur${count > 1 ? 's' : ''}` : 'Choisissez un fournisseur'}</StaffButton></Card>
    </div>
    {created && <SharedLink {...created} onClose={() => open(created.id)} />}
  </section>;
}

function SharedLink({ link, failed, onClose }: { link: string | null; failed: string[]; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { if (!link) return; try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text: `Pouvez-vous me donner un prix ? Répondez ici : ${link}` }); else { await navigator.clipboard.writeText(link); setCopied(true); } } catch { /* partage fermé par la personne */ } };
  return <ActionDialog title={link ? 'Votre demande est prête' : 'Votre demande est envoyée'} onClose={onClose} actions={<>{link && <button type="button" className={dialogAction.main} onClick={() => void copy()}><Copy size={16} aria-hidden="true" />{copied ? 'Lien copié' : 'Partager le lien'}</button>}<button type="button" className={dialogAction.back} onClick={onClose}>Voir ma demande</button></>}>
    {link && <><p>Envoyez ce lien à votre fournisseur. Il sert une seule fois, pendant 30 jours.</p><p dir="ltr" className="break-all rounded-field border border-deck-line bg-white px-3 py-2 text-[13px] text-ink">{link}</p></>}
    {failed.length > 0 && <Alert><span>L’e-mail n’est pas parti pour :</span> {failed.join(', ')}</Alert>}</ActionDialog>;
}

export function SupplyCompare({ projectId, requestId }: { projectId: string; requestId: string }) {
  const { data, error, load } = useBuyer(projectId); const router = useRouter(); const [ask, dialog] = useConfirm();
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState(''); const [ordering, setOrdering] = useState<SupplyQuote | null>(null); const [link, setLink] = useState<string | null>(null);
  const request = data?.requests.find(item => item.id === requestId), back = listOf(projectId);
  if (!data || !request) return <Waiting title="Comparer les prix" back={back} photo={site} error={data ? 'Cette demande n’existe pas ou n’est pas la vôtre.' : error} retry={() => void load()} />;
  const rent = request.kind === 'rent', prices = request.quotes.filter(quote => quote.state === 'sent'), declined = request.quotes.filter(quote => quote.state === 'declined'), best = cheapest(request), waiting = Math.max(0, request.asked - request.quotes.length);
  const canOrder = awarded(data, request) && !request.closed, few = request.items.length <= 3;
  const act = async (work: () => Promise<unknown>) => { setBusy(true); setProblem(''); try { await work(); await load(); } catch (reason) { setProblem(message(reason)); } setBusy(false); };
  const none = <span className="font-semibold text-red-700">Pas de prix</span>, day = (value: string | null) => <span className="whitespace-nowrap">{value ? shortDay(value) : '—'}</span>;
  const columns: DataColumn<SupplyQuote>[] = [
    { id: 'n', header: 'Fournisseur', cell: quote => <><span className="block">{quote.supplier}</span>{quote.depot && <span className={cn(soft, 'block font-normal')}>{quote.depot}</span>}</> },
    ...(rent ? [{ id: 'j', header: 'Par jour', stackLabel: 'Par jour', align: 'right' as const, cell: (quote: SupplyQuote) => quantity(Math.round(Number(quote.dayMillimes) * (10_000 + quote.vatBps) / 10_000)) }]
      : few ? request.items.map((item): DataColumn<SupplyQuote> => ({ id: item.id, header: <>{item.label} <span className="block whitespace-nowrap">{quantity(item.quantityMilli)} {item.unit}</span></>, stackLabel: item.label, align: 'right', cell: quote => quote.lines[item.id] ? quantity(quote.lines[item.id].amountMillimes) : none }))
      : [{ id: 'l', header: 'Articles', stackLabel: 'Articles', align: 'right' as const, cell: (quote: SupplyQuote) => <span className={quote.complete ? '' : 'font-semibold text-red-700'}>{Object.keys(quote.lines).length}/{request.items.length}</span> }]),
    { id: 't', header: 'Transport', stackLabel: 'Transport', align: 'right', cell: quote => quantity(quote.transportTtcMillimes) },
    ...(rent ? [{ id: 'c', header: 'Caution', stackLabel: 'Caution', align: 'right' as const, cell: (quote: SupplyQuote) => quantity(quote.depositMillimes) }, { id: 'q', header: 'Dates', stackLabel: 'Dates', align: 'right' as const, cell: (quote: SupplyQuote) => <span className={quote.from !== request.from || quote.to !== request.to ? 'font-semibold text-[#8a3b07]' : ''}>{day(quote.from)} – {day(quote.to)}</span> }]
      : [{ id: 'd', header: 'Livré le', stackLabel: 'Livré le', align: 'right' as const, cell: (quote: SupplyQuote) => day(quote.deliveredOn) }]),
    { id: 'v', header: 'Valable jusqu’au', stackLabel: 'Valable jusqu’au', align: 'right', cell: quote => <span className={quote.expired ? 'font-semibold text-red-700' : ''}>{day(quote.validUntil)}</span> },
    { id: 'x', header: rent ? 'Total, TTC' : 'Total livré, TTC', align: 'right', width: '16%', cell: quote => <span><b className="block whitespace-nowrap text-[15px]">{tnd(quote.totalMillimes)}</b><span className={cn('text-[13px] font-semibold', quote.expired || !quote.complete ? 'text-red-700' : 'text-[#1f7a4d]')}>{quote.expired ? 'Expiré' : !quote.complete ? 'Incomplet' : quote.id === best?.id && prices.length > 1 ? 'Le moins cher' : ''}</span></span> },
    ...(request.closed ? [] : [{ id: 'o', header: '', width: '12%', align: 'right' as const, cell: (quote: SupplyQuote) => { const order = request.orders.find(item => item.quoteId === quote.id), kept = quote.id === request.keptQuoteId;
      return order ? <Link href={`/app/achats/${projectId}/commande/${order.id}`} className="inline-flex min-h-10 items-center text-sm font-semibold text-teal">Commandé</Link> : quote.expired ? null
        : canOrder ? quote.id === (request.keptQuoteId ?? best?.id) ? <StaffButton disabled={busy} onClick={() => setOrdering(quote)}>Commander</StaffButton> : <ToolButton disabled={busy} onClick={() => setOrdering(quote)}>Commander</ToolButton>
        : kept ? <ToolButton disabled={busy} className="border-vif bg-deck-open/60" aria-pressed="true" onClick={() => void act(() => keepQuote(request.id, null))}>Gardé</ToolButton> : quote.id === best?.id && !request.keptQuoteId ? <StaffButton disabled={busy} onClick={() => void act(() => keepQuote(request.id, quote.id))}>Garder</StaffButton> : <ToolButton disabled={busy} onClick={() => void act(() => keepQuote(request.id, quote.id))}>Garder</ToolButton>; } }])];
  return <section className="mx-auto max-w-6xl space-y-3.5" aria-labelledby="supply-compare-title">
    <ProjectHero slim as="h1" titleId="supply-compare-title" back={back} photo={site} title={prices.length > 1 ? 'Comparer les prix' : 'Ma demande de prix'}>{request.title}{rent && request.from && request.to && <>, <span className="lowercase">{shortPeriod(request.from, request.to)}</span></>}</ProjectHero>
    <Card className="space-y-3 p-4"><H hint={prices.length ? 'Transport et taxes compris, pour les mêmes quantités.' : undefined}>{prices.length ? `${prices.length} prix reçu${prices.length > 1 ? 's' : ''}` : 'Aucun prix pour le moment'}</H>
      {prices.length ? <DataTable deck label="Prix reçus" rows={prices} columns={columns} rowKey={quote => quote.id} /> : <p className="text-sm text-ink/70">Vous serez prévenu dès qu’un fournisseur répond.</p>}
      {(waiting > 0 || declined.length > 0) && <p className={soft}>{waiting > 0 && <span>{waiting} réponse{waiting > 1 ? 's' : ''} attendue{waiting > 1 ? 's' : ''}.</span>} {declined.length > 0 && <span><span>Ne peut pas répondre :</span> {declined.map(quote => quote.supplier).join(', ')}.</span>}</p>}
      <p className={cn(soft, 'border-t border-deck-line pt-3')}>{canOrder ? 'Vous seul voyez ces prix.' : 'Vous seul voyez ces prix. Garder un prix ne commande rien : vous commanderez si vous gagnez le chantier.'}</p>
      <Alert>{problem}</Alert></Card>
    <Card className="space-y-2.5 p-4"><H>Ma demande</H><ul className="space-y-1 text-sm">{request.items.map(item => <li key={item.id} className="flex justify-between gap-3"><span className="min-w-0 break-words">{item.label}</span><b className="whitespace-nowrap">{quantity(item.quantityMilli)}{!rent && ` ${item.unit}`}</b></li>)}</ul><p className={soft}><span>Livraison à</span> {request.place}{request.note && <span className="block">{request.note}</span>}</p>
      {!request.closed && <div className="flex flex-wrap gap-2 border-t border-deck-line pt-3">{data.canAsk && <ToolButton className="min-h-11" disabled={busy} onClick={() => void act(async () => { const result = await inviteSupplier(request.id, null); if (result.token) setLink(invitationLink(result.token)); })}><Link2 size={16} aria-hidden="true" />Inviter un autre fournisseur</ToolButton>}
        {!request.orders.length && <ToolButton className="min-h-11" disabled={busy} onClick={() => void ask({ title: 'Fermer cette demande ?', text: 'Les fournisseurs ne pourront plus répondre. Les prix reçus restent visibles.', confirm: 'Fermer la demande' }).then(yes => { if (yes) void act(() => closeRequest(request.id)); })}>Fermer la demande</ToolButton>}</div>}</Card>
    {ordering && <OrderDialog place={data.place} request={request} quote={ordering} onClose={() => setOrdering(null)} onDone={id => router.push(`/app/achats/${projectId}/commande/${id}`)} />}
    {link && <SharedLink link={link} failed={[]} onClose={() => setLink(null)} />}{dialog}
  </section>;
}

function OrderDialog({ place, request, quote, onClose, onDone }: { place: string; request: BuyerRequest; quote: SupplyQuote; onClose: () => void; onDone: (id: string) => void }) {
  const [address, setAddress] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const rent = request.kind === 'rent';
  const send = async () => { setBusy(true); setError(''); try { onDone(await orderQuote(quote.id, address.trim())); } catch (problem) { setError(message(problem)); setBusy(false); } };
  return <ActionDialog title={rent ? 'Réserver ce matériel ?' : 'Commander à ce prix ?'} busy={busy} onClose={onClose} actions={<><button type="button" disabled={busy || address.trim().length < 3} className={dialogAction.main} onClick={() => void send()}>{rent ? 'Réserver' : 'Commander'}</button><button type="button" disabled={busy} className={dialogAction.back} onClick={onClose}>Fermer</button></>}>
    <p><b className="block text-ink">{quote.supplier}</b><span>{request.title}</span></p>
    <p className="flex items-center justify-between gap-3 border-y border-deck-line py-2.5"><span>{rent ? 'Total de la location, TTC' : 'Total livré, TTC'}</span><b className="whitespace-nowrap text-lg text-ink">{tnd(quote.totalMillimes)}</b></p>
    {!quote.complete && <p className="font-semibold text-red-700">Ce prix ne comprend pas tous les articles demandés.</p>}
    {rent && quote.from && quote.to && <p>{shortPeriod(quote.from, quote.to)}</p>}{Number(quote.depositMillimes) > 0 && <p><span>Caution en plus, rendue au retour :</span> <b className="whitespace-nowrap">{tnd(quote.depositMillimes)}</b></p>}
    <Field label="Adresse de livraison"><Input className="bg-white" maxLength={300} placeholder={place} value={address} onChange={event => setAddress(event.target.value)} /></Field>
    <p className={soft}>Le fournisseur verra votre nom, cette adresse et votre téléphone. Vous le payez directement.</p><Alert>{error}</Alert></ActionDialog>;
}

export function BuyerOrder({ projectId, orderId }: { projectId: string; orderId: string }) {
  const { data, error, load } = useBuyer(projectId), back = listOf(projectId);
  const request = data?.requests.find(item => item.orders.some(order => order.id === orderId)), order = request?.orders.find(item => item.id === orderId);
  if (!request || !order) return <Waiting title="Commande" back={back} photo={site} error={data ? 'Cette commande n’existe pas ou n’est pas la vôtre.' : error} retry={() => void load()} />;
  const quote = request.quotes.find(item => item.id === order.quoteId);
  return <OrderPage side="buyer" order={order} title={request.title} back={back} reload={load} rental={quote?.from && quote.to ? { from: quote.from, to: quote.to, depositMillimes: quote.depositMillimes } : null} />;
}
