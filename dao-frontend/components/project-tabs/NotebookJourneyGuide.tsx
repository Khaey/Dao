'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { notebookGuide, type NotebookGuide } from '../../../dao-backend/src/project-journey/notebook-guide';
import { supabaseBrowser } from '../../lib/supabase-browser';
import { primaryAction, secondaryAction } from '../../app/app/projects/_components/ProjectUi';
import AwardNextSteps from './AwardNextSteps';

// Les données restent celles des RPC existantes, chacune contrôlée par le serveur.
export default function NotebookJourneyGuide({ projectId, role, onRefresh }: { projectId: string; role: 'client' | 'contractor'; onRefresh?: () => void }) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; guide?: NotebookGuide; awarded?: boolean; consultationPending?: boolean }>({ status: 'loading' });
  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    void (async () => {
      const db = supabaseBrowser();
      const [offers, reviews, invitations, consultation] = await Promise.all([
        db.rpc('direct_offers_v1', { p_project_id: projectId }),
        db.rpc('existing_team_v2_reviews', { p_project_id: projectId }),
        role === 'client' ? db.rpc('existing_team_v2_invitation_states', { p_project_id: projectId }) : Promise.resolve({ data: [], error: null }),
        role === 'client' ? db.rpc('existing_team_v2_consultation_state', { p_project_id: projectId }) : Promise.resolve({ data: { lots: [], version_status: '' }, error: null }),
      ]);
      if (offers.error || reviews.error || invitations.error || consultation.error || offers.data?.viewer_role !== role ||
        !Array.isArray(offers.data?.offers) || !Array.isArray(offers.data?.eligible_lots) || !Array.isArray(reviews.data?.reviews) ||
        !Array.isArray(invitations.data) || !Array.isArray(consultation.data?.lots)) throw new Error('Lecture indisponible');
      if (active) setState({ status: 'ready', awarded: offers.data.offers.some((o: { awarded: boolean }) => o.awarded),
        consultationPending: consultation.data.version_status === 'draft' && consultation.data.lots.some((lot: { status: string; published: boolean }) => lot.status === 'open' && !lot.published), guide: notebookGuide({ role,
        invitations: invitations.data, offers: offers.data.offers, eligibleRequestIds: offers.data.eligible_lots.map((l: { request_id: string }) => l.request_id),
        reviews: reviews.data.reviews, consultation: consultation.data.lots, versionStatus: consultation.data.version_status,
        lots: [], now: Date.now(),
      }) });
    })().catch(() => { if (active) setState({ status: 'error' }); });
    return () => { active = false; };
  }, [projectId, role, revision]);

  const guide = state.guide;
  const targets = { artisans: 'notebook-artisans', lots: 'notebook-lots', offers: 'notebook-offers', reviews: 'notebook-reviews', consultation: 'notebook-consultation', followup: 'notebook-followup' };
  function focusTarget() {
    if (!guide?.target) return;
    const element = document.getElementById(targets[guide.target]);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'start' });
  }
  if (state.awarded && guide?.target === 'followup') return <div className="space-y-3">
    <AwardNextSteps projectId={projectId} role={role} revision={revision} />
    {state.consultationPending && <button className={secondaryAction} onClick={() => document.getElementById(targets.consultation)?.scrollIntoView({ block: 'start' })}>Voir les autres travaux en consultation</button>}
  </div>;
  return <section aria-label="Prochaine étape du carnet privé" data-testid="notebook-journey-guide" className="flex flex-col gap-4 rounded-panel border border-deck-line border-l-4 border-l-vif bg-deck-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
    <div><p className="text-xs font-semibold uppercase tracking-[0.12em] text-teal">Prochaine étape</p>
      <p aria-live="polite" aria-atomic="true" className="mt-1.5 text-base font-bold text-ink sm:text-lg">{state.status === 'loading' ? 'Vérification du carnet privé…' : state.status === 'error' ? 'Le carnet ne peut pas être vérifié. Réessayez.' : guide?.text}</p></div>
    {state.status === 'error' ? <button className={secondaryAction} onClick={() => setRevision(n => n + 1)}>Réessayer</button>
      : guide?.target === 'followup' ? <Link className={primaryAction} href={`/app/native-execution/${projectId}`}>{guide.label}<ArrowRight size={16} aria-hidden="true" /></Link>
      : <div className="flex flex-wrap gap-2">{guide?.target && <button className={primaryAction} onClick={focusTarget}>{guide.label}<ArrowRight size={16} aria-hidden="true" /></button>}
        <button className={secondaryAction} onClick={() => { setRevision(n => n + 1); onRefresh?.(); }}>Actualiser</button></div>}
  </section>;
}
