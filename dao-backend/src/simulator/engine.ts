import {
  SIMULATOR_ENGINE, SIZE_LIMITS, TIERS,
  type Answers, type CatalogLot, type CatalogWork, type CostLine, type Relevance, type Report, type ReportLot, type Room,
  type SimCatalog, type SimKind, type SimRate, type SizeKey, type Tier,
} from './contract.js';
import { publishedNatureCovered } from '../btp-reference/nature-evidence.js';

export class SimulatorInputError extends Error {}

const KINDS = ['construction', 'renovation'] as const;
const MODELS = ['single_storey', 'r1', 'r1_flat'] as const;
const STAGES = ['idea', 'land', 'plans', 'permit'] as const;
const WISHES = ['pool', 'garage', 'terrace', 'garden', 'kitchen'] as const;
const DWELLINGS = ['house', 'apartment'] as const;
const ROOMS = ['whole', 'kitchen', 'bathroom', 'living', 'bedrooms', 'facade'] as const;
const CONDITIONS = ['refresh', 'full'] as const;
const TIMINGS = ['asap', 'months_3_6', 'months_6_12', 'later'] as const;
const CODE = /^[a-z0-9_]{2,80}$/;
const GOV = /^[\p{L} .'’-]{2,40}$/u;
const KEYS = ['kind', 'model', 'stage', 'wishes', 'dwelling', 'rooms', 'condition', 'sizes', 'governorate', 'abroad', 'timing', 'tier', 'removed', 'added'];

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
      const [min, max] = SIZE_LIMITS[key as SizeKey];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new SimulatorInputError(`Surface hors limites (${min} à ${max} m²).`);
      sizes[key as SizeKey] = value;
    }
  }
  if (input.governorate != null && (typeof input.governorate !== 'string' || !GOV.test(input.governorate))) throw new SimulatorInputError('Gouvernorat invalide.');
  if (input.abroad != null && typeof input.abroad !== 'boolean') throw new SimulatorInputError('Réponse invalide : résidence.');
  return {
    kind,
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
const WISH_WORKS: Record<string, string> = {
  pool: 'btp_work_pool', garage: 'btp_work_garage', terrace: 'btp_work_terrace', garden: 'btp_work_garden', kitchen: 'btp_work_kitchen',
};
const CONSTRUCTION_ALWAYS = ['btp_work_tiling', 'btp_work_external_joinery', 'btp_work_bathroom_equipment'];
const ROOM_WORKS: Record<Room, string[]> = {
  kitchen: ['btp_work_kitchen', 'btp_work_water_network', 'btp_work_electrical_network', 'btp_work_tiling', 'btp_work_painting'],
  bathroom: ['btp_work_bathroom_equipment', 'btp_work_water_network', 'btp_work_tiling', 'btp_work_painting', 'btp_work_selective_demolition'],
  living: ['btp_work_painting'],
  bedrooms: ['btp_work_painting'],
  whole: ['btp_work_painting', 'btp_work_tiling', 'btp_work_water_network', 'btp_work_electrical_network', 'btp_work_bathroom_equipment'],
  facade: ['btp_work_facade_render'],
};
const FULL_RENOVATION_WORKS = ['btp_work_selective_demolition', 'btp_work_electrical_network', 'btp_work_tiling'];
const STUDY_WORKS = new Set(['btp_work_foundations', 'btp_work_structure', 'btp_work_soil_study', 'btp_work_earthworks']);
const ROOM_LABELS: Record<Room, string> = { whole: 'Tout le logement', kitchen: 'Cuisine', bathroom: 'Salle de bain', living: 'Séjour', bedrooms: 'Chambres', facade: 'Façade' };
const MODEL_LABELS = { single_storey: 'Villa de plain-pied', r1: 'Villa R+1', r1_flat: 'Maison avec appartement à l’étage' } as const;
const LEVELS = ['Simple', 'Modérée', 'Intermédiaire', 'Élevée', 'Très élevée'] as const;

function selection(catalog: SimCatalog, a: Answers) {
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
    if (a.condition === 'full') for (const code of FULL_RENOVATION_WORKS) if (!wanted.has(code)) wanted.set(code, 'Rénovation complète : à prévoir.');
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

function costs(catalog: SimCatalog, a: Answers, lots: ReportLot[]): Report['cost'] {
  const tier = a.tier ?? 'confort';
  const rates = catalog.rates.filter(rate => rate.measure === 'cost' && rate.projectKind === a.kind);
  const selectedLots = new Set(lots.filter(l => l.selected).map(l => l.code));
  const selectedWorks = new Set(lots.flatMap(l => l.works.filter(w => w.selected).map(w => w.code)));
  const lines: CostLine[] = [];
  const unpriced: Array<{ code: string; label: string }> = [];
  const notes: string[] = [];
  const line = (rate: SimRate, min: number, max: number, basis: string, extra: SimRate[] = []) => lines.push({
    code: rate.code, label: rate.label, lotCodes: rate.lotCodes, min, max, basis,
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
      const rate = dwelling && variant ? rates.find(r => r.scope === dwelling && r.variant === variant && r.basis === 'm2') : null;
      if (!area || !rate) return false;
      lines.push({ code: `${rate.code}.${room}`, label: `${ROOM_LABELS[room]} — ${rate.label.toLowerCase()}`, lotCodes: rate.lotCodes, min: rate.min * area, max: rate.max * area,
        basis: `${area} m² × prix au m²`, sources: [rate.sourceCode], tierDependent: false });
      return true;
    };
    for (const room of rooms) {
      let done = false;
      if (room === 'whole' || room === 'living' || room === 'bedrooms') done = global(room);
      else {
        const rate = pick(rates, r => r.scope === room && (r.variant === 'all' || r.variant === variant || (TIERS as string[]).includes(r.variant)), tier);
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

function schedule(catalog: SimCatalog, a: Answers, lots: ReportLot[]): Report['schedule'] {
  const rates = catalog.rates.filter(rate => rate.measure === 'duration' && rate.projectKind === a.kind).sort((x, y) => x.position - y.position || x.code.localeCompare(y.code));
  const selectedLots = new Set(lots.filter(l => l.selected).map(l => l.code));
  const selectedWorks = new Set(lots.flatMap(l => l.works.filter(w => w.selected).map(w => w.code)));
  const phases: Report['schedule']['phases'] = [];
  const notes: string[] = [];
  let missing = 0;
  const push = (rate: SimRate, label: string, minDays: number, maxDays: number) => {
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
      push(rate, rate.label, rate.min, rate.max);
    }
    if (!a.model) notes.push('Modèle de maison non précisé.');
  } else {
    for (const room of a.rooms ?? []) {
      const rate = rates.find(r => r.scope === room && (r.variant === 'all' || r.variant === a.condition || r.variant === 'parallel'));
      if (!rate) { missing++; continue; }
      push(rate, `${ROOM_LABELS[room]} — ${rate.label}`, rate.min, rate.max);
    }
  }
  const totalMinDays = phases.reduce((m, p) => Math.max(m, p.startMinDays + p.minDays), 0);
  const totalMaxDays = phases.reduce((m, p) => Math.max(m, p.startMaxDays + p.maxDays), 0);
  const status = !phases.length ? 'unavailable' : missing ? 'partial' : 'available';
  if (status === 'unavailable') notes.push('Aucune durée vérifiée n’est encore disponible pour ce projet : D.A.O. ne publie pas de délai non vérifié.');
  else notes.push('Durées indicatives hors délais administratifs, intempéries et approvisionnements.');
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
    if (a.wishes?.includes('pool') && !a.sizes?.pool) out.push({ title: 'Surface du bassin', detail: 'Non précisée : la piscine n’est pas chiffrée.', who: 'Vous' });
  } else {
    if (a.condition === 'full') out.push({ title: 'Diagnostic de l’existant', detail: 'Réseaux, humidité et structure à contrôler avant de chiffrer.', who: 'Professionnel ou bureau d’études' });
    for (const room of a.rooms ?? []) if (!a.sizes?.[room] && (room === 'whole' || room === 'living' || room === 'bedrooms' || room === 'facade')) {
      out.push({ title: `Surface : ${ROOM_LABELS[room].toLowerCase()}`, detail: 'Non précisée : cette partie n’est pas chiffrée.', who: 'Vous' });
    }
  }
  if (cost.unpriced.length) out.push({ title: 'Postes non chiffrés', detail: `${cost.unpriced.map(u => u.label).join(', ')} : aucun prix vérifié n’est encore disponible.`, who: 'Devis des professionnels' });
  if (a.abroad) out.push({ title: 'Suivi à distance', detail: 'Désignez un représentant sur place ou suivez le chantier dans D.A.O.', who: 'Vous' });
  out.push({ title: 'Devis des professionnels', detail: 'Cette estimation ne remplace pas les offres : comparez-les lot par lot dans D.A.O.', who: 'Artisans et entreprises' });
  return out;
}

function title(a: Answers) {
  const where = a.governorate ? ` à ${a.governorate}` : '';
  if (a.kind === 'construction') return `${a.model ? MODEL_LABELS[a.model] : 'Construction d’une maison'}${where}`;
  const rooms = a.rooms ?? [];
  if (rooms.includes('whole')) return `Rénovation complète${a.dwelling === 'apartment' ? ' d’un appartement' : a.dwelling === 'house' ? ' d’une maison' : ''}${where}`;
  const names = rooms.map(r => ROOM_LABELS[r].toLowerCase());
  const list = names.length < 2 ? names[0] ?? 'du logement' : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;
  return `Rénovation : ${list}${where}`;
}

function summary(a: Answers): string[] {
  const out: string[] = [];
  if (a.kind === 'construction') {
    if (a.sizes?.surface) out.push(`Surface habitable déclarée : ${a.sizes.surface} m².`);
    if (a.sizes?.pool && a.wishes?.includes('pool')) out.push(`Bassin de piscine déclaré : ${a.sizes.pool} m².`);
    const stage = { idea: 'Le projet n’est pas encore dessiné.', land: 'Vous avez le terrain ; les plans restent à faire.', plans: 'Vos plans existent déjà.', permit: 'L’autorisation de bâtir est obtenue.' }[a.stage ?? 'idea'];
    if (a.stage) out.push(stage);
    if (a.wishes?.length) out.push(`Envies : ${a.wishes.map(w => ({ pool: 'piscine', garage: 'garage', terrace: 'terrasse', garden: 'jardin', kitchen: 'cuisine équipée' }[w])).join(', ')}.`);
  } else {
    if (a.condition) out.push(a.condition === 'full' ? 'Le logement est à refaire entièrement.' : 'Le logement est surtout à rafraîchir.');
    const declared = (a.rooms ?? []).filter(r => a.sizes?.[r]).map(r => `${ROOM_LABELS[r].toLowerCase()} ${a.sizes![r]} m²`);
    if (declared.length) out.push(`Surfaces déclarées : ${declared.join(', ')}.`);
  }
  if (a.abroad) out.push('Vous suivrez le chantier depuis l’étranger.');
  if (a.timing) out.push({ asap: 'Démarrage souhaité au plus tôt.', months_3_6: 'Démarrage souhaité dans 3 à 6 mois.', months_6_12: 'Démarrage souhaité dans 6 à 12 mois.', later: 'Démarrage plus tard, sans date.' }[a.timing]);
  return out;
}

/** Calcule le rapport complet ; pur, déterministe et sans prix inventé. */
export function simulate(catalog: SimCatalog, answers: Answers): Report {
  const lots = selection(catalog, answers);
  const cost = costs(catalog, answers, lots);
  const usedSources = new Set([...cost.lines.flatMap(l => l.sources)]);
  const sched = schedule(catalog, answers, lots);
  for (const phase of sched.phases) for (const s of phase.sources) usedSources.add(s);
  return {
    engine: SIMULATOR_ENGINE,
    catalogVersion: catalog.catalogVersion?.code ?? null,
    title: title(answers),
    summary: summary(answers),
    lots,
    cost,
    complexity: complexity(answers, lots),
    schedule: sched,
    checks: checks(answers, lots, cost),
    sources: catalog.sources.filter(s => usedSources.has(s.code)),
  };
}

/** Description en langage naturel pour l'assistant BTP (reprise après inscription). */
export function assistantDescription(a: Answers, report: Report) {
  const parts = [report.title + '.', ...report.summary];
  const works = report.lots.flatMap(l => l.works.filter(w => w.selected).map(w => w.label.toLowerCase()));
  if (works.length) parts.push(`Travaux retenus dans la simulation : ${works.join(', ')}.`);
  return parts.join(' ').slice(0, 3900);
}

export const selectedWorkIds = (report: Report) => report.lots.flatMap(l => l.works.filter(w => w.selected).map(w => w.id));
export type { CatalogLot, CatalogWork, SimKind };
