import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { columnName, readXlsx, writeXlsx, type Cell } from '../src/spreadsheet/xlsx.js';
import { previewReferentialImport, referentialSheets, type RefCatalog, type RefPrice } from '../src/work-import/referential.js';

const catalog: RefCatalog = {
  lots: [{ id: 'l1', label: 'Finitions', position: 1 }, { id: 'l2', label: 'Extérieur', position: 2 }],
  subLots: [{ id: 's1', lotId: 'l1', label: 'Sols et murs', position: 1 }, { id: 's2', lotId: 'l1', label: 'Divers', position: 2 }, { id: 's3', lotId: 'l2', label: 'Divers', position: 1 }],
  works: [{ id: 'w1', code: 'btp_work_tiling', subLotId: 's1', label: 'Carrelage et faïence', unitCode: 'm2', position: 1, active: true }, { id: 'w2', code: 'btp_work_repairs', subLotId: 's2', label: 'Raccords', unitCode: 'package', position: 1, active: true }],
  units: [{ code: 'm2', symbol: 'm²', active: true }, { code: 'unit', symbol: 'u', active: true }, { code: 'package', symbol: 'forfait', active: true }, { code: 'hour', symbol: 'h', active: true }],
};
const prices: RefPrice[] = [{ code: 'btp_work_tiling', unitCode: 'm2', label: 'Carrelage', conditions: 'Pose comprise', revision: 3, amount: 75000, min: 48000, max: 90000 },
  { code: 'dao_price_misc', unitCode: 'unit', label: 'Divers', conditions: 'Petits travaux', revision: 1, amount: 100000, min: 80000, max: 120000 }];
const exported = () => readXlsx(writeXlsx(referentialSheets(catalog, prices)));
const preview = (rows: Cell[][]) => previewReferentialImport(rows, catalog, prices);

test('xlsx: written workbooks read back unchanged, with accents, markup, numbers and gaps', async () => {
  const rows: Cell[][] = [['Ouvrage', 'Prix'], ['Dalle < 10 & "béton" \u2019', 12.345], [], [null, null, 'œuvre  double']];
  assert.deepEqual(await readXlsx(writeXlsx([{ name: 'A & B', rows }])), [rows[0], rows[1], [], rows[3]]);
  assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ['A', 'Z', 'AA', 'ZZ', 'AAA']);
});

test('xlsx: reads compressed files with shared strings, prefixes, rich text and a hidden first sheet', async () => {
  const files: Record<string, string> = {
    'xl/workbook.xml': '<x:workbook><x:sheets><x:sheet name="Caché" sheetId="1" state="hidden" r:id="rId1"/><x:sheet name="Prix" sheetId="2" r:id="rId2"/></x:sheets></x:workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId2"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Ouvrage</t></si><si/><si><r><t>Mur </t></r><r><rPr><b/></rPr><t>&#233;pais</t></r><rPh><t>non</t></rPh></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1"><v>9</v></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml': '<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" s="4"/></x:row><x:row r="3"><x:c r="A3" t="s"><x:v>2</x:v></x:c><x:c r="C3"><x:f>1+1</x:f><x:v>2</x:v></x:c></x:row></x:sheetData></x:worksheet>',
  };
  const local: Buffer[] = [], central: Buffer[] = []; let offset = 0;
  for (const [path, text] of Object.entries(files)) {
    const name = Buffer.from(path), data = deflateRawSync(Buffer.from(text)), a = Buffer.alloc(30), b = Buffer.alloc(46);
    a.writeUInt32LE(0x04034b50, 0); a.writeUInt16LE(8, 8); a.writeUInt32LE(data.length, 18); a.writeUInt16LE(name.length, 26);
    b.writeUInt32LE(0x02014b50, 0); b.writeUInt16LE(8, 10); b.writeUInt32LE(data.length, 20); b.writeUInt16LE(name.length, 28); b.writeUInt32LE(offset, 42);
    local.push(a, name, data); central.push(b, name); offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(offset, 16);
  assert.deepEqual(await readXlsx(new Uint8Array(Buffer.concat([...local, ...central, end]))), [['Ouvrage'], [], ['Mur épais', null, 2]]);
  for (const junk of [new Uint8Array(0), new TextEncoder().encode('Ouvrage;Prix\nMur;12'), new Uint8Array(400)]) await assert.rejects(readXlsx(junk), /Excel/);
});

test('referential import: an untouched export changes nothing', async () => {
  const p = preview(await exported());
  assert.equal(p.invalid, 0); assert.equal(p.payload, null); assert.deepEqual(p.lines.map(l => l.kind), ['same', 'same', 'same']);
});

test('referential import: prices, first prices, renames and new works', async () => {
  const rows = await exported();
  rows[1][5] = 90; rows[2][3] = 'Raccords et reprises'; rows[2][5] = '1 500,500'; rows[3][8] = 'Travaux divers';
  rows.push([null, 'Extérieur', 'divers', 'Œillets & crochets', 'U', 12], [null, null, 'Sols et murs', 'carrelage et faience', 'm2', 95]);
  assert.match(preview(rows).lines[4].errors[0], /Même ouvrage que la ligne 2/);
  rows.pop();
  const p = preview(rows);
  assert.equal(p.invalid, 0);
  assert.deepEqual(p.payload, {
    prices: [{ code: 'btp_work_tiling', expectedRevision: 3, amount: 90000, min: 58000, max: 108000, conditions: 'Pose comprise' }, { code: 'dao_price_misc', expectedRevision: 1, amount: 100000, min: 80000, max: 120000, conditions: 'Travaux divers' }],
    works: [{ id: 'w2', label: 'Raccords et reprises', price: { amount: 1500500, min: 1200000, max: 1801000, conditions: 'Sans précision' } },
      { subLotId: 's3', code: 'btp_work_oeillets_crochets', label: 'Œillets & crochets', unitCode: 'unit', price: { amount: 12000, min: 10000, max: 14000, conditions: 'Sans précision' } }],
  });
  assert.equal(p.lines[0].percent, 20); assert.equal(p.lines[1].rename, 'Raccords');
});

test('referential import: a file without codes matches existing works by name', () => {
  const p = preview([['Ma liste'], ['Désignation', 'Unité', 'P.U.'], ['CARRELAGE et Faience', 'm2', 80]]);
  assert.equal(p.payload?.prices[0].amount, 80000); assert.equal(p.payload?.works.length, 0);
});

test('referential import: every mistake is explained and blocks the whole file', async () => {
  const cases: Array<[Cell[], RegExp]> = [
    [['btp_work_inconnu', null, 'Sols et murs', 'X mur', 'm²'], /Code inconnu/], [[null, null, 'Toit', 'Tuiles', 'm²'], /Sous-lot inconnu/], [[null, null, 'Divers', 'Tuiles', 'm²'], /plusieurs lots/],
    [[null, null, null, 'Tuiles', 'm²'], /Sous-lot obligatoire/], [[null, null, 'Sols et murs', 'Tuiles', 'pouce'], /Unité inconnue/], [[null, null, 'Sols et murs', 'Tuiles', null], /Unité obligatoire/],
    [['btp_work_tiling', null, null, 'Carrelage et faïence', 'u'], /unité d’un ouvrage ne change pas/], [['btp_work_tiling', 'Finitions', 'Divers', 'Carrelage et faïence'], /ne change pas de sous-lot/],
    [['btp_work_tiling', null, null, 'Carrelage et faïence', null, 'gratuit'], /nombre positif/], [['btp_work_tiling', null, null, 'Carrelage et faïence', null, 0], /nombre positif/], [['btp_work_tiling', null, null, 'Carrelage et faïence', null, null, 10], /Prix moyen manquant/],
    [['btp_work_tiling', null, null, 'Carrelage et faïence', null, 75, 80, 90], /entre le minimum/], [[null, null, 'Sols et murs', 'Nettoyage', 'h', 20], /Pas de prix possible/], [[null, null, 'Sols et murs', '<b>x</b>', 'm²'], /interdits/], [['dao_price_misc', null, null, 'Autre'], /nom de cette ligne/],
  ];
  const head = (await exported())[0];
  for (const [row, expected] of cases) { const p = preview([head, row]); assert.match(p.lines[0].errors.join(' '), expected); assert.equal(p.payload, null); }
  assert.match(preview([['Prix'], [1]]).errors[0], /Colonne « Ouvrage »/); assert.match(preview([head]).errors[0], /Aucune ligne/);
  assert.match(preview([head, ...Array.from({ length: 501 }, (): Cell[] => ['x'])]).errors[0], /500 au maximum/);
});
