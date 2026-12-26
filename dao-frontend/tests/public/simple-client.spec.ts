import { expect, test, type Page } from '@playwright/test';

// #915, décision d'Ahmed (25/12/2026) : premier lot créé avec le chantier, une seule prochaine étape, menu court au départ.
const id = '20000000-0000-4000-8000-000000000001';
const userId = '10000000-0000-4000-8000-000000000001';
const shot = async (page: Page, name: string, fullPage = true) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage }); };

async function signIn(page: Page, state: { lots: boolean; dates: boolean; started?: boolean }) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'client@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  const posts: any[] = [];
  const member = { id: 'm1', user_id: userId, name: 'Client Essai', participation_role: 'client', status: 'accepted', created_at: '2026-01-01T00:00:00Z' };
  await page.route('**/api/**', route => {
    const request = route.request();
    if (request.url().includes('/api/projects/team')) return route.fulfill({ json: { data: { members: [member], invitations: [], events: [], is_client: true, can_prepare: true, can_view_private_details: true } } });
    if (request.url().includes('/api/projects/work-items')) return route.fulfill({ json: { data: { lots: [], canEdit: true } } });
    if (request.url().endsWith('/api/projects') && request.method() === 'POST') {
      posts.push(request.postDataJSON());
      // Première tentative coupée : la seconde doit porter le même identifiant.
      return posts.length === 1 ? route.abort('failed') : route.fulfill({ json: { data: { id: posts.at(-1).creation_id, created: true, lots: 1 } } });
    }
    return route.fulfill({ status: 503, json: { error: 'indisponible' } });
  });
  const dates = state.dates ? { desired_start_date: '2027-02-01', desired_end_date: '2027-03-01' } : {};
  await page.route('**/rest/v1/**', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop()!;
    const one = route.request().headers()['accept']?.includes('vnd.pgrst.object');
    if (name === 'user_roles') return route.fulfill({ json: [{ role: 'client' }] });
    if (name === 'profiles') return route.fulfill({ json: { display_name: 'Client', last_workspace: 'client' } });
    if (name === 'governorates') return route.fulfill({ json: one ? { id: 'g1', name_fr: 'Sousse' } : [{ id: 'g1', name_fr: 'Sousse' }] });
    if (name === 'trades') return route.fulfill({ json: [{ id: 't1', name_fr: 'Carrelage et faïence' }, { id: 't2', name_fr: 'Plomberie' }] });
    if (name === 'projects') return route.fulfill({ json: { id, status: 'draft', project_type: 'renovation', project_stage: state.started ? 'in_progress' : 'not_started', client_id: userId, confirmed_at: '2026-01-01T00:00:00Z', indicative_budget_millimes: 5000000, ...dates } });
    if (name === 'project_versions') return route.fulfill({ json: [{ id: 'v1', project_id: id, version_no: 1, status: 'draft', title: 'Refaire la salle de bain', description: 'Carrelage et douche', project_type: 'renovation', governorate_id: 'g1', indicative_budget_millimes: 5000000, ...dates }] });
    if (name === 'project_requests') return route.fulfill({ json: state.lots ? [{ id: 'r1', status: 'open', created_at: '2026-01-01T00:00:00Z', contractor_member_id: null }] : [] });
    if (name === 'project_request_versions') return route.fulfill({ json: state.lots ? [{ id: 'rv1', request_id: 'r1', trade_id: 't2', version_no: 1, title: 'Refaire la salle de bain', scope: 'Carrelage et douche', budget_millimes: 5000000 }] : [] });
    if (name === 'project_version_requests') return route.fulfill({ json: state.lots ? [{ request_version_id: 'rv1' }] : [] });
    if (name === 'project_decisions_v1') return route.fulfill({ json: { items: [], total: 0, mineCount: 0, byKind: {} } });
    return route.fulfill({ json: route.request().url().includes('/rpc/') ? null : [] });
  });
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
  return posts;
}

async function fillFirstStep(page: Page) {
  await page.goto('/app/projects/new');
  await expect(page.getByTestId(/^entry-/)).toHaveCount(3);
  await shot(page, '6-choix', false);
  await page.getByRole('button', { name: /Je cherche des professionnels/ }).click();
  await page.getByLabel('Titre du projet').fill('Refaire la salle de bain');
}
async function finish(page: Page) {
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByLabel('Gouvernorat').selectOption({ label: 'Sousse' });
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('radio', { name: /Dès que possible/ })).toBeChecked();
  await expect(page.getByLabel('Début souhaité')).toHaveCount(0);
  await shot(page, '7-dates', false);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('heading', { name: 'Vérifiez les informations' })).toBeVisible();
}

test('création sans lot : une seule demande, et une nouvelle tentative garde le même identifiant', async ({ page, isMobile }) => {
  const posts = await signIn(page, { lots: true, dates: true });
  await fillFirstStep(page);
  await page.getByLabel('Métier recherché').selectOption({ label: 'Plomberie' });
  if (isMobile) {
    // La bulle d'aide ne recouvre jamais le bouton principal, page défilée jusqu'en bas.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const bubble = (await page.getByRole('button', { name: 'Aide D.A.O.' }).boundingBox())!, next = (await page.getByRole('button', { name: 'Continuer' }).boundingBox())!;
    expect(bubble.y + bubble.height).toBeLessThanOrEqual(next.y);
    await shot(page, '0-bas-de-page', false);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '1-creation');
  await finish(page);
  await expect(page.getByText('Plomberie', { exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '2-verification');
  await page.getByRole('button', { name: 'Créer le projet' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('aucun doublon');
  await page.getByRole('button', { name: 'Créer le projet' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/projects/${posts[0].creation_id}$`));
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  expect(posts[0]).toMatchObject({ title: 'Refaire la salle de bain', trade_id: 't2', lots: [] });
});

test('création avec des lots : ceux du Client, seul le métier est nécessaire', async ({ page }) => {
  const posts = await signIn(page, { lots: true, dates: true });
  await fillFirstStep(page);
  await page.getByLabel('Métier recherché').selectOption({ label: 'Plomberie' });
  await page.getByRole('button', { name: 'Séparer les travaux en plusieurs lots' }).click();
  await expect(page.getByLabel('Métier du lot 1')).toHaveValue('t2');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('Choisissez le métier du lot 2.');
  await page.getByLabel('Métier du lot 2').selectOption({ label: 'Carrelage et faïence' });
  await expect(page.locator('p[role="alert"]')).toHaveCount(0);
  await page.getByLabel('Budget du lot 2 (TND)').fill('2000');
  if (process.env.SHOTS) { await page.waitForTimeout(6000); await page.evaluate(() => window.scrollTo(0, 0)); }
  await shot(page, '3-lots');
  await page.getByText('Lots de travaux').evaluate(node => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 80));
  await shot(page, '3-lots-ecran', false);
  await finish(page);
  await page.getByRole('button', { name: 'Créer le projet' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].lots).toEqual([{ trade_id: 't2', title: '', scope: '', budget_millimes: null }, { trade_id: 't1', title: '', scope: '', budget_millimes: 2000000 }]);
});

for (const [name, state, action] of [
  ['sans-date', { lots: true, dates: false }, 'Vérifier et envoyer mon dossier'],
  ['pret', { lots: true, dates: true }, 'Vérifier et envoyer mon dossier'],
  ['sans-lot', { lots: false, dates: true }, 'Décrire les travaux'],
] as const) test(`Synthèse d'un chantier neuf : une seule action mise en avant (${name})`, async ({ page, isMobile }) => {
  await signIn(page, state);
  await page.goto(`/app/projects/${id}`);
  await expect(page.getByTestId('journey-next-step')).toBeVisible();
  const button = page.getByRole('link', { name: action }).or(page.getByRole('button', { name: action }));
  await expect(button).toHaveCount(1);
  await expect(button).toBeInViewport();
  await expect(page.getByRole('link', { name: 'Saisir les quantités' })).toBeHidden();
  await shot(page, `4-synthese-${name}`);

  // Menu court ; tout le reste demeure à un geste, dans « Plus ».
  const menu = isMobile ? page.getByTestId('mobile-tab-bar') : page.getByRole('group', { name: 'Ce chantier' });
  await expect(menu.getByRole('link')).toHaveCount(4);
  await expect(menu.getByRole('link', { name: /Planning|Budget|Preuves|Historique|Décisions/ })).toHaveCount(0);
  await menu.getByRole('button', { name: 'Plus' }).click();
  const all = isMobile ? page.getByRole('dialog').getByRole('group', { name: 'Ce chantier' }) : menu;
  await expect(all.getByRole('link')).toHaveCount(10);
  await shot(page, `5-menu-${name}`, false);
  await all.getByRole('link', { name: 'Budget' }).click();
  await expect(page).toHaveURL(/tab=budget/);
});

test('travaux engagés : le menu complet revient tout seul', async ({ page, isMobile }) => {
  await signIn(page, { lots: true, dates: true, started: true });
  await page.goto(`/app/projects/${id}`);
  const menu = isMobile ? page.getByTestId('mobile-tab-bar') : page.getByRole('group', { name: 'Ce chantier' });
  await expect(menu.getByRole('link', { name: 'Planning' })).toBeVisible();
  await expect(menu.getByRole('link')).toHaveCount(isMobile ? 4 : 10);
});

test('envoi du dossier sans date : « dès que possible », sans blocage', async ({ page }) => {
  await signIn(page, { lots: true, dates: false });
  await page.goto(`/app/projects/${id}/review`);
  await expect(page.getByRole('heading', { name: 'Avant d’envoyer' })).toBeVisible();
  await expect(page.getByText('Dès que possible').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Envoyer mon dossier' })).toBeEnabled();
  await shot(page, '8-envoi', false);
});

async function openLocation(page: Page) {
  await signIn(page, { lots: false, dates: false });
  await page.route('**/rest/v1/delegations**', route => route.fulfill({ json: [{ id: 'd1', name_fr: 'Sousse Médina', name_ar: 'سوسة المدينة', code: 'INS-3153', governorate_id: 'g1' }] }));
  await page.route('**/rest/v1/localities**', route => route.fulfill({ json: [{ id: 'l1', name_fr: 'Sahloul', name_ar: 'سهلول', delegation_id: 'd1' }] }));
  await fillFirstStep(page);
  await page.getByRole('button', { name: 'Continuer' }).click();
}

test('localisation : la position de l’appareil remplit les listes sans quitter l’appareil', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 35.8256, longitude: 10.608 });
  const sent: string[] = [];
  page.on('request', request => sent.push(request.url() + (request.postData() ?? '')));
  await openLocation(page);
  await page.getByRole('button', { name: /utiliser ma position/ }).click();
  await expect(page.getByText('Position trouvée : Sousse Médina, Sousse. Vérifiez, puis continuez.')).toBeVisible();
  await expect(page.getByLabel('Gouvernorat')).toHaveValue('g1');
  await expect(page.getByLabel('Délégation')).toHaveValue('d1');
  expect(sent.filter(entry => entry.includes('35.82') || entry.includes('10.608'))).toEqual([]);
  await shot(page, '12-position', false);
});

test('localisation : position refusée, le nom du quartier suffit', async ({ page }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (_done, failed) => failed?.({ code: 1, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }); });
  await openLocation(page);
  await page.getByRole('button', { name: /utiliser ma position/ }).click();
  await expect(page.getByText(/La localisation est bloquée/)).toBeVisible();
  const search = page.getByRole('combobox', { name: 'Ville ou quartier' });
  await expect(search).toBeFocused();
  await search.fill('sahl');
  await expect(page.getByRole('option', { name: 'Sahloul, Sousse Médina, Sousse' })).toBeVisible();
  await shot(page, '13-recherche', false);
  await search.press('Enter');
  await expect(page.getByLabel('Localité')).toHaveValue('l1');
  await expect(page.getByLabel('Délégation')).toHaveValue('d1');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('radio', { name: /Dès que possible/ })).toBeVisible();
});

test('compte Client et Artisan : la bascule change l’accueil déjà affiché', async ({ page, isMobile }) => {
  await signIn(page, { lots: false, dates: false });
  let workspace = 'client';
  await page.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role: 'client' }, { role: 'contractor' }] }));
  await page.route('**/rest/v1/profiles**', route => route.fulfill({ json: { display_name: 'Double', last_workspace: workspace } }));
  await page.route('**/rest/v1/projects**', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/set_my_workspace', route => { workspace = route.request().postDataJSON().p_workspace; return route.fulfill({ json: null }); });
  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'Votre espace est prêt' })).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Plus', exact: true }).click();
  await page.getByRole('button', { name: 'Artisan', exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: 'Mes chantiers clients' })).toBeVisible();
});

test('preuves : la photo du chantier s’affiche, jamais demandée comme pièce d’une offre', async ({ page }) => {
  await signIn(page, { lots: true, dates: true, started: true });
  const asked: string[] = [];
  const at = '2026-12-20T09:00:00Z';
  await page.route('**/api/projects/execution?**', route => route.fulfill({ json: { data: {
    project_id: id, can_observe: true, next_cursor: null,
    lots: [{ award_item_id: 'a1', request_id: 'r1', title: 'Refaire la salle de bain', can_write: false, sub_lots: [] }],
    events: [{ id: 'e1', created_at: at, work_date: '2026-12-20', award_item_id: 'a1', actor_id: 'u2', kind: 'intervention', note: 'Carrelage posé', observations: [],
      evidence: [{ document_id: 'd1', name: 'carrelage.jpg', mime_type: 'image/jpeg', created_at: at }] }],
  } } }));
  await page.route('**/api/documents/**', route => {
    const path = new URL(route.request().url()).pathname;
    asked.push(path);
    // Même règle que le serveur : la route des offres refuse un document de chantier.
    if (path !== '/api/documents/project/download') return route.fulfill({ status: 403, json: { error: 'Document access denied' } });
    return route.fulfill({ json: { data: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' } });
  });
  await page.goto(`/app/projects/${id}?tab=proofs`);
  await expect(page.getByTestId('proof-card').getByRole('img', { name: 'carrelage.jpg' })).toBeVisible();
  expect(asked).not.toContain('/api/documents/download');
});

test('compte D.A.O. : ni refus inutile sur les préférences, ni retour vers l’annuaire réservé aux Clients', async ({ page }) => {
  await signIn(page, { lots: false, dates: false });
  await page.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role: 'dao_admin' }] }));
  await page.route('**/api/notifications**', route => route.fulfill({ status: 403, json: { error: 'refusé' } }));
  await page.route('**/api/professionals**', route => route.fulfill({ status: 404, json: { error: 'Fiche indisponible' } }));
  await page.goto('/app/notifications/preferences');
  await expect(page.getByText('Ces rappels existent seulement dans les espaces Client et Artisan.')).toBeVisible();
  await expect(page.getByText('Impossible de charger les préférences')).toHaveCount(0);
  await expect(page.getByRole('switch')).toHaveCount(0);
  await page.goto(`/app/professionals/${id}`);
  await expect(page.getByRole('link', { name: 'Retour aux professionnels' }).first()).toHaveAttribute('href', '/app/dao/professionals');
});
