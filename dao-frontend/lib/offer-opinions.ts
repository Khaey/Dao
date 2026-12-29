// #1014 — Avis de l'architecte sur les offres reçues : la base retire les noms et, sauf accord du Client, les prix.
import type { ComparedLine } from '../components/offers/OfferComparison';
import { supabaseBrowser } from './supabase-browser';

export type AdvisedLine = Omit<ComparedLine, 'unit_price_millimes' | 'total_millimes'> & { id: string; designation: string; unit_price_millimes?: number; total_millimes?: number };
export type AdvisedOffer = { itemId: string; number: number; submittedAt: string; durationDays: number; inclusions: string; exclusions: string | null; priceMillimes: number | null; lines: AdvisedLine[] };
export type OfferOpinion = { id: string; createdAt: string; recommendedItemId: string | null; note: string; offers: { itemId: string; number: number; note: string | null }[]; upToDate: boolean };
export type AdvisedLot = {
  lotId: string; mandateId: string; projectId: string; site: string; lot: string; scope: string; pricesVisible: boolean;
  works: { id: string; label: string }[]; offers: AdvisedOffer[]; opinion: OfferOpinion | null;
};
/** Côté Client : un avis demandé, puis reçu. `numbers` donne à chaque offre le numéro que l'architecte voit. */
export type RequestedOpinion = { lotId: string; name: string; numbers: Record<string, number>; opinion: OfferOpinion | null };

const problems: Record<string, string> = {
  opinion_note: 'Écrivez votre avis en quelques mots.', opinion_closed: 'Ce lot n’attend plus d’avis : l’offre est déjà choisie ou le lot est retiré.',
  opinion_changed: 'Une offre vient d’arriver ou de changer. Actualisez la page pour la lire avant d’envoyer votre avis.',
};
export async function readOffers(): Promise<AdvisedLot[]> {
  const { data, error } = await supabaseBrowser().rpc('engineering_offers_v1');
  if (error) throw new Error('Les offres à étudier sont momentanément indisponibles.');
  return (data ?? []) as AdvisedLot[];
}
export async function sendOpinion(lot: AdvisedLot, input: { recommended: string | null; note: string; notes: Record<string, string>; key: string }) {
  const { error } = await supabaseBrowser().rpc('engineering_offer_opinion_submit_v1', { p_idempotency_key: input.key, p_input: {
    mandateId: lot.mandateId, lotId: lot.lotId, recommendedItemId: input.recommended, note: input.note.trim(),
    offers: lot.offers.map(offer => ({ itemId: offer.itemId, note: input.notes[offer.itemId]?.trim() || null })) } });
  if (error) throw new Error(problems[error.hint ?? ''] ?? 'Votre avis n’est pas parti. Actualisez la page puis réessayez.');
}
/** Une lecture indisponible n'empêche jamais le Client de comparer ses offres. */
export async function readRequestedOpinions(publicationId: string): Promise<RequestedOpinion[]> {
  const { data, error } = await supabaseBrowser().rpc('offer_opinions_v1', { p_publication_id: publicationId });
  return error || !Array.isArray(data) ? [] : data as RequestedOpinion[];
}

export const needsOpinion = (lot: AdvisedLot) => !lot.opinion?.upToDate;
export const offersText = (lot: AdvisedLot) => lot.offers.length > 1 ? `${lot.offers.length} offres à comparer` : '1 offre à étudier';
export const offersHref = (lot: AdvisedLot) => `/app/engineering/offers?lot=${lot.lotId}`;
