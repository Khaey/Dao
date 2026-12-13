/**
 * Simulateur public D.A.O. (#601) — contrat partagé navigateur / serveur.
 *
 * Le moteur est pur et déterministe : il lit la façade publique `btp_sim_catalog_v1`
 * (référentiel publié + barème VÉRIFIÉ uniquement) et les réponses cliquées.
 * Il n'invente aucun prix ni aucune durée : sans valeur vérifiée, la ligne est
 * « non chiffrée » et la couverture devient partielle ou indisponible.
 */
export const SIMULATOR_ENGINE = { mode: 'rules' as const, version: 'simulator-rules-1' };
export const SIMULATOR_CONSENT_VERSION = 'simulateur-2026-12-09';

export type SimKind = 'construction' | 'renovation';
export type Tier = 'standard' | 'confort' | 'premium';
export const TIERS: Tier[] = ['standard', 'confort', 'premium'];
export type HouseModel = 'single_storey' | 'r1' | 'r1_flat';
export type ConstructionStage = 'idea' | 'land' | 'plans' | 'permit';
export type Wish = 'pool' | 'garage' | 'terrace' | 'garden' | 'kitchen';
export type Dwelling = 'house' | 'apartment';
export type Room = 'whole' | 'kitchen' | 'bathroom' | 'living' | 'bedrooms' | 'facade';
export type Condition = 'refresh' | 'full';
export type Timing = 'asap' | 'months_3_6' | 'months_6_12' | 'later';
export type SizeKey = 'surface' | 'pool' | Room;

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
export type SimCatalog = {
  catalogVersion: { code: string; countryCode: string; effectiveFrom: string } | null;
  lots: CatalogLot[]; rates: SimRate[]; sources: SimSource[];
};

export type ReportWork = { id: string; code: string; label: string; relevance: Relevance; selected: boolean; reason: string };
export type ReportLot = { id: string; code: string; label: string; selected: boolean; works: ReportWork[] };
export type CostLine = { code: string; label: string; lotCodes: string[]; min: number; max: number; basis: string; sources: string[]; tierDependent: boolean };
export type Report = {
  engine: typeof SIMULATOR_ENGINE;
  catalogVersion: string | null;
  title: string;
  summary: string[];
  lots: ReportLot[];
  cost: {
    status: 'complete' | 'partial' | 'unavailable'; tier: Tier; tierApplies: boolean;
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
  surface: [20, 2000], pool: [8, 100], whole: [15, 2000], kitchen: [3, 80], bathroom: [2, 40], living: [8, 200], bedrooms: [6, 300], facade: [10, 3000],
};
