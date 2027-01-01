import assert from 'node:assert/strict';
import test from 'node:test';
import { privateGuide, type PrivateOfferView } from '../src/project-journey/private-guide.js';

const offers: PrivateOfferView = { viewer_role: 'client', eligible_lots: [], offers: [] };
const base = { origin: 'client_existing_team', projectStatus: 'draft', completed: false, role: 'client' as const,
  lots: [{ status: 'open', contractor_member_id: 'm1' }], invitations: [], offers, offerState: 'ready' as const, now: 1000 };

test('circuit privé : invitation, offre, attribution sans publication et clôture', () => {
  assert.equal(privateGuide({ ...base, invitations: [{ expected_role: 'contractor', status: 'pending', expires_at: '2099-01-01' }] })?.action, 'team');
  assert.match(privateGuide(base)!.text, /aucun DAO n’est obligatoire/);
  const submitted = { ...offers, offers: [{ request_id: 'r1', awarded: false, can_accept: true, status: 'submitted' }] };
  assert.equal(privateGuide({ ...base, offers: submitted })?.action, 'offers');
  assert.equal(privateGuide({ ...base, offers: { ...offers, offers: [{ request_id: 'r1', awarded: true, can_accept: false, status: 'submitted' }] } })?.action, 'followup');
  assert.equal(privateGuide({ ...base, lots: [{ status: 'awarded' }] })?.action, 'followup');
  assert.equal(privateGuide({ ...base, completed: true })?.action, null);
});

test('artisan : ne pas redemander une offre déjà envoyée, ni promettre une action sans lecture', () => {
  const artisan = { ...base, role: 'contractor' as const, memberId: 'm1' };
  const view: PrivateOfferView = { viewer_role: 'contractor', eligible_lots: [{ request_id: 'r1', title: 'Lot' }], offers: [] };
  assert.equal(privateGuide({ ...artisan, offers: view })?.action, 'offers');
  view.offers.push({ request_id: 'r1', awarded: false, can_accept: false, status: 'submitted' });
  assert.match(privateGuide({ ...artisan, offers: view })!.text, /est envoyée/);
  view.offers[0].awarded = true;
  view.eligible_lots = []; // Un lot attribué n’est plus éligible à une offre.
  assert.equal(privateGuide({ ...artisan, offers: view })?.action, 'followup');
  view.eligible_lots.push({ request_id: 'r2', title: 'Second lot' });
  assert.equal(privateGuide({ ...artisan, offers: view })?.action, 'offers');
  assert.equal(privateGuide({ ...artisan, offers: null, offerState: 'error' })?.action, 'retry');
  assert.equal(privateGuide({ ...artisan, offers: null, offerState: 'loading' })?.action, null);
  assert.equal(privateGuide({ ...base, origin: 'client_marketplace' }), null);
  assert.equal(privateGuide({ ...base, projectStatus: 'archived' }), null);
});
