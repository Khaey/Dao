import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PDF_THEME, pdfTextWidth } from '../src/services/pdfTheme.js';
import { PdfLayout } from '../src/services/QuotePdfService.js';
import { renderEngineeringInspectionPdf } from '../src/services/EngineeringInspectionPdf.js';

test('every PDF takes its colours from the shared Deck theme, never from local values', () => {
  const files = [...readdirSync('src/services').filter(name => /Pdf(Service)?\.ts$/.test(name)).map(name => `src/services/${name}`), 'src/simulator/pdf.ts'];
  assert.ok(files.length >= 4, files.join());
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\[\s*[01]?\.\d+\s*,\s*[01]?\.\d+\s*,\s*[01]?\.\d+\s*\]/, `${file}: couleur locale`);
    if (/ re f| rg/.test(source)) assert.match(source, /pdfTheme\.js/, file);
    assert.doesNotMatch(source, /rect\([^;]*,\s*INK\)/, `${file}: aucun aplat noir`);
  }
  const [r, g, b] = PDF_THEME.orange; assert.ok(r > g && g > b, 'orange de la maquette');
  assert.equal(pdfTextWidth('0000', 10), 22.24);
});

test('no Deck PDF paints a dark block, table header included', () => {
  const layout = new PdfLayout('REF');
  layout.table([{ designation: 'Câble', unit: 'm', quantity: '1', unitPrice: '1', total: '1' }]);
  const dark = `${PDF_THEME.ink.join(' ')} rg\n`;
  assert.equal(new RegExp(`${dark.replace(/\./g, '\\.')}[\\d. ]+ re `).test(Buffer.from(layout.finish()).toString('latin1')), false);
});

test('inspection report shares the common layout and embeds its JPEG photos', () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 20, 0, 40, 1, 1, 0x11, 0, 0xff, 0xd9]);
  const report = (photos: Array<{ name: string; bytes: Uint8Array }>) => Buffer.from(renderEngineeringInspectionPdf({
    id: 'VT-01', projectId: 'P', mission: 'Structure', scope: 'Dalle', expertId: 'E', visitedAt: null, submittedAt: '2026-12-20T12:00:00Z', limits: null,
    findings: [{ position: 1, description: 'Aciers', method: 'Visuel', reference: null, result: 'to_check', observation: 'À revoir', location: null, files: ['a.jpg'], corrections: [] }], photos,
  })).toString('latin1');
  const pdf = report([{ name: 'a.jpg', bytes: jpeg }, { name: 'pas-un-jpeg', bytes: Uint8Array.from([1, 2]) }]);
  assert.match(pdf, /RAPPORT DE VISITE/); assert.match(pdf, /À contrôler/); assert.match(pdf, /ni réception juridique/);
  assert.match(pdf, /\/Width 40 \/Height 20 \/ColorSpace \/DeviceGray/); assert.match(pdf, /\/Im1 Do/);
  assert.ok(pdf.includes(Buffer.from(jpeg).toString('latin1'))); assert.doesNotMatch(pdf, /\/Im2/);
  assert.doesNotMatch(report([]), /XObject/);
});
