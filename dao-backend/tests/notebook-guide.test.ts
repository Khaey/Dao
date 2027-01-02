import assert from 'node:assert/strict';
import test from 'node:test';
import { notebookGuide } from '../src/project-journey/notebook-guide.js';

const base = { role: 'client' as const, invitations: [], lots: [{ status: 'open' }], offers: [],
  eligibleRequestIds: [], reviews: [], consultation: [], versionStatus: 'draft', now: 1000 };

test('carnet privé : garder le suivi personnel et n’inviter ni publier par défaut', () => {
  assert.match(notebookGuide(base).text, /garder pour vous/);
  assert.equal(notebookGuide({ ...base, invitations: [{ status: 'pending', expires_at: '2099-01-01', claim: { approved: false } }] }).target, 'artisans');
  assert.match(notebookGuide({ ...base, invitations: [{ status: 'pending', expires_at: '2099-01-01', claim: { approved: true } }] }).text, /terminer son rattachement/);
  assert.equal(notebookGuide({ ...base, invitations: [{ status: 'accepted', expires_at: null, claim: null }] }).target, 'lots');
  assert.equal(notebookGuide({ ...base, offers: [{ can_accept: true, awarded: false, status: 'submitted', request_id: 'r' }] }).target, 'offers');
  assert.equal(notebookGuide({ ...base, lots: [{ status: 'awarded' }] }).target, 'followup');
});

test('carnet mixte et Artisan : actions explicites, sans confondre offre et accord', () => {
  assert.equal(notebookGuide({ ...base, consultation: [{ status: 'open', published: false }] }).target, 'consultation');
  assert.equal(notebookGuide({ ...base, consultation: [{ status: 'open', published: true }] }).target, 'artisans');
  assert.equal(notebookGuide({ ...base, consultation: [{ status: 'open', published: false }],
    offers: [{ can_accept: false, awarded: true, status: 'submitted', request_id: 'r' }] }).target, 'followup');
  const artisan = { ...base, role: 'contractor' as const, eligibleRequestIds: ['r'] };
  assert.equal(notebookGuide(artisan).target, 'offers');
  assert.equal(notebookGuide({ ...artisan, reviews: [{ decision: null, superseded: false }] }).target, 'reviews');
  assert.match(notebookGuide({ ...artisan, offers: [{ can_accept: false, awarded: false, status: 'submitted', request_id: 'r' }] }).text, /Client doit/);
});
