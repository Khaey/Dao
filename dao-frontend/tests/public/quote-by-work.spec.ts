import { expect, test, type Page } from '@playwright/test';

// Devis par ouvrage : l'Artisan chiffre les ouvrages demandés, le Client voit ce que les prix comprennent.
const id = '20000000-0000-4000-8000-000000000001', project = '20000000-0000-4000-8000-000000000002', userId = '10000000-0000-4000-8000-000000000001';
const work = (n: number, label: string, unitCode: string) => ({ id: `30000000-0000-4000-8000-00000000000${n}`, label, unitCode, workCode: `btp_work_${n}`, custom: false, toConfirm: false, subLotId: null });
const works = [work(1, 'Maçonnerie en briques', 'm2'), work(2, 'Enduit intérieur', 'm2'), work(3, 'Enduit de façade', 'm2'), work(4, 'Chape', 'm2')];
const publication = { id, project_id: project, visibility: 'public', status: 'published', published_at: '2026-12-01T00:00:00Z', safe_title: 'Villa à Sousse', safe_description: 'Gros œuvre terminé, murs et enduits à faire.', project_type: 'construction', surface_m2: 150, desired_start_date: null, indicative_budget_millimes: null, submission_deadline: null };

async function open(page: Page, role: 'contractor' | 'client', tables: Record<string, unknown>, path: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'essai@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  const sent: Record<string, any> = {};
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/bids')) return route.fulfill({ status: 503, json: { error: 'indisponible' } });
    sent[url.pathname] = route.request().postDataJSON();
    return route.fulfill({ json: { data: { id: 'x1', version_no: 1, status: 'draft' } } });
  });
  await page.route('**/rest/v1/**', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop()!;
    if (name === 'user_roles') return route.fulfill({ json: [{ role }] });
    if (name === 'profiles') return route.fulfill({ json: { display_name: 'Essai', last_workspace: role } });
    return route.fulfill({ json: tables[name] ?? (route.request().url().includes('/rpc/') ? null : []) });
  });
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto(path);
  return sent;
}
async function shot(page: Page, name: string, isMobile: boolean) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  if (process.env.SHOTS) { await page.evaluate(() => window.scrollTo(0, 0)); await page.addStyleTag({ content: '@media (max-width:900px){nav[class*="fixed"],[class*="fixed"][class*="bottom"]{visibility:hidden}}' }); await page.waitForTimeout(1500); }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${isMobile ? 'telephone' : 'pc'}-${name}.png`, fullPage: true });
}

test('Artisan : un devis neuf reprend ses habitudes, modifiables', async ({ page }) => {
  await open(page, 'contractor', {
    contractor_profiles: { verification_status: 'verified' }, publications: publication, my_account_preferences_v1: { priceTax: 'ht', quoteDays: 30 },
    publication_requests: [{ id: 'l1', request_version_id: 'rv1', trade_id: 't1', safe_title: 'Maçonnerie et enduits', safe_scope: 'Murs et enduits.', technical_scope: [], works_scope: works }],
    trades: [{ id: 't1', name_fr: 'Maçonnerie' }], publication_lot_availability: [{ publication_request_id: 'l1', accepts_offers: true }],
  }, `/app/artisan/publications/${id}`);
  const lot = page.getByRole('region', { name: 'Prix du lot Maçonnerie et enduits' }), tax = lot.getByRole('button', { name: 'HT', exact: true });
  await expect(tax).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Validité annoncée du devis')).toHaveValue(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date(Date.now() + 30 * 864e5)));
  await lot.getByRole('button', { name: 'TTC', exact: true }).click(); await expect(tax).toHaveAttribute('aria-pressed', 'false');
});

test('Artisan : prix par ouvrage, total calculé, ouvrage sans prix laissé de côté', async ({ page, isMobile }) => {
  const sent = await open(page, 'contractor', {
    contractor_profiles: { verification_status: 'verified' }, publications: publication,
    publication_requests: [{ id: 'l1', request_version_id: 'rv1', trade_id: 't1', safe_title: 'Maçonnerie et enduits', safe_scope: 'Murs et enduits.', technical_scope: [], works_scope: works }],
    trades: [{ id: 't1', name_fr: 'Maçonnerie' }], publication_lot_availability: [{ publication_request_id: 'l1', accepts_offers: true }],
  }, `/app/artisan/publications/${id}`);
  const lot = page.getByRole('region', { name: 'Prix du lot Maçonnerie et enduits' });
  await expect(lot.getByLabel('Prix proposé (TND)')).toHaveCount(0);
  if (isMobile) await expect(lot.getByText('Votre prix (TND)', { exact: true }).last()).toBeVisible();
  else await expect(lot.getByRole('columnheader', { name: 'Votre prix (TND)' })).toBeVisible();
  for (const [label, quantity, price] of [['Maçonnerie en briques', '120', '52'], ['Enduit intérieur', '260', '20'], ['Enduit de façade', '140', '28']]) {
    await lot.getByLabel(`Quantité, ${label}`).fill(quantity);
    await lot.getByLabel(`Prix, ${label}`).fill(price);
  }
  if (isMobile) await expect(lot.getByText('Votre prix (TND)', { exact: true }).last()).toBeVisible();
  await lot.getByRole('button', { name: 'Ajouter un poste' }).click();
  await lot.getByLabel('Nom du poste ajouté').fill('Nettoyage du chantier');
  await lot.getByLabel('Prix, Nettoyage du chantier').fill('350');
  await lot.getByRole('button', { name: 'HT', exact: true }).click();
  await lot.getByRole('button', { name: 'Compris', exact: true }).click();
  await lot.getByRole('button', { name: 'Préciser Maçonnerie en briques' }).click();
  await lot.getByRole('button', { name: 'Standard' }).click();
  await lot.getByRole('button', { name: 'Comprise' }).click();
  const send = page.getByRole('region', { name: 'Envoi du devis' });
  await expect(send).toContainText('15 710 TND');
  await expect(send).toContainText('Il manque 1 prix');
  await send.getByLabel('Délai (jours)').fill('21');
  await shot(page, 'devis-artisan', isMobile);
  await send.getByRole('button', { name: 'Envoyer le devis' }).click();
  const question = page.getByRole('dialog', { name: 'Il manque 1 prix' });
  await expect(question).toContainText('Chape');
  await question.getByRole('button', { name: 'Compléter' }).click();
  expect(sent['/api/bids/submit']).toBeUndefined();
  await send.getByRole('button', { name: 'Envoyer le devis' }).click();
  await question.getByRole('button', { name: 'Envoyer quand même' }).click();
  await expect.poll(() => sent['/api/bids/submit']).toBeTruthy();
  const lines = sent['/api/bids/quote/lines'].lines;
  expect(lines).toHaveLength(4);
  expect(lines[0]).toMatchObject({ work_item_id: works[0].id, quantity_milli: 120000, unit_price_millimes: 52000, price_tax: 'ht', supply: 'included', quality: 'standard', delivery: 'included' });
  expect(lines[3]).toMatchObject({ work_item_id: null, designation: 'Nettoyage du chantier', price_tax: 'ht' });
  expect(sent['/api/bids/items']).toMatchObject({ price_millimes: 15710000, duration_days: 21 });
});

test('Artisan : « Un seul prix » garde le devis simple', async ({ page, isMobile }) => {
  const sent = await open(page, 'contractor', {
    contractor_profiles: { verification_status: 'verified' }, publications: publication,
    publication_requests: [{ id: 'l1', request_version_id: 'rv1', trade_id: 't1', safe_title: 'Maçonnerie et enduits', safe_scope: 'Murs et enduits.', technical_scope: [], works_scope: works }],
    trades: [{ id: 't1', name_fr: 'Maçonnerie' }], publication_lot_availability: [{ publication_request_id: 'l1', accepts_offers: true }],
  }, `/app/artisan/publications/${id}`);
  await page.getByRole('button', { name: 'Un seul prix' }).click();
  await page.getByLabel('Prix proposé (TND)').fill('17000');
  await page.getByLabel('Délai (jours)').fill('21');
  await page.getByLabel('Proposition technique / inclusions').fill('Fourniture et pose.');
  await shot(page, 'devis-un-seul-prix', isMobile);
  await page.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect.poll(() => sent['/api/bids/submit']).toBeTruthy();
  expect(sent['/api/bids/quote/lines'].lines).toEqual([]);
  expect(sent['/api/bids/items']).toMatchObject({ price_millimes: 17000000 });
});

test('Client : trois offres comparées, sans cacher ce qui les rend différentes', async ({ page, isMobile }, testInfo) => {
  const line = (offer: number, n: number, quantity: number, price: number, supply = 'included', more = {}) => ({ id: `q${offer}${n}`, bid_item_id: `i${offer}`, section: 'other', designation: works[n].label, unit: 'm²', quantity_milli: quantity * 1000, unit_price_millimes: price * 1000, total_millimes: quantity * price * 1000, position: n + 1, work_item_id: works[n].id, price_tax: 'ht', supply, quality: null, delivery: null, ...more });
  const prices = [15360, 17130, 18920], days = [21, 14, 25], pros = [1, 2, 3].map(n => `40000000-0000-4000-8000-00000000000${n}`);
  await open(page, 'client', {
    publications: publication, projects: { client_id: userId },
    publication_requests: [{ id: 'l1', request_version_id: 'rv1', trade_id: 't1', safe_title: 'Maçonnerie et enduits', safe_scope: 'Murs et enduits.', technical_scope: [], works_scope: works }],
    publication_lot_availability: [{ publication_request_id: 'l1', request_id: 'r1', accepts_offers: true }], publication_verified_contractors: [pros[1], pros[2]],
    bids: pros.map((contractor_id, n) => ({ id: `b${n}`, contractor_id })),
    bid_versions: pros.map((_, n) => ({ id: `v${n}`, bid_id: `b${n}`, version_no: 1, status: 'submitted', validity: 'current', submitted_at: '2026-12-10T10:00:00Z', publication_id: id })),
    bid_items: pros.map((_, n) => ({ id: `i${n}`, bid_version_id: `v${n}`, request_id: 'r1', request_version_id: 'rv1', price_millimes: prices[n] * 1000, duration_days: days[n], inclusions: n === 2 ? 'Nettoyage du chantier compris.' : 'Ouvrages détaillés dans le devis.', exclusions: n === 1 ? 'Échafaudage' : null })),
    bid_quote_lines: [line(0, 0, 120, 52, 'included', { quality: 'standard', delivery: 'included' }), line(0, 1, 260, 20), line(0, 2, 140, 28),
      line(1, 0, 120, 50), line(1, 1, 260, 21), line(1, 2, 140, 27), line(1, 3, 90, 21), line(2, 0, 120, 57), line(2, 1, 260, 22), line(2, 2, 140, 30), line(2, 3, 90, 24)],
  }, `/app/publications/${id}`);
  const offers = page.getByTestId('offer-card');
  await expect(offers).toHaveCount(3);
  await expect(page.getByRole('note')).toContainText('Ouvrages : certains n’ont pas de prix.');
  await expect(page.locator('#offres')).toContainText('14 joursDélai le plus court · Offre 2');
  await expect(page.locator('#offres')).toContainText('4 sur 4Devis le plus complet · Offres 2, 3');
  // Offre 1 est la moins chère mais il lui manque un ouvrage : jamais présentée comme la meilleure.
  await expect(page.locator('#offres')).toContainText('17 130 TNDOffre complète la moins chère · Offre 2');
  await expect(offers.nth(2)).toContainText('Prix incomplet');
  await expect(offers.nth(0)).toContainText('Offre complète la moins chère');
  await expect(page.locator('#offres')).not.toContainText('Prix le plus bas');
  await expect(offers.nth(2)).toContainText('3 sur 4');
  await expect(offers.nth(2)).toContainText('Sans prix : Chape');
  await expect(offers.nth(1)).toContainText('+ 1 790 TND');
  await expect(offers.nth(2)).not.toContainText('sous la moyenne');
  await expect(offers.nth(1)).toContainText('5 %au-dessus de la moyenne'); // moyenne des seules offres complètes
  await expect(page.getByRole('grid', { name: 'Prix par ouvrage du lot Maçonnerie et enduits' }).getByRole('row').filter({ hasText: 'Chape' })).toContainText('Sans prix');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath(`offers-completeness-${isMobile ? 'mobile-390' : 'pc-1440'}.png`), fullPage: true });
  await shot(page, 'comparer-offres', isMobile);
  await page.getByRole('button', { name: 'Plus rapide d’abord' }).click();
  await expect(offers.nth(0).getByRole('heading')).toHaveText('Offre 2');
  await page.getByRole('button', { name: 'Moins cher d’abord' }).click();
  await expect(offers.nth(0).getByRole('heading')).toHaveText('Offre 2');
  await expect(offers.nth(2).getByRole('heading')).toHaveText('Offre 1');
  await offers.nth(2).locator('summary').click();
  await expect(offers.nth(2).getByRole('button', { name: 'Exporter le devis PDF' })).toBeVisible();
  await expect(offers.nth(2)).toContainText('Livraison comprise');
  await shot(page, 'comparer-offres-devis-ouvert', isMobile);
});
