import type { Answers, Report } from './contract.js';

// Rapport PDF du simulateur (#601) : PDF 1.4 autonome, polices standard Helvetica
// en WinAnsi (accents français), sans dépendance ni ressource distante.
const W = 595, H = 842, BOTTOM = 64, LEFT = 46, RIGHT = W - 46;
type Rgb = [number, number, number];
const TEAL: Rgb = [0.06, 0.46, 0.43], INK: Rgb = [0.09, 0.13, 0.16], MUTED: Rgb = [0.36, 0.4, 0.44], SAND: Rgb = [0.97, 0.96, 0.94], LINE: Rgb = [0.88, 0.86, 0.82], CLAY: Rgb = [0.85, 0.47, 0.27], WHITE: Rgb = [1, 1, 1];

const winAnsi: Record<string, number> = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, 'Œ': 0x8c, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, 'œ': 0x9c, 'Ÿ': 0x9f };
// Largeurs Helvetica (Adobe AFM, 1/1000 em) pour un retour à la ligne fiable.
const HELV: Record<string, number> = {};
const HELV_B: Record<string, number> = {};
{
  const ascii = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~';
  const n = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const b = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  [...ascii].forEach((c, i) => { HELV[c] = n[i]; HELV_B[c] = b[i]; });
}
const base = (c: string) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const charWidth = (c: string, bold: boolean) => {
  const table = bold ? HELV_B : HELV;
  if (table[c] != null) return table[c];
  if ('’‘'.includes(c)) return bold ? 278 : 222;
  if ('«»'.includes(c)) return 556;
  if ('–'.includes(c)) return 556;
  if ('—…'.includes(c)) return 1000;
  if (c === 'œ') return bold ? 944 : 944;
  if (c === 'Œ') return 1000;
  if (c === '\u202f' || c === '\u00a0') return 278;
  return table[base(c)[0] ?? 'n'] ?? 556;
};
const textWidth = (s: string, size: number, bold = false) => [...s].reduce((sum, c) => sum + charWidth(c, bold), 0) * size / 1000;
const encode = (value: string) => {
  let out = '';
  for (const c of value.normalize('NFC')) {
    const code = c.codePointAt(0) ?? 63;
    const byte = c === '\u202f' ? 0xa0 : winAnsi[c] ?? (code <= 255 ? code : 63);
    out += String.fromCharCode(byte);
  }
  return out.replace(/([\\()])/g, '\\$1').replace(/[\r\n\t]/g, ' ');
};
const rgb = (c: Rgb) => c.map(v => v.toFixed(3)).join(' ');

export const tnd = (millimes: number) => {
  const dinars = millimes / 1000;
  const rounded = dinars >= 100000 ? Math.round(dinars / 1000) * 1000 : dinars >= 10000 ? Math.round(dinars / 500) * 500 : Math.round(dinars / 50) * 50;
  return `${rounded.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} TND`;
};
export const range = (min: number, max: number) => min === max ? tnd(min) : `${tnd(min)} à ${tnd(max)}`;
export const costRange = (cost: Report['cost']) => {
  if (!cost.perUnit) return range(cost.totalMin, cost.totalMax);
  const unit = (value: number) => (value / 1000).toLocaleString('fr-FR') + ' TND/' + cost.perUnit;
  return unit(cost.totalMin) + ' à ' + unit(cost.totalMax);
};
export const durationLabel = (minDays: number, maxDays: number) => {
  const weeks = (d: number) => Math.max(1, Math.round(d / 7));
  if (maxDays >= 70) return `${Math.max(1, Math.round(minDays / 30))} à ${Math.max(1, Math.round(maxDays / 30))} mois`;
  return weeks(minDays) === weeks(maxDays) ? `${weeks(maxDays)} semaine${weeks(maxDays) > 1 ? 's' : ''}` : `${weeks(minDays)} à ${weeks(maxDays)} semaines`;
};

class Layout {
  pages: string[][] = [];
  y = 0;
  constructor(private readonly reference: string, private readonly date: string) { this.page(); }
  private cmd(value: string) { this.pages[this.pages.length - 1].push(value); }
  rect(x: number, y: number, w: number, h: number, fill: Rgb) { this.cmd(`${rgb(fill)} rg ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`); }
  line(x1: number, y1: number, x2: number, y2: number, color: Rgb = LINE) { this.cmd(`${rgb(color)} RG 0.6 w ${x1} ${y1.toFixed(1)} m ${x2} ${y2.toFixed(1)} l S`); }
  text(x: number, y: number, value: string, size = 10, bold = false, color: Rgb = INK, align: 'left' | 'right' = 'left') {
    const px = align === 'right' ? x - textWidth(value, size, bold) : x;
    this.cmd(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${px.toFixed(1)} ${y.toFixed(1)} Td (${encode(value)}) Tj ET`);
  }
  wrap(value: string, maxWidth: number, size: number, bold = false) {
    const lines: string[] = [];
    for (const paragraph of value.split(/\n/)) {
      let current = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const candidate = current ? `${current} ${word}` : word;
        if (textWidth(candidate, size, bold) <= maxWidth || !current) current = candidate;
        else { lines.push(current); current = word; }
      }
      lines.push(current);
    }
    return lines;
  }
  page() {
    this.pages.push([]);
    this.rect(0, H - 70, W, 70, TEAL);
    this.text(LEFT, H - 42, 'D.A.O', 22, true, WHITE);
    this.text(LEFT + 70, H - 42, '.', 22, true, CLAY);
    this.text(LEFT, H - 58, 'Simulation de projet — construction, rénovation, bâtiment en Tunisie', 8.5, false, [0.86, 0.95, 0.93]);
    this.text(RIGHT, H - 40, `Réf. ${this.reference}`, 9, true, WHITE, 'right');
    this.text(RIGHT, H - 54, this.date, 8.5, false, [0.86, 0.95, 0.93], 'right');
    this.y = H - 100;
  }
  ensure(height: number) { if (this.y - height < BOTTOM) this.page(); }
  h1(value: string) { for (const l of this.wrap(value, RIGHT - LEFT, 20, true)) { this.ensure(26); this.text(LEFT, this.y, l, 20, true); this.y -= 25; } }
  h2(value: string) { this.ensure(40); this.y -= 8; this.text(LEFT, this.y, value, 13, true, TEAL); this.y -= 8; this.line(LEFT, this.y, RIGHT, this.y, TEAL); this.y -= 16; }
  p(value: string, size = 9.5, color: Rgb = INK, bold = false, indent = 0) {
    for (const l of this.wrap(value, RIGHT - LEFT - indent, size, bold)) { this.ensure(size + 4); this.text(LEFT + indent, this.y, l, size, bold, color); this.y -= size + 4; }
  }
  bullet(title: string, detail: string, tag?: string) {
    const lines = this.wrap(detail, RIGHT - LEFT - 14, 9);
    this.ensure(16 + lines.length * 12);
    this.rect(LEFT + 2, this.y + 1, 4, 4, CLAY);
    this.text(LEFT + 14, this.y, title, 10, true);
    if (tag) this.text(RIGHT, this.y, tag, 8.5, false, MUTED, 'right');
    this.y -= 13;
    for (const l of lines) { this.text(LEFT + 14, this.y, l, 9, false, MUTED); this.y -= 12; }
    this.y -= 5;
  }
  row(label: string, value: string, sub?: string, strong = false) {
    const labelLines = this.wrap(label, 300, 10, strong);
    const subLines = sub ? this.wrap(sub, 300, 8) : [];
    const h = labelLines.length * 13 + subLines.length * 10 + 10;
    this.ensure(h);
    if (strong) this.rect(LEFT, this.y - h + 13, RIGHT - LEFT, h, SAND);
    labelLines.forEach((l, i) => this.text(LEFT + 8, this.y - i * 13, l, 10, strong));
    this.text(RIGHT - 8, this.y, value, 10, true, strong ? TEAL : INK, 'right');
    subLines.forEach((l, i) => this.text(LEFT + 8, this.y - labelLines.length * 13 - i * 10 + 1, l, 8, false, MUTED));
    this.y -= h;
    if (!strong) this.line(LEFT, this.y + 9, RIGHT, this.y + 9);
  }
  callout(label: string, value: string) {
    const lines = this.wrap(value, RIGHT - LEFT - 24, 9.5);
    const h = 26 + lines.length * 13;
    this.ensure(h + 6);
    this.rect(LEFT, this.y - h + 14, RIGHT - LEFT, h, [0.93, 0.97, 0.96]);
    this.rect(LEFT, this.y - h + 14, 3, h, TEAL);
    this.text(LEFT + 12, this.y, label.toUpperCase(), 7.5, true, TEAL);
    lines.forEach((l, i) => this.text(LEFT + 12, this.y - 15 - i * 13, l, 9.5));
    this.y -= h + 8;
  }
  finish() {
    const total = this.pages.length;
    const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', '',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
    const kids: number[] = [];
    this.pages.forEach((commands, index) => {
      const pageNo = objects.length + 1; kids.push(pageNo);
      const footer = [`${rgb(LINE)} RG 0.6 w ${LEFT} 44 m ${RIGHT} 44 l S`,
        `BT /F1 7.5 Tf ${rgb(MUTED)} rg ${LEFT} 30 Td (${encode('Estimation indicative, non contractuelle. Seuls les devis des professionnels engagent un prix.')}) Tj ET`,
        `BT /F2 7.5 Tf ${rgb(MUTED)} rg ${(RIGHT - 40).toFixed(1)} 30 Td (${encode(`Page ${index + 1} / ${total}`)}) Tj ET`];
      const content = [...commands, ...footer].join('\n');
      objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageNo + 1} 0 R >>`);
      objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    });
    objects[1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    let body = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const offsets: number[] = [];
    objects.forEach((object, index) => { offsets.push(body.length); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
    const xref = body.length;
    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n `).join('\n')}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info << /Title (${encode('Simulation D.A.O. ' + this.reference)}) /Producer (D.A.O) >> >>\nstartxref\n${xref}\n%%EOF`;
    return Uint8Array.from(body, c => c.charCodeAt(0) & 0xff);
  }
}

const TIER_LABEL = { standard: 'Standard', confort: 'Confort', premium: 'Premium' } as const;
const RELEVANCE_TAG = { usual: '', verify: 'à confirmer', conditional: 'selon la situation', optional: 'facultatif' } as const;

export function renderSimulationPdf(input: { reference: string; firstName: string; createdAt: Date; answers: Answers; report: Report; publicUrl: string }) {
  const { report } = input;
  const date = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Tunis', dateStyle: 'long' }).format(input.createdAt);
  const doc = new Layout(input.reference, date);
  doc.h1(report.title);
  doc.y -= 2;
  doc.p(`Préparé pour ${input.firstName}. Rapport généré par le simulateur D.A.O. à partir de vos réponses, du référentiel BTP ${report.catalogVersion ?? 'publié'} et des indications de prix disponibles.`, 9.5, MUTED);
  doc.y -= 4;
  for (const line of report.summary) doc.p(`• ${line}`, 9.5);

  doc.h2('Coût indicatif');
  if (report.cost.status === 'unavailable') doc.callout('Coût', 'Aucun prix vérifié ne couvre encore ce projet : D.A.O. ne publie pas d’estimation non sourcée. Les professionnels vous répondront par devis.');
  else {
    doc.callout(`Fourchette ${report.cost.tierApplies ? `— gamme ${TIER_LABEL[report.cost.tier]}` : ''}${report.cost.status === 'partial' ? ' (partielle)' : ''}`,
      `${costRange(report.cost)}. Estimation indicative, non contractuelle.`);
    for (const l of report.cost.lines) doc.row(l.label, report.cost.perUnit ? costRange(report.cost) : range(l.min, l.max), `${l.basis} · source : ${l.sources.join(', ')}`);
    doc.row(report.cost.perUnit ? 'Prix unitaire' : 'Total indicatif', costRange(report.cost), undefined, true);
  }
  if (report.cost.unpriced.length) doc.p(`Postes à préciser sur devis : ${report.cost.unpriced.map(u => u.label).join(', ')}.`, 8.5, MUTED);
  for (const n of report.cost.notes) doc.p(n, 8.5, MUTED);

  doc.h2(`Complexité : ${report.complexity.label} (${report.complexity.level}/5)`);
  for (const f of report.complexity.factors) doc.bullet(f.label, f.detail);
  doc.p('Niveau indicatif calculé par les règles D.A.O. à partir de vos réponses.', 8.5, MUTED);

  doc.h2('Durée par phase');
  if (report.schedule.status === 'unavailable') doc.p(report.schedule.notes[0] ?? 'Durée indisponible.', 9.5, MUTED);
  else {
    for (const ph of report.schedule.phases) doc.row(ph.label, durationLabel(ph.minDays, ph.maxDays), `Début au plus tôt : ${ph.startMinDays ? `après ${durationLabel(ph.startMinDays, ph.startMaxDays)}` : 'au lancement'}`);
    doc.row('Durée totale indicative', durationLabel(report.schedule.totalMinDays, report.schedule.totalMaxDays), undefined, true);
    for (const n of report.schedule.notes) doc.p(n, 8.5, MUTED);
  }

  doc.h2('Lots et travaux retenus');
  for (const lot of report.lots.filter(l => l.selected)) {
    doc.ensure(30);
    doc.p(lot.label, 10.5, INK, true);
    for (const w of lot.works.filter(w => w.selected)) doc.p(`• ${w.label}${RELEVANCE_TAG[w.relevance] ? ` — ${RELEVANCE_TAG[w.relevance]}` : ''}`, 9, MUTED, false, 10);
    doc.y -= 4;
  }
  const suggestions = report.lots.flatMap(l => l.works.filter(w => !w.selected).map(w => w.label));
  if (suggestions.length) doc.p(`Suggestions non retenues : ${suggestions.join(', ')}.`, 8.5, MUTED);

  doc.h2('Points à vérifier');
  for (const c of report.checks) doc.bullet(c.title, c.detail, c.who);

  doc.h2('Sources des prix');
  if (!report.sources.length) doc.p('Aucune source de prix utilisée.', 9, MUTED);
  for (const s of report.sources) doc.bullet(`${s.title}`, `${s.publisher}${s.publishedOn ? `, publié le ${s.publishedOn}` : ''} · consulté le ${s.accessedOn}${s.uri ? ` · ${s.uri}` : ''}`);

  doc.h2('Et maintenant ?');
  doc.p(`Créez votre compte gratuit sur ${input.publicUrl} : votre simulation devient un brouillon de chantier découpé en lots, que vous complétez avant de recevoir des offres comparables de professionnels vérifiés.`, 9.5);
  return doc.finish();
}
