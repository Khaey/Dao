import { expect, test, type Page } from '@playwright/test';

// Les captures de visa des budgets sont produites localement.
test.use({ screenshot: 'off', trace: 'off', video: 'off' });

// #915, décision d'Ahmed (25/12/2026) : premier lot créé avec le chantier, une seule prochaine étape, menu court au départ.
const id = '20000000-0000-4000-8000-000000000001';
const userId = '10000000-0000-4000-8000-000000000001';
const shot = async (page: Page, name: string, fullPage = true) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage }); };

async function signIn(page: Page, state: { lots: boolean; dates: boolean; started?: boolean; budgetAbsent?: boolean; privateRole?: 'client' | 'contractor'; privateStep?: 'invited' | 'assigned' | 'offered' | 'awarded' | 'error' }) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'client@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  const posts: any[] = [];
  const member = { id: 'm1', user_id: userId, name: 'Compte Essai', participation_role: state.privateRole ?? 'client', status: 'accepted', created_at: '2026-01-01T00:00:00Z' };
  await page.route('**/api/**', route => {
    const request = route.request();
    if (request.url().includes('/api/projects/team')) return route.fulfill({ json: { data: { members: [member], invitations: state.privateStep === 'invited' ? [{ expected_role: 'contractor', status: 'pending', expires_at: '2099-01-01' }] : [], events: [], is_client: state.privateRole !== 'contractor', can_prepare: state.privateRole !== 'contractor', can_view_private_details: true } } });
    if (request.url().includes('/api/projects/work-items')) return route.fulfill({ json: { data: { lots: [], canEdit: true } } });
    if (request.url().includes('/api/projects/native-execution?') && state.privateStep === 'awarded') return route.fulfill({ json: { data: {
      schemaVersion: 1, projectId: id, viewer: { workspace: state.privateRole }, page: { nextCursor: null },
      sourceRevisions: { plan: null, executionCursor: null }, activities: { supported: false, items: [], truncated: false },
      agreementsByAward: [], changeProposals: [], changeProposalsTruncated: false,
      lots: [{ requestId: 'r1', title: 'Salle de bain', award: { awardId: 'a1', awardItemId: 'ai1' },
        permissions: { canRead: true, canDeclareProgress: false, canReviewProgress: true },
        dates: { agreed: null, plan: null }, progress: null }],
    } } });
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
    if (name === 'user_roles') return route.fulfill({ json: [{ role: state.privateRole ?? 'client' }] });
    if (name === 'profiles') return route.fulfill({ json: { display_name: 'Client', last_workspace: 'client' } });
    if (name === 'governorates') return route.fulfill({ json: one ? { id: 'g1', name_fr: 'Sousse' } : [{ id: 'g1', name_fr: 'Sousse' }] });
    if (name === 'trades') return route.fulfill({ json: [{ id: 't1', name_fr: 'Carrelage et faïence' }, { id: 't2', name_fr: 'Plomberie' }] });
    if (name === 'projects') return route.fulfill({ json: { id, status: 'draft', project_origin: state.privateRole ? 'client_existing_team' : 'client_marketplace', project_type: 'renovation', project_stage: state.started ? 'in_progress' : 'not_started', client_id: state.privateRole === 'contractor' ? '10000000-0000-4000-8000-000000000002' : userId, confirmed_at: '2026-01-01T00:00:00Z', indicative_budget_millimes: state.budgetAbsent ? null : 5000000, ...dates } });
    if (name === 'project_versions') return route.fulfill({ json: [{ id: 'v1', project_id: id, version_no: 1, status: 'draft', title: 'Refaire la salle de bain', description: 'Carrelage et douche', project_type: 'renovation', governorate_id: 'g1', indicative_budget_millimes: state.budgetAbsent ? null : 5000000, ...dates }] });
    if (name === 'project_requests') return route.fulfill({ json: state.lots ? [{ id: 'r1', status: state.privateStep === 'awarded' ? 'awarded' : 'open', created_at: '2026-01-01T00:00:00Z', contractor_member_id: state.privateStep && state.privateStep !== 'invited' ? 'm1' : null }] : [] });
    if (name === 'project_request_versions') return route.fulfill({ json: state.lots ? [{ id: 'rv1', request_id: 'r1', trade_id: 't2', version_no: 1, title: 'Refaire la salle de bain', scope: 'Carrelage et douche', budget_millimes: state.budgetAbsent ? null : 5000000 }] : [] });
    if (name === 'project_version_requests') return route.fulfill({ json: state.lots ? [{ request_version_id: 'rv1' }] : [] });
    if (name === 'project_decisions_v1') return route.fulfill({ json: { items: [], total: 0, mineCount: 0, byKind: {} } });
    // Un nouveau chantier sans mandat technique a une lecture réussie et vide.
    // Ne pas afficher un incident de lecture artificiel dans les captures du guide.
    if (name === 'engineering_followup_v1') return route.fulfill({ json: {
      version: 'engineering_followup_v1', projectId: id, viewerRole: state.privateRole ?? 'client',
      truncated: false, mandates: [], studies: [], missions: [], inspections: [], decisions: null,
    } });
    if (name === 'direct_offer_negotiation_v1' && state.privateRole) {
      if (state.privateStep === 'error') return route.fulfill({ status: 503, json: { message: 'indisponible' } });
      const offered = ['offered', 'awarded'].includes(state.privateStep ?? '');
      const offer = { bid_item_id: 'i1', bid_version_id: 'v1', request_id: 'r1', version_no: 1,
        lot_title: 'Salle de bain', contractor_name: 'Artisan de recette', price_millimes: 1500000,
        duration_days: 30, inclusions: 'Pose', exclusions: null, status: 'submitted',
        awarded: state.privateStep === 'awarded', can_accept: state.privateStep === 'offered' && state.privateRole === 'client',
        can_counter: false, can_withdraw: state.privateRole === 'contractor', blocked: null, counters: [], feedback: [] };
      return route.fulfill({ json: { viewer_role: state.privateRole,
        eligible_lots: state.privateRole === 'contractor' && state.privateStep === 'assigned' ? [{ request_id: 'r1', title: 'Plomberie' }] : [],
        offers: offered ? [offer] : [], history: offered ? [offer] : [] } });
    }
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

async function openCreation(page: Page) {
  await page.goto('/app/projects/new');
  await expect(page.getByTestId(/^entry-/)).toHaveCount(3);
  await shot(page, '6-choix', false);
  await page.getByRole('button', { name: /Je cherche des professionnels/ }).click();
}
const sousse = async (page: Page) => {
  await page.getByRole('button', { name: 'Choisir dans une liste' }).click();
  await page.getByLabel('Gouvernorat').selectOption({ label: 'Sousse' });
};
const create = (page: Page) => page.getByRole('button', { name: 'Créer mon chantier' });

test('création : deux réponses suffisent, et une nouvelle tentative garde le même identifiant', async ({ page, isMobile }) => {
  const posts = await signIn(page, { lots: true, dates: true });
  await openCreation(page);
  await expect(page.getByLabel('Description')).toBeHidden();
  await expect(page.getByLabel('Gouvernorat')).toHaveCount(0);
  await expect(create(page)).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '1-creation', false);
  await create(page).click();
  await expect(page.locator('p[role="alert"]')).toContainText('Écrivez les travaux');
  await expect(page.getByText('Indiquez où est le chantier.')).toBeVisible();
  await page.getByLabel('Quels travaux voulez-vous faire ?').fill('Refaire la salle de bain');
  await sousse(page);
  if (isMobile) {
    // Écran court : la bulle d'aide n'y flotte pas, elle couvrirait « Créer mon chantier ».
    await expect(page.getByRole('button', { name: 'Aide D.A.O.' })).toBeHidden();
  }
  await create(page).click();
  await expect(page.locator('p[role="alert"]')).toContainText('aucun doublon');
  await create(page).click();
  await expect(page).toHaveURL(new RegExp(`/app/projects/${posts[0].creation_id}$`));
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  expect(posts[0]).toMatchObject({ title: 'Refaire la salle de bain', governorate_id: 'g1', trade_id: null, exact_address: null, desired_start_date: null, lots: [] });
});

test('création avec des lots : ceux du Client, seul le métier est nécessaire', async ({ page }) => {
  const posts = await signIn(page, { lots: true, dates: true });
  await openCreation(page);
  await page.getByLabel('Quels travaux voulez-vous faire ?').fill('Refaire la salle de bain');
  await sousse(page);
  const more = page.getByText('Ajouter des précisions');
  await more.click();
  await expect(page.getByRole('radio', { name: /Dès que possible/ })).toBeChecked();
  await expect(page.getByLabel('Début souhaité')).toHaveCount(0);
  await shot(page, '2-precisions');
  await page.getByLabel('Métier recherché').selectOption({ label: 'Plomberie' });
  await page.getByRole('button', { name: 'Séparer les travaux en plusieurs lots' }).click();
  await expect(page.getByLabel('Métier du lot 1')).toHaveValue('t2');
  // Précisions refermées : l'erreur les rouvre et mène au champ.
  await more.click();
  await create(page).click();
  await expect(page.locator('p[role="alert"]')).toContainText('Choisissez le métier du lot 2.');
  await expect(page.getByLabel('Métier du lot 2')).toBeFocused();
  await page.getByLabel('Métier du lot 2').selectOption({ label: 'Carrelage et faïence' });
  await expect(page.locator('p[role="alert"]')).toHaveCount(0);
  await page.getByLabel('Budget du lot 2 (TND)').fill('2000');
  await create(page).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].lots).toEqual([{ trade_id: 't2', title: '', scope: '', budget_millimes: null }, { trade_id: 't1', title: '', scope: '', budget_millimes: 2000000 }]);
});

test('création avec son équipe : un seul écran, le lot prend le nom du métier', async ({ page }) => {
  const posts = await signIn(page, { lots: true, dates: true });
  await page.goto('/app/projects/new');
  await page.getByTestId('entry-existing').click();
  await page.getByLabel('Quels travaux ?').fill('Rénover l’appartement');
  await sousse(page);
  await page.getByLabel('Nom de l’artisan 1').fill('Sami');
  await page.getByLabel('Métier de l’artisan 1').selectOption({ label: 'Plomberie' });
  await create(page).click();
  await expect(page.locator('p[role="alert"]')).toContainText('Renseignez l’email de l’artisan 1.');
  await page.getByLabel('Email de l’artisan 1').fill('sami@example.test');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '3-equipe');
  await create(page).click();
  // Réponse perdue : le nouvel essai porte le même identifiant, le serveur ne crée pas de second chantier.
  await expect(page.locator('p[role="alert"]')).toContainText('aucun doublon');
  await create(page).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[0].creation_id).toBeTruthy();
  expect(posts[1]).toEqual(posts[0]);
  expect(posts[0]).toMatchObject({ project_origin: 'client_existing_team', title: 'Rénover l’appartement', governorate_id: 'g1', project_stage: 'not_started', team: [{ recipient_name: 'Sami', lot_title: 'Plomberie', budget_millimes: null, can_view_private_details: false }] });
});

test('changer de langue pendant la création garde la saisie, une seule fois', async ({ page }) => {
  const posts = await signIn(page, { lots: true, dates: true });
  const change = async (language: 'ar' | 'fr') => {
    const target = page.getByRole('button', { name: language === 'ar' ? /تونسي/ : 'Français' }).first();
    await page.getByRole('button', { name: /^(Ouvrir le menu|Plus|أكثر|Menu du profil|قائمة الحساب)$/ }).filter({ visible: true }).first().click();
    await target.click();
    await expect(page.locator('html')).toHaveAttribute('lang', language === 'ar' ? 'ar-TN' : 'fr');
  };
  await openCreation(page);
  await page.getByLabel('Quels travaux voulez-vous faire ?').fill('Refaire la salle de bain');
  await sousse(page);
  await change('ar');
  await expect(page.locator('#project-title')).toHaveValue('Refaire la salle de bain');
  await expect(page.getByTestId('chosen-place')).toBeVisible();
  await change('fr');
  await create(page).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({ title: 'Refaire la salle de bain', governorate_id: 'g1' });
  // Rechargement ordinaire : rien n'est resté sur l'appareil.
  await page.reload();
  await expect(page.getByTestId(/^entry-/)).toHaveCount(3);
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('dao:saisie')))).toEqual([]);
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
  // Le menu complet contient aussi le lien Paiements du suivi natif.
  await expect(all.getByRole('link')).toHaveCount(11);
  await expect(all.getByTestId('project-payments-link')).toHaveAttribute('href', `/app/native-execution/${id}?section=versements`);
  await shot(page, `5-menu-${name}`, false);
  await all.getByRole('link', { name: 'Budget' }).click();
  await expect(page).toHaveURL(/tab=budget/);
});

for (const [role, step, expected, action] of [
  ['client', 'invited', /accepter son invitation/, 'Voir les invitations'],
  ['client', 'assigned', /aucun DAO n’est obligatoire/, 'Voir mon équipe'],
  ['client', 'offered', /offre privée attend votre accord/, 'Examiner les offres privées'],
  ['client', 'awarded', /Un lot est attribué/, 'Ouvrir le suivi du chantier'],
  ['contractor', 'assigned', /Envoyez votre offre privée/, 'Préparer mon offre privée'],
  ['contractor', 'offered', /Le Client doit maintenant répondre/, null],
  ['client', 'error', /offres privées sont indisponibles/, 'Réessayer'],
] as const) test(`chantier privé : prochaine étape ${role} / ${step}`, async ({ page, isMobile }) => {
  await signIn(page, { lots: true, dates: false, privateRole: role, privateStep: step });
  await page.goto(`/app/projects/${id}`);
  if (isMobile && (step === 'assigned' || step === 'offered')) {
    const help = page.getByTestId('project-hero').getByRole('button', { name: 'Aide D.A.O.' });
    await expect(help).toBeVisible();
    await expect(page.locator('button.fixed[aria-label="Aide D.A.O."]')).toBeHidden();
    await help.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Fermer l’aide' }).click();
  }
  if (step === 'awarded') {
    const guide = page.getByRole('region', { name: 'Prochaines étapes des lots attribués' });
    await expect(guide).toContainText('Salle de bain');
    await expect(guide.getByRole('button', { name: 'Actualiser les étapes' })).toBeVisible();
    return;
  }
  const guide = page.getByTestId('private-journey-guide');
  await expect(guide).toContainText(expected);
  await expect(page.getByRole('link', { name: 'Vérifier et envoyer mon dossier' })).toHaveCount(0);
  if (action) {
    const control = guide.getByRole('button', { name: action }).or(guide.getByRole('link', { name: action }));
    await expect(control).toBeVisible();
    if (action === 'Examiner les offres privées' || action === 'Préparer mon offre privée') {
      await control.click();
      await expect(page.getByRole('heading', { name: 'Offres directes (professionnels connus)' })).toBeVisible();
    }
  } else await expect(guide.getByRole('button')).toHaveCount(0);
  if ((role === 'client' && step === 'offered') || (role === 'contractor' && step === 'assigned')) {
    await page.goto(`/app/projects/${id}`);
    await expect(guide).toContainText(expected);
    await page.screenshot({ path: test.info().outputPath(`1124-guide-${role}-${test.info().project.name}.png`), fullPage: true });
  }
});

test('offre privée : attribution unique et actualisation sans rechargement', async ({ page }) => {
  await signIn(page, { lots: true, dates: false, privateRole: 'client', privateStep: 'offered' });
  let awarded = false, writes = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/rpc/direct_offer_negotiation_v1', route => route.fulfill({ json: { history: [],
    viewer_role: 'client', eligible_lots: [], offers: [{ bid_item_id: 'i1', bid_version_id: 'v1', request_id: 'r1',
      lot_title: 'Salle de bain', contractor_name: 'Artisan de recette', price_millimes: 1500000,
      duration_days: 30, inclusions: 'Pose', status: 'submitted', awarded, can_accept: !awarded, can_withdraw: false }],
  } }));
  await page.route('**/rest/v1/rpc/award_bid_item_atomic', async route => {
    writes++; await pending; awarded = true; return route.fulfill({ json: { id: 'a1' } });
  });
  await page.goto(`/app/projects/${id}?tab=decisions`);
  const panel = page.locator('#direct-offers');
  const accept = panel.getByRole('button', { name: 'Accepter et attribuer' });
  await accept.click();
  await expect(accept).toBeDisabled();
  await accept.evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => writes).toBe(1);
  release();
  await expect(panel.getByText('Attribuée', { exact: true })).toBeVisible();
  await expect(accept).toHaveCount(0);
  expect(writes).toBe(1);
});

test('travaux engagés : le menu complet revient tout seul', async ({ page, isMobile }) => {
  await signIn(page, { lots: true, dates: true, started: true });
  await page.goto(`/app/projects/${id}`);
  const menu = isMobile ? page.getByTestId('mobile-tab-bar') : page.getByRole('group', { name: 'Ce chantier' });
  await expect(menu.getByRole('link', { name: 'Planning' })).toBeVisible();
  await expect(menu.getByRole('link')).toHaveCount(isMobile ? 4 : 11);
  if (!isMobile) await expect(menu.getByTestId('project-payments-link')).toHaveAttribute('href', `/app/native-execution/${id}?section=versements`);
});

// #1088 — Exemple d'Ahmed : 30 000 de pose + 45 000 de matériaux + 2 000 de location = 77 000 TND, la caution et l'achat annulé à part.
test('achats du Client : le coût global engagé compte chaque somme une seule fois', async ({ page, isMobile }) => {
  await signIn(page, { lots: true, dates: true, started: true });
  const order = (kind: string, totalMillimes: string, cancelled = false) => ({ id: `${kind}${totalMillimes}`, kind, totalMillimes, cancelled, issues: [], payments: [], lines: [], deliveries: [] });
  const request = (orders: object[], role = 'client') => ({ id: String(Math.random()), role, title: 'Ciment', kind: 'sale', closed: false, items: [], quotes: [], orders });
  await page.route('**/rest/v1/rpc/supply_buyer_v1', route => route.fulfill({ json: { projectId: id, role: 'client', canAsk: true, site: 'Maison', governorateId: 'g1', place: 'Sousse', lots: [], requests: [request([order('sale', '45000000')]), request([order('rent', '2000000')]), request([order('sale', '9000000', true)]), request([order('sale', '7000000')], 'contractor')] } }));
  await page.route('**/api/projects/budget**', route => route.fulfill({ json: { data: { projectId: id, nonContractual: true, planned: { available: false }, awarded: { count: 1, amountMillimes: '30000000' }, acceptedChanges: { acceptedCount: 0, netMillimes: '0', plusMillimes: '0', minusMillimes: '0' }, revisedAwardedMillimes: '30000000', situations: { byStatus: {}, quantityOnly: true }, lots: [] } } }));
  await page.goto(`/app/projects/${id}?tab=budget`);
  const tiles = page.getByTestId('global-cost'); await expect(tiles).toBeVisible();
  for (const amount of [/77\s000/, /30\s000/, /45\s000/, /2\s000/]) await expect(tiles.getByText(amount).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Demander un prix' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, `budget-${isMobile ? 'mobile' : 'pc'}`);
});

test('budget sans ouvrage : montant conservé et aide mobile dans l’en-tête', async ({ page, isMobile }) => {
  await signIn(page, { lots: true, dates: false });
  await page.route('**/api/projects/work-items?**', route => route.fulfill({ json: { data: {
    projectId: id, canEdit: true, catalogVersion: null, removedCount: 0,
    lots: [{ requestId: 'r1', title: 'Refaire la salle de bain', subLots: [], items: [], lockReason: null }],
  } } }));
  await page.goto(`/app/projects/${id}?tab=budget`);
  const budget = page.getByRole('table', { name: 'Budget par lot' });
  await expect(page.getByText('Aucun ouvrage détaillé').first()).toBeVisible();
  await expect(page.getByText(/5\s?000/).first()).toBeVisible();
  if (isMobile) {
    const help = page.getByTestId('project-hero').getByRole('button', { name: 'Aide D.A.O.' });
    await expect(help).toBeVisible();
    await page.evaluate(() => { document.documentElement.dir = 'rtl'; window.scrollTo(0, document.body.scrollHeight); });
    await expect(page.locator('button.fixed[aria-label="Aide D.A.O."]')).toBeHidden();
    await help.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  }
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
  const posts = await signIn(page, { lots: false, dates: false });
  await page.route('**/rest/v1/delegations**', route => route.fulfill({ json: [{ id: 'd1', name_fr: 'Sousse Médina', name_ar: 'سوسة المدينة', code: 'INS-3151', governorate_id: 'g1' }] }));
  await page.route('**/rest/v1/localities**', route => route.fulfill({ json: [{ id: 'l1', name_fr: 'Sahloul', name_ar: 'سهلول', delegation_id: 'd1' }] }));
  await openCreation(page);
  return posts;
}

test('localisation déjà autorisée : le lieu se remplit seul, sans quitter l’appareil', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 35.869, longitude: 10.565 });
  const sent: string[] = [];
  page.on('request', request => sent.push(request.url() + (request.postData() ?? '')));
  const posts = await openLocation(page);
  // Akouda n'est pas dans cette base : le gouvernorat est reconnu, le nom reste en précision privée.
  await expect(page.getByTestId('chosen-place')).toContainText('Akouda, Sousse');
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await page.getByLabel('Quels travaux voulez-vous faire ?').fill('Refaire la salle de bain');
  await shot(page, '12-position', false);
  await create(page).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({ governorate_id: 'g1', delegation_id: null, locality_id: null, exact_address: 'Akouda' });
  expect(sent.filter(entry => entry.includes('35.86') || entry.includes('10.565'))).toEqual([]);
  await page.getByRole('button', { name: 'Changer le lieu du chantier' }).click();
  await expect(page.locator('#project-place')).toBeFocused();
});

test('en arabe : le même écran, et le lieu trouvé porte son nom arabe', async ({ page, context, isMobile }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 35.869, longitude: 10.565 });
  await openLocation(page);
  await expect(page.getByTestId('chosen-place')).toContainText('Akouda, Sousse');
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await page.getByTestId('entry-marketplace').click();
  await expect(page.getByText('وين المرمّة؟')).toBeVisible();
  await expect(page.getByTestId('chosen-place')).toContainText('اكودة، سوسة');
  await expect(page.getByText('عنوان المشروع')).toHaveCount(0);
  if (process.env.SHOTS) await page.waitForTimeout(500);
  await shot(page, '14-arabe-position', false);
  await page.getByTestId('chosen-place').getByRole('button').click();
  if (isMobile) await expect(page.locator('form button[type=submit]')).toBeInViewport();
  await shot(page, '15-arabe', false);
});

test('localisation refusée : le nom du quartier suffit', async ({ page }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (_done, failed) => failed?.({ code: 1, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }); });
  const posts = await openLocation(page);
  await page.getByLabel('Quels travaux voulez-vous faire ?').fill('Refaire la salle de bain');
  await page.getByRole('button', { name: 'Utiliser ma position' }).click();
  await expect(page.getByText(/La localisation est bloquée/)).toBeVisible();
  const search = page.getByRole('combobox', { name: 'Où est le chantier ?' });
  await search.fill('sahl');
  await expect(page.getByRole('option', { name: 'Sahloul, Sousse Médina, Sousse' })).toBeVisible();
  await shot(page, '13-recherche', false);
  await search.press('Enter');
  await expect(page.getByTestId('chosen-place')).toContainText('Sahloul, Sousse Médina, Sousse');
  await create(page).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({ governorate_id: 'g1', delegation_id: 'd1', locality_id: 'l1', exact_address: null });
});

test('hors de Tunisie : rien à l’ouverture, un message clair sur demande', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 48.857, longitude: 2.352 });
  const located = page.waitForResponse('**/geo/delegations-tn.json');
  await openLocation(page);
  await located;
  const locate = page.getByRole('button', { name: 'Utiliser ma position' });
  await expect(locate).toBeEnabled();
  await expect(page.getByText(/hors de Tunisie|zone couverte/)).toHaveCount(0);
  await locate.click();
  await expect(page.getByText('Vous êtes hors de Tunisie. Écrivez la ville du chantier.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Créer mon chantier' })).toBeInViewport();
  await shot(page, '16-hors-tunisie', false);
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await page.getByTestId('entry-marketplace').click();
  await page.getByRole('button', { name: 'استعمل بلاصتي' }).click();
  await expect(page.getByText('إنتي خارج تونس. اكتب مدينة المرمّة.')).toBeVisible();
  await shot(page, '17-hors-tunisie-arabe', false);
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

test('Équipe : le souhait des Paramètres ouvre le bon choix, sans inviter personne', async ({ page }) => {
  await signIn(page, { lots: true, dates: false }); const calls: string[] = []; let wish: string | null = 'architect';
  await page.route('**/rest/v1/rpc/open_services_v1', route => route.fulfill({ json: { engineering: true, reviews: true } }));
  await page.route('**/rest/v1/rpc/engineering_team_v1', route => route.fulfill({ json: { daoOffice: false, wish, missions: [], waiting: [] } }));
  await page.route('**/rest/v1/rpc/engineering_fees_v1', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/{engineering_invite_v1,forget_project_controller_wish_v1}', route => { calls.push(route.request().url().split('/').pop()!); wish = null; return route.fulfill({ json: null }); });
  await page.goto(`/app/projects/${id}?tab=team`); const control = page.getByRole('region', { name: 'Contrôle des travaux' }), radio = control.getByRole('radio');
  await expect(radio.nth(1)).toBeChecked(); await expect(control.getByRole('button', { name: 'Envoyer l’invitation' })).toBeVisible(); expect(calls).toEqual([]);
  await radio.nth(0).check(); await expect(control.getByRole('button', { name: 'Envoyer l’invitation' })).toHaveCount(0); expect(calls).toEqual(['forget_project_controller_wish_v1']);
  await page.reload(); await expect(radio.nth(0)).toBeChecked();
});

test('budget : aucune modification et modifications acceptées de solde nul restent distinctes', async ({ page }) => {
  await signIn(page, { lots: true, dates: true, started: true });
  let acceptedCount = 0;
  await page.route('**/api/projects/budget**', route => route.fulfill({ json: { data: {
    projectId: id, nonContractual: true, planned: { available: false },
    awarded: { count: 1, amountMillimes: '30000000' },
    acceptedChanges: { acceptedCount, netMillimes: '0', plusMillimes: acceptedCount ? '1000000' : '0', minusMillimes: acceptedCount ? '1000000' : '0' },
    revisedAwardedMillimes: '30000000', situations: { byStatus: {}, quantityOnly: true }, lots: [],
  } } }));
  await page.goto(`/app/projects/${id}?tab=budget`);
  const changes = page.getByTestId('project-budget-tiles').locator(':scope > div').nth(2);
  await expect(changes).toContainText('Aucune');
  acceptedCount = 2;
  await page.reload();
  await expect(changes).toContainText(/0\s*TND/);
  await expect(changes).not.toContainText('Aucune');
});

test('budget : budget absent ou non renseigné ne devient pas un solde nul', async ({ page }) => {
  await signIn(page, { lots: true, dates: true, started: true, budgetAbsent: true });
  let unavailable = false;
  // project_budget_v1 renvoie available:false et des agrégats à zéro en l'absence
  // de données. Le budget saisi du lot est nullable. Une RPC sans données est un 503.
  await page.route('**/api/projects/budget**', route => unavailable
    ? route.fulfill({ status: 503, json: { error: 'Budget temporairement indisponible.', code: 'UNAVAILABLE' } })
    : route.fulfill({ json: { data: {
      projectId: id, nonContractual: true, currency: 'TND',
      planned: { available: false },
      awarded: { count: 0, amountMillimes: '0' },
      acceptedChanges: { acceptedCount: 0, netMillimes: '0', plusMillimes: '0', minusMillimes: '0' },
      revisedAwardedMillimes: '0',
      payments: { lots: 0, completeLots: 0, confirmedMillimes: '0', advanceMillimes: '0', pendingMillimes: '0', pendingCount: 0, disputedMillimes: '0', disputedCount: 0, maxBalanceMillimes: '0', cancelledAwardsMillimes: '0', declarativeOnly: true },
      paidMillimes: null, balanceMillimes: null, situations: { byStatus: {}, quantityOnly: true },
      lots: [{ requestId: 'r1', title: 'Refaire la salle de bain', status: 'open', clientBudgetMillimes: null,
        coverage: { totalItems: 0, pricedItems: 0, status: 'no_items' }, awarded: null, payments: null }],
    } } }));
  const response = page.waitForResponse(r => r.url().includes('/api/projects/budget'));
  await page.goto(`/app/projects/${id}?tab=budget`);
  const payload = await (await response).json();
  expect(payload.data.planned).toEqual({ available: false });
  expect(payload.data.lots[0].clientBudgetMillimes).toBeNull();
  const tiles = page.getByTestId('project-budget-tiles');
  const changes = tiles.locator(':scope > div').nth(2);
  await expect(changes).toContainText('Aucune');
  await expect(changes).not.toContainText(/0\s*TND/);
  await tiles.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
  await expect(changes).toBeInViewport({ ratio: 1 });

  unavailable = true;
  await page.reload();
  const budget = page.getByTestId('project-budget');
  await expect(budget.getByRole('alert')).toHaveText('Budget indisponible pour le moment.');
  await expect(tiles).toHaveCount(0);
  await expect(budget).not.toContainText(/0\s*TND/);
});
