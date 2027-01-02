import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// #915, règle d'Ahmed (25/12/2026) : l'usage simple reste simple ; les options sont repliées, jamais retirées.
const project = '00000000-0000-4000-8000-0000000000e1';
const award = (n: number) => `00000000-0000-4000-a000-0000000000a${n}`;
const shot = async (page: Page, name: string) => { await noSideScroll(page); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` }); };
const profile = { id: '30000000-0000-4000-8000-000000000001', business_name: 'Atelier Essai', public_trade_name: 'Atelier Essai', verification_status: 'pending', public_identity_status: 'draft', public_presentation: 'Plomberie et sanitaires.', contractor_type: 'artisan' };
const milestone = { key: 'm1', title: 'Fin des réseaux', status: 'planned', targetDate: '2027-02-10', eventId: 'e1', at: '2026-12-25T10:00:00Z' };
const lot = (n: number, title: string, milestones: object[]) => ({
  requestId: `00000000-0000-4000-8000-0000000000f${n}`, requestVersionId: null, title, scope: null, status: 'awarded',
  award: { awardId: award(n).replace('a000', 'f000'), awardItemId: award(n), contractorId: 'c1', contractorName: 'Atelier Essai' },
  permissions: { canRead: true, canPrepareChange: false, canDeclareProgress: true, canReviewProgress: false, canAcceptEngagingChange: false, canEditActivities: false },
  dates: { proposed: null, agreed: null, plan: null, observed: null }, progress: null, quantities: [],
  officialSubLots: [], executionSubLots: [], milestones, dependencies: [], modalities: null,
});

test.beforeEach(async ({ page }) => {
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/contractor_profiles**', route => route.fulfill({ json: profile }));
  await page.route('**/rest/v1/projects**', route => route.fulfill({ json: { client_id: 'autre' } }));
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'indisponible' } }));
  await page.route('**/api/notifications?**', route => route.fulfill({ json: { data: { rows: [], workspace: 'contractor', unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/professionals**', route => route.fulfill({ json: { data: { admin: false, areas: [], portfolio: [], files: [], profile, details: { review_status: 'draft', revision: 1, city: 'Sousse' } } } }));
  await page.route(/\/api\/projects\/execution\?/, route => route.fulfill({ json: { data: { project_id: project, can_observe: false, lots: [], next_cursor: null, events: [] } } }));
  await page.route(/\/api\/projects\/native-execution\?/, route => route.fulfill({ json: { data: {
    schemaVersion: 1, projectId: project, generatedAt: '2026-12-25T10:00:00Z', viewer: { workspace: 'contractor' }, sourceRevisions: { plan: 1, executionCursor: null }, page: { limit: 50, nextCursor: null },
    lots: [lot(1, 'Plomberie', [milestone]), lot(2, 'Carrelage', [])], agreementsByAward: [], activities: { supported: true, items: [], truncated: false }, dependencies: [], changeProposals: [], changeProposalsTruncated: false, forecast: null,
  } } }));
  await page.route(/\/work-situations(\?|$)/, route => route.fulfill({ json: { data: { projectId: project, items: [], hasMore: false } } }));
  await page.route(/\/quality/, route => route.fulfill({ json: { data: { items: [], hasMore: false } } }));
  await signIn(page, 'contractor', 'Sami');
});

test('dossier Artisan : il sait tout de suite qu’il peut faire des offres', async ({ page }) => {
  await page.goto('/app/artisan/profile');
  await expect(page.getByTestId('bid-readiness')).toContainText('Vous pouvez faire des offres');
  await expect(page.getByRole('link', { name: 'Voir les chantiers ouverts' })).toBeInViewport();
  await expect(page.getByRole('heading', { name: /Améliorer ma fiche/ })).toContainText('facultatif');
  await shot(page, '9-dossier');
});

test('suivi : l’avancement d’abord, chaque option sur une ligne', async ({ page, isMobile }) => {
  await page.goto(`/app/native-execution/${project}`);
  const declare = page.getByRole('button', { name: 'Déclarer l’avancement' });
  await expect(declare).toBeInViewport();
  const tabs = page.getByRole('navigation', { name: 'Sections du suivi' });
  await shot(page, '10-suivi');
  if (isMobile) {
    await expect(tabs.getByRole('button', { name: 'Plus' })).toHaveCount(0);
    const conditions = tabs.getByRole('button', { name: 'Conditions' });
    await conditions.scrollIntoViewIfNeeded();
    await expect(conditions).toBeInViewport();
    await expect(tabs.getByRole('button', { name: 'Modifications des travaux' })).toBeVisible();
    await tabs.getByRole('button', { name: 'Lots et planning' }).focus();
  } else {
    await expect(tabs.getByRole('button', { name: 'Conditions' })).toHaveCount(0);
    await tabs.getByRole('button', { name: 'Plus' }).click();
    await expect(tabs.getByRole('button', { name: 'Conditions' })).toBeVisible();
    await expect(tabs.getByRole('button', { name: 'Modifications des travaux' })).toBeVisible();
  }

  // Une option déjà utilisée s'ouvre seule ; les autres restent sur une ligne.
  await page.getByRole('button', { name: 'Options', exact: true }).first().click();
  const option = (name: string) => page.locator('details').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await expect(option('Jalons')).toHaveAttribute('open', '');
  await expect(option('Dépendances')).not.toHaveAttribute('open', '');
  await expect(option('Activités et sous-lots après attribution')).not.toHaveAttribute('open', '');
  await page.getByRole('heading', { name: 'Options : Plomberie' }).evaluate(node => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 90));
  await shot(page, '11-options');
  await declare.first().click();
  await expect(page).toHaveURL(/section=journal/);
});
