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
  if (process.env.SHOTS) { await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300); }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${isMobile ? 'telephone' : 'pc'}-${name}.png`, fullPage: true });
}

test('Artisan : prix par ouvrage, total calculé, ouvrage sans prix laissé de côté', async ({ page, isMobile }) => {
  const sent = await open(page, 'contractor', {
    contractor_profiles: { verification_status: 'verified' }, publications: publication,
    publication_requests: [{ id: 'l1', request_version_id: 'rv1', trade_id: 't1', safe_title: 'Maçonnerie et enduits', safe_scope: 'Murs et enduits.', technical_scope: [], works_scope: works }],
    trades: [{ id: 't1', name_fr: 'Maçonnerie' }], publication_lot_availability: [{ publication_request_id: 'l1', accepts_offers: true }],
  }, `/app/artisan/publications/${id}`);
  const lot = page.getByRole('region', { name: 'Prix du lot Maçonnerie et enduits' });
  await expect(lot.getByLabel('Prix proposé (TND)')).toHaveCount(0);
  for (const [label, quantity, price] of [['Maçonnerie en briques', '120', '52'], ['Enduit intérieur', '260', '20'], ['Enduit de façade', '140', '28']]) {
    await lot.getByLabel(`Quantité, ${label}`).fill(quantity);
    await lot.getByLabel(`Prix, ${label}`).fill(price);
  }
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

test('Client : ce que les prix comprennent et les ouvrages sans prix', async ({ page, isMobile }) => {
  const line = (n: number, quantity: number, price: number, more = {}) => ({ id: `q${n}`, bid_item_id: 'i1', section: 'other', designation: works[n].label, unit: 'm²', quantity_milli: quantity * 1000, unit_price_millimes: price * 1000, total_millimes: quantity * price * 1000, position: n + 1, work_item_id: works[n].id, price_tax: 'ht', supply: 'included', quality: null, delivery: null, ...more });
  await open(page, 'client', {
    publications: publication, projects: { client_id: userId },
    publication_requests: [{ id: 'l1', request_version_id: 'rv1', trade_id: 't1', safe_title: 'Maçonnerie et enduits', safe_scope: 'Murs et enduits.', technical_scope: [], works_scope: works }],
    publication_lot_availability: [{ publication_request_id: 'l1', request_id: 'r1', accepts_offers: true }],
    bids: [{ id: 'b1', contractor_id: 'c1' }],
    bid_versions: [{ id: 'v1', bid_id: 'b1', version_no: 1, status: 'submitted', validity: 'current', submitted_at: '2026-12-10T10:00:00Z', contractor_id: 'c1', publication_id: id, expires_at: '2027-12-10T10:00:00Z' }],
    bid_items: [{ id: 'i1', bid_version_id: 'v1', request_id: 'r1', request_version_id: 'rv1', price_millimes: 15360000, duration_days: 21, inclusions: 'Ouvrages détaillés dans le devis.', exclusions: null }],
    bid_quote_lines: [line(0, 120, 52, { quality: 'standard', delivery: 'included' }), line(1, 260, 20), line(2, 140, 28)],
  }, `/app/publications/${id}`);
  const offer = page.getByTestId('offer-card');
  await expect(offer).toContainText('Prix HT');
  await expect(offer).toContainText('Matériaux compris');
  await expect(offer).toContainText('Livraison comprise');
  await expect(offer).toContainText('Sans prix dans ce devis : Chape');
  await shot(page, 'devis-client', isMobile);
});
