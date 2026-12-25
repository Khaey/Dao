// Couleurs et mesures communes à tous les PDF de D.A.O. : maquette 5 « Deck » (sable, encre, orange), comme les écrans.
// Un nouveau PDF prend ses couleurs ici, jamais de valeur locale ; contrôlé par tests/pdf-theme.test.ts.
export type PdfRgb = [number, number, number];
const hex = (value: string): PdfRgb => [1, 3, 5].map(at => Math.round(parseInt(value.slice(at, at + 2), 16) / 255 * 1000) / 1000) as PdfRgb;
export const PDF_THEME = {
  ink: hex('#14211F'), muted: hex('#5F6663'), line: hex('#DDD2C4'), white: hex('#FFFFFF'),
  sand: hex('#F6ECE0'), paper: hex('#FBF8F4'), peach: hex('#FFE9D6'),
  orange: hex('#F26B1D'), /** Texte orange lisible sur fond clair. */ orangeDark: hex('#B84E0B'),
};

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
/** Largeur réelle d'un texte en Helvetica, pour un alignement à droite exact. */
export const pdfTextWidth = (s: string, size: number, bold = false) => [...s].reduce((sum, c) => sum + charWidth(c, bold), 0) * size / 1000;
