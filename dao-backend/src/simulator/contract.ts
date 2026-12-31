/**
 * Simulateur public D.A.O. (#601) — contrat partagé navigateur / serveur.
 *
 * Le moteur est pur et déterministe : il lit la façade publique `btp_sim_catalog_v1`
 * (référentiel publié + barème VÉRIFIÉ uniquement) et les réponses cliquées.
 * Il n'invente aucun prix ni aucune durée : sans valeur vérifiée, la ligne est
 * « non chiffrée » et la couverture devient partielle ou indisponible.
 * Exception décidée par le propriétaire (#836) : les estimations indicatives D.A.O., calculées avec la liste de prix du référentiel (dao-estimates.ts) et signalées à l'écran.
 * Il en va de même des durées : adaptées à la taille du chantier par D.A.O., et signalées comme telles.
 */
export const SIMULATOR_ENGINE = { mode: 'rules' as const, version: 'simulator-rules-1' };
export const SIMULATOR_CONSENT_VERSION = 'simulateur-2026-12-09';

export type SimKind = 'construction' | 'renovation' | 'building' | 'other';
/** Source des valeurs de démonstration : l'Admin les repère et les remplace par une valeur sourcée. */
export const DEMO_SOURCE_CODE = 'valeur-factice-dao';
/** Repères maison et rénovation calculés par D.A.O. ; avec DEMO_SOURCE_CODE, seuls montants que la liste de prix détermine. */
export const OWN_GUIDE = 'estimation-dao';
export type Tier = 'standard' | 'confort' | 'premium';
export const TIERS: Tier[] = ['standard', 'confort', 'premium'];
export type HouseModel = 'single_storey' | 'r1' | 'r1_flat';
export type ConstructionStage = 'idea' | 'land' | 'plans' | 'permit';
export type Wish = 'pool' | 'garage' | 'terrace' | 'garden' | 'kitchen';
export type Dwelling = 'house' | 'apartment';
export type Room = 'whole' | 'kitchen' | 'bathroom' | 'living' | 'bedrooms' | 'facade';
export type Condition = 'refresh' | 'medium' | 'full';
export type Timing = 'asap' | 'months_3_6' | 'months_6_12' | 'later';
export type BuildingUse = 'housing' | 'commercial' | 'office' | 'mixed';
export type BuildingBase = 'none' | 'park' | 'full';
export type OtherKind = 'extension' | 'pool' | 'hangar' | 'fence';
export type PoolType = 'concrete' | 'shell';
export type HangarType = 'metal' | 'precast';
export type FenceType = 'mesh' | 'wall' | 'stone';
export type FenceHeight = 'low' | 'medium' | 'tall';
/** `…Count`, `garageCars`, `land`, `terrace`, `garden` : précisions facultatives d'une maison neuve ; `total` : surface totale d'un bâtiment ; `extension`, `hangar` : m² ; `fence` : mètres linéaires. */
export type SizeKey = 'surface' | 'pool' | 'total' | 'extension' | 'hangar' | 'fence' | 'bedroomCount' | 'bathroomCount' | 'kitchenCount' | 'garageCars' | 'land' | 'terrace' | 'garden' | Room;

export type Answers = {
  kind: SimKind;
  model?: HouseModel | null;
  stage?: ConstructionStage | null;
  wishes?: Wish[];
  dwelling?: Dwelling | null;
  rooms?: Room[];
  condition?: Condition | null;
  /** Surfaces déclarées en m² entiers (aucune valeur par défaut n'est inventée). */
  sizes?: Partial<Record<SizeKey, number>>;
  governorate?: string | null;
  abroad?: boolean;
  timing?: Timing | null;
  tier?: Tier;
  /** Bâtiment (immeuble, commerce, bureaux). */
  use?: BuildingUse | null;
  levels?: number | null;
  base?: BuildingBase | null;
  /** Autre construction. */
  other?: OtherKind | null;
  extLevels?: 1 | 2 | null;
  poolType?: PoolType | null;
  hangarType?: HangarType | null;
  fenceType?: FenceType | null;
  fenceHeight?: FenceHeight | null;
  /** Codes d'ouvrages du référentiel décochés / ajoutés par le visiteur. */
  removed?: string[];
  added?: string[];
};

export type CatalogWork = { id: string; code: string; label: string; unitCode: string; relevance: Relevance; projectTypes: string[]; aliases?: string[] };
export type CatalogSubLot = { id: string; code: string; label: string; relevance: Relevance; projectTypes: string[]; works: CatalogWork[] };
export type CatalogLot = { id: string; code: string; label: string; relevance: Relevance; projectTypes: string[]; subLots: CatalogSubLot[] };
export type Relevance = 'usual' | 'verify' | 'conditional' | 'optional';
export type SimRate = {
  code: string; measure: 'cost' | 'duration'; projectKind: SimKind; scope: string; variant: string;
  basis: 'm2' | 'unit' | 'share_bp' | 'project'; label: string; lotCodes: string[]; workCodes: string[]; position: number;
  revision: number; min: number; max: number; sourceCode: string; sourceLocator: string; note?: string; includedWorkCodes?: string[]; verifiedAt: string | null;
};
export type SimSource = { code: string; title: string; publisher: string; kind: string; uri: string | null; publishedOn: string | null; accessedOn: string; note?: string };
export type SimGuide = Pick<SimRate, 'code' | 'projectKind' | 'scope' | 'variant' | 'basis' | 'label' | 'min' | 'max'> & { source: SimSource };
/** Liste unique des prix estimés D.A.O. (référentiel) : prix moyen HT en millimes, jamais un tarif vérifié. */
export type SimWorkPrice = { code: string; unitCode: string; amount: number };
export type SimCatalog = {
  guides?: SimGuide[];
  workPrices?: SimWorkPrice[];
  catalogVersion: { code: string; countryCode: string; effectiveFrom: string } | null;
  lots: CatalogLot[]; rates: SimRate[]; sources: SimSource[];
};

export type ReportWork = { id: string; code: string; label: string; relevance: Relevance; selected: boolean; reason: string };
export type ReportLot = { id: string; code: string; label: string; selected: boolean; works: ReportWork[] };
export type CostLine = { code: string; label: string; lotCodes: string[]; min: number; max: number; basis: string; sources: string[]; tierDependent: boolean; demo?: boolean };
export type Report = {
  engine: typeof SIMULATOR_ENGINE;
  catalogVersion: string | null;
  title: string;
  summary: string[];
  lots: ReportLot[];
  cost: {
    guide?: boolean; perUnit?: 'm²' | 'm';
    status: 'complete' | 'partial' | 'unavailable'; tier: Tier; tierApplies: boolean; demo?: boolean;
    lines: CostLine[]; totalMin: number; totalMax: number;
    unpriced: Array<{ code: string; label: string }>; notes: string[];
  };
  complexity: { level: 1 | 2 | 3 | 4 | 5; label: string; factors: Array<{ label: string; detail: string }> };
  schedule: {
    status: 'available' | 'partial' | 'unavailable';
    phases: Array<{ label: string; minDays: number; maxDays: number; startMinDays: number; startMaxDays: number; sources: string[] }>;
    totalMinDays: number; totalMaxDays: number; notes: string[];
  };
  checks: Array<{ title: string; detail: string; who: string }>;
  sources: SimSource[];
};

/** Bornes de saisie communes au navigateur et au serveur. */
export const SIZE_LIMITS: Record<SizeKey, [number, number]> = {
  bedroomCount: [1, 40], bathroomCount: [1, 30], kitchenCount: [1, 10], garageCars: [1, 12], land: [40, 50000], terrace: [5, 1000], garden: [5, 10000],
  surface: [20, 2000], pool: [8, 100], total: [20, 20000], extension: [5, 300], hangar: [15, 5000], fence: [5, 2000], whole: [15, 2000], kitchen: [3, 80], bathroom: [2, 40], living: [8, 200], bedrooms: [6, 300], facade: [10, 3000],
};

/** Affichage français des dimensions, sans perdre les décimales saisies. */
export const formatSize = (value: number): string => String(value).replace('.', ',');
