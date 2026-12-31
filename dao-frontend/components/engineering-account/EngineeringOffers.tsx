'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, Clock, EyeOff, ListChecks, Package, ReceiptText } from 'lucide-react';
import { PRICE_TAX, quoteLineNotes } from '../../../dao-backend/src/lib/quote-line';
import { formatMillimes } from '../../lib/money';
import { needsOpinion, offersText, readOffers, sendOpinion, type AdvisedLot, type AdvisedOffer } from '../../lib/offer-opinions';
import { cn } from '../../lib/utils';
import { StaffButton } from '../backoffice/PageChrome';
import { byWork, missingWorks, OfferFact, OfferSummary, offerTerm, WorkPrices, WorksGauge, type ComparedOffer } from '../offers/OfferComparison';
import ProjectHero from '../project-tabs/ProjectHero';
import { longDay, soft, Title } from '../technical-controls/parts';
import { Card, ToolButton } from '../ui';
import AdvisedLots from './AdvisedLots';

const area = 'mt-1.5 w-full rounded-field border border-deck-line bg-white px-3.5 py-3 text-sm font-normal text-ink outline-none transition focus:border-teal focus:ring-4 focus:ring-teal/10';
const days = (count: number) => `${count} jour${count > 1 ? 's' : ''}`;
// Sans l'accord du Client, aucun montant n'arrive de la base : le zéro ne sert qu'aux repères sans prix.
const compared = (offer: AdvisedOffer): ComparedOffer => ({ itemId: offer.itemId, number: offer.number, priceMillimes: offer.priceMillimes ?? 0, durationDays: offer.durationDays,
  lines: offer.lines.map(line => ({ ...line, unit_price_millimes: line.unit_price_millimes ?? 0, total_millimes: line.total_millimes ?? 0 })) });

function OfferCard({ lot, offer, picked, note, onPick, onNote }: { lot: AdvisedLot; offer: AdvisedOffer; picked: boolean; note: string; onPick: () => void; onNote: (text: string) => void }) {
  const [writing, setWriting] = useState(Boolean(note));
  const all = lot.offers.map(compared), shown = compared(offer), unpriced = missingWorks(shown, lot.works), tax = offerTerm(shown, 'price_tax'), supply = offerTerm(shown, 'supply');
  const known = (key: 'price_tax' | 'supply') => all.some(item => offerTerm(item, key)), fastest = Math.min(...lot.offers.map(item => item.durationDays));
  const showWorks = lot.works.length > 0 && all.some(byWork);
  return <article data-testid="advised-offer" className={cn('flex flex-col overflow-hidden rounded-tile border bg-white', picked ? 'border-vif ring-1 ring-vif' : 'border-deck-line')}>
    <div className="border-l-4 border-vif bg-deck-open px-3 py-2.5"><h3 className="text-lg font-bold text-ink">{`Offre ${offer.number}`}</h3></div>
    <div className="flex flex-1 flex-col px-4 pb-3">
      {offer.priceMillimes !== null && <p className="border-b border-deck-line pb-3 pt-3 text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-ink">{formatMillimes(offer.priceMillimes)}</p>}
      <dl className="mt-1">
        <OfferFact icon={Clock} label="Délai proposé" tone={lot.offers.length > 1 && offer.durationDays === fastest ? 'best' : 'plain'}>{days(offer.durationDays)}</OfferFact>
        {lot.pricesVisible && known('price_tax') && <OfferFact icon={ReceiptText} label="Prix" tone={tax ? 'plain' : 'unknown'}>{tax ? PRICE_TAX[tax as keyof typeof PRICE_TAX] : 'Non précisé'}</OfferFact>}
        {known('supply') && <OfferFact icon={Package} label="Matériaux" tone={supply === 'labour_only' ? 'warn' : supply ? 'plain' : 'unknown'}>{supply === 'included' ? 'Compris' : supply ? 'Non compris' : 'Non précisé'}</OfferFact>}
        {showWorks && <OfferFact icon={ListChecks} label="Ouvrages chiffrés" tone={!byWork(shown) ? 'unknown' : unpriced.length ? 'warn' : 'plain'}>{byWork(shown) ? `${lot.works.length - unpriced.length} sur ${lot.works.length}` : 'Un seul prix'}</OfferFact>}
      </dl>
      {showWorks && <WorksGauge offer={shown} works={lot.works} />}
      {unpriced.length > 0 && <p className="mt-1.5 text-[13px] text-amber-800"><span>Sans prix :</span> <span className="font-semibold" translate="no">{unpriced.map(work => work.label).join(', ')}</span></p>}
      {offer.inclusions && offer.inclusions !== 'Ouvrages détaillés dans le devis.' && <div className="mt-2"><p className={soft}>Inclus</p><p className="whitespace-pre-wrap break-words text-sm text-ink" translate="no">{offer.inclusions}</p></div>}
      {offer.exclusions && <div className="mt-2"><p className={soft}>Non inclus</p><p className="whitespace-pre-wrap break-words text-sm text-amber-800" translate="no">{offer.exclusions}</p></div>}
      {offer.lines.length > 0 && <details className="group mt-3 border-t border-deck-line [&_summary::-webkit-details-marker]:hidden"><summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-teal">Voir le détail<ChevronDown aria-hidden="true" size={16} className="ms-auto transition group-open:rotate-180" /></summary>
        <ul className="pb-2">{offer.lines.map(line => <li key={line.id} className="flex items-baseline justify-between gap-3 border-t border-deck-line py-1.5 text-[13px]"><span className="min-w-0 break-words"><span className="font-semibold text-ink" translate="no">{line.designation}</span>{quoteLineNotes(line).map(text => <span key={text} className={cn(soft, 'block')}>{text}</span>)}</span>
          <span className="shrink-0 text-end tabular-nums text-ink"><bdi>{Number(line.quantity_milli) / 1000} {line.unit}</bdi>{line.total_millimes !== undefined && <b className="block"><bdi>{formatMillimes(Number(line.total_millimes))}</bdi></b>}</span></li>)}</ul></details>}
      <div className="mt-auto border-t border-deck-line pt-1">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-ink"><input type="radio" name="recommended" checked={picked} onChange={onPick} className="h-5 w-5 shrink-0 accent-vif" />Je conseille cette offre</label>
        {writing ? <label className="block pb-1 text-[13px] font-semibold text-ink">Remarque sur cette offre<textarea rows={2} maxLength={1000} className={area} value={note} onChange={event => onNote(event.target.value)} /></label>
          : <button type="button" onClick={() => setWriting(true)} className="inline-flex min-h-11 items-center text-sm font-semibold text-teal hover:underline">Ajouter une remarque</button>}
      </div>
    </div></article>;
}

function OfferDesk({ lot, onSent }: { lot: AdvisedLot; onSent: () => Promise<void> }) {
  const router = useRouter(), before = lot.opinion, live = new Set(lot.offers.map(offer => offer.itemId));
  const [pick, setPick] = useState<string | null>(before?.recommendedItemId && live.has(before.recommendedItemId) ? before.recommendedItemId : null);
  // « Aucune » est un vrai choix : l'écran ne le coche pas à la place de l'architecte.
  const [none, setNone] = useState(Boolean(before && !before.recommendedItemId));
  const [note, setNote] = useState(before?.note ?? '');
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries((before?.offers ?? []).flatMap(item => item.note && live.has(item.itemId) ? [[item.itemId, item.note]] : [])));
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const sending = useRef({ text: '', key: '' });
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (!pick && !none) { setError('Choisissez l’offre que vous conseillez, ou « Aucune pour le moment ».'); return; }
    if (note.trim().length < 3) { setError('Écrivez votre avis en quelques mots.'); return; }
    // Même envoi répété après une coupure : même clé ; avis modifié : nouvelle clé.
    const text = JSON.stringify([pick, note, notes]); if (sending.current.text !== text) sending.current = { text, key: crypto.randomUUID() };
    setBusy(true);
    try { await sendOpinion(lot, { recommended: pick, note, notes, key: sending.current.key }); await onSent(); }
    catch (problem) { setError((problem as Error).message); }
    setBusy(false);
  }
  const all = lot.offers.map(compared);
  return <section className="space-y-3.5" aria-labelledby="offers-desk-title">
    <ProjectHero slim as="h1" titleId="offers-desk-title" back={{ onClick: () => router.push('/app/engineering/offers'), label: 'Avis sur les offres' }} photo="/simulateur/analyse.webp" title={lot.lot}><><span translate="no">{lot.site}</span>, <span>{offersText(lot)}</span></></ProjectHero>
    {before && (needsOpinion(lot) ? <p role="status" className="rounded-panel border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">Les offres ont changé depuis votre avis. Relisez-les, puis envoyez un nouvel avis.</p>
      : <p role="status" className="rounded-panel border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900"><span>Avis envoyé au Client le</span> {longDay(before.createdAt)}.</p>)}
    <form onSubmit={submit} className="space-y-3.5">
      <Card className="space-y-4 p-4 lg:p-5"><Title hint={lot.pricesVisible ? 'Les noms des Artisans ne sont pas affichés.' : <span className="flex items-center gap-1.5"><EyeOff size={15} aria-hidden="true" className="shrink-0" /><span>Le Client ne vous montre pas les prix. Les noms des Artisans ne sont pas affichés.</span></span>}>Offres reçues</Title>
        {lot.pricesVisible && all.length > 1 && <OfferSummary offers={all} works={lot.works} />}
        <div className={cn('grid gap-3', lot.offers.length > 1 && 'md:grid-cols-2', lot.offers.length > 2 && 'xl:grid-cols-3')}>{lot.offers.map(offer => <OfferCard key={offer.itemId} lot={lot} offer={offer} picked={pick === offer.itemId} note={notes[offer.itemId] ?? ''}
          onPick={() => { setPick(offer.itemId); setNone(false); }} onNote={text => setNotes(now => ({ ...now, [offer.itemId]: text }))} />)}</div>
        {lot.pricesVisible && all.length > 1 && <WorkPrices lotTitle={lot.lot} offers={all} works={lot.works} />}
      </Card>
      <Card className="space-y-3 p-4 lg:p-5"><Title hint="Le Client le lit dans sa comparaison. C’est lui qui choisit.">Votre avis</Title>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-ink"><input type="radio" name="recommended" checked={none} onChange={() => { setPick(null); setNone(true); }} className="h-5 w-5 shrink-0 accent-vif" />Aucune offre conseillée pour le moment</label>
        <label className="block text-sm font-semibold">Pourquoi ?<textarea rows={4} maxLength={3000} className={area} value={note} onChange={event => setNote(event.target.value)} placeholder="Exemple : cette offre est la plus complète. Demandez la marque des matériaux avant de choisir." /></label>
        {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
        <div className="flex justify-end border-t border-deck-line pt-3"><StaffButton disabled={busy} className="min-h-11 max-sm:w-full">{busy ? 'Envoi…' : before ? 'Envoyer un nouvel avis' : 'Envoyer mon avis'}</StaffButton></div></Card>
    </form>
  </section>;
}

/** Avis sur les offres : la liste des lots, ou un lot ouvert. */
export default function EngineeringOffers() {
  const wanted = useSearchParams().get('lot');
  const [lots, setLots] = useState<AdvisedLot[] | null>(null); const [error, setError] = useState('');
  const load = useCallback(async () => { try { setLots(await readOffers()); setError(''); } catch (problem) { setError((problem as Error).message); } }, []);
  useEffect(() => { void load(); }, [load, wanted]);
  const lot = lots?.find(item => item.lotId === wanted);
  if (lot) return <OfferDesk key={`${lot.lotId}:${lot.opinion?.id}:${lot.offers.map(offer => offer.itemId).join()}`} lot={lot} onSent={async () => { await load(); window.scrollTo({ top: 0 }); }} />;
  return <section className="space-y-3.5" aria-labelledby="offers-title"><ProjectHero slim as="h1" titleId="offers-title" photo="/simulateur/analyse.webp" title="Avis sur les offres">Les offres que le Client vous demande de comparer.</ProjectHero>
    {error ? <Card className="flex flex-wrap items-center justify-between gap-3 p-4"><p role="alert" className="text-sm font-semibold text-red-700">{error}</p><ToolButton onClick={() => void load()}>Réessayer</ToolButton></Card>
      : !lots ? <div aria-busy="true"><p role="status" className="sr-only">Chargement des offres…</p><div className="h-40 animate-pulse rounded-panel bg-black/[0.06]" /></div>
      : <>{wanted && <p role="status" className="rounded-panel border border-deck-line bg-sand px-4 py-3 text-sm">Ce lot n’attend plus d’avis : l’offre est déjà choisie ou le lot est retiré.</p>}<AdvisedLots lots={lots} /></>}
  </section>;
}
