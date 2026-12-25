// #619 C1 — Navigation du chantier en six entrées (décision d'Ahmed du 10/12/2026).
// Chaque entrée répond à une question ; Équipe, Documents, Historique et Consultation (ex-onglet
// « DAO ») passent dans un menu secondaire. Aucun objet technique n'est supprimé : chaque ancien
// onglet a une place, et ses anciens liens `?tab=` continuent d'ouvrir la bonne entrée.

export type ProjectTab = 'today' | 'decisions' | 'works' | 'planning' | 'budget' | 'proofs' | 'team' | 'documents' | 'history' | 'consultation';

export type ProjectTabEntry = { id: ProjectTab; slug: string; label: string; question: string };

/** Les six entrées principales, dans l'ordre de lecture. Budget reste accessible avant attribution. */
export const PRIMARY_PROJECT_TABS: readonly ProjectTabEntry[] = [
  { id: 'today', slug: 'aujourdhui', label: 'Aujourd’hui', question: 'Où en est-on, que dois-je faire ?' },
  { id: 'decisions', slug: 'decisions', label: 'Décisions', question: 'Qu’est-ce qui attend ma réponse ?' },
  { id: 'works', slug: 'travaux', label: 'Travaux', question: 'Que fait-on, et où ?' },
  { id: 'planning', slug: 'planning', label: 'Planning', question: 'Quand, et qu’est-ce qui bloque ?' },
  { id: 'budget', slug: 'budget', label: 'Budget', question: 'Combien prévu, engagé, constaté ?' },
  { id: 'proofs', slug: 'preuves', label: 'Preuves', question: 'Qu’est-ce qui le prouve ?' },
];

/** Menu secondaire : toujours accessible, jamais supprimé. */
export const SECONDARY_PROJECT_TABS: readonly ProjectTabEntry[] = [
  { id: 'team', slug: 'equipe', label: 'Équipe', question: 'Qui intervient sur ce chantier ?' },
  { id: 'documents', slug: 'documents', label: 'Documents', question: 'Tous les plans et documents versionnés.' },
  { id: 'history', slug: 'historique', label: 'Historique', question: 'Versions, revues et événements enregistrés.' },
  { id: 'consultation', slug: 'consultation', label: 'Consultation', question: 'Le dossier est-il prêt pour la revue D.A.O. ?' },
];

export const PROJECT_TABS: readonly ProjectTabEntry[] = [...PRIMARY_PROJECT_TABS, ...SECONDARY_PROJECT_TABS];

/** Anciennes valeurs de `?tab=` (avant #619 C1) et variantes acceptées. */
const LEGACY_ALIASES: Readonly<Record<string, ProjectTab>> = {
  overview: 'today', lots: 'works', tracking: 'planning', dao: 'consultation',
  team: 'team', history: 'history', documents: 'documents',
};

/** Résout la valeur `?tab=` : slug actuel, identifiant interne ou ancien alias ; sinon null. */
export function resolveProjectTab(value: string | null | undefined): ProjectTab | null {
  if (!value) return null;
  const key = value.trim().toLowerCase();
  if (!key) return null;
  const entry = PROJECT_TABS.find(tab => tab.slug === key || tab.id === key);
  if (entry) return entry.id;
  return Object.prototype.hasOwnProperty.call(LEGACY_ALIASES, key) ? LEGACY_ALIASES[key] : null;
}

export const projectTabSlug = (tab: ProjectTab) => PROJECT_TABS.find(entry => entry.id === tab)?.slug ?? 'aujourdhui';
export const isPrimaryProjectTab = (tab: ProjectTab) => PRIMARY_PROJECT_TABS.some(entry => entry.id === tab);

/** Entrées fermées à une entreprise sans lot attribué : la base refuse la lecture de tout leur contenu (#915). */
export const TABS_CLOSED_WITHOUT_AWARD: readonly ProjectTab[] = ['planning', 'proofs'];
const NO_CLOSED_TABS: readonly ProjectTab[] = [];

/** `followupRefused` : la base a répondu « accès refusé » à la synthèse du suivi (jamais une panne ou une lenteur). */
export function closedProjectTabs(viewer: { isClient: boolean; canPrepare: boolean; isContractor: boolean; followupRefused: boolean }): readonly ProjectTab[] {
  return viewer.isContractor && !viewer.isClient && !viewer.canPrepare && viewer.followupRefused ? TABS_CLOSED_WITHOUT_AWARD : NO_CLOSED_TABS;
}

/**
 * Menu simple (Ahmed, 25/12/2026) : au départ, Synthèse, Travaux, Équipe et Documents. Les autres entrées
 * apparaissent quand elles servent et restent toujours dans « Plus » : rien n'est retiré.
 * `started` : travaux engagés, lot attribué, ou état non lisible (dans le doute, tout est montré).
 */
export function foldedProjectTabs(state: { started: boolean; pendingDecisions: boolean; submitted: boolean }): readonly ProjectTab[] {
  if (state.started) return NO_CLOSED_TABS;
  return [...(state.pendingDecisions ? [] : ['decisions' as const]), 'planning', 'budget', 'proofs', 'history', ...(state.submitted ? [] : ['consultation' as const])];
}

/** Barre du bas (mobile) : les quatre premières entrées utiles, « Plus » ouvre le menu complet. */
export function mobileBarTabs(hidden: readonly ProjectTab[]): ProjectTab[] {
  return (['today', 'decisions', 'works', 'planning', 'documents', 'team'] as const).filter(tab => !hidden.includes(tab)).slice(0, 4);
}

/** Entrée voisine pour le balayage tactile : uniquement parmi les entrées principales ouvertes. */
export function adjacentPrimaryTab(current: ProjectTab, direction: 1 | -1, closed: readonly ProjectTab[] = NO_CLOSED_TABS): ProjectTab | null {
  const open = PRIMARY_PROJECT_TABS.filter(entry => entry.id === current || !closed.includes(entry.id));
  const index = open.findIndex(entry => entry.id === current);
  if (index < 0) return null;
  return open[index + direction]?.id ?? null;
}
