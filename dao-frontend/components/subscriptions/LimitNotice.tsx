'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { isFull, MINE_API, type MySubscriptions, type SubscriptionProfile } from '../../lib/subscriptions';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { workItemsApi } from '../work-items/workItemsApi';

const text: Partial<Record<SubscriptionProfile, string>> = {
  client: 'Votre formule gratuite est déjà utilisée par un chantier en cours. Il reste ouvert ; pour en créer un autre, clôturez-le ou changez de formule.',
  contractor: 'Vous avez envoyé toutes les offres publiques gratuites de ce mois. Vos invitations restent ouvertes.',
};
/** Prévient avant la saisie, jamais après. Rien n'est affiché, ni lu en détail, tant que les abonnements sont éteints. */
export default function LimitNotice({ profile }: { profile: 'client' | 'contractor' }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      const { data } = await supabaseBrowser().rpc('subscription_menu_v1');
      if (data !== true || !active) return;
      const mine = (await workItemsApi<MySubscriptions>(MINE_API)).profiles.find(p => p.profile === profile);
      if (active) setFull(!!mine && isFull(mine));
    })().catch(() => undefined); // Secondaire : la base refuse de toute façon une action au-delà de la limite.
    return () => { active = false; };
  }, [profile]);
  if (!full) return null;
  return <p role="note" className="rounded-panel border border-vif bg-deck-card p-3.5 text-sm text-ink">{text[profile]} <Link href="/app/abonnement" className="font-semibold text-teal underline">Voir les formules</Link></p>;
}
