// Lecture et écriture de tableaux Excel (.xlsx) sans dépendance : un .xlsx est un ZIP de fichiers XML.
// Volontairement limité à des tableaux simples (textes et nombres de la première feuille), dans le navigateur comme dans Node.
export type Cell = string | number | null;
export type SheetInput = { name: string; rows: Cell[][]; widths?: number[]; /** Colonnes en format monétaire. */ numbers?: number[];
  /** Listes déroulantes : colonne → plage d'une autre feuille, ex. `Listes!$A$2:$A$20`. */ lists?: Record<number, string> };
export class XlsxError extends Error {}

const MAX_PART = 20_000_000;
const encoder = new TextEncoder(), decoder = new TextDecoder();
const escape = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unescape = (value: string) => value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (all, hex, dec, name) => {
  if (name) return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()];
  const code = parseInt(hex ?? dec, hex ? 16 : 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});
/** 0 → A, 26 → AA. */
export const columnName = (index: number): string => (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + index % 26);
const columnIndex = (ref: string) => [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

// ---- ZIP
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (data: Uint8Array) => { let c = 0xffffffff; for (const byte of data) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files: Array<[string, string]>): Uint8Array {
  const local: Uint8Array[] = [], central: Uint8Array[] = []; let offset = 0;
  const push = (list: Uint8Array[], fields: Array<[size: 2 | 4, value: number]>, ...tail: Uint8Array[]) => {
    const head = new Uint8Array(fields.reduce((n, [size]) => n + size, 0)), view = new DataView(head.buffer); let at = 0;
    for (const [size, value] of fields) { if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true); at += size; }
    list.push(head, ...tail);
    return head.length + tail.reduce((n, part) => n + part.length, 0);
  };
  for (const [path, text] of files) {
    const name = encoder.encode(path), data = encoder.encode(text), crc = crc32(data);
    // Date fixe (01/01/2026), sans compression : fichiers petits et reproductibles.
    const common: Array<[2 | 4, number]> = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x5c21], [4, crc], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    push(central, [[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]], name);
    offset += push(local, [[4, 0x04034b50], ...common], name, data);
  }
  const size = central.reduce((n, part) => n + part.length, 0);
  push(central, [[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]]);
  const all = [...local, ...central], out = new Uint8Array(all.reduce((n, part) => n + part.length, 0)); let at = 0;
  for (const part of all) { out.set(part, at); at += part.length; }
  return out;
}
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_PART) { await reader.cancel(); throw new XlsxError('Fichier Excel trop volumineux.'); }
    parts.push(value);
  }
  const out = new Uint8Array(size); let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
function unzip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new XlsxError('Ce fichier n’est pas un classeur Excel (.xlsx).');
  const entries = new Map<string, () => Promise<string>>(); let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new XlsxError('Fichier Excel illisible.');
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), nameLength = view.getUint16(at + 28, true), start = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, async () => {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true), data = bytes.slice(from, from + size);
      if (method !== 0 && method !== 8) throw new XlsxError('Fichier Excel illisible.');
      return decoder.decode(method === 8 ? await inflate(data) : data);
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

// ---- Lecture
const attribute = (tag: string, name: string) => { const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag); return m ? unescape(m[1]) : null; };
/** Textes `<t>` d'un élément, sans l'annotation phonétique `<rPh>`. */
const texts = (xml: string) => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => unescape(m[1])).join('');
/** Lignes de la première feuille visible ; une ligne vide reste présente pour garder les numéros d'Excel. */
export async function readXlsx(input: ArrayBuffer | Uint8Array, limits = { rows: 5000, columns: 60 }): Promise<Cell[][]> {
  try {
    const files = unzip(input instanceof Uint8Array ? input : new Uint8Array(input));
    const part = async (path: string) => { const read = files.get(path); return read ? read() : null; };
    const workbook = await part('xl/workbook.xml'), relations = await part('xl/_rels/workbook.xml.rels');
    if (!workbook || !relations) throw new XlsxError('Ce fichier n’est pas un classeur Excel (.xlsx).');
    const sheets = [...workbook.matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)].map(m => m[1]);
    const id = attribute(sheets.find(s => !/state="(?:hidden|veryHidden)"/.test(s)) ?? '', '\\w+:id');
    const target = [...relations.matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)].map(m => m[1]).filter(r => attribute(r, 'Id') === id).map(r => attribute(r, 'Target'))[0];
    const sheet = target ? await part(target.startsWith('/') ? target.slice(1) : `xl/${target}`) : null;
    if (sheet == null) throw new XlsxError('Aucune feuille lisible dans ce fichier Excel.');
    const shared = [...((await part('xl/sharedStrings.xml')) ?? '').matchAll(/<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map(m => texts(m[1] ?? ''));
    const rows: Cell[][] = [];
    for (const row of sheet.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      const cells: Cell[] = [];
      for (const cell of (row[2] ?? '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = /^[A-Z]{1,3}/.exec(attribute(cell[1], 'r') ?? ''), column = ref ? columnIndex(ref[0]) : cells.length;
        if (column >= limits.columns || cell[2] == null) continue;
        const type = attribute(cell[1], 't'), raw = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(cell[2])?.[1];
        let value: Cell = null;
        if (type === 'inlineStr') value = texts(cell[2]);
        else if (raw != null) value = type === 's' ? shared[Number(raw)] ?? '' : type === 'str' || type === 'e' || type === 'd' ? unescape(raw) : Number.isFinite(Number(raw)) ? Number(raw) : unescape(raw);
        while (cells.length < column) cells.push(null);
        cells[column] = value;
      }
      const number = Number(attribute(row[1], 'r')) || rows.length + 1;
      if (!cells.some(c => c != null && c !== '')) continue;
      if (number > limits.rows) throw new XlsxError(`Trop de lignes : ${limits.rows} au maximum.`);
      while (rows.length < number - 1) rows.push([]);
      rows[number - 1] = cells;
    }
    return rows;
  } catch (error) {
    if (error instanceof XlsxError) throw error;
    throw new XlsxError('Fichier Excel illisible. Enregistrez-le au format .xlsx, puis réessayez.');
  }
}

// ---- Écriture
/** Première ligne de chaque feuille = en-tête en gras, figé. */
export function writeXlsx(sheets: SheetInput[]): Uint8Array {
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', pack = 'http://schemas.openxmlformats.org/package/2006';
  const sheet = (s: SheetInput) => {
    const rows = s.rows.map((cells, y) => `<row r="${y + 1}">${cells.map((value, x) => value == null || value === '' ? '' : typeof value === 'number'
      ? `<c r="${columnName(x)}${y + 1}"${s.numbers?.includes(x) ? ' s="2"' : ''}><v>${value}</v></c>`
      : `<c r="${columnName(x)}${y + 1}" t="inlineStr"${y === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${escape(value)}</t></is></c>`).join('')}</row>`).join('');
    const lists = Object.entries(s.lists ?? {});
    return `${xml}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + (s.widths ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '') + `<sheetData>${rows}</sheetData>`
      + (lists.length ? `<dataValidations count="${lists.length}">${lists.map(([x, range]) => `<dataValidation type="list" allowBlank="1" sqref="${columnName(Number(x))}2:${columnName(Number(x))}1000"><formula1>${escape(range)}</formula1></dataValidation>`).join('')}</dataValidations>` : '') + '</worksheet>';
  };
  return zip([
    ['[Content_Types].xml', `${xml}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${xml}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${xml}<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${sheets.map((s, i) => `<sheet name="${escape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${xml}<Relationships xmlns="${pack}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${office}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${office}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${xml}<styleSheet xmlns="${main}"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.###"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheet(s)]),
  ]);
}
