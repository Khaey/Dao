// #1124 : projection du carnet privé existant. Aucun état ni droit n’est créé ici.
type Invitation = { status: string | null; expires_at: string | null; claim: { approved: boolean } | null };
type Offer = { can_accept: boolean; awarded: boolean; status: string; request_id: string };
type Review = { decision: string | null; superseded: boolean };
type Lot = { status: string };
type Consultation = { status: string; published: boolean };
export type NotebookGuide = { text: string; target: 'artisans' | 'lots' | 'offers' | 'reviews' | 'consultation' | 'followup' | null; label?: string };

export function notebookGuide(input: {
  role: 'client' | 'contractor'; invitations: Invitation[]; lots: Lot[]; offers: Offer[];
  eligibleRequestIds: string[]; reviews: Review[]; consultation: Consultation[]; versionStatus: string; now: number;
}): NotebookGuide {
  const { role, invitations, lots, offers, eligibleRequestIds, reviews, consultation, versionStatus, now } = input;
  if (role === 'client') {
    if (offers.some(o => o.can_accept)) return { text: 'Une offre privée attend votre accord. Vous pouvez attribuer le lot sans publier de DAO.', target: 'offers', label: 'Examiner les offres privées' };
    if (invitations.some(i => i.status === 'pending' && Date.parse(i.expires_at ?? '') > now && i.claim && !i.claim.approved)) return { text: 'Une identité est à vérifier. Confirmez-la seulement si vous reconnaissez votre artisan.', target: 'artisans', label: 'Vérifier l’identité' };
    if (offers.some(o => o.awarded) || lots.some(l => ['awarded', 'contracted'].includes(l.status))) return { text: consultation.some(c => c.status === 'open' && !c.published) && versionStatus === 'draft' ? 'Un lot est attribué. Suivez les travaux ; les autres travaux choisis restent en brouillon de consultation.' : 'Un lot est attribué. Consultez le suivi pour les travaux, les paiements et la réception.', target: 'followup', label: 'Ouvrir le suivi du chantier' };
    if (consultation.some(c => c.status === 'open' && !c.published) && versionStatus === 'draft') return { text: 'Des lots sont choisis pour consultation. Seuls ces lots peuvent être envoyés en revue ; vos lots privés restent privés.', target: 'consultation', label: 'Voir les autres travaux' };
    if (consultation.length && ['client_review', 'dao_review', 'approved'].includes(versionStatus)) return { text: versionStatus === 'approved' ? 'Les lots de consultation sont approuvés. Consultez leur état avant toute publication.' : 'Les lots de consultation sont en revue. Les lots privés ne sont pas publiés.', target: 'consultation', label: 'Voir la consultation' };
    if (reviews.some(r => !r.superseded && !r.decision)) return { text: 'Une proposition partagée attend la réponse de l’artisan.', target: 'reviews', label: 'Voir les propositions' };
    if (invitations.some(i => i.status === 'pending' && Date.parse(i.expires_at ?? '') > now && i.claim?.approved)) return { text: 'L’identité est confirmée. L’artisan doit terminer son rattachement.', target: 'artisans', label: 'Voir les invitations' };
    if (invitations.some(i => i.status === 'pending' && Date.parse(i.expires_at ?? '') > now)) return { text: 'Une invitation est en attente. L’artisan doit confirmer son identité avant de rejoindre le chantier.', target: 'artisans', label: 'Voir les invitations' };
    if (invitations.some(i => i.status === 'accepted')) return { text: 'Votre artisan est rattaché. Vous pouvez partager une proposition depuis les lots ou attendre son offre privée.', target: 'lots', label: 'Voir les lots privés' };
    return { text: 'Votre carnet reste privé. Vous pouvez le garder pour vous ou inviter un artisan quand vous le souhaitez.', target: 'artisans', label: 'Voir vos artisans' };
  }
  if (reviews.some(r => !r.superseded && !r.decision)) return { text: 'Une proposition du Client attend votre réponse. Confirmez-la ou contestez-la avec un motif.', target: 'reviews', label: 'Répondre aux propositions' };
  if (eligibleRequestIds.some(id => !offers.some(o => o.request_id === id && o.status === 'submitted' && !o.awarded))) return { text: 'Vous pouvez envoyer votre offre privée au Client pour le lot qui vous est rattaché.', target: 'offers', label: 'Préparer mon offre privée' };
  if (offers.some(o => o.awarded)) return { text: 'Votre lot est attribué. Retrouvez les travaux et la réception dans le suivi.', target: 'followup', label: 'Ouvrir le suivi du chantier' };
  if (offers.some(o => o.status === 'submitted')) return { text: 'Votre offre est envoyée. Le Client doit maintenant répondre.', target: null };
  return { text: 'Aucune offre ni proposition à traiter n’est visible pour ce compte. Consultez le Client si vous attendez un rattachement à un lot.', target: null };
}
