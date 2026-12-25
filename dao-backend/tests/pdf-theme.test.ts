import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PDF_THEME, pdfTextWidth } from '../src/services/pdfTheme.js';

test('every PDF takes its colours from the shared Deck theme, never from local values', () => {
  const files = [...readdirSync('src/services').filter(name => /Pdf(Service)?\.ts$/.test(name)).map(name => `src/services/${name}`), 'src/simulator/pdf.ts'];
  assert.ok(files.length >= 4, files.join());
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /\[\s*[01]?\.\d+\s*,\s*[01]?\.\d+\s*,\s*[01]?\.\d+\s*\]/, `${file}: couleur locale`);
    if (/ re f| rg/.test(source)) assert.match(source, /pdfTheme\.js/, file);
  }
  const [r, g, b] = PDF_THEME.orange; assert.ok(r > g && g > b, 'orange de la maquette');
  assert.equal(pdfTextWidth('0000', 10), 22.24);
});
