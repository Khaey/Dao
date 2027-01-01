import { BadgeCheck, Coins, FileSignature, FolderPlus, HardHat, MessageSquare, Plug, ReceiptText, Wallet, type LucideIcon } from 'lucide-react';

// Rangement des Paramètres de l'Admin par sujet métier. Un réglage n'apparaît qu'à un seul endroit ; un test refuse un réglage oublié.
export type TopicId = 'create' | 'offers' | 'contracts' | 'works' | 'payment' | 'pros' | 'messages' | 'revenue' | 'integrations';
export type TopicLink = { href: string; label: string; help: string };
export type TopicGroup = { title: string; keys: string[] };
export type Topic = { id: TopicId; title: string; icon: LucideIcon; groups: TopicGroup[]; links?: TopicLink[] };

export const topics: Topic[] = [
  { id: 'create', title: 'Créer et publier', icon: FolderPlus, groups: [
    { title: 'Nouveau chantier', keys: ['client.project_assistant', 'assistant.ai_model', 'client.existing_team_notebook'] },
    { title: 'Publication', keys: ['publication.visibility_modes', 'publication.default_submission_days'] },
    { title: 'Invitations', keys: ['client.invite_professionals', 'invitations.ttl_days', 'invitations.reminder_hours_before'] },
  ], links: [
    { href: '/app/dao/referential', label: 'Référentiel', help: 'Métiers, lots, ouvrages et unités proposés aux Clients.' },
    { href: '/app/dao/simulator', label: 'Barème du simulateur', help: 'Prix utilisés par le simulateur public.' },
  ] },
  { id: 'offers', title: 'Offres et devis', icon: ReceiptText, groups: [
    { title: 'Avant l’offre', keys: ['bids.rfi'] },
    { title: 'Contenu de l’offre', keys: ['bids.quote_lines', 'bids.quote_pdf', 'bids.proposed_sub_lots', 'bids.multi_lot'] },
    { title: 'Choix du Client', keys: ['client.offer_comparison', 'bids.counter_proposals'] },
  ], links: [{ href: '/app/dao/referential?tab=marche', label: 'Prix du marché et analyse des devis', help: 'Seuils, poids des devis et analyse montrée aux Clients.' }] },
  { id: 'contracts', title: 'Contrats', icon: FileSignature, groups: [
    { title: 'Contrats', keys: ['contract.precontract_agreement', 'contract.preparation_after_award'] },
  ], links: [{ href: '/app/dao/users', label: 'Signataire de D.A.O.', help: 'La personne qui signe les contrats pour D.A.O. Ouvrez son compte pour la choisir.' }] },
  { id: 'works', title: 'Travaux', icon: HardHat, groups: [
    { title: 'Métrés', keys: ['takeoffs.client_validation'] },
    { title: 'Réception', keys: ['receptions.default_rule'] },
    { title: 'Matériaux', keys: ['materials.client_choice', 'materials.max_options'] },
  ], links: [{ href: '/app/dao/users', label: 'Architecte de D.A.O.', help: 'Le compte qui contrôle les travaux pour D.A.O. Ouvrez son compte pour le choisir.' }] },
  { id: 'payment', title: 'Paiement', icon: Wallet, groups: [
    { title: 'Quand payer', keys: ['payments.advance', 'payments.milestone', 'payments.monthly', 'payments.sub_lot', 'payments.free'] },
    { title: 'Comment payer', keys: ['payments.checked', 'payments.card', 'payments.held'] },
    { title: 'Limites et rappels', keys: ['payments.advance_max_percent', 'payments.max_installments', 'payments.reminder_days', 'payments.check_days'] },
  ] },
  { id: 'pros', title: 'Professionnels et avis', icon: BadgeCheck, groups: [
    { title: 'Comptes ouverts', keys: ['engineering.accounts', 'suppliers.accounts'] },
    { title: 'Vérification', keys: ['moderation.badge_pieces', 'moderation.portfolio_edit_review', 'insurance.reminder_days'] },
    { title: 'Avis', keys: ['reviews.enabled', 'reviews.response_edit_days'] },
  ] },
  { id: 'messages', title: 'Messages et fichiers', icon: MessageSquare, groups: [
    { title: 'Rappels et alertes', keys: ['notifications.answer_reminder_days', 'notifications.quiet_from_hour', 'notifications.quiet_until_hour'] },
    { title: 'Rapports partagés', keys: ['reports.share_days'] },
    { title: 'Limites', keys: ['messaging.max_per_minute', 'uploads.max_file_mb'] },
  ] },
  { id: 'revenue', title: 'Revenus de D.A.O.', icon: Coins, groups: [{ title: 'Commission', keys: ['commission.default_percent', 'commission.vat_percent'] }], links: [
    { href: '/app/dao/subscriptions', label: 'Abonnements', help: 'Profils payants, prix, essai gratuit et compte bancaire.' },
    { href: '/app/dao/projects', label: 'Commission d’un chantier', help: 'Elle se choisit chantier par chantier, dans la fiche du chantier.' },
  ] },
  { id: 'integrations', title: 'Prestataires', icon: Plug, groups: [] },
];

/** Écrits ailleurs qu'ici : le référentiel des métiers a son propre écran. */
export const settledElsewhere = ['catalog.trades.active'];
