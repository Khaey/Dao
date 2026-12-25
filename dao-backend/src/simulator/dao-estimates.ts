/**
 * Compléments aux estimations indicatives D.A.O. du simulateur (#836).
 *
 * Coûts HT en dinars, hypothèses D.A.O. à ajuster par un professionnel (ni devis, ni relevé de marché).
 * Ils ne s'appliquent qu'aux estimations D.A.O. : repères « estimation-dao » (maison, rénovation) et, pour buildingFactor,
 * valeurs « valeur-factice-dao » (bâtiment). Un prix sourcé et vérifié n'est jamais modifié.
 * Provisoire : ces montants passeront en base avec les prix corrigés par l'architecte, pour ne garder qu'une source.
 * Même méthode que scripts/btp_indicative_estimates.py : coût par poste, petits travaux +10 à 20 %, TVA de 19 %, fourchette.
 */
import type { BuildingUse, Condition, Dwelling, HouseModel, Room, Tier, Wish } from './contract.js';

const VAT = 1.19;
const range = (cost: number, step: number, margin: number): [number, number] =>
  [1 - margin, 1 + margin].map(f => Math.round(cost * VAT * f / step) * step * 1000) as [number, number];

/**
 * Décomposition d'une pièce par ouvrage du référentiel : [part fixe, part au m²]. Un travail décoché retire son poste ;
 * `rest` regroupe ce qui n'a pas d'ouvrage propre (réparations, portes, évacuation) et suit la pièce.
 */
type Posts = Record<string, [fixed: number, perM2: number]>;
const PAINT = 'btp_work_painting', TILES = 'btp_work_tiling', WATER = 'btp_work_water_network', POWER = 'btp_work_electrical_network';
const BATH = 'btp_work_bathroom_equipment', DEMOLITION = 'btp_work_selective_demolition', KITCHEN = 'btp_work_kitchen', RENDER = 'btp_work_facade_render';
const ROOMS: Record<Room, Record<Condition, Posts>> = {
  kitchen: { // hors électroménager
    refresh: { [WATER]: [450, 0], [POWER]: [200, 0], [TILES]: [0, 35], [PAINT]: [0, 30], [KITCHEN]: [0, 70], rest: [300, 0] },
    full: { [DEMOLITION]: [400, 0], [WATER]: [600, 0], [POWER]: [600, 0], [TILES]: [0, 100], [PAINT]: [0, 30], [KITCHEN]: [2400, 280] },
  },
  bathroom: {
    refresh: { [DEMOLITION]: [150, 0], [WATER]: [250, 0], [BATH]: [700, 0], [TILES]: [0, 120], [PAINT]: [0, 90], rest: [100, 0] },
    full: { [DEMOLITION]: [300, 0], [WATER]: [900, 0], [BATH]: [2200, 0], [POWER]: [350, 0], [TILES]: [0, 510], [PAINT]: [0, 85], rest: [650, 0] },
  },
  living: {
    refresh: { [PAINT]: [0, 51], [TILES]: [0, 90], rest: [0, 50] },
    full: { [PAINT]: [0, 126], [TILES]: [0, 110], [POWER]: [0, 90], [DEMOLITION]: [0, 55], rest: [0, 130] },
  },
  bedrooms: {
    refresh: { [PAINT]: [0, 51], [TILES]: [0, 65], rest: [0, 45] },
    full: { [PAINT]: [0, 121], [TILES]: [0, 80], [POWER]: [0, 70], [DEMOLITION]: [0, 50], rest: [0, 150] },
  },
  facade: { refresh: { [RENDER]: [0, 31] }, full: { [RENDER]: [0, 66] } }, // nettoyage et peinture ; piquage, enduit et peinture
  // Logement entier : même décomposition que scripts/btp_indicative_estimates.py, appliquée en proportion du repère.
  whole: {
    refresh: { [PAINT]: [0, 51], [TILES]: [0, 110], [POWER]: [0, 45], [WATER]: [0, 20], [BATH]: [0, 20], rest: [0, 45] },
    full: { [PAINT]: [0, 126], [TILES]: [0, 110], [POWER]: [0, 105], [WATER]: [0, 100], [BATH]: [0, 90], [DEMOLITION]: [0, 60], rest: [0, 220] },
  },
};
const HOUSE_REST: Record<Condition, number> = { refresh: 50, full: 168 }; // façade, toiture et reprises d'une maison
/** Maison neuve, coût HT par m² : gros œuvre, puis finitions (multipliées selon la gamme). */
const HOUSE_SHELL: Record<string, number> = { btp_work_foundations: 90, btp_work_structure: 258, btp_work_masonry: 75, rest: 10 };
const HOUSE_FINISHES: Record<string, number> = { [TILES]: 82, [PAINT]: 49, btp_work_external_joinery: 80, [POWER]: 62, [WATER]: 45, [BATH]: 40, btp_work_waterproofing: 14, btp_work_roof_waterproofing_surface: 14, rest: 174 };
/** Travaux déjà compris dans le prix d'une maison neuve sans poste distinct : les cocher n'ajoute rien. */
const HOUSE_INCLUDED = ['btp_work_earthworks', RENDER, 'btp_work_sanitary_fixture_count', 'btp_work_electrical_point_count', 'btp_work_opening_count', 'btp_work_floor_screed_surface'];

const REFERENCE: Partial<Record<Room, number>> = { kitchen: 10, bathroom: 5 };
const RANGES: Record<'living' | 'bedrooms' | 'facade', Record<Condition, [factor: number, step: number, margin: number]>> = {
  living: { refresh: [1.15, 10, .15], full: [1.2, 10, .15] },
  bedrooms: { refresh: [1.15, 10, .15], full: [1.2, 5, .15] },
  facade: { refresh: [1.1, 5, .2], full: [1.1, 5, .2] },
};

/** Coût des postes conservés ; zéro quand tous les travaux de la pièce sont décochés. */
function kept(posts: Posts, area: number, removed: Set<string>) {
  const works = Object.keys(posts).filter(code => code !== 'rest' && !removed.has(code));
  if (!works.length) return 0;
  return [...works, 'rest'].reduce((sum, code) => { const [fixed, perM2] = posts[code] ?? [0, 0]; return sum + fixed + perM2 * area; }, 0);
}

export function roomEstimate(room: Room, condition: Condition | null | undefined, size: number | undefined, removed: Set<string>): { basis: 'unit' | 'm2'; min: number; max: number; detail: string } | null {
  if (!condition || room === 'whole') return null;
  const posts = ROOMS[room][condition];
  if (room === 'kitchen' || room === 'bathroom') {
    const area = size || REFERENCE[room]!;
    const [min, max] = range(kept(posts, area, removed) * 1.1, 250, .25);
    return { basis: 'unit', min, max, detail: `${size ? '' : 'pour environ '}${area} m²` };
  }
  const [factor, step, margin] = RANGES[room][condition];
  const [min, max] = range(kept(posts, 1, removed) * factor, step, margin);
  return { basis: 'm2', min, max, detail: '' };
}

/** Part du repère « logement entier » conservée après les travaux décochés. */
export function wholeShare(dwelling: Dwelling, condition: Condition, removed: Set<string>) {
  const posts = { ...ROOMS.whole[condition] };
  if (dwelling === 'house') posts.rest = [0, posts.rest[1] + HOUSE_REST[condition]];
  return kept(posts, 1, removed) / kept(posts, 1, new Set());
}
/** Part du repère « maison neuve » conservée après les travaux décochés, selon la gamme. */
export function houseShare(tier: Tier, removed: Set<string>) {
  const factor = { standard: 1, confort: 1.35, premium: 2.3 }[tier];
  const posts: Posts = {};
  for (const [code, cost] of Object.entries(HOUSE_SHELL)) posts[code] = [0, cost];
  for (const [code, cost] of Object.entries(HOUSE_FINISHES)) posts[code] = [0, (posts[code]?.[1] ?? 0) + cost * factor];
  return kept(posts, 1, removed) / kept(posts, 1, new Set());
}
/** Vrai si le prix affiché comprend cet ouvrage ; sinon il reste à préciser sur devis. */
export function includesWork(code: string, rooms: Room[] | null, condition: Condition | null | undefined) {
  if (!rooms) return code in HOUSE_SHELL || code in HOUSE_FINISHES || HOUSE_INCLUDED.includes(code);
  return !!condition && rooms.some(room => code in ROOMS[room][condition]);
}

/** Options d'une maison neuve, au forfait. La piscine utilise le prix au m² de bassin du barème. */
export const WISH_ESTIMATES: Record<Exclude<Wish, 'pool'>, { label: string; basis: string; min: number; max: number }> = (() => {
  const wish = (label: string, basis: string, cost: number) => { const [min, max] = range(cost, 250, .2); return { label, basis, min, max }; };
  return {
    garage: wish('Garage', 'garage fermé d’environ 20 m²', 20 * 650 * 1.07),
    terrace: wish('Terrasse', 'terrasse carrelée d’environ 25 m²', 25 * 135 * 1.07),
    garden: wish('Jardin', 'environ 100 m² : terre, gazon, arrosage, plantations', (100 * 35 + 800) * 1.07),
    kitchen: wish('Cuisine équipée', 'environ 10 m², hors électroménager', 5800 * 1.1),
  };
})();

/** Plain-pied : plus de fondations et de toiture par m². Deux logements : escalier, compteurs et sanitaires en plus. */
export const HOUSE_MODEL_FACTOR: Record<HouseModel, number> = { single_storey: 1.055, r1: 1, r1_flat: 1.05 };

/** À partir de 7 niveaux : structure, ascenseur et moyens de levage renforcés. Mixte : accès et sécurité séparés. */
export function buildingFactor(use: BuildingUse | null | undefined, levels: number | null | undefined) {
  const tall = (levels ?? 1) >= 7, mixed = use === 'mixed';
  const reasons = [tall ? '7 niveaux et plus' : '', mixed ? 'usages séparés' : ''].filter(Boolean);
  return { factor: (tall ? 1.08 : 1) * (mixed ? 1.03 : 1), detail: reasons.length ? `, majoré pour ${reasons.join(' et ')}` : '' };
}
/** Arrondi d'un prix unitaire à 5 dinars. */
export const unitPrice = (millimes: number, factor: number) => factor === 1 ? millimes : Math.round(millimes * factor / 5000) * 5000;
