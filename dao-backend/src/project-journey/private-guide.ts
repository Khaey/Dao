// #1124 — Lecture du circuit privé existant, sans état ni droit supplémentaire.
type PrivateOffer = { request_id: string; awarded: boolean; can_accept: boolean; status: string };
export type PrivateOfferView = {
  viewer_role: 'client' | 'contractor' | 'staff';
  eligible_lots: { request_id: string; title: string }[];
  offers: PrivateOffer[];
};
type Lot = { status: string; contractor_member_id?: string | null };
type Invitation = { status: string; expected_role: string; expires_at: string };
export type PrivateGuide = { text: string; action: 'offers' | 'team' | 'works' | 'followup' | 'retry' | null; label?: string };

export function privateGuide(input: {
  origin?: string; projectStatus: string; completed: boolean; role: 'client' | 'contractor';
  lots: Lot[]; invitations: Invitation[]; memberId?: string; offers: PrivateOfferView | null;
  offerState: 'loading' | 'ready' | 'error'; now: number;
}): PrivateGuide | null {
  if (input.origin !== 'client_existing_team' || input.projectStatus !== 'draft') return null;
  if (input.completed) return { text: 'Chantier terminé : le suivi et les documents restent consultables.', action: null };
  if (input.offerState === 'loading') return { text: 'Vérification des offres privées…', action: null };
  if (input.offerState === 'error' || !input.offers) return { text: 'Les offres privées sont indisponibles. Réessayez avant de poursuivre.', action: 'retry', label: 'Réessayer' };
  const view = input.offers;
  if (input.role === 'client') {
    if (view.offers.some(o => o.can_accept)) return { text: 'Une offre privée attend votre accord. Vous pouvez l’accepter et attribuer le lot sans publier de DAO.', action: 'offers', label: 'Examiner les offres privées' };
    if (view.offers.some(o => o.status === 'submitted' && !o.awarded)) return { text: 'Une offre privée a été reçue mais ne peut pas être attribuée pour le moment. Consultez son état.', action: 'offers', label: 'Consulter les offres privées' };
    if (view.offers.some(o => o.awarded) || input.lots.some(l => ['awarded', 'contracted'].includes(l.status))) return { text: 'Un lot est attribué. Suivez les travaux, les paiements et la réception du chantier.', action: 'followup', label: 'Ouvrir le suivi du chantier' };
    if (input.invitations.some(i => i.expected_role === 'contractor' && i.status === 'pending' && Date.parse(i.expires_at) > input.now)) return { text: 'Le chantier est créé. L’Artisan doit accepter son invitation avant de proposer son offre privée.', action: 'team', label: 'Voir les invitations' };
    if (input.lots.some(l => l.contractor_member_id && l.status === 'open')) return { text: 'Le professionnel est rattaché. Il doit maintenant envoyer son offre privée ; aucun DAO n’est obligatoire.', action: 'team', label: 'Voir mon équipe' };
    return { text: 'Ajoutez ou rattachez un professionnel aux lots connus. Vous pouvez aussi consulter des offres pour les autres lots.', action: input.lots.length ? 'team' : 'works', label: input.lots.length ? 'Voir mon équipe' : 'Préparer les lots' };
  }
  if (view.eligible_lots.some(l => !view.offers.some(o => o.request_id === l.request_id && o.status === 'submitted' && !o.awarded))) return { text: 'Vous êtes rattaché à un lot. Envoyez votre offre privée au Client pour qu’il puisse décider.', action: 'offers', label: 'Préparer mon offre privée' };
  if (view.offers.some(o => o.awarded) || input.lots.some(l => input.memberId && l.contractor_member_id === input.memberId && ['awarded', 'contracted'].includes(l.status))) return { text: 'Votre lot est attribué. Consultez le suivi pour déclarer l’avancement et préparer la réception.', action: 'followup', label: 'Ouvrir le suivi du chantier' };
  if (view.offers.some(o => o.status === 'submitted' && !o.awarded)) return { text: 'Votre offre privée est envoyée. Le Client doit maintenant répondre.', action: null };
  return { text: 'Aucun lot attribué ni offre à envoyer n’est visible pour ce compte. Vérifiez le rattachement avec le Client.', action: null };
}
