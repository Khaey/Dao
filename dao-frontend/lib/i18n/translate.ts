/**
 * Traduction de l'interface en arabe tunisien (#922).
 * Les écrans restent écrits en français : le dictionnaire `ar-tn.json` associe chaque texte français à sa traduction.
 * `{}` dans une clé française reçoit une valeur ; la traduction la reprend par son rang (`{0}`, `{1}`…),
 * ou l'accorde en nombre : `{0:قسم واحد|أقسام|قسم}` (un | de 3 à 10 | au-delà ; deux = « زوز » + pluriel).
 * Un texte absent du dictionnaire (nom de chantier, message d'un participant…) reste tel qu'il a été écrit.
 */
export type Dictionary = Record<string, string>;

const LRI = '\u2066', FSI = '\u2068', PDI = '\u2069';
const MONTHS: Record<string, string> = {
  janvier: 'جانفي', février: 'فيفري', mars: 'مارس', avril: 'أفريل', mai: 'ماي', juin: 'جوان', juillet: 'جويلية', août: 'أوت',
  septembre: 'سبتمبر', octobre: 'أكتوبر', novembre: 'نوفمبر', décembre: 'ديسمبر',
  janv: 'جانفي', févr: 'فيفري', avr: 'أفريل', juil: 'جويلية', sept: 'سبتمبر', oct: 'أكتوبر', nov: 'نوفمبر', déc: 'ديسمبر',
};
const DAYS: Record<string, string> = {
  lundi: 'الاثنين', mardi: 'الثلاثاء', mercredi: 'الأربعاء', jeudi: 'الخميس', vendredi: 'الجمعة', samedi: 'السبت', dimanche: 'الأحد',
  lun: 'الاثنين', mar: 'الثلاثاء', mer: 'الأربعاء', jeu: 'الخميس', ven: 'الجمعة', sam: 'السبت', dim: 'الأحد',
};
const PERIODS: Record<string, [one: string, two: string, few: string, many: string]> = {
  semaine: ['جمعة وحدة', 'جمعتين', 'جمعات', 'جمعة'], mois: ['شهر واحد', 'شهرين', 'أشهرة', 'شهر'], jour: ['نهار واحد', 'يومين', 'أيام', 'يوم'],
};
const normalize = (text: string) => text.replace(/[\s\u00a0\u202f]+/g, ' ').trim();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (text: string) => text.toLowerCase().match(/[a-zà-ÿœ]{3,}/g) ?? [];

/** Un, deux, de trois à dix, au-delà : les quatre accords du nombre en arabe. */
function plural(value: string, forms: string[]) {
  const count = Number(value.replace(/[^\d]/g, ''));
  const [one, few = one, many = few] = forms;
  if (count === 1) return one;
  if (count === 2) return `زوز ${few}`;
  return `${LRI}${value}${PDI} ${count >= 3 && count <= 10 ? few : many}`;
}

/** Montants, pourcentages, retards et dates : même valeur, présentation arabe, chiffres habituels en Tunisie. */
function formatted(text: string): string | null {
  let match = /^([+−-]?[\d ]+(?:[.,]\d+)?(?: ?[–-] ?[\d ]+(?:[.,]\d+)?)?) ?TND$/.exec(text);
  if (match) return `${LRI}${match[1].trim()}${PDI} د.ت`;
  // Une fourchette se lit d'un bloc : isolés séparément, les groupes de chiffres du second montant s'inversaient.
  match = /^(\d[\d ]*(?:,\d+)?)(?: TND)? à (\d[\d ]*(?:,\d+)?)( TND)?$/.exec(text);
  if (match) return `${LRI}${match[1]} – ${match[2]}${PDI}${match[3] ? ' د.ت' : ''}`;
  match = /^([+−-]?\d+(?:[.,]\d+)?) ?%$/.exec(text);
  if (match) return `${LRI}${match[1]}%${PDI}`;
  match = /^(\d[\d .,]*) ?m²$/.exec(text);
  if (match) return `${LRI}${match[1].trim()}${PDI} م²`;
  match = /^(\d+)(?: à (\d+))? (semaine|mois|jour)s?$/.exec(text);
  if (match && (match[2] || match[3] !== 'jour')) {
    const last = Number(match[2] ?? match[1]), [one, two, few, many] = PERIODS[match[3]];
    const unit = last >= 3 && last <= 10 ? few : many;
    return match[2] ? `من ${match[1]} لـ ${match[2]} ${last === 2 ? few : unit}` : last === 1 ? one : last === 2 ? two : `${LRI}${last}${PDI} ${unit}`;
  }
  match = /^([+−-]?)(\d+) ?(?:j|jours?)$/.exec(text);
  if (match) return Number(match[2]) === 1 && !match[1] ? 'نهار واحد' : `${LRI}${match[1]}${match[2]}${PDI} ${Number(match[2]) >= 3 && Number(match[2]) <= 10 ? 'أيام' : 'يوم'}`;
  if (/\d/.test(text) || text.toLowerCase().replace('.', '') in MONTHS) {
    let changed = false;
    const date = text.replace(/[A-Za-zÀ-ÿ]+\.?/g, word => {
      const key = word.toLowerCase().replace('.', '');
      const value = MONTHS[key] ?? DAYS[key] ?? (key === 'à' ? 'على' : key === 'er' ? '' : undefined);
      if (value === undefined) return '\u0000';
      changed = true;
      return value;
    });
    if (changed && !date.includes('\u0000')) return date;
  }
  return null;
}

const JOINERS: Record<string, string> = { ', ': '، ', ' : ': ': ', ' à ': ' في ', ' et ': ' و' };

export function createTranslator(dictionary: Dictionary) {
  /** `counts` : rangs des valeurs accordées en nombre ; sans chiffre à cet endroit, la phrase n'est pas celle du modèle. */
  type Template = { pattern: RegExp; output: string; weight: number; counts: number[] };
  const exact = new Map<string, string>();
  const templates = new Map<string, Template[]>();
  for (const [source, output] of Object.entries(dictionary)) {
    const key = normalize(source);
    if (!key.includes('{}')) { exact.set(key, output); continue; }
    const statics = key.split('{}');
    const token = statics.flatMap(words).sort((a, b) => b.length - a.length)[0];
    if (!token) continue;
    const pattern = new RegExp(`^${statics.map(part => escape(part).replace(/ /g, ' ?')).join('(.*?)').replace(/V\(\.\*\?\)/g, 'V(\\d.*?)')}$`, 'i');
    const list = templates.get(token) ?? [];
    list.push({ pattern, output, weight: statics.join('').length, counts: [...output.matchAll(/\{(\d+):/g)].map(match => Number(match[1])) });
    templates.set(token, list);
  }
  for (const list of templates.values()) list.sort((a, b) => b.weight - a.weight);

  const cache = new Map<string, string | null>();
  // Un intervalle (« 20/04 → 02/05 ») se lit de droite à gauche : sans lettre, l'isolement automatique le laisserait à l'endroit du français.
  const isolate = (text: string) => /[A-Za-zÀ-ÿ\d]/.test(text) ? `${/[→←]/.test(text) ? '\u2067' : FSI}${text}${PDI}` : text;

  function find(text: string, depth: number): string | null {
    const direct = exact.get(text) ?? exact.get(text.charAt(0).toUpperCase() + text.slice(1)) ?? exact.get(text.charAt(0).toLowerCase() + text.slice(1));
    if (direct !== undefined) return direct;
    const value = formatted(text);
    if (value !== null) return value;
    if (depth > 4 || !/[A-Za-zÀ-ÿ]{2}|%| · /.test(text)) return null;
    let best: { match: RegExpExecArray; template: Template } | null = null;
    // Un mot collé à une valeur (« lot{} » → « lots ») : le jeton indexé peut être un préfixe du mot affiché.
    const tokens = new Set(words(text).flatMap(word => word.length > 3 ? [word, word.slice(0, -1), word.slice(0, -2)] : [word]));
    for (const token of tokens) for (const template of templates.get(token) ?? []) {
      if (best && template.weight <= best.template.weight) break;
      const match = template.pattern.exec(text);
      if (match && (template.weight > 8 || match.slice(1).every(value => value.length <= 60)) && template.counts.every(index => /^[+−-]?\d[\d .,]*$/.test(match[index + 1].trim()))) { best = { match, template }; break; }
    }
    // Un résumé de plusieurs phrases se traduit phrase par phrase, plutôt que d'avaler la suite dans la valeur d'un modèle.
    const sentences = text.split(/(?<=[.?!]) (?=[A-ZÀ-Ý\d])/);
    if (sentences.length > 1 && (!best || best.match.slice(1).some(value => /[.?!] [A-ZÀ-Ý\d]/.test(value)))) {
      const done = sentences.map(sentence => find(sentence, depth + 1));
      if (done.every(sentence => sentence !== null)) return done.join(' ');
    }
    if (best) {
      const { match, template } = best;
      return template.output.replace(/\{(\d+)(?::([^}]*))?\}/g, (_, index: string, forms?: string) => {
        // Marque du pluriel français restée devant la suite de la phrase (« lot{}{} » → « s ▴ »).
        const captured = (match[Number(index) + 1] ?? '').trim().replace(/^s(?=\s|$)/, '').trim();
        if (forms) return plural(captured, forms.split('|'));
        return isolate(find(captured, depth + 1) ?? captured);
      });
    }
    // Lignes composées (« Lot retenu · Conditions convenues ») : chaque partie connue est traduite.
    for (const separator of [' · ', ' — ', ' : ', ' › ', ', ', ' à ', ' et ']) {
      if (!text.includes(separator)) continue;
      const parts = text.split(separator);
      const done = parts.map(part => find(part.trim(), depth + 1));
      const enough = [', ', ' à ', ' et '].includes(separator) ? done.every(part => part !== null) : done.some(part => part !== null);
      if (enough) return parts.map((part, index) => done[index] ?? isolate(part)).join(JOINERS[separator] ?? separator);
    }
    const measured = /^([^\d,:]+) (\d[\d ]* m²)$/.exec(text);
    if (measured) {
      const label = find(measured[1], depth + 1);
      if (label !== null) return `${label} ${formatted(measured[2])}`;
    }
    const wrapped = /^((?:\d+[.)] )?[·:—–•↳(←+\s]*)(.*?)([\s·:;,.…→)]*)$/.exec(text);
    if (wrapped && (wrapped[1] || wrapped[3]) && wrapped[2] !== text) {
      const inner = find(wrapped[2], depth + 1);
      if (inner !== null) return `${wrapped[1]}${inner}${wrapped[3]}`;
    }
    return null;
  }

  /** Renvoie la traduction, ou `null` si le texte n'appartient pas à l'interface. */
  return function translate(raw: string): string | null {
    const text = normalize(raw);
    if (!text || !/[A-Za-zÀ-ÿ%→←]/.test(text)) return null;
    let result = cache.get(text);
    if (result === undefined) {
      result = find(text, 0);
      if (result === null && /^[→←]$/.test(text)) result = text;
      if (result !== null) result = result.replace(/[→←]/g, arrow => arrow === '→' ? '←' : '→');
      if (cache.size > 6000) cache.clear();
      cache.set(text, result);
    }
    if (result === null) return null;
    return (/^\s/.test(raw) ? ' ' : '') + result + (/\s$/.test(raw) ? ' ' : '');
  };
}
export type Translate = ReturnType<typeof createTranslator>;
