// #619 coque — fil d'Ariane de la barre du haut et nom de l'écran de l'en-tête mobile (maquette validée).
import { resolveProjectTab } from './navigation.js';
import { heroTabLabel } from './hero.js';

export type Crumb = { label: string; href?: string };

const SCREENS: ReadonlyArray<[RegExp, string]> = [
  [/^\/app$/, 'Tableau de bord'],
  [/^\/app\/projects$/, 'Mes chantiers'],
  [/^\/app\/projects\/new/, 'Nouveau chantier'],
  [/^\/app\/professionals/, 'Professionnels'],
  [/^\/app\/messages/, 'Messages & Assistance'],
  [/^\/app\/invitations/, 'Mes invitations'],
  [/^\/app\/(contracts|awards\/[^/]+\/contrat$)/, 'Mes contrats'],
  [/^\/app\/engineering\/mandates/, 'Mes chantiers'],
  [/^\/app\/engineering\/controls/, 'Contrôles et visites'],
  [/^\/app\/engineering\/studies/, 'Plans et études'],
  [/^\/app\/engineering\/qualifications/, 'Mon dossier'],
  [/^\/app\/fournisseur\/dossier/, 'Mon dossier'],
  [/^\/app\/fournisseur\/demandes/, 'Demandes de prix'],
  [/^\/app\/fournisseur\/commandes/, 'Commandes'],
  [/^\/app\/achats\//, 'Achats et locations'],
  [/^\/app\/carnet\//, 'Preuves'],
  [/^\/app\/abonnement/, 'Mon abonnement'],
  [/^\/app\/telephone/, 'Mon téléphone'],
  [/^\/app\/settings/, 'Paramètres'],
  [/^\/app\/profile/, 'Paramètres'],
];

const CHANTIER = /^\/app\/projects\/([0-9a-f-]{36})$/i;
const WORK_DETAIL = /^\/app\/projects\/([0-9a-f-]{36})\/(metres|ouvrages)$/i;

/** Fil d'Ariane : `Accueil › Chantier › Entrée` dans un chantier, `Accueil › Écran` ailleurs ; vide pour le personnel D.A.O. et les écrans inconnus. */
export function buildBreadcrumb(pathname: string, tab: string | null | undefined, projectTitle: string, planView = false): Crumb[] {
  const detail = WORK_DETAIL.exec(pathname);
  if (detail) return [{ label: 'Accueil', href: '/app' }, { label: projectTitle || 'Chantier', href: `/app/projects/${detail[1]}` }, { label: 'Travaux', href: `/app/projects/${detail[1]}?tab=travaux` }, { label: detail[2] === 'metres' ? (planView ? 'Métré sur plan' : 'Quantités (métrés)') : 'Ouvrages' }];
  const chantier = CHANTIER.exec(pathname);
  if (chantier) {
    const entry = heroTabLabel(resolveProjectTab(tab) ?? 'today');
    return [{ label: 'Accueil', href: '/app' }, { label: projectTitle || 'Chantier', href: `/app/projects/${chantier[1]}` }, { label: entry }];
  }
  const screen = SCREENS.find(([pattern]) => pattern.test(pathname));
  return screen ? [{ label: 'Accueil', href: '/app' }, { label: screen[1] }] : [];
}

/** Nom court de l'écran courant (en-tête mobile). */
export const screenName = (pathname: string, tab: string | null | undefined): string => {
  if (WORK_DETAIL.test(pathname)) return 'Travaux';
  const chantier = CHANTIER.test(pathname);
  if (chantier) return heroTabLabel(resolveProjectTab(tab) ?? 'today');
  return SCREENS.find(([pattern]) => pattern.test(pathname))?.[1] ?? '';
};
