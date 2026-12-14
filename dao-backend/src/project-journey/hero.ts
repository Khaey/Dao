// #619 coque — bandeau compact de chaque entrée du chantier (maquette validée du 13/12/2026) :
// titre suivi d'un point orange, une phrase, photo par défaut propre au type de chantier (décision d'Ahmed, 14/12).
import { PROJECT_TABS, type ProjectTab } from './navigation.js';

export type HeroCopy = { title: string | null; subtitle: string };

/** `title: null` = le nom du chantier (Synthèse). Les phrases reprennent la maquette : aucune n'annonce d'effet juridique ou financier. */
export const PROJECT_HERO: Readonly<Record<ProjectTab, HeroCopy>> = {
  today: { title: null, subtitle: 'Où en est-on, que dois-je faire ?' },
  decisions: { title: 'Décisions', subtitle: 'Une seule file : ce qui attend votre réponse, puis ce que vous attendez des autres. Aucune décision n’a d’effet juridique ou financier automatique.' },
  works: { title: 'Ouvrages et quantités', subtitle: 'Lots, ouvrages et quantités du chantier. Après attribution, les quantités prévues sont figées : tout changement passe par une modification de périmètre acceptée par l’autre partie.' },
  planning: { title: 'Planning', subtitle: 'Dates prévues par lot, reports et leur cause. Les retards sont informatifs : aucun effet contractuel ni financier.' },
  budget: { title: 'Budget', subtitle: 'Budget indicatif par lot et montants attribués. Montants sans TVA, informatifs : aucun calcul fiscal ni paiement automatique.' },
  proofs: { title: 'Preuves', subtitle: 'Justificatifs joints aux mises à jour d’avancement. Un justificatif n’a aucun effet automatique : ni paiement, ni réception juridique.' },
  team: { title: 'Équipe', subtitle: 'Qui intervient sur ce chantier ?' },
  documents: { title: 'Documents', subtitle: 'Tous les plans et documents versionnés.' },
  history: { title: 'Historique', subtitle: 'Versions, revues et événements enregistrés.' },
  consultation: { title: 'Consultation', subtitle: 'Le dossier est-il prêt pour la revue D.A.O. ?' },
};

/** Photos par défaut (déjà présentes dans /public/simulateur, validées par Ahmed). */
const DEFAULT_PHOTOS: Readonly<Record<string, string>> = {
  construction: '/simulateur/construire.webp',
  renovation: '/simulateur/renover.webp',
  repair: '/simulateur/refaire.webp',
  extension: '/simulateur/agrandir.webp',
  other: '/simulateur/chantier.webp',
};

export const defaultProjectPhoto = (projectType: string | null | undefined): string => DEFAULT_PHOTOS[projectType ?? ''] ?? DEFAULT_PHOTOS.other;

export const heroTabLabel = (tab: ProjectTab): string => (tab === 'today' ? 'Synthèse' : PROJECT_TABS.find(entry => entry.id === tab)?.label ?? 'Synthèse');
