import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * #629 T4 — the factual legacy inventory is an AUDIT, never a migration seed.
 * This static guard makes accidental target IDs or fabricated licence assertions
 * visible in CI, while preserving all historical rates and their revisions.
 */
test('#629 T4 legacy prices remain historical-only, never silently mapped to canonical rates', () => {
  const snapshot = JSON.parse(readFileSync(
    new URL('../../../docs/btp-price-legacy-audit-629.json', import.meta.url), 'utf8',
  ));
  assert.equal(snapshot.schemaVersion, 'dao.btp.price.legacy-audit.v1');
  assert.equal(snapshot.status, 'historical_only');
  assert.equal(snapshot.scope.measure, 'cost');
  assert.equal(snapshot.scope.total, 22);
  assert.equal(snapshot.scope.construction, 15);
  assert.equal(snapshot.scope.renovation, 7);
  assert.equal(snapshot.entries.length, 22);
  assert.equal(new Set(snapshot.entries.map((entry: any) => entry.legacyCode)).size, 22);
  assert.deepEqual([...snapshot.entries.map((entry: any) => entry.legacyCode)].sort(),
    snapshot.entries.map((entry: any) => entry.legacyCode), 'Snapshot is ordered deterministically');
  for (const entry of snapshot.entries) {
    assert.match(entry.legacyCode, /^cost\.(construction|renovation)\.[a-z0-9._-]+$/);
    assert.ok(entry.sourceCode && /^[a-z0-9._-]+$/.test(entry.sourceCode));
    assert.equal(entry.sourceKind, 'market_survey');
    assert.equal(entry.legacyRevision, 1);
    assert.equal(entry.legacyStatus, 'verified');
    assert.equal(entry.decision, 'historical_only');
    assert.equal(entry.canonicalItemId, null);
    assert.equal(entry.canonicalRevision, null);
    assert.ok(typeof entry.reason === 'string' && entry.reason.length > 10);
  }
  assert.equal(snapshot.entries.filter((entry: any) => entry.projectKind === 'construction').length, 15);
  assert.equal(snapshot.entries.filter((entry: any) => entry.projectKind === 'renovation').length, 7);
  assert.equal(snapshot.entries.filter((entry: any) => entry.basis === 'share_bp').length, 7);
  assert.ok(snapshot.policy.includes('NO_AUTO_IMPORT'));
  assert.ok(snapshot.requirementsBeforeAnyFutureMapping.length >= 4);
});
