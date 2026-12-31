import {
  DEMO_SOURCE_CODE, formatSize, OWN_GUIDE, SIMULATOR_ENGINE, SIZE_LIMITS, TIERS,
  type Answers, type CatalogLot, type CatalogWork, type CostLine, type Relevance, type Report, type ReportLot, type Room,
  type SimCatalog, type SimKind, type SimRate, type SimSource, type SizeKey, type Tier, type Wish,
} from './contract.js';
import { HOUSE_MODEL_FACTOR, addedEstimates, applyPrices, buildingFactor, dwellingsOf, houseShare, includesWork, paced, pricesOf, renovationDays, replacesPool, roomCountLines, roomEstimate, roomKept, sitePlan, unitPrice, usualRooms, wholeRange, wholeShare, wishEstimate, type SiteScope } from './dao-estimates.js';
import { publishedNatureCovered } from '../btp-reference/nature-evidence.js';

export class SimulatorInputError extends Error {}

const KINDS = ['construction', 'renovation', 'building', 'other'] as const;
const USES = ['housing', 'commercial', 'office', 'mixed'] as const;
const BASES = ['none', 'park', 'full'] as const;
const OTHERS = ['extension', 'pool', 'hangar', 'fence'] as const;
const POOLS = ['concrete', 'shell'] as const;
const HANGARS = ['metal', 'precast'] as const;
const FENCES = ['mesh', 'wall', 'stone'] as const;
const HEIGHTS = ['low', 'medium', 'tall'] as const;
const MODELS = ['single_storey', 'r1', 'r1_flat'] as const;
const STAGES = ['idea', 'land', 'plans', 'permit'] as const;
const WISHES = ['pool', 'garage', 'terrace', 'garden', 'kitchen'] as const;
const DWELLINGS = ['house', 'apartment'] as const;
const ROOMS = ['whole', 'kitchen', 'bathroom', 'living', 'bedrooms', 'facade'] as const;
const CONDITIONS = ['refresh', 'medium', 'full'] as const;
const CONDITION_LABELS = { refresh: 'rafraîchir', medium: 'rénovation moyenne', full: 'tout refaire' } as const;
const TIMINGS = ['asap', 'months_3_6', 'months_6_12', 'later'] as const;
const CODE = /^[a-z0-9_]{2,80}$/;
const GOV = /^[\p{L} .'’-]{2,40}$/u;
const KEYS = ['kind', 'model', 'stage', 'wishes', 'dwelling', 'rooms', 'condition', 'sizes', 'governorate', 'abroad', 'timing', 'tier', 'removed', 'added', 'use', 'levels', 'base', 'other', 'extLevels', 'poolType', 'hangarType', 'fenceType', 'fenceHeight'];

const oneOf = <T extends string>(values: readonly T[], value: unknown, field: string, optional = true): T | null => {
  if (value == null && optional) return null;
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) throw new SimulatorInputError(`Réponse invalide : ${field}.`);
  return value as T;
};
const listOf = <T extends string>(values: readonly T[], value: unknown, field: string): T[] => {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > values.length) throw new SimulatorInputError(`Réponse invalide : ${field}.`);
  return [...new Set(value.map(item => oneOf(values, item, field, false)!))];
};
const codes = (value: unknown, field: string): string[] => {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 60 || value.some(item => typeof item !== 'string' || !CODE.test(item))) throw new SimulatorInputError(`Réponse invalide : ${field}.`);
  return [...new Set(value as string[])];
};

/** Valide strictement les réponses (navigateur et serveur) ; refuse tout champ inconnu. */
export function validateAnswers(raw: unknown): Answers {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SimulatorInputError('Réponses invalides.');
  const input = raw as Record<string, unknown>;
  if (Object.keys(input).some(key => !KEYS.includes(key))) throw new SimulatorInputError('Champ inattendu dans les réponses.');
  const kind = oneOf(KINDS, input.kind, 'type de projet', false)!;
  const sizes: Partial<Record<SizeKey, number>> = {};
  if (input.sizes != null) {
    if (typeof input.sizes !== 'object' || Array.isArray(input.sizes)) throw new SimulatorInputError('Surfaces invalides.');
    for (const [key, value] of Object.entries(input.sizes as Record<string, unknown>)) {
      if (!(key in SIZE_LIMITS)) throw new SimulatorInputError('Surface inconnue.');
      if (value == null) continue;
      const sizeKey = key as SizeKey;
      const [min, max] = SIZE_LIMITS[sizeKey];
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new SimulatorInputError(`Valeur hors limites (${min} à ${max}).`);
      const countKeys = new Set<SizeKey>(['bedroomCount', 'bathroomCount', 'kitchenCount', 'garageCars']);
      const precisionOk = countKeys.has(sizeKey) ? Number.isInteger(value) : Math.abs(value * 10 - Math.round(value * 10)) < 1e-8;
      if (!precisionOk || value < min || value > max) throw new SimulatorInputError(`Valeur hors limites (${min} à ${max}).`);
      sizes[key as SizeKey] = value;
    }
  }
  if (input.governorate != null && (typeof input.governorate !== 'string' || !GOV.test(input.governorate))) throw new SimulatorInputError('Gouvernorat invalide.');
  if (input.abroad != null && typeof input.abroad !== 'boolean') throw new SimulatorInputError('Réponse invalide : résidence.');
  const building = kind === 'building', other = kind === 'other';
  const otherKind = other ? oneOf(OTHERS, input.other, 'type de construction') : null;
  let levels: number | null = null;
  if (building && input.levels != null) {
    if (typeof input.levels !== 'number' || !Number.isInteger(input.levels) || input.levels < 1 || input.levels > 30) throw new SimulatorInputError('Nombre de niveaux invalide.');
    levels = input.levels;
  }
  let extLevels: 1 | 2 | null = null;
  if (other && otherKind === 'extension' && input.extLevels != null) {
    if (input.extLevels !== 1 && input.extLevels !== 2) throw new SimulatorInputError('Nombre de niveaux invalide.');
    extLevels = input.extLevels;
  }
  return {
    kind,
    use: building ? oneOf(USES, input.use, 'usage') : null,
    levels,
    base: building ? oneOf(BASES, input.base, 'sous-sol') : null,
    other: otherKind,
    extLevels,
    poolType: otherKind === 'pool' ? oneOf(POOLS, input.poolType, 'type de piscine') : null,
    hangarType: otherKind === 'hangar' ? oneOf(HANGARS, input.hangarType, 'structure') : null,
    fenceType: otherKind === 'fence' ? oneOf(FENCES, input.fenceType, 'type de clôture') : null,
    fenceHeight: otherKind === 'fence' ? oneOf(HEIGHTS, input.fenceHeight, 'hauteur') : null,
    model: kind === 'construction' ? oneOf(MODELS, input.model, 'modèle') : null,
    stage: kind === 'construction' ? oneOf(STAGES, input.stage, 'avancement') : null,
    wishes: kind === 'construction' ? listOf(WISHES, input.wishes, 'envies') : [],
    dwelling: kind === 'renovation' ? oneOf(DWELLINGS, input.dwelling, 'logement') : null,
    rooms: kind === 'renovation' ? listOf(ROOMS, input.rooms, 'pièces') : [],
    condition: kind === 'renovation' ? oneOf(CONDITIONS, input.condition, 'état') : null,
    sizes,
    governorate: (input.governorate as string | null | undefined)?.trim() || null,
    abroad: input.abroad === true,
    timing: oneOf(TIMINGS, input.timing, 'calendrier'),
    tier: oneOf(TIERS, input.tier ?? 'confort', 'gamme', false)!,
    removed: codes(input.removed, 'ouvrages retirés'),
    added: codes(input.added, 'ouvrages ajoutés'),
  };
}

// Règles du simulateur : réponses → ouvrages du référentiel publié (par code stable).
// Un code absent du référentiel publié est ignoré : rien n'est inventé.
export const WISH_WORKS: Record<string, string> = {
  pool: 'btp_work_pool', garage: 'btp_work_garage', terrace: 'btp_work_terrace', garden: 'btp_work_garden', kitchen: 'btp_work_kitchen',
};
const CONSTRUCTION_ALWAYS = ['btp_work_tiling', 'btp_work_external_joinery', 'btp_work_bathroom_equipment'];
const ROOM_WORKS: Record<Room, string[]> = {
  kitchen: ['btp_work_kitchen', 'btp_work_water_network', 'btp_work_electrical_network', 'btp_work_tiling', 'btp_work_painting'],
  bathroom: ['btp_work_bathroom_equipment', 'btp_work_water_network', 'btp_work_tiling', 'btp_work_painting', 'btp_work_selective_demolition'],
  living: ['btp_work_painting', 'btp_work_tiling'],
  bedrooms: ['btp_work_painting', 'btp_work_tiling'],
  whole: ['btp_work_painting', 'btp_work_tiling', 'btp_work_water_network', 'btp_work_electrical_network', 'btp_work_bathroom_equipment'],
  facade: ['btp_work_facade_render'],
};
const FULL_RENOVATION_WORKS = ['btp_work_selective_demolition', 'btp_work_electrical_network', 'btp_work_tiling'];
const STUDY_WORKS = new Set(['btp_work_foundations', 'btp_work_structure', 'btp_work_soil_study', 'btp_work_earthworks']);
const ROOM_LABELS: Record<Room, string> = { whole: 'Tout le logement', kitchen: 'Cuisine', bathroom: 'Salle de bain', living: 'Séjour', bedrooms: 'Chambres', facade: 'Façade' };
const MODEL_LABELS = { single_storey: 'Villa de plain-pied', r1: 'Villa R+1', r1_flat: 'Maison avec appartement à l’étage' } as const;
const BUILDING_LABELS = { housing: 'Immeuble de logements', commercial: 'Bâtiment commercial', office: 'Immeuble de bureaux', mixed: 'Bâtiment mixte' } as const;
const OTHER_LABELS = { extension: 'Extension', pool: 'Piscine', hangar: 'Hangar', fence: 'Clôture ou mur' } as const;
const LEVELS = ['Simple', 'Modérée', 'Intermédiaire', 'Élevée', 'Très élevée'] as const;

function selection(catalog: SimCatalog, a: Answers) {
  // Bâtiment et autre construction : fourchette par type, sans sélection d'ouvrages.
  if (a.kind === 'building' || a.kind === 'other') return [] as ReportLot[];
  const kind = a.kind;
  const wanted = new Map<string, string>();
  const unwanted = new Map<string, string>();
  if (kind === 'construction') {
    for (const code of CONSTRUCTION_ALWAYS) wanted.set(code, 'Nécessaire à une maison neuve.');
    for (const wish of a.wishes ?? []) wanted.set(WISH_WORKS[wish], 'Vous l’avez demandé.');
    if (a.stage === 'plans' || a.stage === 'permit') unwanted.set('btp_work_architectural_plans', 'Vos plans existent déjà.');
  } else {
    const rooms = a.rooms ?? [];
    for (const room of rooms) for (const code of ROOM_WORKS[room]) if (!wanted.has(code)) wanted.set(code, `${ROOM_LABELS[room]} : travaux habituels.`);
    if ((a.condition === 'full' || a.condition === 'medium') && rooms.some(room => room !== 'facade')) for (const code of FULL_RENOVATION_WORKS) if (!wanted.has(code)) wanted.set(code, `Rénovation ${a.condition === 'full' ? 'complète' : 'moyenne'} : à prévoir.`);
  }
  for (const code of a.added ?? []) { wanted.set(code, 'Vous l’avez ajouté.'); unwanted.delete(code); }
  for (const code of a.removed ?? []) { unwanted.set(code, 'Vous l’avez retiré.'); wanted.delete(code); }

  const lots: ReportLot[] = [];
  for (const lot of catalog.lots) {
    if (!lot.projectTypes.includes(kind)) continue;
    const works = lot.subLots.filter(sub => sub.projectTypes.includes(kind)).flatMap(sub => sub.works.filter(w => publishedNatureCovered(kind, lot.projectTypes, sub.projectTypes, w.projectTypes)));
    if (!works.length) continue;
    const reportWorks = works.map(work => {
      const automatic = kind === 'construction' && (work.relevance === 'usual' || work.relevance === 'verify');
      const selected = unwanted.has(work.code) ? false : wanted.has(work.code) || automatic;
      const reason = unwanted.get(work.code) ?? wanted.get(work.code)
        ?? (automatic ? (work.relevance === 'verify' ? 'Habituel, à confirmer par un professionnel.' : 'Habituel pour ce type de projet.') : 'Suggestion : à ajouter si besoin.');
      return { id: work.id, code: work.code, label: work.label, relevance: work.relevance as Relevance, selected, reason };
    });
    lots.push({ id: lot.id, code: lot.code, label: lot.label, selected: reportWorks.some(w => w.selected), works: reportWorks });
  }
  return lots;
}

const pick = (rates: SimRate[], filter: (rate: SimRate) => boolean, tier: Tier) => {
  const found = rates.filter(filter);
  return found.find(rate => rate.variant === tier) ?? found.find(rate => rate.variant === 'all') ?? null;
};
const applies = (rate: SimRate, lots: Set<string>, works: Set<string>) =>
  (!rate.lotCodes.length || rate.lotCodes.some(code => lots.has(code))) && (!rate.workCodes.length || rate.workCodes.some(code => works.has(code)));
const mul = (value: number, factor: number) => Math.round(value * factor);

const HOUSE_STUDIES = ['btp_work_architectural_plans', 'btp_work_soil_study'];
const DEMO_NOTE = 'Montants calculés par D.A.O., toutes taxes comprises, pas encore relus par un professionnel.';
const NOTE = 'Estimation indicative, non contractuelle : seuls les devis des professionnels engagent un prix.';

/** Bâtiment et autre construction : une fourchette par type, sans lots ni ouvrages (aucune règle d'ouvrage inventée). */
function quickCosts(catalog: SimCatalog, a: Answers): Report['cost'] {
  const tier = a.tier ?? 'confort';
  const rates = catalog.rates.filter(rate => rate.measure === 'cost' && rate.projectKind === a.kind);
  const find = (scope: string, variant: string) => rates.find(r => r.scope === scope && r.variant === variant);
  const lines: CostLine[] = [];
  const unpriced: Array<{ code: string; label: string }> = [];
  const notes: string[] = [];
  let tierApplies = false;
  let perUnit: 'm²' | 'm' | undefined;
  let incomplete = false;
  const add = (rate: SimRate, qty: number, basis: string, tierDependent = false) => lines.push({
    code: rate.code, label: rate.label, lotCodes: [], min: Math.round(rate.min * qty), max: Math.round(rate.max * qty), basis, sources: [rate.sourceCode], tierDependent, demo: rate.sourceCode === DEMO_SOURCE_CODE,
  });
  const main = (rate: SimRate | undefined, qty: number | undefined, basis: (q: number) => string, tierDependent = false) => {
    if (!qty && rate) {
      perUnit = a.other === 'fence' ? 'm' : 'm²';
      add(rate, 1, 'Prix par ' + perUnit, tierDependent);
      tierApplies = tierDependent;
      notes.push('Précisez la dimension pour obtenir le total.');
      incomplete = true;
      return;
    }
    if (!qty) return;
    if (!rate) { notes.push('Aucun prix vérifié pour ce type de projet : le coût n’est pas calculé.'); incomplete = true; return; }
    add(rate, qty, basis(qty), tierDependent); tierApplies = tierDependent;
  };
  if (a.kind === 'building') {
    const total = a.sizes?.total;
    const found = a.use ? find(a.use, tier) : undefined;
    const own = found?.sourceCode === DEMO_SOURCE_CODE ? buildingFactor(a.use, a.levels) : { factor: 1, detail: '' };
    main(found && { ...found, min: unitPrice(found.min, own.factor), max: unitPrice(found.max, own.factor) }, a.use ? total : undefined,
      q => `${q} m² × prix au m² de la gamme${own.detail}`, true);
    if (lines.length && total && a.base && a.base !== 'none') {
      const footprint = Math.ceil(total / (a.levels ?? 1));
      const base = find('basement', a.base);
      if (base) add(base, footprint, `${footprint} m² d’emprise × prix au m²`);
      else unpriced.push({ code: 'basement', label: a.base === 'park' ? 'Parking en sous-sol' : 'Sous-sol complet' });
    }
    notes.push('Pour un bâtiment, une étude de maîtrise d’œuvre est nécessaire avant tout engagement : la fourchette est un ordre de grandeur.');
  } else if (a.other === 'extension') {
    const area = a.sizes?.extension ? a.sizes.extension * (a.extLevels ?? 1) : undefined;
    main(find('extension', tier), area, q => `${q} m² construits × prix au m² de la gamme`, true);
  } else if (a.other === 'pool') main(a.poolType ? find('pool', a.poolType) : undefined, a.sizes?.pool, q => `${q} m² de bassin × prix au m²`);
  else if (a.other === 'hangar') main(a.hangarType ? find('hangar', a.hangarType) : undefined, a.sizes?.hangar, q => `${q} m² couverts × prix au m²`);
  else if (a.other === 'fence') {
    const rate = a.fenceType && a.fenceHeight ? find(`fence_${a.fenceType}`, a.fenceHeight) : undefined;
    main(rate, a.sizes?.fence, q => rate
      ? `${q} m × ${(rate.min / 1000).toLocaleString('fr-FR')} à ${(rate.max / 1000).toLocaleString('fr-FR')} TND/m`
      : 'Prix au mètre linéaire');
    if (rate?.sourceCode === DEMO_SOURCE_CODE && lines.length) {
      notes.push(a.fenceType === 'stone'
        ? 'Hypothèse : une face décorative sur mur enduit, hors portail et fondations neuves.'
        : 'Hypothèse hors portail et fondations neuves.');
    }
  }
  else { notes.push('Type de construction non précisé : le coût n’est pas calculé.'); incomplete = true; }
  if (lines.length && (a.kind === 'building' || a.other === 'extension') && !tierApplies) notes.push('La gamme ne modifie pas cette fourchette.');
  const demo = lines.some(l => l.demo);
  if (demo) notes.push(DEMO_NOTE);
  notes.push(NOTE);
  const status = !lines.length ? 'unavailable' : unpriced.length || incomplete ? 'partial' : 'complete';
  return { status, tier, tierApplies, demo, perUnit, lines, totalMin: lines.reduce((s, l) => s + l.min, 0), totalMax: lines.reduce((s, l) => s + l.max, 0), unpriced, notes };
}

function costs(catalog: SimCatalog, a: Answers, lots: ReportLot[]): Report['cost'] {
  if (a.kind === 'building' || a.kind === 'other') return quickCosts(catalog, a);
  const tier = a.tier ?? 'confort';
  const rates = catalog.rates.filter(rate => rate.measure === 'cost' && rate.projectKind === a.kind);
  const selectedLots = new Set(lots.filter(l => l.selected).map(l => l.code));
  const selectedWorks = new Set(lots.flatMap(l => l.works.filter(w => w.selected).map(w => w.code)));
  const lines: CostLine[] = [];
  const unpriced: Array<{ code: string; label: string }> = [];
  const notes: string[] = [];
  const line = (rate: SimRate, min: number, max: number, basis: string, extra: SimRate[] = []) => lines.push({
    code: rate.code, label: rate.label, lotCodes: rate.lotCodes, min: Math.round(min), max: Math.round(max), basis,
    sources: [...new Set([rate, ...extra].map(r => r.sourceCode))], tierDependent: [rate, ...extra].some(r => (TIERS as string[]).includes(r.variant)),
  });
  let tierApplies = false;

  if (a.kind === 'construction') {
    const surface = a.sizes?.surface;
    const base = pick(rates, r => r.scope === 'house' && r.basis === 'm2', tier);
    tierApplies = rates.some(r => r.scope === 'house' && r.basis === 'm2' && (TIERS as string[]).includes(r.variant));
    const covered = new Set<string>();
    if (!surface) notes.push('Surface habitable non précisée : le coût de la maison n’est pas calculé.');
    else if (!base) notes.push('Aucun prix au m² vérifié pour cette gamme : le coût de la maison n’est pas calculé.');
    else {
      const baseMin = base.min * surface, baseMax = base.max * surface;
      const shares = rates.filter(r => r.scope === 'house' && r.basis === 'share_bp').sort((x, y) => x.position - y.position);
      if (!shares.length) {
        line(base, baseMin, baseMax, `${surface} m² × prix au m² de la gamme`);
        // A benchmark is not proof that every selected work is included.
        // Only the scope explicitly reviewed in the canonical publication
        // approval may be treated as covered. Unknown coverage => partial.
        for (const work of selectedWorks) if (base.includedWorkCodes?.includes(work)) covered.add(work);
      }
      for (const share of shares) {
        if (!applies(share, selectedLots, selectedWorks)) continue;
        line(share, mul(baseMin, share.min / 10000), mul(baseMax, share.max / 10000),
          `${share.min === share.max ? `${share.min / 100} %` : `${share.min / 100} à ${share.max / 100} %`} du coût de construction (${surface} m²)`, [base]);
        for (const lot of lots) if (share.lotCodes.includes(lot.code)) for (const w of lot.works) if (w.selected && (!share.workCodes.length || share.workCodes.includes(w.code))) covered.add(w.code);
      }
    }
    const extras = rates.filter(r => r.scope !== 'house' && r.basis !== 'share_bp');
    const scopes = [...new Set(extras.map(r => r.scope))];
    for (const scope of scopes) {
      if (scope === 'permit' && a.stage === 'permit') continue;
      const rate = pick(extras, r => r.scope === scope, tier);
      if (!rate || !applies(rate, selectedLots, selectedWorks)) continue;
      if (rate.basis === 'm2') {
        const area = a.sizes?.[scope as SizeKey];
        if (!area) continue;
        line(rate, rate.min * area, rate.max * area, `${area} m²`);
      } else line(rate, rate.min, rate.max, 'forfait');
      for (const lot of lots) if (rate.lotCodes.includes(lot.code)) for (const w of lot.works) if (w.selected && (!rate.workCodes.length || rate.workCodes.includes(w.code))) covered.add(w.code);
    }
    for (const lot of lots) for (const w of lot.works) if (w.selected && !covered.has(w.code)) unpriced.push({ code: w.code, label: w.label });
  } else {
    const rooms = a.rooms ?? [];
    const variant = a.condition;
    const dwelling = a.dwelling;
    const global = (room: Room) => {
      const area = a.sizes?.[room];
      const rate = rates.find(r => r.scope === room && r.variant === variant && r.basis === 'm2')
        ?? (dwelling && variant ? rates.find(r => r.scope === dwelling && r.variant === variant && r.basis === 'm2') : null);
      if (!area || !rate) return false;
      lines.push({ code: `${rate.code}.${room}`, label: `${ROOM_LABELS[room]} — ${rate.label.toLowerCase()}`, lotCodes: rate.lotCodes, min: Math.round(rate.min * area), max: Math.round(rate.max * area),
        basis: `${area} m² × prix au m²`, sources: [rate.sourceCode], tierDependent: false });
      return true;
    };
    for (const room of rooms) {
      let done = false;
      if (room === 'whole' || room === 'living' || room === 'bedrooms') done = global(room);
      else {
        const rate = rates.find(r => r.scope === room && !!variant && r.variant === variant)
          ?? pick(rates, r => r.scope === room && (r.variant === 'all' || (TIERS as string[]).includes(r.variant)), tier);
        if (rate) {
          if (rate.basis === 'm2') {
            const area = a.sizes?.[room];
            if (area) { line(rate, rate.min * area, rate.max * area, `${area} m²`); done = true; }
          } else { line(rate, rate.min, rate.max, 'forfait par pièce'); done = true; }
          if ((TIERS as string[]).includes(rate.variant)) tierApplies = true;
        }
      }
      if (!done) unpriced.push({ code: room, label: ROOM_LABELS[room] });
    }
    if (!dwelling || !variant) notes.push('Type de logement ou état non précisé : le prix au m² ne peut pas être choisi.');
  }
  const totalMin = lines.reduce((s, l) => s + l.min, 0);
  const totalMax = lines.reduce((s, l) => s + l.max, 0);
  const status = !lines.length ? 'unavailable' : unpriced.length || notes.length ? 'partial' : 'complete';
  if (!tierApplies) notes.push('Les sources vérifiées ne distinguent pas de gamme pour ce projet : la gamme ne modifie pas la fourchette.');
  notes.push('Estimation indicative, non contractuelle : seuls les devis des professionnels engagent un prix.');
  return { status, tier, tierApplies, lines, totalMin, totalMax, unpriced, notes };
}

// Guides are published references or D.A.O. estimates (kind dao_rule, #836).
// Keep published guides distinct from approved benchmarks. Use the same
// calculation rules, but never mix their totals or claim work-level coverage.
export function siteScope(a: Partial<Answers>): SiteScope {
  const wishes = (Object.keys(WISH_WORKS) as Wish[]).filter(w => !a.removed?.includes(WISH_WORKS[w]) && (a.wishes?.includes(w) || a.added?.includes(WISH_WORKS[w])));
  return { surface: a.sizes?.surface, model: a.model, wishes, sizes: a.sizes ?? {} };
}
function planningCost(catalog: SimCatalog, a: Answers, lots: ReportLot[], original: Report['cost']): Report['cost'] {
  if (original.status !== 'unavailable' || (a.kind !== 'construction' && a.kind !== 'renovation')) return original;
  const rates: SimRate[] = (catalog.guides ?? [])
    .filter(g => g.projectKind === a.kind && (g.source.uri || g.source.kind === 'dao_rule') && g.min > 0 && g.max >= g.min)
    .map((g, position) => ({ ...g, position, measure: 'cost', sourceCode: g.source.code,
      sourceLocator: g.source.uri ?? '', lotCodes: [], workCodes: [], revision: 1, verifiedAt: null }));
  if (!rates.length) return original;
  const house = a.kind === 'construction';
  const allRooms = a.rooms?.includes('whole') ? a.rooms.filter(r => r === 'whole' || r === 'facade') : a.rooms ?? [];
  const prices = pricesOf(catalog);
  // Sans liste de prix, un repère D.A.O. reste un simple repère : aucun poste n'est calculé.
  const own = !!prices && (catalog.guides ?? []).some(g => g.source.kind === 'dao_rule' && g.source.code === OWN_GUIDE && g.projectKind === a.kind);
  const ownRate = (rate: SimRate) => own && rate.sourceCode === OWN_GUIDE;
  const details = new Map<string, string>();
  const removed = new Set(a.removed ?? []);
  // La rénovation moyenne n'a pas de repère publié : D.A.O. la calcule avec la même liste de prix que les deux autres niveaux.
  const light = rates.find(r => ownRate(r) && r.scope === a.dwelling && r.variant === 'refresh');
  if (own && light && a.dwelling && a.condition === 'medium') {
    const [min, max] = wholeRange(prices, a.dwelling, 'medium');
    rates.push({ ...light, code: `estimate.renovation.${a.dwelling}.medium`, variant: 'medium', min, max, label: `Rénovation moyenne d’${a.dwelling === 'house' ? 'une maison' : 'un appartement'}, au m²` });
  }
  if (own) for (const rate of rates) if (ownRate(rate) && rate.basis === 'm2') {
    const factor = rate.scope === 'house' && house ? (a.model ? HOUSE_MODEL_FACTOR[a.model] : 1) * houseShare(prices, rate.variant as Tier, removed)
      : !house && rate.scope === a.dwelling && rate.variant === a.condition ? wholeShare(prices, a.dwelling, a.condition, removed) : 1;
    rate.min = unitPrice(rate.min, factor); rate.max = unitPrice(rate.max, factor);
  }
  // Une pièce dont tous les travaux sont décochés n'est plus chiffrée.
  const emptied = (room: Room) => own && !!a.condition && (room === 'whole' ? !!a.dwelling && !wholeShare(prices, a.dwelling, a.condition, removed) : !roomEstimate(prices, room, a.condition, a.sizes?.[room], removed)!.max);
  const rooms = allRooms.filter(room => !emptied(room));
  if (own && !house) for (const room of rooms) {
    const e = roomEstimate(prices, room, a.condition, a.sizes?.[room], removed);
    const template = rates.find(ownRate);
    if (!e || !template || rates.some(r => r.scope === room && !ownRate(r))) continue;
    const code = `estimate.renovation.${room}`;
    const what = CONDITION_LABELS[a.condition!];
    rates.push({ ...template, code, scope: room, variant: a.condition!, basis: e.basis, min: e.min, max: e.max,
      label: e.basis === 'unit' || room === 'facade' ? `${ROOM_LABELS[room]} — ${what}` : what });
    if (e.detail) details.set(code, e.detail);
  }
  const calc = (answers: Answers) => costs({ ...catalog, rates }, answers, []);
  const cost = calc({ ...a, rooms });
  if (!cost.lines.length) {
    // When the user skipped dimensions, show a single unit price, never a project total.
    const key = house ? 'surface' : rooms?.[0];
    if (!key || a.sizes?.[key]) return original;
    const unit = calc({ ...a, rooms: house ? [] : rooms?.slice(0, 1), sizes: { [key]: 1 } });
    if (!unit.lines.length) return original;
    Object.assign(cost, unit, { perUnit: 'm²' });
  }
  cost.guide = true;
  if (own && house && !cost.perUnit) {
    for (const l of roomCountLines(prices, a.tier ?? 'confort', a.sizes ?? {}, dwellingsOf(a.model)))
      cost.lines.push({ ...l, code: `estimate.construction.${l.code}`, lotCodes: [], sources: [OWN_GUIDE], tierDependent: true });
    const site = siteScope(a), plan = sitePlan(site);
    for (const wish of Object.keys(WISH_WORKS) as Wish[]) {
      const work = WISH_WORKS[wish];
      if (!site.wishes.includes(wish)) continue;
      if (wish === 'pool' && replacesPool(prices, a.added)) continue;
      const extra = (code: string, label: string, basis: string, min: number, max: number, source: string, tierDependent = false) =>
        cost.lines.push({ code, label, lotCodes: [], min, max, basis, sources: [source], tierDependent });
      if (wish !== 'pool') { const e = wishEstimate(prices, wish, plan, a.tier ?? 'confort'); extra(`estimate.construction.${wish}`, e.label, e.basis, e.min, e.max, OWN_GUIDE, wish === 'kitchen'); continue; }
      const rate = catalog.rates.find(r => r.measure === 'cost' && r.projectKind === 'other' && r.scope === 'pool' && r.variant === 'concrete');
      // Surface non précisée : bassin proposé, pour que la demande ait toujours un prix.
      const area = plan.pool;
      if (rate) extra('estimate.construction.pool', 'Piscine en béton', a.sizes?.pool ? `bassin de ${area} m²` : `bassin de ${area} m² proposé`, rate.min * area, rate.max * area, rate.sourceCode);
      else cost.unpriced.push({ code: 'pool', label: 'Piscine' });
    }
  }
  // Un travail coché en plus est chiffré avec la liste de prix. Sans prix ou sans surface il est signalé, jamais passé sous
  // silence (les études ont déjà leur mention). Un travail habituel non compris reste signalé : personne ne l'a demandé.
  let included: string[] = [];
  if (own) {
    const missing = lots.flatMap(lot => lot.works).filter(w => w.selected && !includesWork(w.code, house ? null : rooms, a.condition)
      && (house ? !Object.values(WISH_WORKS).includes(w.code) && !HOUSE_STUDIES.includes(w.code) : !!a.added?.includes(w.code)));
    const asked = cost.perUnit ? [] : missing.filter(w => !house || (w.relevance !== 'usual' && w.relevance !== 'verify'));
    const added = addedEstimates(prices, asked, { rooms: house ? null : rooms, condition: a.condition, dwelling: a.dwelling, model: a.model, sizes: a.sizes ?? {}, removed });
    for (const l of added.lines) cost.lines.push({ ...l, code: `estimate.${a.kind}.added.${l.code}`, lotCodes: [], sources: [OWN_GUIDE], tierDependent: false });
    included = added.included.map(w => w.label);
    for (const w of missing) if (!asked.includes(w) || added.unpriced.includes(w)) { cost.unpriced.push({ code: w.code, label: w.label }); cost.status = 'partial'; }
  }
  if (own && !cost.perUnit) {
    cost.totalMin = cost.lines.reduce((s, l) => s + l.min, 0);
    cost.totalMax = cost.lines.reduce((s, l) => s + l.max, 0);
  }
  if (house || cost.perUnit) cost.status = 'partial';
  for (const l of cost.lines) {
    const rate = rates.find(r => l.code === r.code || l.code.startsWith(r.code + '.'));
    if (details.has(l.code)) l.basis = details.get(l.code)!;
    else if (rate?.basis === 'm2') l.basis = (cost.perUnit ? '' : l.basis.split(' × ')[0] + ' × ')
      + (rate.min / 1000).toLocaleString('fr-FR') + ' à ' + (rate.max / 1000).toLocaleString('fr-FR') + ' TND/m²';
  }
  cost.notes = [house
    ? own ? 'Repère national sur la surface habitable totale, tous niveaux confondus. À prévoir en plus : terrain, études, permis, raccordements, clôture, climatisation et électroménager.'
      : 'Repère national sur la surface habitable totale, tous niveaux confondus. Terrain, études et options comme le jardin à prévoir séparément.'
    : 'Repère national de rénovation. Les pièces comprises dans le logement entier ne sont pas ajoutées une seconde fois.'];
  if (cost.lines.some(l => (catalog.guides ?? []).some(g => g.source.kind === 'dao_rule' && l.sources.includes(g.source.code)))) cost.notes[0] += ' Montants calculés par D.A.O., toutes taxes comprises, pas encore relus par un professionnel.';
  if (included.length) cost.notes[0] += ` Sans supplément, car ce prix couvre déjà un travail équivalent : ${included.join(', ')}.`;
  if (cost.perUnit) cost.notes.push('Prix au m² du premier poste. Précisez les surfaces pour obtenir le total.');
  cost.notes.push(NOTE);
  return cost;
}

function schedule(catalog: SimCatalog, a: Answers, lots: ReportLot[]): Report['schedule'] {
  const rates = catalog.rates.filter(rate => rate.measure === 'duration' && rate.projectKind === a.kind).sort((x, y) => x.position - y.position || x.code.localeCompare(y.code));
  const selectedLots = new Set(lots.filter(l => l.selected).map(l => l.code));
  const selectedWorks = new Set(lots.flatMap(l => l.works.filter(w => w.selected).map(w => w.code)));
  const phases: Report['schedule']['phases'] = [];
  const notes: string[] = [];
  const assumed = new Set<string>();
  // Le barème donne la durée d'une taille de référence ; D.A.O. l'adapte à la taille déclarée.
  const sized = (kind: Parameters<typeof paced>[0], rate: SimRate, size: number | undefined) => {
    const days = paced(kind, rate.min, rate.max, size);
    if (days.assumed) assumed.add(days.assumed);
    push(rate, rate.label, days.min, days.max);
  };
  const push = (rate: Pick<SimRate, 'variant' | 'sourceCode'>, label: string, minDays: number, maxDays: number) => {
    const previous = phases[phases.length - 1];
    const parallel = rate.variant === 'parallel' && previous;
    const startMin = parallel ? previous.startMinDays : previous ? previous.startMinDays + previous.minDays : 0;
    const startMax = parallel ? previous.startMaxDays : previous ? previous.startMaxDays + previous.maxDays : 0;
    phases.push({ label, minDays, maxDays, startMinDays: startMin, startMaxDays: startMax, sources: [rate.sourceCode] });
  };
  if (a.kind === 'construction') {
    const scope = a.model ?? 'house';
    const chosen = rates.filter(r => r.scope === scope || r.scope === 'house');
    for (const rate of chosen) {
      if (rate.scope === 'house' && chosen.some(r => r.scope === scope && r.scope !== 'house' && r.label === rate.label)) continue;
      if (!applies(rate, selectedLots, selectedWorks)) continue;
      sized('house', rate, a.sizes?.surface);
    }
    if (!a.model) notes.push('Modèle de maison non précisé.');
  } else if (a.kind === 'building' || a.kind === 'other') {
    const scope = a.kind === 'building' ? a.use : a.other;
    const rate = scope ? rates.find(r => r.scope === scope) : undefined;
    const size = a.kind === 'building' ? a.sizes?.total : !a.other ? undefined
      : a.other === 'extension' ? (a.sizes?.extension ?? 0) * (a.extLevels ?? 1) || undefined : a.sizes?.[a.other];
    if (rate) sized(a.kind === 'building' ? 'building' : a.other!, rate, size);
  } else {
    // Le logement entier comprend déjà ses pièces, comme pour le coût.
    const rooms = a.rooms?.includes('whole') ? a.rooms.filter(r => r === 'whole' || r === 'facade') : a.rooms ?? [];
    for (const room of rooms) {
      const rate = rates.find(r => r.scope === room && (r.variant === 'all' || r.variant === a.condition || r.variant === 'parallel'));
      if (rate) { push(rate, `${ROOM_LABELS[room]} — ${rate.label}`, rate.min, rate.max); continue; }
      if (!roomKept(room, a.condition, a.removed)) continue;
      const days = renovationDays(room, a.condition, a.dwelling, a.sizes?.[room]);
      if (days.assumed) assumed.add(days.assumed);
      push({ variant: 'all', sourceCode: OWN_GUIDE }, `${ROOM_LABELS[room]} — ${a.condition ? CONDITION_LABELS[a.condition] : 'selon l’état'}`, days.min, days.max);
    }
  }
  const totalMinDays = phases.reduce((m, p) => Math.max(m, p.startMinDays + p.minDays), 0);
  const totalMaxDays = phases.reduce((m, p) => Math.max(m, p.startMaxDays + p.maxDays), 0);
  const status = !phases.length ? 'unavailable' : assumed.size ? 'partial' : 'available';
  if (status === 'unavailable') notes.push('Aucune durée vérifiée n’est encore disponible pour ce projet : D.A.O. ne publie pas de délai non vérifié.');
  else {
    if (assumed.size) notes.push(`Taille non précisée : durée donnée pour environ ${[...assumed].join(', ')}.`);
    notes.push('Durées estimées par D.A.O. selon la taille du chantier, à confirmer par un professionnel.');
    notes.push('Durées indicatives hors délais administratifs, intempéries et approvisionnements.');
  }
  return { status, phases, totalMinDays, totalMaxDays, notes };
}

function complexity(a: Answers, lots: ReportLot[]): Report['complexity'] {
  const factors: Array<{ label: string; detail: string; weight: number }> = [];
  const selected = lots.filter(l => l.selected).length;
  if (a.kind === 'construction') {
    factors.push({ label: 'Construction neuve', detail: 'Études, autorisation de bâtir, gros œuvre et second œuvre à coordonner.', weight: 2 });
    if (a.model === 'r1') factors.push({ label: 'Un étage', detail: 'Escalier, plancher intermédiaire et structure plus sollicitée.', weight: 1 });
    if (a.model === 'r1_flat') factors.push({ label: 'Deux logements', detail: 'Accès, réseaux et compteurs à prévoir pour chaque logement.', weight: 1.5 });
    if (a.stage === 'idea' || a.stage === 'land') factors.push({ label: 'Plans à réaliser', detail: 'La conception et l’autorisation précèdent le chantier.', weight: 0.5 });
    if (a.wishes?.includes('pool')) factors.push({ label: 'Piscine', detail: 'Ouvrage technique : terrassement, structure et équipements dédiés.', weight: 1 });
  } else if (a.kind === 'building') {
    factors.push({ label: 'Bâtiment', detail: 'Études de structure, normes incendie et accessibilité, plusieurs corps d’état à coordonner.', weight: 3 });
    if ((a.levels ?? 1) >= 4) factors.push({ label: 'Plusieurs niveaux', detail: 'Structure, circulations verticales et sécurité de chantier plus exigeantes.', weight: 1 });
    if ((a.levels ?? 1) >= 6) factors.push({ label: 'Grande hauteur', detail: 'Grues, ascenseurs et contrôles renforcés.', weight: 1 });
    if (a.base && a.base !== 'none') factors.push({ label: 'Sous-sol', detail: 'Terrassement profond, soutènement et étanchéité.', weight: a.base === 'full' ? 1 : 0.5 });
    if (a.use === 'mixed') factors.push({ label: 'Usages mélangés', detail: 'Réglementations différentes selon les niveaux.', weight: 0.5 });
  } else if (a.kind === 'other') {
    const area = a.sizes?.hangar ?? 0;
    if (a.other === 'extension') { factors.push({ label: 'Extension', detail: 'Raccord à l’existant : fondations, étanchéité et réseaux.', weight: 2 }); if (a.extLevels === 2) factors.push({ label: 'Deux niveaux', detail: 'Plancher intermédiaire et escalier.', weight: 1 }); }
    if (a.other === 'pool') { factors.push({ label: 'Piscine', detail: 'Terrassement, étanchéité, filtration et sécurité.', weight: 2 }); if (a.poolType === 'concrete') factors.push({ label: 'Bassin en béton', detail: 'Coffrage, ferraillage et enduit étanche sur mesure.', weight: 0.5 }); }
    if (a.other === 'hangar') { factors.push({ label: 'Hangar', detail: 'Dalle, structure et bardage.', weight: 1 }); if (area >= 800) factors.push({ label: 'Grande surface', detail: 'Portées importantes et terrassement étendu.', weight: 1 }); if (area >= 2500) factors.push({ label: 'Très grand chantier', detail: 'Plusieurs équipes, levage et livraisons à organiser.', weight: 1 }); }
    if (a.other === 'fence') factors.push({ label: 'Clôture', detail: 'Ouvrage simple, à poser sur la limite exacte du terrain.', weight: 1 });
  } else {
    factors.push({ label: 'Travaux dans l’existant', detail: 'L’état réel n’est connu qu’à l’ouverture des murs et des sols.', weight: 1 });
    if (a.condition === 'full') factors.push({ label: 'Rénovation complète', detail: 'Dépose, réseaux et mises aux normes s’ajoutent aux finitions.', weight: 1 });
    if ((a.rooms ?? []).some(r => r === 'kitchen' || r === 'bathroom' || r === 'whole')) factors.push({ label: 'Pièces d’eau', detail: 'Plomberie, évacuations et étanchéité à reprendre.', weight: 1 });
    if (a.rooms?.includes('facade')) factors.push({ label: 'Façade', detail: 'Travaux en hauteur, échafaudage et éventuelle autorisation.', weight: 0.5 });
  }
  if (selected >= 7) factors.push({ label: `${selected} lots à coordonner`, detail: 'Plusieurs corps de métier interviennent l’un après l’autre.', weight: 0.5 });
  if (a.abroad) factors.push({ label: 'Suivi à distance', detail: 'Un représentant sur place ou un suivi partagé est indispensable.', weight: 0.5 });
  const level = Math.min(5, Math.max(1, Math.floor(factors.reduce((s, f) => s + f.weight, 0)))) as 1 | 2 | 3 | 4 | 5;
  return { level, label: LEVELS[level - 1], factors: factors.map(({ label, detail }) => ({ label, detail })) };
}

function checks(a: Answers, lots: ReportLot[], cost: Report['cost']): Report['checks'] {
  const out: Report['checks'] = [];
  for (const lot of lots) for (const w of lot.works) if (w.selected && w.relevance === 'verify') {
    out.push({ title: w.label, detail: 'Dépend des études ou de l’existant : à confirmer avant de demander des offres.', who: STUDY_WORKS.has(w.code) ? 'Bureau d’études' : 'Professionnel du lot' });
  }
  if (a.kind === 'construction') {
    if (a.stage === 'idea' || a.stage === 'land') out.push({ title: 'Autorisation de bâtir', detail: 'À obtenir avant le démarrage du gros œuvre.', who: 'Architecte et commune' });
    if (!a.sizes?.surface) out.push({ title: 'Surface habitable', detail: 'Non précisée : le coût ne peut pas être calculé.', who: 'Vous' });
    if (cost.unpriced.some(u => u.code === WISH_WORKS.pool || u.code === 'pool') && a.wishes?.includes('pool') && !a.sizes?.pool) out.push({ title: 'Surface du bassin', detail: 'Non précisée : la piscine n’est pas chiffrée.', who: 'Vous' });
    const site = siteScope(a), plan = sitePlan(site), outdoor = site.wishes.some(w => w !== 'kitchen');
    if (a.sizes?.surface && outdoor && plan.over) out.push({ title: 'Place sur le terrain', detail: `La maison et ses options occupent environ ${plan.used} m² au sol, pour un terrain de ${a.sizes.land} m².`, who: 'Vous' });
    else if (a.sizes?.surface && outdoor && plan.tight) out.push({ title: 'Accès et reculs', detail: `Il ne reste qu’environ ${plan.free} m² libres sur le terrain : accès et reculs à vérifier.`, who: 'Architecte et commune' });
    else if (outdoor && !a.sizes?.land) out.push({ title: 'Surface du terrain', detail: 'Non précisée : vérifiez que les options tiennent sur votre terrain.', who: 'Vous' });
  } else {
    if (a.condition === 'full' || a.condition === 'medium') out.push({ title: 'Diagnostic de l’existant', detail: 'Réseaux, humidité et structure à contrôler avant de chiffrer.', who: 'Professionnel ou bureau d’études' });
    for (const room of a.rooms ?? []) if (!a.sizes?.[room] && (room === 'whole' || room === 'living' || room === 'bedrooms' || room === 'facade')) {
      out.push({ title: `Surface : ${ROOM_LABELS[room].toLowerCase()}`, detail: 'Non précisée : cette partie n’est pas chiffrée.', who: 'Vous' });
    }
  }
  if (a.kind === 'building') {
    out.push({ title: 'Études de sol et de structure', detail: 'À confier à un bureau d’études avant les plans définitifs.', who: 'Bureau d’études' });
    out.push({ title: 'Permis de bâtir, normes incendie et accessibilité', detail: 'Le dossier dépend de l’usage et de la hauteur.', who: 'Architecte et commune' });
    out.push({ title: 'Raccordements aux réseaux publics', detail: 'Capacité de l’eau, de l’électricité et de l’assainissement à confirmer.', who: 'Concessionnaires' });
    out.push({ title: 'Maîtrise d’œuvre', detail: 'Architecte et bureau de contrôle à prévoir.', who: 'Architecte' });
    if (!a.sizes?.total) out.push({ title: 'Surface totale', detail: 'Non précisée : le coût ne peut pas être calculé.', who: 'Vous' });
  }
  if (a.kind === 'other') {
    if (a.other === 'extension') { out.push({ title: 'Fondations existantes', detail: 'À contrôler pour porter une extension.', who: 'Bureau d’études' }); out.push({ title: 'Autorisation et limites', detail: 'Recul par rapport aux limites et autorisation de bâtir.', who: 'Commune' }); out.push({ title: 'Raccord à l’existant', detail: 'Étanchéité, plomberie et électricité.', who: 'Professionnel du lot' }); }
    if (a.other === 'pool') { out.push({ title: 'Sol et nappe', detail: 'Nature du sol et niveau de la nappe avant terrassement.', who: 'Entreprise de piscine' }); out.push({ title: 'Accès des engins', detail: 'Indispensable pour une coque.', who: 'Entreprise de piscine' }); out.push({ title: 'Autorisation communale', detail: 'Selon la taille du bassin.', who: 'Commune' }); }
    if (a.other === 'hangar') { out.push({ title: 'Usage prévu', detail: 'Stockage, atelier ou activité : le classement change les exigences.', who: 'Vous' }); out.push({ title: 'Portance du sol', detail: 'Nécessaire pour dimensionner la dalle.', who: 'Bureau d’études' }); out.push({ title: 'Permis de bâtir', detail: 'Selon la surface couverte.', who: 'Commune' }); }
    if (a.other === 'fence') { out.push({ title: 'Bornage', detail: 'La clôture doit suivre la limite exacte du terrain.', who: 'Géomètre' }); out.push({ title: 'Portail', detail: 'Portail et automatisme non compris.', who: 'Vous' }); out.push({ title: 'Hauteur maximale', detail: 'Une limite peut s’appliquer sur rue.', who: 'Commune' }); }
  }
  if (cost.guide && cost.unpriced.length) out.push({ title: 'Postes à préciser', detail: cost.unpriced.map(u => u.label).join(', '), who: 'Vous' });
  else if (cost.unpriced.length) out.push({ title: 'Postes non chiffrés', detail: `${cost.unpriced.map(u => u.label).join(', ')} : aucun prix vérifié n’est encore disponible.`, who: 'Devis des professionnels' });
  if (a.abroad) out.push({ title: 'Suivi à distance', detail: 'Désignez un représentant sur place ou suivez le chantier dans D.A.O.', who: 'Vous' });
  out.push({ title: 'Devis des professionnels', detail: 'Cette estimation ne remplace pas les offres : comparez-les lot par lot dans D.A.O.', who: 'Artisans et entreprises' });
  return out;
}

function title(a: Answers) {
  const where = a.governorate ? ` à ${a.governorate}` : '';
  if (a.kind === 'construction') return `${a.model ? MODEL_LABELS[a.model] : 'Construction d’une maison'}${where}`;
  if (a.kind === 'building') return `${a.use ? BUILDING_LABELS[a.use] : 'Construction d’un bâtiment'}${where}`;
  if (a.kind === 'other') return `${a.other ? OTHER_LABELS[a.other] : 'Autre construction'}${where}`;
  const rooms = a.rooms ?? [];
  if (rooms.includes('whole')) return `${a.condition === 'refresh' ? 'Rafraîchissement' : a.condition === 'medium' ? 'Rénovation moyenne' : 'Rénovation complète'}${a.dwelling === 'apartment' ? ' d’un appartement' : a.dwelling === 'house' ? ' d’une maison' : ''}${where}`;
  const names = rooms.map(r => ROOM_LABELS[r].toLowerCase());
  const list = names.length < 2 ? names[0] ?? 'du logement' : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;
  return `Rénovation : ${list}${where}`;
}

function summary(a: Answers): string[] {
  const out: string[] = [];
  if (a.kind === 'construction') {
    if (a.sizes?.surface) {
      out.push(`Surface habitable déclarée : ${a.sizes.surface} m².`);
      if (a.sizes.land) out.push(`Terrain déclaré : ${a.sizes.land} m².`);
      const usual = usualRooms(a.sizes.surface, dwellingsOf(a.model)), beds = a.sizes.bedroomCount ?? usual.bedroomCount, baths = a.sizes.bathroomCount ?? usual.bathroomCount;
      out.push(`${beds} chambre${beds > 1 ? 's' : ''} et ${baths} salle${baths > 1 ? 's' : ''} de bain${a.sizes.bedroomCount || a.sizes.bathroomCount ? '' : ', nombres habituels pour cette surface'}.`);
    }
    if (a.sizes?.pool && a.wishes?.includes('pool')) out.push(`Bassin de piscine déclaré : ${a.sizes.pool} m².`);
    const stage = { idea: 'Le projet n’est pas encore dessiné.', land: 'Vous avez le terrain ; les plans restent à faire.', plans: 'Vos plans existent déjà.', permit: 'L’autorisation de bâtir est obtenue.' }[a.stage ?? 'idea'];
    if (a.stage) out.push(stage);
    if (a.wishes?.length) out.push(`Envies : ${a.wishes.map(w => ({ pool: 'piscine', garage: 'garage', terrace: 'terrasse', garden: 'jardin', kitchen: 'cuisine équipée' }[w])).join(', ')}.`);
  } else if (a.kind === 'building') {
    if (a.sizes?.total) out.push(`Surface totale déclarée : ${formatSize(a.sizes.total)} m²${a.levels ? ` sur ${a.levels} niveau${a.levels > 1 ? 'x' : ''}` : ''}.`);
    if (a.base && a.base !== 'none') out.push(a.base === 'park' ? 'Parking en sous-sol prévu.' : 'Sous-sol complet prévu.');
  } else if (a.kind === 'other') {
    if (a.other === 'extension' && a.sizes?.extension) out.push(`Extension de ${formatSize(a.sizes.extension)} m² au sol sur ${a.extLevels ?? 1} niveau${a.extLevels === 2 ? 'x' : ''}.`);
    if (a.other === 'pool' && a.sizes?.pool) out.push(`Piscine ${a.poolType === 'shell' ? 'à coque' : 'en béton'} de ${formatSize(a.sizes.pool)} m².`);
    if (a.other === 'hangar' && a.sizes?.hangar) out.push(`Hangar ${a.hangarType === 'precast' ? 'en béton préfabriqué' : 'à charpente métallique'} de ${formatSize(a.sizes.hangar)} m².`);
    if (a.other === 'fence' && (a.sizes?.fence || a.fenceType || a.fenceHeight)) out.push(`${[`Clôture${a.sizes?.fence ? ` de ${formatSize(a.sizes.fence)} m` : ''}`,
      a.fenceType ? { mesh: 'grillage', wall: 'mur en parpaings enduit', stone: 'pierre ou béton décoratif' }[a.fenceType] : '',
      a.fenceHeight ? `hauteur ${{ low: '1,2 m', medium: '2 m', tall: '2,5 m' }[a.fenceHeight]}` : ''].filter(Boolean).join(', ')}.`);
  } else {
    const partial = !a.rooms?.includes('whole') && a.rooms?.length;
    if (a.condition && partial) out.push(`${a.condition === 'full' ? 'À refaire entièrement' : a.condition === 'medium' ? 'Rénovation moyenne' : 'À rafraîchir'} : ${a.rooms!.map(r => ROOM_LABELS[r].toLowerCase()).join(', ')}.`);
    else if (a.condition) out.push(a.condition === 'full' ? 'Le logement est à refaire entièrement.' : a.condition === 'medium' ? 'Le logement demande une rénovation moyenne.' : 'Le logement est surtout à rafraîchir.');
    const declared = (a.rooms ?? []).filter(r => a.sizes?.[r]).map(r => `${ROOM_LABELS[r].toLowerCase()} ${formatSize(a.sizes![r]!)} m²`);
    if (declared.length) out.push(`Surfaces déclarées : ${declared.join(', ')}.`);
  }
  if (a.abroad) out.push('Vous suivrez le chantier depuis l’étranger.');
  if (a.timing) out.push({ asap: 'Démarrage souhaité au plus tôt.', months_3_6: 'Démarrage souhaité dans 3 à 6 mois.', months_6_12: 'Démarrage souhaité dans 6 à 12 mois.', later: 'Démarrage plus tard, sans date.' }[a.timing]);
  return out;
}

/** « Hors isolation extérieure » : ce que le montant ne comprend pas, à écrire à côté de lui. */
export function exclusions(cost: Report['cost']) {
  if (cost.status === 'unavailable' || cost.perUnit || !cost.unpriced.length) return '';
  const names = cost.unpriced.map(u => u.label.charAt(0).toLowerCase() + u.label.slice(1));
  return `Hors ${names.length > 2 ? `${names[0]} et ${names.length - 1} autres postes` : names.join(' et ')}`;
}

/** Les montants D.A.O. ont une seule source lisible : le code interne du barème de départ ne sort jamais du calcul. */
const readable = (code: string) => code === DEMO_SOURCE_CODE ? OWN_GUIDE : code;
const readableSource = (source: SimSource): SimSource => source.code !== DEMO_SOURCE_CODE ? source
  : { ...source, code: OWN_GUIDE, title: 'Estimation indicative D.A.O., à ajuster par un professionnel', note: undefined };

/** Calcule le rapport complet ; pur, déterministe et sans prix inventé. */
export function simulate(served: SimCatalog, answers: Answers): Report {
  const catalog = applyPrices(served);
  const lots = selection(catalog, answers);
  const cost = planningCost(catalog, answers, lots, costs(catalog, answers, lots));
  const usedSources = new Set([...cost.lines.flatMap(l => l.sources)]);
  const sched = schedule(catalog, answers, lots);
  for (const phase of sched.phases) for (const s of phase.sources) usedSources.add(s);
  const lines = cost.lines.map(l => ({ ...l, sources: [...new Set(l.sources.map(readable))] }));
  return {
    engine: SIMULATOR_ENGINE,
    catalogVersion: catalog.catalogVersion?.code ?? null,
    title: title(answers),
    summary: summary(answers),
    lots,
    cost: { ...cost, lines },
    complexity: complexity(answers, lots),
    schedule: sched,
    checks: checks(answers, lots, cost),
    sources: [...new Map([...catalog.sources, ...(catalog.guides ?? []).map(g => g.source)]
      .filter(s => usedSources.has(s.code)).map(readableSource).map(s => [s.code, s] as const)).values()],
  };
}

/** Description en langage naturel pour l'assistant BTP (reprise après inscription). */
export function assistantDescription(a: Answers, report: Report) {
  const parts = [report.title + '.', ...report.summary];
  if (report.cost.tierApplies) parts.push(`Finition ${a.tier ?? 'confort'}.`);
  const works = report.lots.flatMap(l => l.works.filter(w => w.selected).map(w => w.label.toLowerCase()));
  if (works.length) parts.push(`Travaux retenus dans la simulation : ${works.join(', ')}.`);
  return parts.join(' ').slice(0, 3900);
}

export const selectedWorkIds = (report: Report) => report.lots.flatMap(l => l.works.filter(w => w.selected).map(w => w.id));
export type { CatalogLot, CatalogWork, SimKind };
