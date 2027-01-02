/** Shared, pure S1 contract. Authorization belongs to JWT-scoped SQL RPCs. */
export type NotificationKind = 'review_approved' | 'review_rejected' | 'invitation_received' | 'invitation_accepted' | 'project_message' | 'invitation_expiring' | 'rfi_question' | 'rfi_clarification' | 'bid_result' | 'bid_received' | 'direct_offer_negotiation'
  | 'engineering_mandate_received' | 'engineering_mandate_accepted' | 'engineering_mandate_revoked'
  | 'engineering_study_submitted' | 'engineering_study_correction_requested'
  | 'engineering_question_received' | 'engineering_question_answered'
  | 'engineering_inspection_scheduled' | 'engineering_report_available' | 'decision_expected'
  | 'payment_to_answer' | 'payment_answered' | 'payment_request_received' | 'payment_request_refused'
  | 'payment_check_verified' | 'payment_check_to_fix' | 'payment_due_soon'
  | 'payment_held_received' | 'payment_held_missing' | 'payment_held_verified' | 'payment_held_to_fix' | 'payment_held_released' | 'payment_held_return_requested' | 'payment_held_return_answered' | 'payment_held_returned'
  | 'agreement_to_answer' | 'agreement_answered' | 'installment_to_check' | 'installment_answered' | 'situation_to_check' | 'situation_answered'
  | 'contract_suggested' | 'contract_received' | 'contract_answered' | 'reception_to_answer' | 'reception_answered'
  | 'rating_invited' | 'rating_received' | 'rating_answered'
  | 'material_choice_to_answer' | 'material_choice_answered'
  | 'site_photo' | 'site_photo_question' | 'site_photo_reported' | 'site_photo_reply' | 'site_progress_review' | 'site_progress_decision' | 'insurance_expiring'
  | 'technical_control_requested' | 'technical_control_correction' | 'technical_control_result'
  | 'supply_sale_request' | 'supply_sale_order' | 'supply_sale_delivery' | 'supply_sale_issue' | 'supply_sale_answer' | 'supply_sale_payment' | 'supply_sale_rental'
  | 'supply_buy_quote' | 'supply_buy_issue' | 'supply_buy_answer' | 'supply_buy_payment' | 'supply_buy_rental'
  | 'engineering_mandate_priced' | 'engineering_mandate_price_answered' | 'engineering_mandate_paid' | 'engineering_mandate_payment_disputed'
  | 'offer_opinion_requested' | 'offer_opinion_received'
  | 'subscription_confirmed' | 'subscription_rejected' | 'subscription_ending'
  | 'commission_proposed' | 'commission_due' | 'commission_confirmed' | 'commission_rejected';
export type NotificationWorkspace = 'client' | 'contractor' | 'staff';
export type NotificationCursor = { created_at: string; id: string };
export type NotificationItem = NotificationCursor & { kind: NotificationKind; read_at: string | null; title: string; href: string; action_required: boolean; expires_at: string | null; target_id: string; source_id: string | null; reminded: boolean; project_title: string | null };
export type NotificationPage = { rows: NotificationItem[]; unread_count: number; workspace: NotificationWorkspace; next_cursor: string | null };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Preserve database microseconds: rounding to JS milliseconds can skip rows.
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/;
export const notificationTitles: Record<NotificationKind, string> = {
  review_approved: 'Dossier approuvé', review_rejected: 'Dossier à corriger',
  invitation_received: 'Invitation reçue', invitation_accepted: 'Invitation acceptée',
  project_message: 'Nouveau message', invitation_expiring: 'Invitation bientôt expirée',
  rfi_question: 'Nouvelle question technique', rfi_clarification: 'Clarification technique publiée',
  bid_result: 'Résultat de votre offre par lot', bid_received: 'Nouvelle offre reçue',
  direct_offer_negotiation: 'Réponse sur une offre directe',
  engineering_mandate_received: 'Nouvelle mission technique', engineering_mandate_accepted: 'Mission technique acceptée',
  engineering_mandate_revoked: 'Mission technique révoquée', engineering_study_submitted: 'Étude déposée',
  engineering_study_correction_requested: 'Corrections demandées', engineering_question_received: 'Question technique reçue',
  engineering_question_answered: 'Réponse technique disponible', engineering_inspection_scheduled: 'Visite technique programmée',
  engineering_report_available: 'Rapport technique disponible', decision_expected: 'Décision attendue',
  payment_to_answer: 'Paiement : votre réponse est attendue', payment_answered: 'Paiement : réponse reçue',
  payment_request_received: 'Demande de paiement reçue', payment_request_refused: 'Demande de paiement refusée',
  payment_check_verified: 'Étape vérifiée par D.A.O.', payment_check_to_fix: 'Étape à corriger avant paiement', payment_due_soon: 'Une échéance de paiement approche',
  payment_held_received: 'Argent confié : dépôt reçu', payment_held_missing: 'Argent confié : dépôt non trouvé', payment_held_verified: 'Argent confié : étape vérifiée', payment_held_to_fix: 'Argent confié : étape à corriger',
  payment_held_released: 'Argent confié : Artisan payé', payment_held_return_requested: 'Le Client demande le retour de l’argent', payment_held_return_answered: 'Retour de l’argent : réponse de l’Artisan', payment_held_returned: 'Argent confié : rendu au Client',
  agreement_to_answer: 'Conditions : votre réponse est attendue', agreement_answered: 'Conditions : réponse reçue',
  installment_to_check: 'Échéance à vérifier', installment_answered: 'Échéance : réponse du Client',
  situation_to_check: 'Situation de travaux à vérifier', situation_answered: 'Situation de travaux : réponse du Client',
  contract_suggested: 'Artisan choisi : vous pouvez préparer le contrat', contract_received: 'Contrat de travaux à lire', contract_answered: 'Contrat de travaux : réponse reçue',
  reception_to_answer: 'Procès-verbal de réception : votre réponse est attendue', reception_answered: 'Procès-verbal de réception : réponse reçue',
  rating_invited: 'Chantier terminé : donnez votre avis', rating_received: 'Nouvel avis client', rating_answered: 'Réponse à votre avis',
  insurance_expiring: 'Assurance : pensez à la nouvelle attestation',
  subscription_confirmed: 'Abonnement : virement reçu', subscription_rejected: 'Abonnement : virement non reçu', subscription_ending: 'Votre abonnement se termine bientôt',
  commission_proposed: 'Commission D.A.O. : votre accord est attendu', commission_due: 'Contrat signé : commission D.A.O. à payer', commission_confirmed: 'Commission D.A.O. : virement reçu', commission_rejected: 'Commission D.A.O. : virement non reçu',
  material_choice_to_answer: 'Un matériau à choisir', material_choice_answered: 'Choix du matériau : réponse du Client',
  site_photo: 'Nouvelles photos du chantier', site_photo_question: 'Question du Client sur vos photos',
  technical_control_requested: 'Travail à contrôler', technical_control_correction: 'Correction à revérifier', technical_control_result: 'Contrôle de l’architecte : résultat',
  supply_sale_request: 'Nouvelle demande de prix', supply_sale_order: 'Nouvelle commande', supply_sale_delivery: 'Livraison notée par votre client',
  supply_sale_issue: 'Un problème sur une commande', supply_sale_answer: 'Réponse de votre client', supply_sale_payment: 'Paiement noté : à confirmer', supply_sale_rental: 'Du nouveau sur une location',
  supply_buy_quote: 'Réponse d’un fournisseur', supply_buy_issue: 'Votre fournisseur signale un problème', supply_buy_answer: 'Réponse de votre fournisseur', supply_buy_payment: 'Fournisseur : paiement non reçu', supply_buy_rental: 'Du nouveau sur votre location',
  engineering_mandate_priced: 'Prix de l’architecte à accepter', engineering_mandate_price_answered: 'Votre prix : réponse du Client',
  engineering_mandate_paid: 'Paiement noté : à confirmer', engineering_mandate_payment_disputed: 'Architecte : paiement non reçu',
  offer_opinion_requested: 'Offre reçue : votre avis est attendu', offer_opinion_received: 'Avis de l’architecte sur les offres',
  site_photo_reported: 'Le Client signale un point', site_photo_reply: 'Réponse de l’Artisan',
  site_progress_review: 'Avancement à confirmer', site_progress_decision: 'Décision du Client sur l’avancement',
};
export class NotificationContractError extends Error {
  constructor(public readonly code: 'BAD_REQUEST' | 'INVALID_NOTIFICATION_DATA') {
    super(code === 'BAD_REQUEST' ? 'Paramètres de notifications invalides.' : 'Notifications temporairement indisponibles.');
  }
}
export function notificationId(value: unknown): string {
  if (typeof value !== 'string' || !uuid.test(value)) throw new NotificationContractError('BAD_REQUEST');
  return value;
}
function validTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !timestamp.test(value) || value.startsWith('0000-')) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,19) === value.slice(0,19);
}
export function parseNotificationQuery(query: URLSearchParams) {
  for (const key of query.keys()) if (!['limit', 'cursor', 'unread', 'action'].includes(key) || query.getAll(key).length !== 1)
    throw new NotificationContractError('BAD_REQUEST');
  const raw = query.get('limit') ?? '20';
  if (!/^[1-9]\d?$/.test(raw) || Number(raw) > 50) throw new NotificationContractError('BAD_REQUEST');
  const unread = query.get('unread') ?? 'false';
  if (!['true', 'false'].includes(unread)) throw new NotificationContractError('BAD_REQUEST');
  const action = query.get('action') ?? 'false';
  if (!['true', 'false'].includes(action)) throw new NotificationContractError('BAD_REQUEST');
  let before: NotificationCursor | null = null;
  const cursor = query.get('cursor');
  if (cursor !== null) {
    const parts = cursor.split('~');
    if (parts.length !== 2 || !validTimestamp(parts[0]) || !uuid.test(parts[1])) throw new NotificationContractError('BAD_REQUEST');
    before = { created_at: parts[0], id: parts[1] };
  }
  return { limit: Number(raw), unread: unread === 'true', action: action === 'true', before };
}
export function notificationHref(kind: NotificationKind, targetId: unknown, workspace: NotificationWorkspace = 'client', sourceId?: unknown): string {
  // Never trust an href, returnTo, title or body from stored JSON.
  if (typeof targetId !== 'string' || !uuid.test(targetId) || !Object.hasOwn(notificationTitles, kind))
    throw new NotificationContractError('INVALID_NOTIFICATION_DATA');
  if (kind === 'invitation_received' || kind === 'invitation_expiring') return '/app/invitations';
  if (kind === 'project_message') return `/app/messages/${targetId}`;
  if (kind === 'rfi_question' || kind === 'rfi_clarification') return `/app/messages?onglet=rfi&question=${targetId}`;
  if (kind === 'invitation_accepted') return `/app/projects/${targetId}`;
  if (kind.startsWith('supply_')) {
    if (typeof sourceId !== 'string' || !uuid.test(sourceId)) throw new NotificationContractError('INVALID_NOTIFICATION_DATA');
    if (kind.startsWith('supply_sale_')) return `/app/fournisseur/${kind === 'supply_sale_request' ? 'demandes' : 'commandes'}/${sourceId}`;
    return `/app/achats/${targetId}/${kind === 'supply_buy_quote' ? 'demande' : 'commande'}/${sourceId}`;
  }
  if (kind === 'offer_opinion_requested') return '/app/engineering/offers';
  // Offre privée : aucune publication, la source le dit ; la cible est alors le chantier.
  if (kind === 'direct_offer_negotiation') return `/app/projects/${targetId}?tab=decisions#direct-offers`;
  if (kind === 'bid_received' && sourceId != null) return `/app/projects/${targetId}?tab=decisions#direct-offers`;
  if (kind === 'bid_received' || kind === 'offer_opinion_received') return `/app/publications/${targetId}#offres`;
  if (kind === 'bid_result') return '/app/artisan/offers';
  if (kind.startsWith('payment_') || kind.startsWith('commission_')) return `/app/native-execution/${targetId}?section=versements`;
  if (kind.startsWith('agreement_') || kind.startsWith('installment_')) return `/app/native-execution/${targetId}?section=conditions`;
  if (kind.startsWith('contract_')) return '/app/contracts';
  if (kind.startsWith('subscription_')) return '/app/abonnement';
  if (kind === 'insurance_expiring') return '/app/artisan/profile?section=verification';
  if (kind.startsWith('reception_')) return `/app/native-execution/${targetId}?section=reception`;
  if (kind.startsWith('rating_')) return kind === 'rating_received' ? '/app/artisan/reviews' : '/app/reviews';
  if (kind.startsWith('material_choice_')) {
    const choice = notificationId(sourceId);
    return workspace === 'contractor' ? `/app/native-execution/${targetId}?section=choix&choix=${choice}` : `/app/projects/${targetId}?tab=decisions&choix=${choice}`;
  }
  if (kind.startsWith('technical_control_')) {
    const control = notificationId(sourceId);
    if (kind !== 'technical_control_result') return `/app/engineering/controls?controle=${control}`;
    return workspace === 'contractor' ? `/app/native-execution/${targetId}?controle=${control}` : `/app/projects/${targetId}?tab=works&controle=${control}`;
  }
  if (kind.startsWith('site_photo') || kind.startsWith('site_progress_')) return `/app/carnet/${targetId}?photo=${notificationId(sourceId)}`;
  if (kind.startsWith('situation_')) return `/app/native-execution/${targetId}`;
  if (kind.startsWith('engineering_') || kind === 'decision_expected') {
    const source = notificationId(sourceId);
    if (kind === 'decision_expected') return workspace === 'contractor'
      ? `/app/native-execution/${targetId}?section=perimetre#scope-changes`
      : `/app/projects/${targetId}?tab=decisions`;
    const anchor = kind.startsWith('engineering_mandate') ? 'mandate'
      : kind.startsWith('engineering_study') ? 'study'
      : kind.startsWith('engineering_question') ? 'question' : 'inspection';
    if (kind === 'engineering_mandate_paid') return `/app/engineering/payments#engineering-mandate-${source}`;
    if (workspace === 'contractor') {
      const query = anchor === 'mandate' ? 'mandate' : anchor === 'study' ? 'study'
        : anchor === 'question' ? 'question' : 'inspection';
      return `/app/engineering/mandates?${query}=${source}#engineering-${anchor}-${source}`;
    }
    return `/app/projects/${targetId}?tab=team#engineering-${anchor}-${source}`;
  }
  return `/app/projects/${targetId}/review`;
}
export function notificationPage(value: unknown, limit: number): NotificationPage {
  const fail = (): never => { throw new NotificationContractError('INVALID_NOTIFICATION_DATA'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const data = value as Record<string, any>;
  if (!['client', 'contractor', 'staff'].includes(data.workspace) || !Array.isArray(data.rows) || data.rows.length > limit
      || !Number.isSafeInteger(data.unread_count) || data.unread_count < 0 || typeof data.has_more !== 'boolean') fail();
  const ids = new Set<string>();
  const rows = data.rows.map((row: any): NotificationItem => {
    if (!row || typeof row !== 'object' || !uuid.test(row.id) || ids.has(row.id) || !validTimestamp(row.created_at)
        || (row.read_at !== null && !validTimestamp(row.read_at)) || !Object.hasOwn(notificationTitles, row.kind)
        || typeof row.action_required !== 'boolean' || (row.expires_at !== null && !validTimestamp(row.expires_at))) fail();
    if (typeof row.target_id !== 'string' || !uuid.test(row.target_id)
        || (row.source_id !== undefined && row.source_id !== null && (typeof row.source_id !== 'string' || !uuid.test(row.source_id)))) fail();
    if ((row.kind === 'invitation_expiring') !== row.action_required || (row.kind === 'invitation_expiring') !== (row.expires_at !== null)) fail();
    if (![undefined, null, true, false].includes(row.reminded) || (row.project_title != null && typeof row.project_title !== 'string')) fail();
    ids.add(row.id);
    const sourceId = row.source_id ?? null;
    return { id: row.id, kind: row.kind, title: notificationTitles[row.kind as NotificationKind], created_at: row.created_at,
      read_at: row.read_at, href: notificationHref(row.kind, row.target_id, data.workspace, sourceId ?? undefined),
      action_required: row.action_required, expires_at: row.expires_at, target_id: row.target_id, source_id: sourceId, reminded: row.reminded === true, project_title: row.project_title ?? null };
  });
  if (data.has_more && rows.length !== limit) fail();
  const last = rows.at(-1);
  return { rows, unread_count: data.unread_count, workspace: data.workspace,
    next_cursor: data.has_more && last ? `${last.created_at}~${last.id}` : null };
}
