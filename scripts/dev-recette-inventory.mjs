#!/usr/bin/env node
// Deterministic contract for the automatic, read-only DEV smoke.
// Playwright --list is the executable inventory. Do not equate >=20 with completeness.
import fs from 'node:fs';

const required = [
  'Admin : tableau de bord',
  'Client A : tableau de bord',
  'Client B : tableau de bord',
  'Artisan A : tableau de bord',
  'Artisan B : tableau de bord',
  'Gestionnaire : tableau de bord',
  'Admin : Utilisateurs & rôles accessible',
  'Client B : administration refusée',
  'Artisan A : administration refusée',
  'Anonyme : API protégées en 401 et page chantier vers la connexion',
  'Villa R+1 à Sousse, 180 m², isolation envisagée',
  'Appartement, rénovation de la salle de bains',
  'Fuite ponctuelle, intervention à préciser',
];
export const requiredNames = required;
export function validateInventory(output) {
  const match = output.match(/^Total: (\d+) tests? in \d+ files?$/m);
  if (!match) throw new Error('Playwright total absent');
  const found = new Map();
  for (const line of output.split('\n')) {
    // Playwright --list: [desktop] › tests/dev-recette/smoke.spec.ts:12:3 › title
    const m = line.match(/^\s*\[(desktop|mobile)\]\s*›\s*.*?\.spec\.ts:\d+:\d+\s*›\s*(.+?)\s*$/);
    if (!m) continue;
    const key = m[1] + '::' + m[2];
    found.set(key, (found.get(key) || 0) + 1);
  }
  const expected = new Set(['desktop', 'mobile'].flatMap(device => required.map(title => device + '::' + title)));
  const missing = [...expected].filter(key => found.get(key) !== 1);
  const extra = [...found.keys()].filter(key => !expected.has(key) || found.get(key) !== 1);
  if (Number(match[1]) !== expected.size || found.size !== expected.size || missing.length || extra.length) {
    throw new Error('Smoke inventory mismatch: expected=' + expected.size + ' listed=' + match[1] +
      ' unique=' + found.size + ' missing=' + JSON.stringify(missing) + ' extra=' + JSON.stringify(extra));
  }
  return expected.size;
}
if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  try {
    const n = validateInventory(fs.readFileSync(process.argv[2], 'utf8'));
    console.log('Verified exact automatic DEV smoke: ' + n + ' tests (13 scenarios x desktop/mobile).');
  } catch (error) {
    console.error('::error::' + error.message);
    process.exitCode = 1;
  }
}
