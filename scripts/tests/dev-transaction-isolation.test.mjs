import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
const specs=[
  'dao-frontend/tests/dev-recette/metres-execution-gestionnaire.spec.ts',
  'dao-frontend/tests/dev-recette/perimetre-587.spec.ts',
  'dao-frontend/tests/dev-recette/btp-takeoffs.spec.ts',
];
test('transactional DEV recipes neither pass values across tests nor hardcode historic UUIDs',()=>{
  for(const path of specs){
    const text=fs.readFileSync(path,'utf8');
    assert.doesNotMatch(text,/test\.describe\.configure\s*\(\s*\{\s*mode\s*:\s*["']serial/);
    assert.doesNotMatch(text,/\b[A-Fa-f0-9]{8}-(?:[A-Fa-f0-9]{4}-){3}[A-Fa-f0-9]{12}\b/);
    assert.doesNotMatch(text,/\b(handoff|writeFileSync|readFileSync)\s*\(/);
    assert.match(text,/syntheticLabel\(/);
    assert.match(text,/\(test, ne pas traiter\)/);
    assert.match(text,/resolveOwnedFixture\(/);
    assert.match(text,/RECETTE/);
  }
});
test('transactional cases remain a MANUAL-only suite, not in automatic read-only specs',()=>{
  const workflow=fs.readFileSync('.github/workflows/dev-recette.yml','utf8');
  assert.match(workflow,/tests\/dev-recette\/smoke\.spec\.ts tests\/dev-recette\/referentiel-599\.spec\.ts/);
  for(const path of specs)assert.equal(workflow.includes(path),false);
});

test('shared transaction helper generates unique labels and resolves only an owned RECETTE project',()=>{
  const helper=fs.readFileSync('dao-frontend/tests/dev-recette/transaction-fixtures.ts','utf8');
  assert.match(helper,/randomUUID\(\)/);
  assert.match(helper,/getByRole\("link"/);
  assert.match(helper,/test, ne pas traiter/);
  assert.doesNotMatch(helper,/\b[A-Fa-f0-9]{8}-(?:[A-Fa-f0-9]{4}-){3}[A-Fa-f0-9]{12}\b/);
});
