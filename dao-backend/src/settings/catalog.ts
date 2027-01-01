// D.A.O Settings catalogue (#423 S0, #426 S1). This file is the only place
// where a setting can be defined. The database receives a generated mirror
// (dao_private.setting_definitions) and a CI test fails when they diverge.
// Defaults reproduce today's hard-coded behaviour: S1 changes nothing.

export const SETTINGS_CATALOG_VERSION = 14;

export type SettingFamily = 'capability' | 'value' | 'catalog' | 'federated';
export type SettingWorkspace = 'client' | 'contractor' | 'staff';
export type SettingScope = 'global' | 'role' | 'account' | 'project';
export type SettingType =
  | { kind: 'boolean' }
  | { kind: 'int'; min: number; max: number; unit: 'day' | 'hour' | 'per_minute' | 'megabyte' | 'option' | 'percent' | 'installment' }
  | { kind: 'enum_set'; values: string[]; minItems: number }
  | { kind: 'enum'; values: string[] }
  | { kind: 'flags'; values: string[] };
export type SettingValue = boolean | number | string | string[] | Record<string, boolean>;

export interface SettingDefinition {
  key: string;
  family: SettingFamily;
  type: SettingType;
  default: SettingValue;
  scopes: SettingScope[];
  workspaces: SettingWorkspace[];
  // A1: restriction/lift only, inside an Admin mandate (S4).
  delegable: boolean;
  effect: 'prospective' | 'live';
  sensitivity: 'normal' | 'sensitive';
  requires: string[];
  // Explicit coded conditions (no generic rules engine).
  conditions: Array<'contract_runtime_enabled'>;
  // Value must stay strictly below other key × factor (checked on write).
  lessThan?: { key: string; factor: number };
  // Owner choice combined with AND (federated key read from its own table).
  ownerChoice?: string;
  // Federated keys: real storage, never written by the settings engine.
  source?: string;
  implemented: boolean;
  enforcedBy: string[];
  label: string;
  // Optional one-line explanation shown under the label in the Admin screen.
  help?: string;
}

const ALL: SettingWorkspace[] = ['client', 'contractor', 'staff'];
const capability = (d: Omit<SettingDefinition, 'family' | 'type' | 'default' | 'effect' | 'sensitivity' | 'conditions' | 'requires'> &
  Partial<Pick<SettingDefinition, 'default' | 'sensitivity' | 'conditions' | 'requires'>>): SettingDefinition => ({
  family: 'capability', type: { kind: 'boolean' }, default: true, effect: 'prospective', sensitivity: 'normal',
  conditions: [], requires: [], ...d,
});
const value = (d: Omit<SettingDefinition, 'family' | 'scopes' | 'delegable' | 'requires' | 'conditions'> &
  Partial<Pick<SettingDefinition, 'requires'>>): SettingDefinition => ({
  family: 'value', scopes: ['global'], delegable: false, requires: [], conditions: [], ...d,
});
const federated = (d: Omit<SettingDefinition, 'family' | 'scopes' | 'delegable' | 'requires' | 'conditions' | 'effect' | 'sensitivity' | 'implemented'>): SettingDefinition => ({
  family: 'federated', scopes: [], delegable: false, requires: [], conditions: [], effect: 'live', sensitivity: 'normal',
  implemented: true, ...d,
});

export const SETTINGS_CATALOG: SettingDefinition[] = [
  // 4.1 Capabilities (11)
  capability({ key: 'client.invite_professionals', scopes: ['global', 'role', 'account', 'project'], workspaces: ['client'],
    delegable: true, implemented: true, enforcedBy: ['issue_project_invitation'], label: 'Inviter des professionnels', help: 'Le Client invite un Artisan précis sur son chantier.' }),
  { key: 'publication.visibility_modes', family: 'capability', type: { kind: 'enum_set', values: ['public', 'targeted', 'invite_only'], minItems: 1 },
    default: ['public', 'targeted', 'invite_only'], scopes: ['global', 'role', 'account'], workspaces: ['client'], delegable: true,
    effect: 'prospective', sensitivity: 'normal', requires: [], conditions: [], implemented: true,
    enforcedBy: ['publish_project'], label: 'Modes de publication', help: 'Façons de publier un chantier proposées au Client.' },
  capability({ key: 'bids.rfi', scopes: ['global', 'role', 'project'], workspaces: ['client', 'contractor'], delegable: true,
    implemented: true, enforcedBy: ['create_rfi_question'], label: 'Questions avant devis', help: 'L’Artisan pose une question avant de chiffrer.' }),
  capability({ key: 'bids.counter_proposals', scopes: ['global', 'role', 'account', 'project'], workspaces: ['client', 'contractor'],
    delegable: true, ownerChoice: 'pref.contractor.counter_offers_optin', implemented: true,
    enforcedBy: ['propose_bid_counter'], label: 'Contre-propositions', help: 'Le Client propose un autre montant, si l’Artisan l’a accepté dans ses paramètres.' }),
  capability({ key: 'bids.multi_lot', scopes: ['global', 'role', 'project'], workspaces: ['contractor'], delegable: false,
    implemented: true, enforcedBy: ['configure_bid_package'], label: 'Offres multi-lots', help: 'L’Artisan répond à plusieurs lots avec une seule offre.' }),
  // #463: prior D.A.O. review of edits to an already published réalisation. OFF = such an edit
  // stays published. New réalisations, identity, legal data, files and suspensions stay gated.
  capability({ key: 'moderation.portfolio_edit_review', scopes: ['global'], workspaces: ['contractor'], delegable: false,
    sensitivity: 'sensitive', implemented: true, enforcedBy: ['settings_portfolio_republish'],
    label: 'Relecture des réalisations modifiées', help: 'L’équipe relit une réalisation modifiée avant de la remettre en ligne.' }),
  // #395: approved pieces required before « Vérifié par D.A.O. ». Owner decision 25/12/2026: identity and proof
  // of activity by default, adjustable by the Admin, never empty. Already verified professionals keep their badge.
  { key: 'moderation.badge_pieces', family: 'capability', type: { kind: 'enum_set', values: ['identity', 'activity', 'insurance'], minItems: 1 },
    default: ['identity', 'activity'], scopes: ['global'], workspaces: ['contractor'], delegable: false,
    effect: 'prospective', sensitivity: 'sensitive', requires: [], conditions: [], implemented: true,
    enforcedBy: ['require_verification_pieces'], label: 'Pièces exigées pour « Vérifié par D.A.O. »',
    help: 'Pièces à approuver avant de donner le badge. Les professionnels déjà vérifiés gardent le leur.' },
  capability({ key: 'bids.quote_pdf', scopes: ['global', 'role', 'account'], workspaces: ['contractor'], delegable: true,
    implemented: true, enforcedBy: ['DocumentService.bid_documents'], label: 'Devis PDF joint', help: 'L’Artisan joint son propre devis à son offre.' }),
  capability({ key: 'bids.quote_lines', scopes: ['global', 'role', 'account'], workspaces: ['contractor'], delegable: true,
    implemented: true, enforcedBy: ['replace_bid_quote_lines'], label: 'Devis détaillé', help: 'L’Artisan détaille son prix ligne par ligne.' }),
  capability({ key: 'bids.proposed_sub_lots', scopes: ['global', 'role', 'account'], workspaces: ['contractor'], delegable: true,
    implemented: true, enforcedBy: ['replace_bid_sub_lots'], label: 'Sous-lots proposés par l’Artisan', help: 'L’Artisan découpe son travail en étapes dans son offre.' }),
  capability({ key: 'client.offer_comparison', scopes: ['global', 'role', 'account', 'project'], workspaces: ['client'], delegable: true,
    implemented: true, enforcedBy: [], label: 'Comparaison des offres', help: 'Le Client voit les offres reçues côte à côte.' }),
  capability({ key: 'contract.preparation_after_award', scopes: ['global', 'role', 'account'], workspaces: ['client'], delegable: false,
    sensitivity: 'sensitive', conditions: ['contract_runtime_enabled'], implemented: true,
    enforcedBy: ['set_project_contract_enabled'], label: 'Contrat après attribution', help: 'Le Client peut préparer un contrat après avoir choisi l’Artisan.' }),
  capability({ key: 'contract.precontract_agreement', scopes: ['global', 'role', 'project'], workspaces: ['client', 'contractor'],
    delegable: false, sensitivity: 'sensitive', implemented: true, enforcedBy: ['propose_precontract_agreement'],
    label: 'Conditions convenues avant les travaux', help: 'Client et Artisan fixent les dates et le paiement avant de commencer.' }),
  // #556 §5.1: who may validate a forecast takeoff (métré). Default OFF = today's rule (assigned
  // manager or Admin only). ON (global or per chantier, Admin) = the project's Client may also
  // validate the takeoffs of their own chantier; each validation records its basis (append-only).
  capability({ key: 'takeoffs.client_validation', scopes: ['global', 'project'], workspaces: ['client'], delegable: false,
    default: false, sensitivity: 'sensitive', implemented: true, enforcedBy: ['btp_takeoff_command_v1'],
    label: 'Validation des métrés par le Client',
    help: 'Sinon, seuls le Gestionnaire du chantier et l’Admin les valident.' }),

  // #577: entry point « Avec l'assistant » on « Créer un chantier ». Default ON. OFF hides the entry and
  // refuses new assistant drafts; manual creation (lots, optional sub-lots, works) always stays available.
  capability({ key: 'client.project_assistant', scopes: ['global', 'role', 'account'], workspaces: ['client'], delegable: false,
    implemented: true, enforcedBy: ['save_project_assistant_draft_v1'], label: 'Assistant de création de chantier',
    help: 'Le Client décrit son projet et l’assistant prépare les lots. La création manuelle reste toujours possible.' }),

  // #1114: new private existing-team notebook. Default OFF: no activation of new projects
  // on production. Turning it off prevents new V2 creations without hiding existing notebooks.
  capability({ key: 'client.existing_team_notebook', scopes: ['global', 'role', 'account'], workspaces: ['client'], delegable: false,
    default: false, sensitivity: 'sensitive', implemented: true, enforcedBy: ['create_existing_team_v2'],
    label: 'Suivi avec ses propres artisans', help: 'Le Client démarre un carnet privé sans publication ni invitation obligatoire.' }),

  // #936: the awarded Artisan may ask the Client to pick a finish. Default ON, invisible while unused. OFF refuses
  // new choices only; choices already sent can still be answered.
  capability({ key: 'materials.client_choice', scopes: ['global', 'role', 'project'], workspaces: ['contractor'], delegable: false,
    implemented: true, enforcedBy: ['material_choice_command_v1'], label: 'Choix des matériaux par le Client',
    help: 'L’Artisan montre des options, le Client touche celle qu’il préfère.' }),

  // #1088 : comptes Fournisseur / Loueur, éteints tant que l'Admin ne les ouvre pas. Éteindre ferme l'inscription
  // et les nouvelles demandes ; un compte existant garde son espace.
  capability({ key: 'suppliers.accounts', scopes: ['global'], workspaces: ['contractor'], delegable: false, default: false,
    implemented: true, enforcedBy: ['supplier_open_v1', 'initialize_my_supplier_account'], label: 'Comptes Fournisseur / Loueur',
    help: 'Activé : l’inscription propose « Fournisseur / Loueur ». Désactivé : aucune nouvelle inscription ; les comptes existants restent ouverts.' }),

  // Façons de payer un lot (décision d'Ahmed, 26/12/2026) : « Par lot » et « Virement direct » restent toujours disponibles et
  // n'ont donc pas de réglage. Prospectif : un échéancier déjà convenu garde son mode.
  // « Argent confié » (27/12/2026) : l'intermédiaire (D.A.O., banque ou prestataire) se choisit dans la même rubrique ; éteint par défaut.
  capability({ key: 'payments.advance', scopes: ['global', 'project'], workspaces: ['client', 'contractor'], delegable: false,
    sensitivity: 'sensitive', implemented: true, enforcedBy: ['precontract_payment_rules'], label: 'Avance au départ',
    help: 'Combinable avec toutes les autres façons de payer.' }),
  capability({ key: 'payments.milestone', scopes: ['global', 'project'], workspaces: ['client', 'contractor'], delegable: false,
    sensitivity: 'sensitive', implemented: true, enforcedBy: ['precontract_payment_rules'], label: 'Par étape',
    help: 'Une échéance à chaque étape terminée.' }),
  capability({ key: 'payments.monthly', scopes: ['global', 'project'], workspaces: ['client', 'contractor'], delegable: false,
    sensitivity: 'sensitive', implemented: true, enforcedBy: ['precontract_payment_rules'], label: 'Chaque mois',
    help: 'Mensualités à date fixe.' }),
  capability({ key: 'payments.sub_lot', scopes: ['global', 'project'], workspaces: ['client', 'contractor'], delegable: false,
    sensitivity: 'sensitive', implemented: true, enforcedBy: ['precontract_payment_rules'], label: 'Par sous-lot',
    help: 'Une échéance par sous-lot terminé.' }),
  capability({ key: 'payments.free', scopes: ['global', 'project'], workspaces: ['client', 'contractor'], delegable: false,
    sensitivity: 'sensitive', implemented: true, enforcedBy: ['precontract_payment_rules'], label: 'Libre',
    help: 'Dates et montants choisis par les deux parties.' }),
  capability({ key: 'payments.checked', scopes: ['global', 'project'], workspaces: ['client', 'contractor'], delegable: false,
    sensitivity: 'sensitive', implemented: true, enforcedBy: ['precontract_payment_rules'], label: 'Virement après vérification',
    help: 'Un Gestionnaire contrôle l’étape, puis le Client paie l’Artisan.' }),
  capability({ key: 'payments.card', scopes: ['global', 'project'], workspaces: ['client', 'contractor'], delegable: false, default: false,
    sensitivity: 'sensitive', implemented: true, enforcedBy: ['precontract_payment_rules'], label: 'Carte bancaire',
    help: 'Lien Konnect ou Flouci de l’Artisan.' }),
  capability({ key: 'payments.held', scopes: ['global', 'project'], workspaces: ['client', 'contractor'], delegable: false, default: false,
    sensitivity: 'sensitive', implemented: true, enforcedBy: ['precontract_held_rules'], label: 'Argent confié à un intermédiaire',
    help: 'Le Client dépose, l’étape est vérifiée, puis l’Artisan est payé. L’équipe confirme chaque mouvement.' }),

  // 4.2 Bounded values (6) + catalogue (1)
  value({ key: 'publication.default_submission_days', type: { kind: 'int', min: 7, max: 90, unit: 'day' }, default: 30,
    workspaces: ['client'], effect: 'prospective', sensitivity: 'normal', implemented: true,
    enforcedBy: ['submit_bid_version'], label: 'Validité d’une offre', help: 'Quand la publication n’a pas de date limite.' }),
  value({ key: 'invitations.ttl_days', type: { kind: 'int', min: 1, max: 30, unit: 'day' }, default: 7,
    workspaces: ['client', 'contractor'], effect: 'prospective', sensitivity: 'normal', implemented: true,
    enforcedBy: ['issue_project_invitation'], label: 'Validité des invitations', help: 'Ensuite, l’invitation expire.' }),
  value({ key: 'invitations.reminder_hours_before', type: { kind: 'int', min: 1, max: 72, unit: 'hour' }, default: 24,
    workspaces: ['client', 'contractor'], effect: 'prospective', sensitivity: 'normal', implemented: true,
    lessThan: { key: 'invitations.ttl_days', factor: 24 }, enforcedBy: ['generate_invitation_expiry_reminders'],
    label: 'Rappel avant la fin d’une invitation', help: 'Prévient la personne invitée qui n’a pas répondu.' }),
  value({ key: 'messaging.max_per_minute', type: { kind: 'int', min: 5, max: 60, unit: 'per_minute' }, default: 20,
    workspaces: ALL, effect: 'live', sensitivity: 'sensitive', implemented: true,
    enforcedBy: ['send_conversation_message'], label: 'Messages par minute', help: 'Maximum par personne, contre les envois abusifs.' }),
  value({ key: 'materials.max_options', type: { kind: 'int', min: 2, max: 6, unit: 'option' }, default: 4,
    workspaces: ['contractor'], effect: 'prospective', sensitivity: 'normal', implemented: true,
    enforcedBy: ['material_choice_command_v1'], label: 'Options par matériau', help: 'Nombre maximal de choix pour un même matériau.' }),
  // A6: physical ceiling is the current 20 MB application limit; never raised blindly.
  value({ key: 'uploads.max_file_mb', type: { kind: 'int', min: 1, max: 20, unit: 'megabyte' }, default: 20,
    workspaces: ALL, effect: 'prospective', sensitivity: 'sensitive', implemented: true,
    enforcedBy: ['DocumentService', 'professionalHandler', 'RfiDocumentService'], label: 'Taille maximale des fichiers', help: 'Pour chaque document ou photo envoyé.' }),
  value({ key: 'insurance.reminder_days', type: { kind: 'int', min: 1, max: 90, unit: 'day' }, default: 30,
    workspaces: ['contractor'], effect: 'live', sensitivity: 'normal', implemented: true,
    enforcedBy: ['send_insurance_reminders'], label: 'Rappel avant la fin d’une assurance', help: 'Prévient l’Artisan pour qu’il la renouvelle.' }),
  value({ key: 'payments.advance_max_percent', type: { kind: 'int', min: 1, max: 100, unit: 'percent' }, default: 30,
    workspaces: ['client', 'contractor'], effect: 'prospective', sensitivity: 'normal', implemented: true,
    enforcedBy: ['precontract_payment_rules'], label: 'Avance maximale', help: 'Part du montant du lot.' }),
  value({ key: 'payments.max_installments', type: { kind: 'int', min: 1, max: 100, unit: 'installment' }, default: 24,
    workspaces: ['client', 'contractor'], effect: 'prospective', sensitivity: 'normal', implemented: true,
    enforcedBy: ['precontract_payment_rules'], label: 'Échéances par lot', help: 'Nombre maximal.' }),
  value({ key: 'payments.reminder_days', type: { kind: 'int', min: 1, max: 30, unit: 'day' }, default: 3,
    workspaces: ['client', 'contractor'], effect: 'live', sensitivity: 'normal', implemented: true,
    enforcedBy: ['send_payment_reminders'], label: 'Rappel avant une échéance', help: 'Prévient le Client et l’Artisan.' }),
  value({ key: 'payments.check_days', type: { kind: 'int', min: 1, max: 30, unit: 'day' }, default: 3,
    workspaces: ['client', 'contractor'], effect: 'live', sensitivity: 'normal', implemented: true,
    enforcedBy: ['lot_payment_check_json'], label: 'Délai de vérification', help: 'Ensuite, le Client peut payer sans attendre D.A.O.' }),
  value({ key: 'notifications.answer_reminder_days', type: { kind: 'int', min: 1, max: 14, unit: 'day' }, default: 2,
    workspaces: ['client', 'contractor'], effect: 'live', sensitivity: 'normal', implemented: true,
    enforcedBy: ['send_answer_reminders'], label: 'Rappel d’une réponse attendue', help: 'Un seul rappel par demande restée sans réponse.' }),
  value({ key: 'notifications.quiet_from_hour', type: { kind: 'int', min: 0, max: 23, unit: 'hour' }, default: 21,
    workspaces: ALL, effect: 'live', sensitivity: 'normal', implemented: true,
    enforcedBy: ['push_claim_v1'], label: 'Alertes du téléphone : début de la nuit', help: 'Heure de Tunis. Les alertes attendent la fin de la nuit.' }),
  value({ key: 'notifications.quiet_until_hour', type: { kind: 'int', min: 0, max: 23, unit: 'hour' }, default: 7,
    workspaces: ALL, effect: 'live', sensitivity: 'normal', implemented: true,
    enforcedBy: ['push_claim_v1'], label: 'Alertes du téléphone : fin de la nuit', help: 'Heure de Tunis. La même heure au début et à la fin supprime la pause.' }),
  // Réglages manquants (choix d'Ahmed, 29/12/2026). Les valeurs d'origine gardent le comportement d'avant.
  // Commission : lue seulement par la commande de l'Admin, donc envoyée à aucun espace (workspaces vide).
  capability({ key: 'engineering.accounts', scopes: ['global'], workspaces: ['client'], delegable: false, implemented: true,
    enforcedBy: ['initialize_my_engineering_account', 'engineering_invite_v1', 'engineering_mandate_command'], label: 'Comptes Architecte / Bureau d’études',
    help: 'Désactivé : ni inscription ni nouvelle mission. Les missions en cours continuent.' }),
  capability({ key: 'reviews.enabled', scopes: ['global'], workspaces: ['client'], delegable: false, implemented: true,
    enforcedBy: ['submit_contractor_review', 'my_review_opportunities'], label: 'Avis des Clients',
    help: 'Désactivé : aucun nouvel avis. Ceux déjà donnés restent visibles.' }),
  value({ key: 'receptions.default_rule', type: { kind: 'enum', values: ['none', 'agreement', 'signed'] }, default: 'none',
    workspaces: ['client'], effect: 'prospective', sensitivity: 'normal', implemented: true, enforcedBy: ['project_default_reception_rule'],
    label: 'Procès-verbal des nouveaux chantiers', help: 'Le Client peut le changer sur son chantier.' }),
  value({ key: 'reports.share_days', type: { kind: 'int', min: 1, max: 30, unit: 'day' }, default: 14,
    workspaces: ['client', 'staff'], effect: 'prospective', sensitivity: 'normal', implemented: true, enforcedBy: ['project_report_share_command_v1'],
    label: 'Durée d’un rapport partagé', help: 'Durée proposée d’abord. Le Client peut en choisir une autre.' }),
  value({ key: 'commission.default_percent', type: { kind: 'int', min: 0, max: 20, unit: 'percent' }, default: 0,
    workspaces: [], effect: 'prospective', sensitivity: 'normal', implemented: true, enforcedBy: ['commission_v1'],
    label: 'Commission suggérée', help: 'Remplit d’avance la fiche du chantier. Vous confirmez toujours, puis le Client accepte. 0 : aucune.' }),
  value({ key: 'commission.vat_percent', type: { kind: 'int', min: 0, max: 30, unit: 'percent' }, default: 19,
    workspaces: [], effect: 'prospective', sensitivity: 'sensitive', implemented: true, enforcedBy: ['commission_command_v1'],
    label: 'TVA de la commission', help: 'Pour les prochaines commissions. Une commission acceptée garde sa TVA.' }),
  value({ key: 'reviews.response_edit_days', type: { kind: 'int', min: 0, max: 90, unit: 'day' }, default: 30,
    workspaces: ['contractor'], effect: 'prospective', sensitivity: 'normal', implemented: true,
    enforcedBy: ['respond_to_contractor_review'], label: 'Modification d’une réponse à un avis', help: 'Temps laissé à l’Artisan pour corriger sa réponse.' }),
  // #620: engine of the BTP assistant (#543). Owner decision 12/12/2026: cheapest model by default.
  // 'rules' = deterministic engine only. A model is used only when an Anthropic key is stored in the
  // server vault (Intégrations & API); otherwise, and on any error, the assistant silently falls back to rules.
  value({ key: 'assistant.ai_model', type: { kind: 'enum', values: ['rules', 'claude-haiku-5-5', 'claude-sonnet-5-5'] },
    default: 'claude-haiku-5-5', workspaces: ['staff'], effect: 'live', sensitivity: 'sensitive', implemented: true,
    enforcedBy: ['assistant_ai_runtime_v1', 'ProjectAssistantService'], label: 'Moteur de l’assistant BTP',
    help: 'L’IA comprend mieux la description du Client. Sans clé Anthropic dans Prestataires, les règles fixes prennent le relais.' }),
  { key: 'catalog.trades.active', family: 'catalog', type: { kind: 'boolean' }, default: true, scopes: ['global'],
    workspaces: ['staff'], delegable: false, effect: 'prospective', sensitivity: 'sensitive', requires: [], conditions: [],
    source: 'public.trades.active', implemented: true, enforcedBy: ['trades'], label: 'Métiers actifs' },

  // 4.3 Federated owner choices (5): read only, never moved.
  federated({ key: 'pref.workspace', type: { kind: 'enum', values: ['client', 'contractor'] }, default: 'client',
    workspaces: ['client', 'contractor'], source: 'public.profiles.last_workspace', enforcedBy: ['set_my_workspace'],
    label: 'Espace préféré' }),
  federated({ key: 'pref.notify.invitation_expiring', type: { kind: 'boolean' }, default: true,
    workspaces: ['client', 'contractor'], source: 'public.notification_preferences.invitation_expiring',
    enforcedBy: ['update_my_notification_preferences'], label: 'Rappel d’invitation expirante' }),
  federated({ key: 'pref.contractor.counter_offers_optin', type: { kind: 'boolean' }, default: false,
    workspaces: ['contractor'], source: 'public.contractor_profiles.allow_counter_offers',
    enforcedBy: ['set_my_bid_counter_preference'], label: 'J’accepte les contre-propositions' }),
  federated({ key: 'pref.contractor.contact_visibility',
    type: { kind: 'flags', values: ['website', 'phone', 'whatsapp', 'email', 'social_links', 'exact_address'] },
    default: { website: false, phone: false, whatsapp: false, email: false, social_links: false, exact_address: false },
    workspaces: ['contractor'], source: 'public.contractor_profile_details.show_*', enforcedBy: ['professional_command'],
    label: 'Coordonnées publiques' }),
  federated({ key: 'project.contract_enabled', type: { kind: 'boolean' }, default: false,
    workspaces: ['client'], source: 'public.project_contract_settings.enabled', enforcedBy: ['set_project_contract_enabled'],
    label: 'Contrat préparé après attribution (chantier)' }),
];

export function settingDefinition(key: string): SettingDefinition | undefined {
  return SETTINGS_CATALOG.find(d => d.key === key);
}

export function validateSettingValue(def: SettingDefinition, input: unknown): SettingValue {
  const t = def.type;
  if (t.kind === 'boolean' && typeof input === 'boolean') return input;
  if (t.kind === 'int' && Number.isInteger(input) && (input as number) >= t.min && (input as number) <= t.max) return input as number;
  if (t.kind === 'enum' && typeof input === 'string' && t.values.includes(input)) return input;
  if (t.kind === 'enum_set' && Array.isArray(input) && input.length >= t.minItems && new Set(input).size === input.length
    && input.every(x => typeof x === 'string' && t.values.includes(x))) return [...input].sort((a, b) => t.values.indexOf(a) - t.values.indexOf(b));
  if (t.kind === 'flags' && input && typeof input === 'object' && !Array.isArray(input)) {
    const keys = Object.keys(input);
    if (keys.length === t.values.length && t.values.every(v => typeof (input as Record<string, unknown>)[v] === 'boolean'))
      return Object.fromEntries(t.values.map(v => [v, (input as Record<string, boolean>)[v]]));
  }
  throw new Error(`invalid_setting_value:${def.key}`);
}

// Structural checks: unique keys, defaults valid, dependencies known and acyclic.
export function assertCatalogConsistent(catalog = SETTINGS_CATALOG): void {
  const keys = new Set<string>();
  for (const d of catalog) {
    if (!/^[a-z]+(\.[a-z_]+)+$/.test(d.key) || keys.has(d.key)) throw new Error(`invalid_or_duplicate_key:${d.key}`);
    keys.add(d.key);
    validateSettingValue(d, d.default);
    if (d.family === 'federated' ? !d.source || d.scopes.length : d.scopes[0] !== 'global') throw new Error(`invalid_scopes:${d.key}`);
    if (d.delegable && d.family !== 'capability') throw new Error(`delegable_non_capability:${d.key}`);
  }
  for (const d of catalog) {
    for (const r of [...d.requires, ...(d.ownerChoice ? [d.ownerChoice] : []), ...(d.lessThan ? [d.lessThan.key] : [])])
      if (!keys.has(r) || r === d.key) throw new Error(`unknown_dependency:${d.key}->${r}`);
    if (d.lessThan) {
      const other = catalog.find(x => x.key === d.lessThan!.key)!;
      if (!((d.default as number) < (other.default as number) * d.lessThan.factor)) throw new Error(`invalid_default_relation:${d.key}`);
    }
  }
  const visiting = new Set<string>(), done = new Set<string>();
  const visit = (k: string) => {
    if (done.has(k)) return; if (visiting.has(k)) throw new Error(`dependency_cycle:${k}`);
    visiting.add(k); for (const r of catalog.find(x => x.key === k)!.requires) visit(r); visiting.delete(k); done.add(k);
  };
  catalog.forEach(d => visit(d.key));
}

// Database projection: only what SQL needs to resolve and validate.
export function catalogProjection(catalog = SETTINGS_CATALOG) {
  return catalog.map(d => ({
    key: d.key, family: d.family, type: d.type.kind, default: d.default,
    min: d.type.kind === 'int' ? d.type.min : null, max: d.type.kind === 'int' ? d.type.max : null,
    values: 'values' in d.type ? d.type.values : null, min_items: d.type.kind === 'enum_set' ? d.type.minItems : null,
    scopes: d.scopes, workspaces: d.workspaces, delegable: d.delegable, effect: d.effect, sensitivity: d.sensitivity,
    requires: d.requires, conditions: d.conditions, less_than: d.lessThan ?? null, owner_choice: d.ownerChoice ?? null,
    source: d.source ?? null, implemented: d.implemented,
  }));
}
