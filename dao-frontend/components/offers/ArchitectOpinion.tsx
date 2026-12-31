'use client';

import { DraftingCompass } from 'lucide-react';
import type { RequestedOpinion } from '../../lib/offer-opinions';
import { longDay, RoundIcon, soft } from '../technical-controls/parts';

/** Avis de l'architecte au-dessus de la comparaison du Client. Il conseille ; le Client choisit. */
export default function ArchitectOpinion({ request, awarded }: { request: RequestedOpinion; awarded: boolean }) {
  const { opinion, name } = request;
  if (!opinion) return awarded ? null : <p className="flex items-center gap-2 text-sm text-ink/75"><DraftingCompass aria-hidden="true" size={16} className="shrink-0 text-vif" /><span><b translate="no">{name}</b> <span>étudie ces offres pour vous. Vous serez prévenu de son avis.</span></span></p>;
  const pick = opinion.offers.find(offer => offer.itemId === opinion.recommendedItemId);
  return <div data-testid="architect-opinion" className="flex items-start gap-3 rounded-tile border border-deck-line bg-white p-4"><RoundIcon><DraftingCompass size={18} /></RoundIcon><div className="min-w-0 flex-1 space-y-1.5">
    <div><p className="font-bold text-ink">{pick ? `Votre architecte conseille l’offre ${pick.number}` : 'Votre architecte ne conseille aucune offre pour le moment'}</p>
      <p className={soft}><span translate="no">{name}</span>, <span>le</span> {longDay(opinion.createdAt)}</p></div>
    <p className="whitespace-pre-wrap break-words text-sm text-ink">« <span translate="no">{opinion.note}</span> »</p>
    {!awarded && !opinion.upToDate && <p className="text-[13px] font-semibold text-amber-800">Les offres ont changé depuis cet avis.</p>}
  </div></div>;
}
