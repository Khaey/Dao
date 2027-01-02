import test from 'node:test';
import assert from 'node:assert/strict';
import { proofLevel, proofTone, PROOF_LEVEL_LABELS } from '../src/project-journey/proof-level.js';

test('#619 C4 : déclaré sans justificatif, photographié avec justificatif', () => {
  assert.deepEqual(proofLevel({ evidenceCount: 0 }), { level: 'declared', contested: false });
  assert.deepEqual(proofLevel({ evidenceCount: 2 }), { level: 'photographed', contested: false });
  assert.equal(PROOF_LEVEL_LABELS.photographed, 'Photographié');
  assert.deepEqual(proofLevel({ evidenceCount: 0, observations: ['progress_confirmed'] }), { level: 'declared', contested: false }, 'an agreement is not a technical inspection or legal receipt');
});

test('#619 C4 : constaté par validation technique Client ou contrôle ; simple prise de connaissance insuffisante', () => {
  assert.equal(proofLevel({ evidenceCount: 1, observations: ['acknowledged'] }).level, 'photographed');
  assert.equal(proofLevel({ evidenceCount: 0, observations: ['technical_validated'] }).level, 'observed');
  assert.equal(proofLevel({ evidenceCount: 1, technicalControlPassed: true }).level, 'observed');
});

test('#619 C4 : accepté seulement par la réception technique ; une contestation reste visible', () => {
  assert.equal(proofLevel({ evidenceCount: 0, receptionAccepted: true }).level, 'accepted');
  const disputed = proofLevel({ evidenceCount: 3, observations: ['disputed'] });
  assert.deepEqual(disputed, { level: 'photographed', contested: true });
  assert.equal(proofTone(disputed), 'problem');
  assert.equal(proofTone({ level: 'accepted', contested: false }), 'success');
});
