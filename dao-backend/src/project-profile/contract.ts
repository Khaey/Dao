/**
 * #619 S2 — Contrat unique des usages et échelles d'un chantier (partagé avec les gabarits #614, S4).
 *
 * Codes stables, en ajout seulement (jamais renommés ni supprimés) ; les libellés FR peuvent évoluer.
 * Les mêmes listes sont contrôlées en base (migration 20261213161500_project_usage_scale_v1).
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
 * Profil déduit des réponses du simulateur public. Le simulateur décrit un logement, pas la catégorie
 * du bâtiment : seule la construction d'une maison ou la rénovation d'une maison individuelle prouvent un
 * logement individuel. « Appartement » ne prouve PAS un immeuble collectif (logement unique dans un
 * bâtiment, etc.) : l'usage reste « non précisé » jusqu'à confirmation explicite du Client (accord #614).
 * Échelle : pièces isolées → petite intervention, logement entier ou construction → logement ; hangar → bâtiment
 * dès 100 m² ; extension → logement dès 60 m² construits ; piscine et clôture → petite intervention.
 */
export function simulatorProfile(answers: { kind: 'construction' | 'renovation' | 'building' | 'other'; dwelling?: 'house' | 'apartment' | null; rooms?: readonly string[]; use?: 'housing' | 'commercial' | 'office' | 'mixed' | null;
  other?: 'extension' | 'pool' | 'hangar' | 'fence' | null; extLevels?: number | null; sizes?: { hangar?: number; extension?: number } }): ProjectProfile {
  if (answers.kind === 'building') {
    // Le Client déclare lui-même l'usage du bâtiment : seul « mixte » reste non précisé.
    const usageCode: ProjectUsage = ({ housing: 'housing_collective', commercial: 'retail', office: 'office' } as Record<string, ProjectUsage>)[answers.use ?? ''] ?? 'unspecified';
    return { usageCode, scaleCode: 'building' };
  }
  if (answers.kind === 'other') {
    const { hangar, extension } = answers.sizes ?? {};
    const scaleCode: ProjectScale = answers.other === 'hangar' ? (hangar && hangar < 100 ? 'small_works' : 'building')
      : answers.other === 'extension' && (extension ?? 0) * (answers.extLevels ?? 1) >= 60 ? 'dwelling' : 'small_works';
    return { usageCode: 'unspecified', scaleCode };
  }
  if (answers.kind === 'construction') return { usageCode: 'housing_individual', scaleCode: 'dwelling' };
  const usageCode: ProjectUsage = answers.dwelling === 'house' ? 'housing_individual' : 'unspecified';
  const rooms = answers.rooms ?? [];
  const scaleCode: ProjectScale = rooms.length === 0 ? 'unspecified' : rooms.includes('whole') ? 'dwelling' : 'small_works';
  return { usageCode, scaleCode };
}
