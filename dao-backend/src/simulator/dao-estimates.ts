/**
 * Estimations indicatives D.A.O. du simulateur (#836) : QUANTITÉS et durées seulement, aucun prix ici.
 *
 * Les prix viennent de la liste unique du référentiel (`workPrices` de la façade publique, modifiable dans
 * Admin › Référentiel › Ouvrages), la même que celle de l'estimation d'un chantier. Prix HT x quantités, petits travaux
 * +10 à 20 %, TVA de 19 %, fourchette. Hypothèses D.A.O. à ajuster par un professionnel : ni devis, ni relevé de marché.
 * Elles ne s'appliquent qu'aux estimations D.A.O. ; un prix sourcé et vérifié n'est jamais modifié.
 */
import { DEMO_SOURCE_CODE, formatSize, OWN_GUIDE, type BuildingUse, type Condition, type Dwelling, type HouseModel, type OtherKind, type Room, type SimCatalog, type Tier, type Wish } from './contract.js';

/** Codes de la liste de prix. `MISC` = petits travaux et fournitures divers ; les gros postes ont leur prix propre (`NAMED`). */
const EARTH = 'btp_work_earthworks', FOUNDATION = 'btp_work_foundations', STRUCTURE = 'btp_work_structure', WALL = 'btp_work_masonry';
const WATERPROOF = 'btp_work_waterproofing', ROOF = 'btp_work_roof_waterproofing_surface', RENDER = 'btp_work_facade_render', SCREED = 'btp_work_floor_screed_surface';
const TILES = 'btp_work_tiling', PAINT = 'btp_work_painting', PIPE = 'btp_work_water_network', POINT = 'btp_work_electrical_point_count';
const FIXTURE = 'btp_work_sanitary_fixture_count', STRIP = 'btp_work_demolition_surface', KITCHEN = 'btp_work_kitchen', POOL = 'btp_work_pool';
const PLASTER = 'dao_price_inner_plaster', WINDOW = 'dao_price_aluminium_window', DOOR = 'dao_price_inner_door', MISC = 'dao_price_misc';
const METAL = 'dao_price_metal_frame', PRECAST = 'dao_price_precast_fitout', MESH = 'dao_price_mesh_fence', CLADDING = 'dao_price_fence_cladding';
const COMMON_PARTS = 'dao_price_common_parts', OFFICE = 'dao_price_office_fitout', RETAINING = 'dao_price_basement_works', BASEMENT_FITOUT = 'dao_price_basement_fitout';
/** Prix sortis de « Divers » le 28/12/2026, en nombre de `MISC` : ne sert que si la liste reçue date d'avant leur création. */
const NAMED: Record<string, number> = { [METAL]: 2.55, [PRECAST]: 2.4, [MESH]: .814, [CLADDING]: .6, [COMMON_PARTS]: .55, [OFFICE]: 2, [RETAINING]: 1.9, [BASEMENT_FITOUT]: 2 };
/** Ouvrages du référentiel saisis au forfait : cochés ou décochés ici, chiffrés avec les prix dénombrés ci-dessus. */
const POWER = 'btp_work_electrical_network', BATH = 'btp_work_bathroom_equipment', DEMOLITION = 'btp_work_selective_demolition', JOINERY = 'btp_work_external_joinery';

/** Prix de la liste dont dépend le simulateur (les autres ne servent qu'à l'estimation d'un chantier). */
export const SIMULATOR_PRICE_CODES = new Set([EARTH, FOUNDATION, STRUCTURE, WALL, WATERPROOF, ROOF, RENDER, SCREED, TILES, PAINT, PIPE, POINT, FIXTURE, STRIP, KITCHEN, POOL,
  PLASTER, WINDOW, DOOR, MISC, ...Object.keys(NAMED), 'btp_work_garage', 'btp_work_terrace', 'btp_work_garden']);

/** Prix moyens HT en millimes, par code de la liste. */
export type Prices = Record<string, number>;
export const pricesOf = (catalog: SimCatalog): Prices | null =>
  catalog.workPrices?.length ? Object.fromEntries(catalog.workPrices.map(p => [p.code, p.amount])) : null;
/** Quantités par code de prix : nombre au m², ou [part fixe, part au m²]. */
type Mix = Record<string, number | [fixed: number, perM2: number]>;
function cost(prices: Prices, mix: Mix, area = 1) {
  let sum = 0;
  for (const [code, quantity] of Object.entries(mix)) {
    const price = prices[code] ?? prices[MISC] * NAMED[code];
    if (!(price > 0)) throw new Error(`Prix absent de la liste : ${code}`);
    const [fixed, perM2] = typeof quantity === 'number' ? [0, quantity] : quantity;
    sum += price / 1000 * (fixed + perM2 * area);
  }
  return sum;
}

const VAT = 1.19, SITE = 1.07, HOUSE_SITE = 1.071; // installation de chantier et imprévus
const range = (value: number, step: number, margin: number): [number, number] =>
  [1 - margin, 1 + margin].map(f => Math.max(1, Math.round(value * VAT * f / step)) * step * 1000) as [number, number];

/**
 * Décomposition d'une pièce par ouvrage du référentiel. Un travail décoché retire son poste ;
 * `rest` regroupe ce qui n'a pas d'ouvrage propre (réparations, portes, évacuation) et suit la pièce.
 */
type Posts = Record<string, Mix>;
/** Cuisine : meubles proposés partout (accord du propriétaire, 29/12/2026) ; le prix de la liste vaut pour 4 m environ. */
const KITCHEN_LENGTH = 10, KITCHEN_METRE = .245;
const LEVELS: Record<Room, Record<'refresh' | 'full', Posts>> = {
  kitchen: { // hors électroménager
    refresh: { [PIPE]: { [PIPE]: [12.8571429, 0] }, [POWER]: { [POINT]: [3.3333333, 0] }, [TILES]: { [TILES]: .4666667 }, [PAINT]: { [PAINT]: 2.1428571 }, [KITCHEN]: { [KITCHEN]: .0071429 }, rest: { [MISC]: [3, 0] } },
    full: { [DEMOLITION]: { [STRIP]: [22.2222222, 0] }, [PIPE]: { [PIPE]: [17.1428571, 0] }, [POWER]: { [POINT]: [10, 0] }, [TILES]: { [TILES]: 1.3333333 }, [PAINT]: { [PAINT]: 2.1428571 }, [KITCHEN]: { [KITCHEN]: [KITCHEN_LENGTH * KITCHEN_METRE, 0] } },
  },
  bathroom: {
    refresh: { [DEMOLITION]: { [STRIP]: [8.3333333, 0] }, [PIPE]: { [PIPE]: [7.1428571, 0] }, [BATH]: { [FIXTURE]: [.9333333, 0] }, [TILES]: { [TILES]: 1.6 }, [PAINT]: { [PAINT]: 6.4285714 }, rest: { [MISC]: [1, 0] } },
    full: { [DEMOLITION]: { [STRIP]: [16.6666667, 0] }, [PIPE]: { [PIPE]: [25.7142857, 0] }, [BATH]: { [FIXTURE]: [2.9333333, 0] }, [POWER]: { [POINT]: [5.8333333, 0] }, [TILES]: { [TILES]: 6.8 }, [PAINT]: { [PAINT]: 6.0714286 }, rest: { [DOOR]: [1, 0] } },
  },
  living: {
    refresh: { [PAINT]: { [PAINT]: 3.6428571 }, [TILES]: { [TILES]: 1.2 }, rest: { [MISC]: .5 } },
    full: { [PAINT]: { [PAINT]: 9 }, [TILES]: { [TILES]: 1.4666667 }, [POWER]: { [POINT]: 1.5 }, [DEMOLITION]: { [STRIP]: 3.0555556 }, rest: { [PLASTER]: 2, [MISC]: .9 } },
  },
  bedrooms: {
    refresh: { [PAINT]: { [PAINT]: 3.6428571 }, [TILES]: { [TILES]: .8666667 }, rest: { [MISC]: .45 } },
    full: { [PAINT]: { [PAINT]: 8.6428571 }, [TILES]: { [TILES]: 1.0666667 }, [POWER]: { [POINT]: 1.1666667 }, [DEMOLITION]: { [STRIP]: 2.7777778 }, rest: { [PLASTER]: 2, [MISC]: 1.1 } },
  },
  facade: { refresh: { [RENDER]: { [RENDER]: 1.0333333 } }, full: { [RENDER]: { [RENDER]: 2.2 } } }, // nettoyage et peinture ; piquage, enduit et peinture
  whole: {
    refresh: { [PAINT]: { [PAINT]: 3.6428571 }, [TILES]: { [TILES]: 1.4666667 }, [POWER]: { [POINT]: .75 }, [PIPE]: { [PIPE]: .5714286 }, [BATH]: { [FIXTURE]: .0266667 }, rest: { [MISC]: .45 } },
    full: { [PAINT]: { [PAINT]: 9 }, [TILES]: { [TILES]: 1.4666667 }, [POWER]: { [POINT]: 1.75 }, [PIPE]: { [PIPE]: 2.8571429 }, [BATH]: { [FIXTURE]: .12 }, [DEMOLITION]: { [STRIP]: 3.3333333 },
      rest: { [PLASTER]: 2, [WALL]: 1.2, [WINDOW]: .13, [DOOR]: .0769231, [MISC]: .05 } },
  },
};
/** Façade, toiture et reprises, en plus, pour une maison entière. */
const HOUSE_LEVELS: Record<'refresh' | 'full', Mix> = {
  refresh: { [RENDER]: 1.1666667, [ROOF]: .3191489 },
  full: { [RENDER]: 1.9333333, [ROOF]: .6382979, [STRUCTURE]: .0744186 },
};
/**
 * Rénovation moyenne (accord du propriétaire, 29/12/2026) : une partie des quantités de la rénovation complète, le reste au niveau
 * « rafraîchir ». Part calée sur un seul budget réel d'architecte : à relire par un professionnel.
 */
const MEDIUM = .44;
const pair = (q: Mix[string] = 0) => typeof q === 'number' ? [0, q] : q;
const halfway = (light: Mix = {}, full: Mix = {}): Mix => Object.fromEntries([...new Set([...Object.keys(light), ...Object.keys(full)])].map(code => {
  const [a, b] = [pair(light[code]), pair(full[code])];
  return [code, [0, 1].map(i => a[i] + (b[i] - a[i]) * MEDIUM) as [number, number]];
}));
const ROOMS = Object.fromEntries(Object.entries(LEVELS).map(([room, { refresh, full }]) => [room, { refresh, full,
  medium: Object.fromEntries([...new Set([...Object.keys(refresh), ...Object.keys(full)])].map(work => [work, halfway(refresh[work], full[work])])) }])) as Record<Room, Record<Condition, Posts>>;
const HOUSE_EXTRA: Record<Condition, Mix> = { ...HOUSE_LEVELS, medium: halfway(HOUSE_LEVELS.refresh, HOUSE_LEVELS.full) };
const WHOLE_FACTOR: Record<Condition, number> = { refresh: 1.15, medium: 1.165, full: 1.18 };
/** Maison neuve, par m² : gros œuvre, puis finitions (multipliées selon la gamme). */
const HOUSE_SHELL: Posts = { [FOUNDATION]: { [FOUNDATION]: .12 }, [STRUCTURE]: { [STRUCTURE]: .24 }, [WALL]: { [WALL]: 1.5 }, rest: { [EARTH]: .454545 } };
const HOUSE_FINISHES: Posts = {
  [TILES]: { [TILES]: 1.093333 }, [PAINT]: { [PAINT]: 3.5 }, [JOINERY]: { [WINDOW]: .16 }, [POWER]: { [POINT]: 1.033333 }, [PIPE]: { [PIPE]: 1.285714 }, [BATH]: { [FIXTURE]: .053333 },
  [WATERPROOF]: { [WATERPROOF]: .297872 }, [ROOF]: { [ROOF]: .297872 }, rest: { [PLASTER]: 2.2, [RENDER]: 1.3, [SCREED]: 1, [DOOR]: .06, [MISC]: .3 },
};
const HOUSE_TIER: Record<Tier, number> = { standard: 1, confort: 1.35, premium: 2.3 };
/** Travaux déjà compris dans le prix d'une maison neuve sans poste distinct : les cocher n'ajoute rien. */
const HOUSE_INCLUDED = [EARTH, RENDER, FIXTURE, POINT, 'btp_work_opening_count', SCREED, 'btp_work_escalier_en_beton'];

const REFERENCE: Partial<Record<Room, number>> = { kitchen: 10, bathroom: 5 };
const RANGES: Record<'living' | 'bedrooms' | 'facade', Record<Condition, [factor: number, step: number, margin: number]>> = {
  living: { refresh: [1.15, 10, .15], medium: [1.175, 10, .15], full: [1.2, 10, .15] },
  bedrooms: { refresh: [1.15, 10, .15], medium: [1.175, 10, .15], full: [1.2, 5, .15] },
  facade: { refresh: [1.1, 5, .2], medium: [1.1, 5, .2], full: [1.1, 5, .2] },
};

/** Coût des postes conservés ; zéro quand tous les travaux de la pièce sont décochés. */
function kept(prices: Prices, posts: Posts, area: number, removed: Set<string>) {
  const works = Object.keys(posts).filter(code => code !== 'rest' && !removed.has(code));
  return works.length ? [...works, 'rest'].reduce((sum, code) => sum + cost(prices, posts[code] ?? {}, area), 0) : 0;
}
const NONE = new Set<string>();

export function roomEstimate(prices: Prices, room: Room, condition: Condition | null | undefined, size: number | undefined, removed: Set<string>): { basis: 'unit' | 'm2'; min: number; max: number; detail: string } | null {
  if (!condition || room === 'whole') return null;
  const lump = room === 'kitchen' || room === 'bathroom';
  const area = lump ? size || REFERENCE[room]! : 1;
  const value = kept(prices, ROOMS[room][condition], area, removed);
  const [factor, step, margin] = lump ? [1.1, 250, .25] : RANGES[room][condition];
  const [min, max] = value ? range(value * factor, step, margin) : [0, 0];
  return lump ? { basis: 'unit', min, max, detail: `${size ? '' : 'pour environ '}${formatSize(area)} m²` } : { basis: 'm2', min, max, detail: '' };
}

const wholePosts = (dwelling: Dwelling, condition: Condition): Posts => {
  const posts = ROOMS.whole[condition];
  // Les quantités de la maison s'ajoutent au reste : codes distincts dans les deux mélanges, sans écrasement.
  return dwelling === 'house' ? { ...posts, rest: { ...posts.rest, ...HOUSE_EXTRA[condition] } } : posts;
};
/** Prix TTC au m² d'un logement entier, façade et toiture comprises pour une maison. */
export const wholeRange = (prices: Prices, dwelling: Dwelling, condition: Condition) =>
  range(kept(prices, wholePosts(dwelling, condition), 1, NONE) * WHOLE_FACTOR[condition], condition === 'full' ? 25 : 10, .15);
/** Part du repère « logement entier » conservée après les travaux décochés. */
export function wholeShare(prices: Prices, dwelling: Dwelling, condition: Condition, removed: Set<string>) {
  const posts = wholePosts(dwelling, condition);
  return kept(prices, posts, 1, removed) / kept(prices, posts, 1, NONE);
}
function houseCost(prices: Prices, tier: Tier, removed: Set<string>) {
  const works = [...Object.keys(HOUSE_SHELL), ...Object.keys(HOUSE_FINISHES)].filter(code => code !== 'rest');
  if (works.every(code => removed.has(code))) return 0;
  const sum = (posts: Posts) => Object.entries(posts).reduce((s, [code, mix]) => s + (removed.has(code) ? 0 : cost(prices, mix)), 0);
  return sum(HOUSE_SHELL) + sum(HOUSE_FINISHES) * HOUSE_TIER[tier];
}
/** Part du repère « maison neuve » conservée après les travaux décochés, selon la gamme. */
export const houseShare = (prices: Prices, tier: Tier, removed: Set<string>) => houseCost(prices, tier, removed) / houseCost(prices, tier, NONE);

/** Vrai si le prix affiché comprend cet ouvrage ; sinon il reste à préciser sur devis. */
export function includesWork(code: string, rooms: Room[] | null, condition: Condition | null | undefined) {
  if (!rooms) return code in HOUSE_SHELL || code in HOUSE_FINISHES || HOUSE_INCLUDED.includes(code);
  return !!condition && rooms.some(room => code in ROOMS[room][condition]);
}

/** Bassin de la liste de prix : 8 x 4 m. Même bassin proposé à toutes les maisons : le visiteur le change s'il le souhaite. */
export const POOL_AREA = 32;
const CAR_AREA = 20;
/** Part du terrain gardée libre pour les accès et les dégagements. Hypothèse D.A.O. : les reculs exacts dépendent du règlement de la commune. */
const ACCESS = .1;
const between = (min: number, value: number, max: number) => Math.min(max, Math.max(min, value));
const by = (step: number, value: number) => Math.round(value / step) * step;
export type SiteScope = { surface?: number; model?: HouseModel | null; wishes: readonly Wish[]; sizes?: Partial<Record<string, number>> };
/**
 * Tailles des options d'une maison (demande du propriétaire, 29/12/2026) : celle du visiteur, sinon une taille proposée.
 * Proportions courantes, hypothèses D.A.O. Sans surface de terrain, elles suivent la maison, sans saut de prix ;
 * avec elle, terrasse, bassin et jardin se partagent la place qui reste au sol, moins une part gardée pour les accès ; le jardin
 * proposé suit la maison, ou un tiers de la place libre sur un grand terrain. `over` : tout ne tient pas sur le terrain ; `tight` : tout
 * tient, mais sans place pour les accès.
 */
export function sitePlan({ surface = 150, model, wishes, sizes = {} }: SiteScope) {
  const dwellings = dwellingsOf(model), each = surface / dwellings, has = (wish: Wish) => wishes.includes(wish);
  // 20 m² jusqu'à 150 m² par logement, puis une progression régulière jusqu'à 40 m² à 350 : jamais un garage qui double d'un coup.
  const garageEach = Math.round(between(CAR_AREA, CAR_AREA + (each - 150) * .1, 2 * CAR_AREA));
  const cars = sizes.garageCars ?? dwellings * (garageEach >= 35 ? 2 : 1), garage = sizes.garageCars ? cars * CAR_AREA : dwellings * garageEach;
  const footprint = Math.round(model === 'single_storey' ? surface : surface / 2);
  let terrace = sizes.terrace ?? by(5, between(15, surface * .15, 150)), pool = sizes.pool ?? POOL_AREA;
  let garden = sizes.garden ?? by(10, between(50, surface * 2 / 3, 600));
  const land = sizes.land, access = Math.round((land ?? 0) * ACCESS);
  if (land) {
    const open = (wish: Wish, key: string) => has(wish) && !sizes[key];
    const set = (wish: Wish, key: string, value: number) => has(wish) && sizes[key] ? value : 0;
    const room = land - access - footprint - (has('garage') ? garage : 0) - set('terrace', 'terrace', terrace) - set('pool', 'pool', pool) - set('garden', 'garden', garden);
    const want = (open('terrace', 'terrace') ? terrace : 0) + (open('pool', 'pool') ? pool : 0) + (open('garden', 'garden') ? 20 : 0);
    const ratio = want > room ? Math.max(0, room / want) : 1;
    if (open('terrace', 'terrace')) terrace = Math.max(5, Math.floor(terrace * ratio));
    if (open('pool', 'pool')) pool = Math.max(8, Math.floor(pool * ratio));
    const left = room - (open('terrace', 'terrace') ? terrace : 0) - (open('pool', 'pool') ? pool : 0);
    if (open('garden', 'garden')) {
      const wished = Math.min(left, Math.max(garden, left / 3));
      garden = between(5, wished > 60 ? Math.floor(wished / 10) * 10 : Math.floor(wished), 600);
    }
  }
  const used = footprint + (has('garage') ? garage : 0) + (has('terrace') ? terrace : 0) + (has('pool') ? pool : 0) + (has('garden') ? garden : 0);
  return { cars, garage, terrace, pool, garden, kitchens: sizes.kitchenCount ?? dwellings, kitchenLength: KITCHEN_LENGTH, used, over: !!land && used > land, tight: !!land && used <= land && land - used < access, free: (land ?? used) - used };
}
export type SitePlan = ReturnType<typeof sitePlan>;
export const dwellingsOf = (model: HouseModel | null | undefined) => model === 'r1_flat' ? 2 : 1;
/** Nombres habituels de chambres et de salles de bain : déjà compris dans le prix au m² d'une maison neuve. Hypothèses D.A.O. */
export function usualRooms(surface: number, dwellings = 1) {
  const each = surface / dwellings, count = (steps: number[]) => (1 + steps.filter(step => each >= step).length) * dwellings;
  return { bedroomCount: count([70, 110, 170, 240, 350]), bathroomCount: count([100, 200, 350]) };
}
/** Une pièce de plus à surface égale : cloisons, porte, finitions et équipements. Une pièce de moins retire le même montant. */
const ROOM_UNITS: Record<'bedroomCount' | 'bathroomCount', [more: string, less: string, mix: Mix]> = {
  bedroomCount: ['Chambres en plus', 'Chambres en moins', { [WALL]: 12, [PLASTER]: 24, [PAINT]: 24, [DOOR]: 1, [POINT]: 4 }],
  bathroomCount: ['Salles de bain en plus', 'Salles de bain en moins', { [WALL]: 10, [PIPE]: 25, [FIXTURE]: 3, [POINT]: 6, [TILES]: 25, [DOOR]: 1 }],
};
/** Écart avec les nombres habituels : rien à ajouter quand le visiteur garde ceux qui sont proposés. */
export function roomCountLines(prices: Prices, tier: Tier, sizes: Partial<Record<string, number>>, dwellings: number) {
  if (!sizes.surface) return [];
  const usual = usualRooms(sizes.surface, dwellings);
  return (Object.keys(ROOM_UNITS) as Array<keyof typeof ROOM_UNITS>).flatMap(key => {
    const gap = (sizes[key] ?? usual[key]) - usual[key];
    if (!gap) return [];
    const [more, less, mix] = ROOM_UNITS[key], sign = Math.sign(gap);
    const [min, max] = range(cost(prices, mix) * HOUSE_TIER[tier] * HOUSE_SITE * Math.abs(gap), 50, .2);
    return [{ code: key, label: gap > 0 ? more : less, basis: `quantité : ${Math.abs(gap)}, surface inchangée`, min: sign * min, max: sign * max }];
  });
}
/** Une cuisine suit la gamme. Repère du propriétaire (29/12/2026) : environ 20 000 TND TTC pour 10 m en confort ; les deux autres sont des hypothèses. */
const KITCHEN_TIER: Record<Tier, number> = { standard: .5, confort: 1, premium: 1.75 };
/** Options d'une maison : libellé, taille retenue et quantités de la liste. La piscine utilise le prix au m² de bassin. */
export function wishEstimate(prices: Prices, wish: Exclude<Wish, 'pool'>, plan: SitePlan, tier: Tier = 'confort') {
  const { garage, terrace, garden, kitchens, kitchenLength } = plan;
  const [label, basis, mix]: [string, string, Mix] = {
    garage: ['Garage', `garage fermé d’environ ${garage} m²`, { btp_work_garage: garage * .04346875 }],
    terrace: ['Terrasse', `terrasse carrelée d’environ ${terrace} m²`, { btp_work_terrace: terrace * 1.111152 }],
    // Terre, gazon et plantations simples dans le prix de la liste ; arrosage, arbres et allées en plus.
    garden: ['Jardin', `environ ${garden} m² : terre, gazon, arrosage, plantations`, { btp_work_garden: garden * 3.2 }],
    kitchen: ['Cuisine équipée', `${kitchens > 1 ? `${kitchens} cuisines d’environ` : 'environ'} ${kitchenLength} m de meubles, hors électroménager`, { [KITCHEN]: kitchenLength * KITCHEN_METRE * kitchens * KITCHEN_TIER[tier] }],
  }[wish] as [string, string, Mix];
  const [min, max] = range(cost(prices, mix), 250, .2);
  return { label, basis, min, max };
}

/**
 * Travaux cochés en plus par le visiteur (#836) : une quantité indicative par ouvrage, jamais un prix.
 * `group` : ouvrages qui se partagent la même surface ; `replaces` : ouvrage déjà compté, seule la différence de prix s'ajoute.
 */
type Surfaces = { floor: number; facade: number; roof: number; pool: number; whole: boolean };
type Added = { mix?: Mix; quantity: (s: Surfaces) => number; unit: 'm²' | 'm' | 'u'; group?: string; replaces?: string };
const SHELL_POOL = 'btp_work_piscine_en_coque';
const each = (perFloor: number) => (s: Surfaces) => Math.max(1, Math.round(s.floor / perFloor));
const part = (share: number) => (s: Surfaces) => s.floor * (s.whole ? share : 1);
const facade = (s: Surfaces) => s.facade, roof = (s: Surfaces) => s.roof, floor = (s: Surfaces) => s.floor, windows = (s: Surfaces) => s.floor * .15;
const ADDED: Record<string, Added> = {
  btp_work_faux_plafond_en_plaques_de_platre: { quantity: floor, unit: 'm²' },
  btp_work_cloison_en_plaques_de_platre: { quantity: s => s.floor * .3, unit: 'm²' },
  btp_work_zellige_ou_marbre: { quantity: part(.3), unit: 'm²', group: 'floor', replaces: TILES },
  btp_work_sol_stratifie_ou_parquet_flottant: { quantity: part(.4), unit: 'm²', group: 'floor', replaces: TILES },
  btp_work_parquet_massif_ou_contrecolle: { quantity: part(.4), unit: 'm²', group: 'floor', replaces: TILES },
  btp_work_peinture_satinee_lavable: { quantity: s => s.floor * 3.5, unit: 'm²', group: 'paint', replaces: PAINT },
  btp_work_nettoyage_et_peinture_de_facade: { quantity: facade, unit: 'm²', group: 'facade', replaces: RENDER },
  btp_work_isolation_des_combles: { quantity: roof, unit: 'm²' },
  btp_work_etancheite_avec_isolation: { quantity: roof, unit: 'm²', group: 'roof', replaces: ROOF },
  btp_work_renovation_de_toiture: { quantity: roof, unit: 'm²', group: 'roof', replaces: ROOF },
  btp_work_fenetre_en_aluminium_isolante: { quantity: windows, unit: 'm²', group: 'windows', replaces: WINDOW },
  btp_work_fenetre_en_bois: { quantity: windows, unit: 'm²', group: 'windows', replaces: WINDOW },
  btp_work_point_d_eau: { quantity: each(40), unit: 'u' },
  btp_work_tableau_electrique: { quantity: () => 1, unit: 'u' },
  btp_work_climatiseur_split_12_000_btu: { quantity: each(30), unit: 'u' },
  btp_work_placard_sur_mesure: { quantity: s => Math.max(2, s.floor / 20), unit: 'm' },
  btp_work_pave_autobloquant: { quantity: () => 50, unit: 'm²' },
  [SHELL_POOL]: { quantity: s => s.pool, unit: 'm²' },
  // Ouvrages tirés de devis tunisiens (28/12/2026) : un étage, un terrain d'environ 225 m².
  btp_work_mur_de_cloture_enduit: { quantity: () => 60, unit: 'm' },
  btp_work_mur_exterieur_double: { quantity: facade, unit: 'm²', group: 'walls', replaces: WALL },
  btp_work_escalier_en_beton: { quantity: () => 1, unit: 'u' },
  btp_work_marche_en_marbre: { quantity: () => 17, unit: 'u' },
  btp_work_seuil_en_marbre: { quantity: each(15), unit: 'u' },
  btp_work_enduit_monocouche: { quantity: facade, unit: 'm²', group: 'facade', replaces: RENDER },
  btp_work_forme_de_pente_du_toit: { quantity: roof, unit: 'm²' },
  btp_work_etancheite_liquide_avec_fibre_de_verre: { quantity: roof, unit: 'm²', group: 'roof', replaces: ROOF },
  btp_work_trottoir: { quantity: () => 20, unit: 'm' },
  // Ouvrages tirés des devis d'un chantier réel (29/12/2026) : quantités de ce chantier, une maison d'environ 166 m².
  btp_work_wc_exterieur: { quantity: () => 1, unit: 'u' },
  btp_work_portail_coulissant: { quantity: () => 1, unit: 'u' },
  btp_work_volet_roulant_electrique: { quantity: each(15), unit: 'u' },
  btp_work_porte_en_aluminium: { quantity: () => 1, unit: 'u' },
  btp_work_plancher_en_hourdis: { quantity: () => 12, unit: 'm²' },
  btp_work_plinthe_de_carrelage: { quantity: s => s.floor * .7, unit: 'm' },
  btp_work_plinthe_d_escalier_en_marbre: { quantity: () => 14, unit: 'm' },
  btp_work_finition_de_cage_d_escalier: { quantity: () => 25, unit: 'm²' },
  btp_work_arc_decoratif: { quantity: () => 2, unit: 'u' },
  btp_work_corniche_en_platre: { quantity: () => 20, unit: 'm' },
  btp_work_nettoyage_de_fin_de_chantier: { quantity: () => 1, unit: 'u' },
  btp_work_evacuation_des_gravats: { quantity: () => 1, unit: 'u' },
  btp_work_enduit_gravietto: { quantity: facade, unit: 'm²' },
  btp_work_mastic_interieur: { quantity: s => s.floor * 2.5, unit: 'm²' },
  // Ouvrages d'origine qu'une rénovation ne compte pas toujours.
  [POOL]: { mix: { [POOL]: 1 / POOL_AREA }, quantity: s => s.pool, unit: 'm²' },
  [TILES]: { quantity: floor, unit: 'm²', group: 'floor' },
  [PAINT]: { quantity: s => s.floor * 3.5, unit: 'm²', group: 'paint' },
  [RENDER]: { quantity: facade, unit: 'm²', group: 'facade' },
  btp_work_external_insulation: { quantity: facade, unit: 'm²' },
  [WATERPROOF]: { quantity: roof, unit: 'm²', group: 'roof', replaces: ROOF },
  [ROOF]: { quantity: roof, unit: 'm²', group: 'roof' },
  [JOINERY]: { mix: { [WINDOW]: 1 }, quantity: windows, unit: 'm²', group: 'windows', replaces: WINDOW },
  btp_work_opening_count: { quantity: each(15), unit: 'u' },
  [PIPE]: { quantity: s => Math.max(10, s.floor * .5), unit: 'm', group: 'pipes' },
  btp_work_verified_pipe_route: { quantity: s => Math.max(10, s.floor * .5), unit: 'm', group: 'pipes', replaces: PIPE },
  [BATH]: { mix: { [FIXTURE]: 1 }, quantity: () => 3, unit: 'u', group: 'fixtures' },
  [FIXTURE]: { quantity: () => 3, unit: 'u', group: 'fixtures', replaces: BATH },
  [POWER]: { mix: { [POINT]: 1 }, quantity: s => Math.max(6, s.floor), unit: 'u', group: 'power' },
  [POINT]: { quantity: s => Math.max(6, s.floor), unit: 'u', group: 'power', replaces: POWER },
  [SCREED]: { quantity: floor, unit: 'm²' },
  [DEMOLITION]: { mix: { [STRIP]: 1 }, quantity: floor, unit: 'm²', group: 'strip' },
  [STRIP]: { quantity: floor, unit: 'm²', group: 'strip', replaces: DEMOLITION },
};
const ADDED_WISHES: Record<string, Exclude<Wish, 'pool'>> = { btp_work_garage: 'garage', btp_work_terrace: 'terrace', btp_work_garden: 'garden', [KITCHEN]: 'kitchen' };
/** Vrai si changer ce prix change le simulateur. */
export const usedBySimulator = (code: string) => SIMULATOR_PRICE_CODES.has(code) || code in ADDED;
/** Une piscine en coque cochée remplace la piscine en béton. */
export const replacesPool = (prices: Prices, codes: string[] | undefined) => !!codes?.includes(SHELL_POOL) && prices[SHELL_POOL] > 0;

export type AddedScope = { rooms: Room[] | null; condition: Condition | null | undefined; dwelling: Dwelling | null | undefined; model: HouseModel | null | undefined; sizes: Partial<Record<string, number>>; removed: Set<string> };
/**
 * Chiffre les travaux ajoutés : `lines` en plus, `included` sans supplément (l'ouvrage remplacé, déjà compté, coûte autant ou plus),
 * `unpriced` quand la liste n'a pas de prix.
 */
export function addedEstimates<W extends { code: string; label: string }>(prices: Prices, works: W[], scope: AddedScope) {
  const { rooms, condition, sizes, removed } = scope;
  const whole = !rooms || rooms.includes('whole');
  const wholeHouse = whole && !!rooms && scope.dwelling === 'house';
  const surface = !rooms ? sizes.surface : whole ? sizes.whole : rooms.reduce((sum, room) => sum + (room === 'facade' ? 0 : sizes[room] ?? REFERENCE[room] ?? 0), 0);
  const known = surface || 100;
  const surfaces: Surfaces = {
    whole, floor: known, pool: sizes.pool || POOL_AREA,
    facade: sizes.facade || (whole ? known * (scope.dwelling === 'apartment' ? .5 : 1.1) : 100),
    roof: !whole ? 100 : rooms ? known * (wholeHouse ? .6 : 1) : known * (scope.model === 'single_storey' ? 1 : .5),
  };
  const counted = (code: string): boolean => !removed.has(code) && (code === WINDOW ? !rooms ? !removed.has(JOINERY) : whole && condition === 'full'
    : includesWork(code, rooms, condition) || wholeHouse && !!condition && code in HOUSE_EXTRA[condition]);
  const lines: Array<{ code: string; label: string; basis: string; min: number; max: number }> = [], included: W[] = [], unpriced: W[] = [];
  const pending = works.filter(w => !counted(w.code) && !(w.code === POOL && works.some(o => o.code === SHELL_POOL && prices[SHELL_POOL] > 0)));
  for (const work of pending) {
    const wish = ADDED_WISHES[work.code];
    if (wish) { const e = wishEstimate(prices, wish, sitePlan({ surface: whole ? known : undefined, wishes: [wish] })); lines.push({ code: work.code, label: e.label, basis: e.basis, min: e.min, max: e.max }); continue; }
    const rule = ADDED[work.code];
    const mix = rule?.mix ?? { [work.code]: 1 };
    if (!rule || Object.keys(mix).some(code => !(prices[code] > 0))) { unpriced.push(work); continue; }
    const swap = !!rule.replaces && counted(rule.replaces);
    // Un ouvrage au forfait remplacé par son détail (points, équipements) est déjà payé.
    const paid = !swap ? 0 : prices[rule.replaces!] > 0 ? cost(prices, { [rule.replaces!]: 1 }) : Infinity;
    const unit = cost(prices, mix) - paid;
    if (unit <= 0) { included.push(work); continue; }
    const sharing = rule.group ? pending.filter(w => ADDED[w.code]?.group === rule.group).length : 1;
    const raw = rule.quantity(surfaces) / sharing;
    const quantity = raw > 50 && rule.unit === 'm²' ? Math.round(raw / 5) * 5 : Math.max(1, Math.round(raw));
    const [min, max] = range(unit * quantity, unit * quantity < 5000 ? 10 : 50, .2);
    lines.push({ code: work.code, label: work.label, min, max,
      basis: `${rule.unit === 'u' ? `quantité : ${quantity}` : `environ ${quantity} ${rule.unit}`}${swap ? ', différence de prix' : ''}` });
  }
  return { lines, included, unpriced };
}

/** Repères par type de projet : quantités par m² (mètre linéaire pour une clôture, forfait pour une pièce). */
const BUILDING_SHELL: Mix = { [STRUCTURE]: .21, [FOUNDATION]: .045, [EARTH]: .15, [WALL]: 1.1 };
const COMMON: Mix = { [RENDER]: .7, [PAINT]: 3.2, [SCREED]: .9, [TILES]: 1.15, [WATERPROOF]: .25, [WINDOW]: .13, [DOOR]: .07, [POINT]: .8 };
/** Logement sans ascenseur ni parties communes : aussi celui d'une extension. */
const DWELLING: Mix = { ...COMMON, [PLASTER]: 2.4, [PIPE]: 1.2, [FIXTURE]: .044, [KITCHEN]: .002551, [MISC]: .4 };
const BUILDING_FINISHES: Record<Exclude<BuildingUse, 'mixed'>, Mix> = {
  housing: { ...DWELLING, [COMMON_PARTS]: 1 },
  commercial: { ...COMMON, [PLASTER]: 1.5, [PIPE]: .4, [FIXTURE]: .014667, [MISC]: .53 },               // moins de cloisons, sanitaires et cuisines
  office: { ...COMMON, [PLASTER]: 2.4, [PIPE]: 1.2, [FIXTURE]: .044, [MISC]: .4, [OFFICE]: 1 },
};
const EXTENSION_SHELL: Mix = { ...BUILDING_SHELL, [EARTH]: .604545 };
const BUILDING_TIER: Record<Tier, number> = { standard: 1, confort: 1.35, premium: 2 };
const BASEMENT: Mix = { [EARTH]: 4.7727, [STRUCTURE]: .42, [WATERPROOF]: 1.4043, [RETAINING]: 1 }; // fouille profonde
/** Mur de clôture : chaînages et poteaux en plus d'un mur courant, calé sur trois devis tunisiens de novembre 2026 ; suit le mur de clôture enduit de la liste (310 TND HT/m à 2 m). */
const FENCE_WALL = 1.455, FENCE_CLADDING = 1.08;
/** Hauteur en mètres ; grillage : part du prix d'une clôture grillagée de 2 m. */
const FENCES: Record<string, [metres: number, mesh: number]> = { low: [1.2, .7], medium: [2, 1], tall: [2.5, 1.265] };

const TIER_CODES = ['standard', 'confort', 'premium'] as const;
/** Fourchettes TTC en millimes, par « type.périmètre.variante » : seule origine des repères D.A.O. du simulateur. */
export function referenceRanges(prices: Prices): Record<string, [min: number, max: number]> {
  const out: Record<string, [number, number]> = {};
  const value = (mix: Mix) => cost(prices, mix);
  for (const tier of TIER_CODES) {
    const finish = (mix: Mix, extra = SITE, shell = BUILDING_SHELL) => (value(shell) + value(mix) * BUILDING_TIER[tier]) * extra;
    const uses = { housing: finish(BUILDING_FINISHES.housing), commercial: finish(BUILDING_FINISHES.commercial), office: finish(BUILDING_FINISHES.office) };
    for (const [use, amount] of Object.entries({ ...uses, mixed: .6 * uses.housing + .2 * uses.commercial + .2 * uses.office })) out[`building.${use}.${tier}`] = range(amount, 25, .15);
    out[`other.extension.${tier}`] = range(finish(DWELLING, SITE * 1.15, EXTENSION_SHELL), 25, .15); // petit chantier : +15 %
    out[`construction.house.${tier}`] = range(houseCost(prices, tier, NONE) * HOUSE_SITE, 25, .15);
  }
  out['building.basement.park'] = range(value(BASEMENT) * SITE, 25, .15);
  out['building.basement.full'] = range(value({ ...BASEMENT, [BASEMENT_FITOUT]: 1 }) * SITE, 25, .15);
  // La piscine de la liste mesure 8 x 4 m : 32 m² de bassin. La coque coûte 3 % de plus au m².
  out['other.pool.concrete'] = range(value({ [POOL]: 1 / 32 }), 25, .15);
  out['other.pool.shell'] = range(value({ [POOL]: 1.03 / 32 }), 25, .15);
  out['other.hangar.metal'] = range(value({ [METAL]: 1, [FOUNDATION]: .06, [STRUCTURE]: .0558 }) * 1.05, 25, .15);
  out['other.hangar.precast'] = range(value({ [STRUCTURE]: .372093, [PRECAST]: 1 }) * SITE, 25, .15);
  for (const [height, [metres, mesh]] of Object.entries(FENCES)) {
    const wall: Mix = { [WALL]: metres, [PLASTER]: 2.2 * metres, [MISC]: .25 * metres + .12 };
    out[`other.fence_mesh.${height}`] = range(value({ [MESH]: mesh }), 5, .15);
    out[`other.fence_wall.${height}`] = range(value(wall) * FENCE_WALL, 5, .15);
    out[`other.fence_stone.${height}`] = range(value(wall) * FENCE_WALL + value({ [CLADDING]: metres }) * FENCE_CLADDING, 5, .15);
  }
  for (const dwelling of ['apartment', 'house'] as const) for (const condition of ['refresh', 'full'] as const)
    out[`renovation.${dwelling}.${condition}`] = wholeRange(prices, dwelling, condition);
  for (const room of ['kitchen', 'bathroom'] as const) { const e = roomEstimate(prices, room, 'full', undefined, NONE)!; out[`renovation.${room}.all`] = [e.min, e.max]; }
  out['renovation.facade.all'] = range(value({ [RENDER]: 1.366667 }) * 1.1, 5, .2);
  return out;
}

/**
 * Remplace les repères D.A.O. du catalogue par ceux de la liste de prix ; un prix sourcé et vérifié reste tel quel.
 * Sans liste (façade d'avant sa création), les repères servis sont gardés.
 */
export function applyPrices(catalog: SimCatalog): SimCatalog {
  const prices = pricesOf(catalog);
  if (!prices) return catalog;
  const ranges = referenceRanges(prices);
  const priced = <T extends { projectKind: string; scope: string; variant: string; min: number; max: number }>(row: T): T => {
    const found = ranges[`${row.projectKind}.${row.scope}.${row.variant}`];
    return found ? { ...row, min: found[0], max: found[1] } : row;
  };
  return { ...catalog,
    rates: catalog.rates.map(r => r.measure === 'cost' && r.sourceCode === DEMO_SOURCE_CODE ? priced(r) : r),
    guides: catalog.guides?.map(g => g.source.kind === 'dao_rule' && g.source.code === OWN_GUIDE ? priced(g) : g) };
}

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

/**
 * Durées indicatives (#836), en jours de calendrier : une part fixe (préparation, séchages, finitions) et une part qui suit
 * la taille, moins vite qu'elle parce que les équipes grossissent avec le chantier. Hypothèses D.A.O. à ajuster par un
 * professionnel. Une durée du barème (Admin › Simulateur) vaut pour la taille de référence ci-dessous.
 */
type Pace = [reference: number, unit: 'm²' | 'm', fixed: number];
const PACES: Record<'house' | 'building' | OtherKind | Room, Pace> = {
  house: [150, 'm²', .4], building: [3000, 'm²', .4], extension: [60, 'm²', .4], pool: [POOL_AREA, 'm²', .4], hangar: [800, 'm²', .4], fence: [100, 'm', .2],
  whole: [100, 'm²', .3], kitchen: [10, 'm²', .5], bathroom: [5, 'm²', .5], living: [25, 'm²', .3], bedrooms: [30, 'm²', .3], facade: [150, 'm²', .3],
};
export function paced(kind: keyof typeof PACES, min: number, max: number, size: number | null | undefined) {
  const [reference, unit, fixed] = PACES[kind];
  const factor = size ? fixed + (1 - fixed) * Math.sqrt(size / reference) : 1;
  return { min: Math.max(1, Math.round(min * factor)), max: Math.max(1, Math.round(max * factor)), assumed: size ? '' : `${reference} ${unit}` };
}
/** Rénovation : jours pour la taille de référence de la pièce. */
const RENOVATION_DAYS: Record<Room, Record<Condition, [min: number, max: number]>> = {
  kitchen: { refresh: [7, 14], medium: [14, 28], full: [21, 42] },
  bathroom: { refresh: [5, 10], medium: [9, 18], full: [14, 28] },
  living: { refresh: [5, 12], medium: [12, 22], full: [21, 35] },
  bedrooms: { refresh: [6, 14], medium: [13, 26], full: [21, 42] },
  facade: { refresh: [10, 21], medium: [18, 36], full: [28, 56] },
  whole: { refresh: [21, 42], medium: [50, 90], full: [90, 180] },
};
const HOUSE_DAYS = 1.25; // façade, toiture et reprises en plus d'un appartement
/** Sans état précisé, la fourchette va du rafraîchissement à la rénovation complète. */
export function renovationDays(room: Room, condition: Condition | null | undefined, dwelling: Dwelling | null | undefined, size: number | undefined) {
  const days = RENOVATION_DAYS[room], factor = room === 'whole' && dwelling === 'house' ? HOUSE_DAYS : 1;
  return paced(room, days[condition ?? 'refresh'][0] * factor, days[condition ?? 'full'][1] * factor, size);
}
/** Faux quand tous les travaux de la pièce ont été décochés. */
export const roomKept = (room: Room, condition: Condition | null | undefined, removed: string[] | undefined) =>
  !condition || Object.keys(ROOMS[room][condition]).some(code => code !== 'rest' && !removed?.includes(code));
