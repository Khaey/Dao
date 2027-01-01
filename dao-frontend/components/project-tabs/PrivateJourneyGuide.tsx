'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { privateGuide, type PrivateOfferView } from '../../../dao-backend/src/project-journey/private-guide';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { primaryAction, secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import type { Team } from '../../lib/collaboration';
import type { RequestView } from './shared';

/** Une seule projection de l'offre privée existante ; aucune attribution ni permission déduite d'un libellé. */
export default function PrivateJourneyGuide({ id, role, completed, lots, team, userId, open }: {
  id: string; role: 'client' | 'contractor'; completed: boolean; lots: RequestView[]; team: Team; userId: string;
  open: (tab: 'decisions' | 'team' | 'works') => void;
}) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; view: PrivateOfferView | null }>({ status: 'loading', view: null });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ status: 'loading', view: null });
    void supabaseBrowser().rpc('direct_offers_v1', { p_project_id: id }).then(({ data, error }) => {
      if (!active) return;
      const view = data as PrivateOfferView | null;
      if (error || !view || view.viewer_role !== role || !Array.isArray(view.eligible_lots) || !Array.isArray(view.offers)) setState({ status: 'error', view: null });
      else setState({ status: 'ready', view });
    }, () => { if (active) setState({ status: 'error', view: null }); });
    return () => { active = false; };
  }, [id, role, revision]);
  const go = useCallback((tab: 'decisions' | 'team' | 'works') => {
    open(tab);
    if (tab === 'decisions') window.setTimeout(() => document.getElementById('direct-offers')?.scrollIntoView({ block: 'start' }), 100);
  }, [open]);
  const guide = privateGuide({ origin: 'client_existing_team', projectStatus: 'draft', completed, role, lots,
    invitations: team.invitations, memberId: team.members.find(m => m.user_id === userId && m.status === 'accepted')?.id,
    offers: state.view, offerState: state.status, now: Date.now() });
  if (!guide) return null;
  return <section aria-label="Prochaine étape du chantier privé" data-testid="private-journey-guide" className="flex flex-col gap-4 rounded-panel border border-deck-line border-l-4 border-l-vif bg-deck-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
    <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-teal">Prochaine étape</p><p aria-live="polite" aria-atomic="true" className="mt-1.5 text-base font-bold leading-snug text-ink sm:text-lg">{guide.text}</p></div>
    {guide.action === 'followup' ? <Link className={primaryAction} href={`/app/native-execution/${id}`}>{guide.label}<ArrowRight size={16} aria-hidden="true" /></Link>
      : guide.action && <button type="button" className={guide.action === 'retry' ? secondaryAction : primaryAction} onClick={() => {
        if (guide.action === 'retry') setRevision(n => n + 1);
        else if (guide.action === 'offers') go('decisions');
        else if (guide.action === 'team' || guide.action === 'works') go(guide.action);
      }}>{guide.label}<ArrowRight size={16} aria-hidden="true" /></button>}
  </section>;
}
