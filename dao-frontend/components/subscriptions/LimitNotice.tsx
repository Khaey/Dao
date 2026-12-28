'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { isFull, MINE_API, type MySubscriptions } from '../../lib/subscriptions';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { workItemsApi } from '../work-items/workItemsApi';

/** Prévient avant la saisie, jamais après. Rien n'est affiché, ni lu en détail, tant que les abonnements sont éteints. */
export default function LimitNotice() {
  const [full, setFull] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      const { data } = await supabaseBrowser().rpc('subscription_menu_v1');
      if (data !== true || !active) return;
      const mine = (await workItemsApi<MySubscriptions>(MINE_API)).profiles.find(p => p.profile === 'contractor');
      if (active) setFull(!!mine && isFull(mine));
    })().catch(() => undefined); // Secondaire : la base refuse de toute façon une action au-delà de la limite.
    return () => { active = false; };
  }, []);
  if (!full) return null;
  return <p role="note" className="rounded-panel border border-vif bg-deck-card p-3.5 text-sm text-ink">Vous avez envoyé toutes les offres publiques gratuites de ce mois. Vos invitations restent ouvertes. <Link href="/app/abonnement" className="font-semibold text-teal underline">Voir les formules</Link></p>;
}
