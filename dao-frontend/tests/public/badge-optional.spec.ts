import { expect, test } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// #395 — Le badge est facultatif : API simulée (la règle d'accès est prouvée en base et en E2E).
const pub = '40000000-0000-4000-8000-000000000001', project = '40000000-0000-4000-8000-000000000002';
const pros = ['50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002'];

test('le Client distingue une offre d’un professionnel vérifié et non vérifié', async ({ page }) => {
  const table: Record<string, unknown> = {
    publications: { id: pub, project_id: project, safe_title: 'Salle de bains', safe_description: 'Rénovation complète', visibility: 'public', status: 'published' },
    publication_requests: [{ id: 'pr', request_version_id: 'rv', safe_title: 'Carrelage', safe_scope: 'Sol et murs', trade_id: 't', technical_scope: [] }],
    projects: { client_id: '10000000-0000-4000-8000-000000000001' },
    bids: pros.map((contractor_id, i) => ({ id: `b${i}`, contractor_id })),
    bid_versions: pros.map((_, i) => ({ id: `v${i}`, bid_id: `b${i}`, version_no: 1, submitted_at: '2026-12-20T10:00:00Z', status: 'submitted', validity: 'current', publication_id: pub })),
    bid_items: pros.map((_, i) => ({ id: `i${i}`, bid_version_id: `v${i}`, request_id: 'r', request_version_id: 'rv', price_millimes: 8_500_000 + i * 700_000, duration_days: 12 - i, inclusions: 'Fourniture et pose', exclusions: null })),
    'rpc/my_effective_settings': { settings: {} },
    'rpc/publication_verified_contractors': [pros[1]],
    'rpc/publication_lot_availability': [{ publication_request_id: 'pr', request_id: 'r', status: 'open' }],
  };
  await page.route('**/rest/v1/**', route => {
    const name = new URL(route.request().url()).pathname.replace('/rest/v1/', '');
    return route.fulfill({ json: table[name] ?? [] });
  });
  await page.route('**/api/professionals?*', route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('view') === 'public' && query.get('id') === pros[1] && query.get('preview') === 'false') {
      return route.fulfill({ json: { data: { id: pros[1], name: 'Fiche publiée', preview: false, verification_status: 'verified' } } });
    }
    return route.fulfill({ status: 403, json: { error: 'Fiche non publiée ou non autorisée' } });
  });
  await signIn(page, 'client', 'Leïla');
  await page.goto(`/app/publications/${pub}`);
  const cards = page.getByTestId('offer-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Non vérifié par D.A.O.');
  await expect(cards.nth(0).getByRole('link', { name: 'Consulter la fiche professionnelle' })).toHaveCount(0);
  await expect(cards.nth(1)).toContainText('Vérifié par D.A.O.');
  await expect(cards.nth(1)).not.toContainText('Non vérifié');
  await expect(cards.nth(1).getByRole('link', { name: 'Consulter la fiche professionnelle' })).toBeVisible();
  await noSideScroll(page);
});

for (const [status, blocked] of [['pending', false], ['suspended', true]] as const) {
  test(`l’Artisan ${status === 'pending' ? 'sans badge n’a aucun avertissement' : 'suspendu est prévenu'}`, async ({ page }) => {
    await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
    await page.route('**/rest/v1/contractor_profiles**', route => route.fulfill({ json: { id: pros[0], business_name: 'Atelier Essai', public_trade_name: 'Atelier Essai', verification_status: status } }));
    await signIn(page, 'contractor', 'Sami');
    await page.goto('/app/artisan');
    await expect(page.getByRole('heading', { name: 'DAO disponibles' })).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: 'Mon profil professionnel' })).toHaveCount(blocked ? 1 : 0);
  });
}
