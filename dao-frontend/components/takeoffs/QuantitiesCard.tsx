'use client';

// #560 — Point d'entrée unique « Quantités & estimation » de la fiche chantier : métrés (#548)
// puis budget prévisionnel (#551). Visible du Client, du préparateur du chantier et du staff D.A.O. ;
// les droits réels restent vérifiés par l'API (un accès refusé affiche « Accès réservé »).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Calculator, ChevronDown, Ruler } from 'lucide-react';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { Card } from '../ui';
import { cn } from '../../lib/utils';
import { secondaryAction } from '../../app/app/projects/_components/ProjectUi';

export default function QuantitiesCard({ projectId, participant }: { projectId: string; participant: boolean }) {
  const [staff, setStaff] = useState(false);
  useEffect(() => {
    if (participant) return;
    let live = true; const supabase = supabaseBrowser();
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) return;
      const rows = (await supabase.from('user_roles').select('role').eq('user_id', data.user.id)).data ?? [];
      if (live) setStaff(rows.some((r: { role: string }) => r.role === 'dao_admin' || r.role === 'dao_reviewer'));
    })().catch(() => undefined);
    return () => { live = false; };
  }, [participant]);
  if (!participant && !staff) return null;
  // Option de spécialiste : repliée, elle ne concurrence jamais la prochaine étape (Ahmed, 25/12/2026).
  return <Card className="p-0" data-testid="quantities-card"><details className="group">
    <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-4 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal [&::-webkit-details-marker]:hidden"><span>Plus d’options : quantités et estimation</span><ChevronDown size={16} aria-hidden="true" className="ml-auto shrink-0 text-ink/55 transition group-open:rotate-180" /></summary>
    <div className="px-5 pb-5">
    <p className="text-sm text-ink/70">Saisissez les dimensions réelles, faites valider les quantités, puis consultez le budget prévisionnel justifié. Non contractuel ; incomplet tant qu’il manque des données.</p>
    <div className="mt-4 flex flex-col gap-2">
      <Link href={`/app/projects/${projectId}/metres`} className={cn(secondaryAction, 'w-full')}><Ruler size={15} aria-hidden="true" />Saisir les quantités</Link>
      <Link href={`/app/projects/${projectId}/estimate`} className={cn(secondaryAction, 'w-full')}><Calculator size={15} aria-hidden="true" />Ouvrir le budget prévisionnel</Link>
    </div></div>
  </details></Card>;
}
