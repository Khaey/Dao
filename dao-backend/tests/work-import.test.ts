import test from 'node:test';
import assert from 'node:assert/strict';
import { IMPORT_MAX_LINES, importItems, parseWorkImport, splitLine } from '../src/work-import/parse.js';

const SUBS = [{ id: '11111111-1111-4111-8111-111111111111', title: 'Cuisine' }];

test('work import: spreadsheet paste with header, units, sub-lots and quoted cells', () => {
  const text = 'Ouvrage\tUnité\tSous-lot\n"Enduit, deux couches"\tm²\tcuisine\nPose carrelage\tm2\t\nPorte\tu\n';
  const p = parseWorkImport(text, SUBS);
  assert.equal(p.hasHeader, true); assert.equal(p.delimiter, '\t'); assert.equal(p.valid, 3); assert.equal(p.invalid, 0);
  assert.deepEqual(p.rows.map(r => [r.line, r.label, r.unitCode, r.subLotId]), [
    [2, 'Enduit, deux couches', 'm2', SUBS[0].id], [3, 'Pose carrelage', 'm2', null], [4, 'Porte', 'unit', null]]);
  assert.deepEqual(importItems(p)?.[0], { label: 'Enduit, deux couches', line: 2, unitCode: 'm2', subLotId: SUBS[0].id });
});

test('work import: unknown units and sub-lots are refused before any write, with the source line', () => {
  const p = parseWorkImport('Dalle;pouce\nMur;m3;Salon\nOk ok\n', SUBS);
  assert.equal(p.delimiter, ';'); assert.equal(p.hasHeader, false); assert.equal(p.invalid, 2);
  assert.match(p.rows[0].errors[0], /Unité inconnue « pouce »/); assert.match(p.rows[1].errors[0], /Sous-lot inconnu « Salon »/);
  assert.equal(importItems(p), null);
});

test('work import: empty, oversized and unsafe input is refused; no price or quantity column exists', () => {
  assert.equal(parseWorkImport('  \n', []).errors.length, 1);
  const big = Array.from({ length: IMPORT_MAX_LINES + 1 }, (_, i) => `Ouvrage ${i}`).join('\n');
  assert.match(parseWorkImport(big).errors[0], /limité à 500/); assert.equal(importItems(parseWorkImport(big)), null);
  assert.equal(parseWorkImport('<script>alert(1)</script>').invalid, 1);
  assert.equal(parseWorkImport('x\n').invalid, 1);
  assert.deepEqual(splitLine('a;"b;c";d', ';'), ['a', 'b;c', 'd']);
  assert.equal('price' in (importItems(parseWorkImport('Enduit mur\tm2\t12\n'))?.[0] ?? {}), false);
});
