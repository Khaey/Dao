/**
 * #619 S2 — Contrat unique des usages et échelles d'un chantier (partagé avec les gabarits #614, S4).
 *
 * Codes stables, en ajout seulement (jamais renommés ni supprimés) ; les libellés FR peuvent évoluer.
 * Les mêmes listes sont contrôlées en base (migration 20261213041500_project_usage_scale_v1).
 * L'usage et l'échelle ne présélectionnent aucun ouvrage, n'induisent ni quantité, ni prix, ni durée,
 * ne masquent aucune capacité et ne changent aucun droit. La correspondance avec `GuidedUsage`
 * (#578) appartient à #614 et n'est pas définie ici.
 */
export const PROJECT_USAGES = [
  { code: 'unspecified', label: 'Non précisé' },
  { code: 'housing_individual', label: 'Logement individuel' },
  { code: 'housing_collective', label: 'Logement collectif' },
  { code: 'health', label: 'Santé' },
  { code: 'education', label: 'Enseignement' },
  { code: 'industry', label: 'Industrie' },
  { code: 'retail', label: 'Commerce' },
  { code: 'office', label: 'Bureaux' },
  { code: 'logistics', label: 'Logistique' },
  { code: 'hospitality', label: 'Hôtellerie' },
  { code: 'infrastructure', label: 'Infrastructure' },
  { code: 'other', label: 'Autre' },
] as const;

export const PROJECT_SCALES = [
  { code: 'unspecified', label: 'Non précisé' },
  { code: 'small_works', label: 'Petite intervention' },
  { code: 'dwelling', label: 'Logement' },
  { code: 'building', label: 'Bâtiment' },
  { code: 'multi_building', label: 'Programme multi-bâtiments' },
] as const;

export type ProjectUsage = typeof PROJECT_USAGES[number]['code'];
export type ProjectScale = typeof PROJECT_SCALES[number]['code'];
export type ProjectProfile = { usageCode: ProjectUsage; scaleCode: ProjectScale };

const usageCodes: ReadonlySet<string> = new Set(PROJECT_USAGES.map(item => item.code));
const scaleCodes: ReadonlySet<string> = new Set(PROJECT_SCALES.map(item => item.code));

export const isProjectUsage = (value: unknown): value is ProjectUsage => typeof value === 'string' && usageCodes.has(value);
export const isProjectScale = (value: unknown): value is ProjectScale => typeof value === 'string' && scaleCodes.has(value);

export function projectUsageLabel(code: unknown) {
  return PROJECT_USAGES.find(item => item.code === code)?.label ?? 'Non précisé';
}
export function projectScaleLabel(code: unknown) {
  return PROJECT_SCALES.find(item => item.code === code)?.label ?? 'Non précisé';
}

/**
 * Profil déduit des réponses du simulateur public, qui ne traite que le logement : construction ou
 * rénovation de maison → logement individuel, appartement → logement collectif ; rénovation de pièces
 * isolées → petite intervention, sinon logement. Modifiable par le Client avant publication.
 */
export function simulatorProfile(answers: { kind: 'construction' | 'renovation'; dwelling?: 'house' | 'apartment' | null; rooms?: readonly string[] }): ProjectProfile {
  if (answers.kind === 'construction') return { usageCode: 'housing_individual', scaleCode: 'dwelling' };
  const usageCode: ProjectUsage = answers.dwelling === 'apartment' ? 'housing_collective' : answers.dwelling === 'house' ? 'housing_individual' : 'unspecified';
  const rooms = answers.rooms ?? [];
  const scaleCode: ProjectScale = rooms.length === 0 ? 'unspecified' : rooms.includes('whole') ? 'dwelling' : 'small_works';
  return { usageCode, scaleCode };
}
