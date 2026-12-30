import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';

// Simulateur public (#601) sans compte ni Supabase : la façade et l'envoi du PDF sont simulés
// par interception réseau. Les montants ci-dessous sont des valeurs de TEST, pas des prix de marché.
const work = (code: string, label: string, relevance: string, types = ['construction', 'renovation']) => ({ id: `00000000-0000-4000-8000-${code.length.toString().padStart(12, '0')}${code}`.slice(0, 36), code, label, unitCode: 'm2', relevance, projectTypes: types, aliases: [] });
const lot = (code: string, label: string, works: any[], types = ['construction', 'renovation']) => ({ id: `lot-${code}`, code, label, relevance: 'usual', projectTypes: types,
  subLots: [{ id: `sub-${code}`, code: `sub-${code}`, label, relevance: 'usual', projectTypes: types, works }] });
let i = 0;
const rate = (p: Record<string, unknown>) => ({ code: `test.${i++}`, measure: 'cost', projectKind: 'construction', scope: 'house', variant: 'all', basis: 'm2', label: 'x', lotCodes: [], workCodes: [], position: i,
  revision: 1, min: 0, max: 0, sourceCode: 'test-source', sourceLocator: 'test', verifiedAt: '2026-12-09', ...p });
const catalog = {
  catalogVersion: { code: 'TN-TEST', countryCode: 'TN', effectiveFrom: '2026-01-01' },
  lots: [
    lot('btp_lot_studies', 'Études et préparation', [{ ...work('btp_work_architectural_plans', 'Plans architecturaux', 'verify', ['construction']), id: 'a0000000-0000-4000-8000-000000000001' }], ['construction']),
    lot('btp_lot_earth_structure', 'Terrassement et gros œuvre', [{ ...work('btp_work_masonry', 'Maçonnerie et cloisons', 'usual', ['construction']), id: 'a0000000-0000-4000-8000-000000000002' }], ['construction']),
    lot('btp_lot_plumbing', 'Plomberie et sanitaires', [{ ...work('btp_work_water_network', 'Réseaux alimentation et évacuation', 'usual'), id: 'a0000000-0000-4000-8000-000000000003' }]),
    lot('btp_lot_outdoor', 'Aménagements extérieurs', [{ ...work('btp_work_pool', 'Piscine', 'optional'), id: 'a0000000-0000-4000-8000-000000000004' }]),
  ],
  rates: [
    rate({ variant: 'standard', min: 800000, max: 1200000, label: 'Base standard' }),
    rate({ variant: 'confort', min: 1200000, max: 1500000, label: 'Base confort' }),
    rate({ variant: 'premium', min: 1500000, max: 2500000, label: 'Base premium' }),
    rate({ basis: 'share_bp', min: 4500, max: 4500, label: 'Gros œuvre (fondations, murs, toiture)', lotCodes: ['btp_lot_earth_structure'] }),
    rate({ basis: 'share_bp', min: 800, max: 800, label: 'Plomberie et sanitaires', lotCodes: ['btp_lot_plumbing'] }),
    rate({ basis: 'share_bp', min: 500, max: 1000, label: 'Architecte et ingénieur', lotCodes: ['btp_lot_studies'], workCodes: ['btp_work_architectural_plans'] }),
  ],
  sources: [{ code: 'test-source', title: 'Source de test', publisher: 'Éditeur de test', kind: 'market_survey', uri: 'https://example.invalid/test', publishedOn: null, accessedOn: '2026-12-09' }],
};

async function mockApi(page: Page, posts: any[]) {
  await page.route('**/api/public/simulator', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: catalog } });
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: { reference: 'SIM-261209-AB12C', email: 'sami@example.tn' } } });
  });
}

test('simulateur : questions au clic, rapport chiffré par poste, PDF par e-mail et passage au compte', async ({ page }, testInfo) => {
  const posts: any[] = [];
  await mockApi(page, posts);
  await page.goto('/simulateur');
  await expect(page.getByRole('heading', { level: 1, name: 'Que voulez-vous faire ?' })).toBeVisible();
  await expect(page.locator('img[src="/simulateur/construire.webp"]')).toBeVisible();
  await page.getByRole('button', { name: /Construire ma maison/ }).click();
  await page.getByRole('button', { name: /Villa avec étage/ }).click();
  await page.getByRole('button', { name: /J’ai le terrain/ }).click();
  await page.getByRole('button', { name: '200 m²' }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /Piscine/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^Nabeul/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /Dans 3 à 6 mois/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Villa R+1 à Nabeul' })).toBeVisible({ timeout: 10_000 });

  // 200 m² × 1 200 à 1 500 TND (confort) : gros œuvre 45 % = 108 000 à 135 000 TND
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText('Gros œuvre (fondations, murs, toiture)')).toBeVisible();
  await expect(panel.getByText('108 000 – 135 000')).toBeVisible();
  await expect(panel.locator('p', { hasText: 'Postes à préciser sur devis' })).toContainText('Piscine');
  await expect(panel.getByText(/non contractuelle/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Premium' }).click();
  await expect(panel.getByText('135 000 – 225 000')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Recevoir .*rapport.*PDF/ })).toHaveCount(1);
  const shot = testInfo.outputPath(`simulateur-rapport-${testInfo.project.name}.png`);
  await page.screenshot({ path: shot, fullPage: true });
  await testInfo.attach(`simulateur-rapport-${testInfo.project.name}`, { path: shot, contentType: 'image/png' });

  await page.getByRole('tab', { name: 'Lots et travaux' }).click();
  await page.getByRole('checkbox', { name: /Plans architecturaux/ }).uncheck();
  await page.getByRole('tab', { name: 'Coût' }).click();
  await expect(panel.getByText('Architecte et ingénieur')).toHaveCount(0);

  await page.getByRole('button', { name: /^Recevoir .*rapport.*PDF/ }).first().click();
  await page.getByLabel('Prénom').fill('Sami');
  await page.getByLabel('Nom', { exact: true }).fill('Ben Ali');
  await page.getByLabel('Téléphone mobile').fill('+216 98 123 456');
  await page.getByLabel('Adresse e-mail').fill('sami@example.tn');
  await page.getByRole('button', { name: 'Recevoir mon rapport gratuit' }).click();
  await expect(page.getByText('Cochez la case d’accord pour recevoir le rapport.')).toBeVisible();
  expect(posts).toHaveLength(0);
  await page.getByRole('checkbox', { name: /J’accepte que D\.A\.O\./ }).check();
  await page.getByRole('button', { name: 'Recevoir mon rapport gratuit' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Votre rapport est en route, Sami/ })).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0].consent).toBe(true);
  expect(posts[0].answers).toMatchObject({ kind: 'construction', model: 'r1', stage: 'land', governorate: 'Nabeul', tier: 'premium', removed: ['btp_work_architectural_plans'] });
  expect(Object.keys(posts[0])).not.toContain('report');

  await page.getByRole('button', { name: 'Créer mon espace client' }).click();
  await expect(page).toHaveURL(/\/auth\/register\?simulation=1$/);
  await expect(page.getByText('Votre simulation sera reprise')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Client/ })).toBeChecked();
  await expect(page.getByPlaceholder('Email')).toHaveValue('sami@example.tn');
  const pending = await page.evaluate(() => JSON.parse(localStorage.getItem('dao-simulation-en-attente') ?? 'null'));
  expect(pending.answers.kind).toBe('construction');
});

test('accueil : le projet choisi répond à la première question du simulateur', async ({ page }) => {
  await mockApi(page, []);
  await page.goto('/');
  const choices = page.getByRole('group', { name: 'Que voulez-vous faire ?' });
  await choices.getByRole('button', { name: 'Rénover mon logement' }).click();
  await expect(choices.getByRole('button', { name: 'Rénover mon logement' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Simuler mon projet', exact: true }).first().click();
  await expect(page).toHaveURL(/\/simulateur$/);
  await expect(page.getByRole('button', { name: /Un appartement/ })).toBeVisible();
  await page.getByRole('button', { name: '← Retour' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Que voulez-vous faire ?' })).toBeVisible();
});

test('simulateur : ouverture limitée, le prix s’affiche sans demander de coordonnées', async ({ page, context, baseURL }) => {
  const posts: any[] = [];
  await mockApi(page, posts);
  await context.addCookies([{ name: 'dao_vitrine', value: '1', url: baseURL! }]);
  await page.goto('/simulateur?projet=construction');
  await page.getByRole('button', { name: /Villa avec étage/ }).click();
  await page.getByRole('button', { name: /J’ai le terrain/ }).click();
  await page.getByRole('button', { name: '200 m²' }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Passer' }).click();
  await page.getByRole('button', { name: /^Nabeul/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /Dans 3 à 6 mois/ }).click();
  await expect(page.getByRole('tabpanel').getByText('108 000 – 135 000')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Rapport PDF : bientôt disponible').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /PDF/ })).toHaveCount(0);
  expect(posts).toHaveLength(0);
});

test('simulateur : sans prix vérifié, aucun montant n’est affiché', async ({ page }, testInfo) => {
  const posts: any[] = [];
  await page.route('**/api/public/simulator', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: { ...catalog, rates: [], sources: [] } } });
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: { reference: 'SIM-261230-ABCDE', email: 'sami@example.tn' } } });
  });
  await page.goto('/simulateur');
  await page.getByRole('button', { name: /Rénover mon logement/ }).click();
  await page.getByRole('button', { name: /Un appartement/ }).click();
  await page.getByRole('button', { name: /Salle de bain/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /Tout refaire/ }).click();
  const dimension = page.getByRole('textbox', { name: /Autre valeur/ });
  await dimension.fill('4.55');
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeDisabled();
  await dimension.fill('4.5');
  const savedSize = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('dao-simulateur-session') ?? '{}').answers?.sizes?.bathroom);
  await expect.poll(savedSize).toBe(4.5);
  await dimension.fill('4,5');
  await expect.poll(savedSize).toBe(4.5);
  await expect(dimension).toHaveAttribute('aria-invalid', 'false');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^Tunis/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /Je me renseigne/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Rénovation : salle de bain à Tunis/ })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('tabpanel').getByText('Pas encore chiffrable')).toBeVisible();
  await expect(page.getByText(/salle de bain 4,5 m²/i).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('1098-salle-de-bain-4-5.png'), fullPage: true });
  await testInfo.attach('1098-salle-de-bain-4-5', { path: testInfo.outputPath('1098-salle-de-bain-4-5.png'), contentType: 'image/png' });
  await expect(page.locator('body')).not.toContainText(/\d TND/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: /^Recevoir .*rapport.*PDF/ }).first().click();
  await page.getByLabel('Prénom').fill('Sami');
  await page.getByLabel('Nom', { exact: true }).fill('Ben Ali');
  await page.getByLabel('Téléphone mobile').fill('+216 98 123 456');
  await page.getByLabel('Adresse e-mail').fill('sami@example.tn');
  await page.getByRole('checkbox', { name: /J’accepte que D\.A\.O\./ }).check();
  await page.getByRole('button', { name: 'Recevoir mon rapport gratuit' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].answers.sizes.bathroom).toBe(4.5);
});

test('simulateur : onglet ouvert réactualise la façade et retire les anciens montants', async ({ page }) => {
  let published = true;
  let reads = 0;
  await page.route('**/api/public/simulator', route => {
    reads++;
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: { data: { ...catalog, rates: published ? catalog.rates : [], sources: published ? catalog.sources : [] } } });
  });
  await page.goto('/simulateur');
  await page.getByRole('button', { name: /Construire ma maison/ }).click();
  await page.getByRole('button', { name: /Villa avec étage/ }).click();
  await page.getByRole('button', { name: /J’ai le terrain/ }).click();
  await page.getByRole('button', { name: '200 m²' }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Passer' }).click();
  await page.getByRole('button', { name: /^Nabeul/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /Dans 3 à 6 mois/ }).click();
  await expect(page.getByRole('tabpanel').getByText('108 000 – 135 000')).toBeVisible({ timeout: 10_000 });
  published = false;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => reads).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('tabpanel').getByText('Pas encore chiffrable')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('108 000 – 135 000');
  // A published guide can supply an indicative range after the itemised rate is withdrawn.
  await page.route('**/api/public/simulator', route => route.fulfill({ json: { data: {
    ...catalog, rates: [], sources: [], guides: [{ ...catalog.rates[1], source: catalog.sources[0] }]
  } } }));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const nationalGuide = page.getByText('Repère national hors options');
  if (page.viewportSize()!.width < 701) await expect(nationalGuide).toBeHidden();
  else await expect(nationalGuide).toBeVisible();
  await expect(page.getByRole('tabpanel').getByText('240 000 TND à 300 000 TND').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('simulateur : lien du rapport e-mail garde la référence pour la reprise', async ({ page }) => {
  await page.goto('/simulateur/reprendre?ref=SIM-261209-AB12C');
  await expect(page.getByRole('heading', { name: 'Reprendre ma simulation' })).toBeVisible();
  const pending = await page.evaluate(() => JSON.parse(localStorage.getItem('dao-simulation-en-attente') ?? 'null'));
  expect(pending.reference).toBe('SIM-261209-AB12C');
  await page.goto('/simulateur/reprendre?ref=../../x');
  await expect(page.getByRole('heading', { name: 'Lien incomplet' })).toBeVisible();
});

// Quatre types de projet (21/12/2026) : bâtiment et autre construction, valeurs FACTICES identifiées.
const demoRate = (p: Record<string, unknown>) => rate({ sourceCode: 'valeur-factice-dao', sourceLocator: 'factice', ...p });
const demoCatalog = {
  ...catalog,
  rates: [
    demoRate({ projectKind: 'building', scope: 'housing', variant: 'confort', min: 1_100_000, max: 1_600_000, label: 'Immeuble de logements — confort' }),
    demoRate({ projectKind: 'building', scope: 'basement', variant: 'park', min: 1_000_000, max: 1_400_000, label: 'Parking en sous-sol' }),
    demoRate({ projectKind: 'other', scope: 'fence_wall', variant: 'medium', basis: 'unit', min: 260_000, max: 420_000, label: 'Mur de clôture enduit de 2 m' }),
    demoRate({ measure: 'duration', projectKind: 'building', scope: 'housing', basis: 'project', min: 540, max: 900, label: 'Construction d’un immeuble' }),
  ],
  sources: [...catalog.sources, { code: 'valeur-factice-dao', title: 'Valeur factice', publisher: 'D.A.O.', kind: 'dao_rule', uri: null, publishedOn: null, accessedOn: '2026-12-21' }],
};

test('simulateur : l’écran 1 propose 4 cartes photo et chaque parcours se termine par un prix', async ({ page }) => {
  await page.route('**/api/public/simulator', route => route.fulfill({ json: { data: demoCatalog } }));
  await page.goto('/simulateur');
  for (const name of [/Construire ma maison/, /Rénover mon logement/, /Construire un bâtiment/, /Autre construction/]) await expect(page.getByRole('button', { name })).toBeVisible();
  await page.getByRole('button', { name: /Construire un bâtiment/ }).click();
  await page.getByRole('button', { name: /Logements/ }).click();
  await page.getByRole('button', { name: /4 niveaux/ }).click();
  await page.getByRole('button', { name: '1500 m²' }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /Parking en sous-sol/ }).click();
  await page.getByRole('button', { name: /^Tunis/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Immeuble de logements à Tunis' })).toBeVisible({ timeout: 10_000 });
  const panel = page.getByRole('tabpanel');
  // 1 500 m² × 1 100–1 600 + emprise 375 m² × 1 000–1 400
  await expect(panel.getByText('2 025 000 TND à 2 925 000 TND').first()).toBeVisible();
  await expect(panel.getByText(/pas encore relus par un professionnel/)).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Lots et travaux' })).toHaveCount(0);
  await expect(panel.getByText(/non contractuelle/).first()).toBeVisible();
  // Le nombre exact de niveaux se règle dans le rapport : 1 500 m² sur 5 niveaux = 300 m² d'emprise.
  const settings = page.getByRole('region', { name: 'Ajustez votre projet' });
  await settings.getByRole('group', { name: 'Nombre de niveaux' }).getByRole('button', { name: 'Plus' }).click();
  await expect(panel.getByText(/^300 m² d’emprise/)).toBeVisible();
});

test('simulateur : clôture chiffrée au mètre linéaire', async ({ page }) => {
  await page.route('**/api/public/simulator', route => route.fulfill({ json: { data: demoCatalog } }));
  await page.goto('/simulateur');
  await page.getByRole('button', { name: /Autre construction/ }).click();
  await page.getByRole('button', { name: /Clôture ou mur/ }).click();
  await page.getByRole('button', { name: /Mur en parpaings/ }).click();
  await page.getByRole('button', { name: /^2 m/ }).click();
  await page.getByRole('button', { name: '80 m' }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^Nabeul/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('tabpanel').getByText('21 000 TND à 33 500 TND').first()).toBeVisible({ timeout: 10_000 });
});

test('simulateur : piscine sans prix vérifié : estimation indisponible, jamais un montant inventé', async ({ page }) => {
  await page.route('**/api/public/simulator', route => route.fulfill({ json: { data: { ...catalog, rates: [], sources: [] } } }));
  await page.goto('/simulateur');
  await page.getByRole('button', { name: /Autre construction/ }).click();
  await page.getByRole('button', { name: /Piscine/ }).click();
  await page.getByRole('button', { name: /^Béton/ }).click();
  await page.getByRole('button', { name: '32 m²' }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^Nabeul/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('tabpanel').getByText('Estimation indisponible pour l’instant')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('body')).not.toContainText(/\d TND/);
});

test('simulateur : sur téléphone, un seul bouton PDF en pleine largeur et aucune bulle par-dessus', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mise en page du téléphone');
  await page.route('**/api/public/simulator', route => route.fulfill({ json: { data: catalog } }));
  await page.goto('/simulateur?projet=construction');
  await page.getByRole('button', { name: /Villa avec étage/ }).click();
  await page.getByRole('button', { name: /J’ai le terrain/ }).click();
  await page.getByRole('button', { name: '200 m²' }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  for (const wish of [/^Piscine/, /^Garage/, /^Terrasse/, /^Jardin/, /^Cuisine équipée/]) await page.getByRole('button', { name: wish }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^Sfax/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /Dans 3 à 6 mois/ }).click();
  await expect(page.getByRole('tabpanel')).toBeVisible({ timeout: 10_000 });

  const pdf = page.getByRole('button', { name: /rapport.*PDF/ });
  await expect(pdf).toHaveCount(1);
  const box = (await pdf.boundingBox())!;
  expect(box.x).toBeCloseTo(390 - box.x - box.width, 0);
  expect(box.width).toBeGreaterThan(340);
  // le crayon reste sur la ligne du libellé, à sa droite
  const chip = page.getByRole('button', { name: /Piscine, .*\(modifier\)/ });
  const [text, pencil] = [(await chip.locator('span').first().boundingBox())!, (await chip.locator('svg').boundingBox())!];
  expect(pencil.x).toBeGreaterThanOrEqual(text.x + text.width);
  // l’aide reste accessible, dans l’en-tête
  await page.getByRole('button', { name: 'Aide D.A.O.' }).click();
  await expect(page.getByRole('dialog', { name: 'Aide D.A.O.' })).toBeVisible();
});

test('simulateur : le projet se règle dans le rapport et le total suit', async ({ page }) => {
  const source = { code: 'estimation-dao', title: 'Test', publisher: 'D.A.O.', kind: 'dao_rule', uri: null, publishedOn: null, accessedOn: '2026-12-29' };
  const codes = ['earthworks', 'foundations', 'structure', 'masonry', 'waterproofing', 'roof_waterproofing_surface', 'facade_render', 'floor_screed_surface', 'tiling', 'painting', 'water_network',
    'electrical_point_count', 'sanitary_fixture_count', 'demolition_surface', 'kitchen', 'pool', 'garage', 'terrace', 'garden'].map(c => `btp_work_${c}`).concat(['inner_plaster', 'aluminium_window', 'inner_door', 'misc'].map(c => `dao_price_${c}`));
  const own = { ...catalog, rates: [], sources: [], workPrices: codes.map(code => ({ code, unitCode: 'm2', amount: 100000 })),
    guides: [{ code: 'g', projectKind: 'construction', scope: 'house', variant: 'confort', basis: 'm2', label: 'Maison', min: 1000000, max: 1200000, source }] };
  await page.route('**/api/public/simulator', route => route.fulfill({ json: { data: own } }));
  await page.addInitScript(() => { if (!sessionStorage.getItem('dao-simulateur-session')) sessionStorage.setItem('dao-simulateur-session', JSON.stringify({ screen: 'report',
    answers: { kind: 'construction', model: 'single_storey', tier: 'confort', sizes: { surface: 150 }, rooms: [], wishes: ['garden'], governorate: 'Sousse' } })); });
  await page.goto('/simulateur');
  const settings = page.getByRole('region', { name: 'Ajustez votre projet' });
  const total = settings.locator('p', { hasText: 'Total indicatif' });
  await expect(settings.getByLabel('Jardin')).toHaveValue('100');
  await expect(settings.getByRole('group', { name: 'Chambres' })).toContainText('3');
  const proposed = await total.innerText();
  await settings.getByRole('group', { name: 'Salles de bain' }).getByRole('button', { name: 'Plus' }).click();
  await expect(total).not.toHaveText(proposed);
  // le jardin proposé tient dans la place qui reste, accès compris ; un jardin trop grand est signalé
  await settings.getByLabel('Terrain').fill('200');
  await expect(settings.getByLabel('Jardin')).toHaveValue('30');
  await settings.getByLabel('Jardin').fill('90');
  await expect(settings.getByText(/240 m² au sol, pour un terrain de 200 m²/)).toBeVisible();
  await settings.getByLabel('Terrain').fill('');
  await settings.getByRole('button', { name: 'Revenir aux valeurs proposées' }).click();
  await expect(total).toHaveText(proposed, { useInnerText: true });
  await settings.getByRole('group', { name: 'Options' }).getByRole('button', { name: /Jardin/ }).click();
  await expect(settings.getByLabel('Jardin')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('simulateur : choix sans doublon, « Passer » sans choix seulement, fin jamais annoncée trop tôt', async ({ page }) => {
  await page.route('**/api/public/simulator', route => route.fulfill({ json: { data: demoCatalog } }));
  await page.goto('/simulateur');
  await page.getByRole('button', { name: /Autre construction/ }).click();
  await expect(page.getByText('Question 2', { exact: true })).toBeVisible();
  await expect(page.getByText(/dernière question/)).toHaveCount(0);
  await page.getByRole('button', { name: '← Retour' }).click();
  await page.getByRole('button', { name: /Rénover mon logement/ }).click();
  await page.getByRole('button', { name: /Une maison/ }).click();
  const room = (name: RegExp) => page.getByRole('button', { name });
  for (const name of [/^✓?Cuisine/, /^✓?Chambres/, /^✓?Façade/, /Tout le logement/]) await room(name).click();
  await expect(page.locator('main button[aria-pressed="true"]')).toHaveCount(2); // tout le logement et la façade
  await room(/^✓?Cuisine/).click();
  await expect(room(/Tout le logement/)).toHaveAttribute('aria-pressed', 'false');
  await page.goto('/simulateur?projet=construction');
  await room(/Villa avec étage/).click(); await room(/J’ai une idée/).click(); await room(/^Continuer$/).click();
  await expect(room(/^Continuer$/)).toHaveCount(0); await expect(room(/^Passer$/)).toBeVisible();
  await room(/Jardin/).click();
  await expect(room(/^Passer$/)).toHaveCount(0); await expect(room(/^Continuer$/)).toBeVisible();
});

test('simulateur #1098 : commerce 80 m², correction 400 m² et reprise après indisponibilité', async ({ page }, testInfo) => {
  let unavailable = false;
  const data = { ...catalog, rates: [rate({ projectKind: 'building', scope: 'commercial', variant: 'confort', min: 1_000_000, max: 1_200_000, label: 'Commerce test' }), rate({ measure: 'duration', projectKind: 'building', scope: 'commercial', variant: 'all', min: 450, max: 780, label: 'Durée test issue de la ligne DEV explicitement fictive' })] };
  await page.route('**/api/public/simulator', route => unavailable ? route.fulfill({ status: 503, json: { error: 'Test' } }) : route.fulfill({ json: { data } }));
  await page.goto('/simulateur?projet=building');
  await page.getByRole('button', { name: /^Commerce/ }).click();
  await page.getByRole('button', { name: /^2 niveaux/ }).click();
  const dimension = page.getByRole('textbox', { name: /Autre valeur/ });
  await dimension.fill('-80');
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeDisabled();
  await dimension.fill('80');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^Non/ }).click();
  await page.getByRole('button', { name: /^Tunis/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByText(/Surface totale déclarée : 80 m² sur 2 niveaux/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('tabpanel').getByText('80 000 TND à 96 000 TND').first()).toBeVisible();
  await expect(page.getByTestId('simulator-kpi-duration')).not.toHaveText('À venir');
  const pdfAction = page.locator('[data-testid="simulator-report-action"]:visible');
  await expect(pdfAction).toHaveCount(1);
  await expect(pdfAction).toHaveCSS('background-color', 'rgb(242, 107, 29)');
  const summaryValues = page.locator('[data-testid^="simulator-kpi-"]');
  await expect(summaryValues).toHaveCount(4);
  const summaryTiles = summaryValues.locator('xpath=../..');
  const summaryBounds = await summaryTiles.evaluateAll(nodes => nodes.map(node => {
    const { top, height } = node.getBoundingClientRect();
    return { top: Math.round(top), height: Math.round(height) };
  }));
  expect(new Set(summaryBounds.map(tile => tile.top)).size).toBe(1);
  expect(new Set(summaryBounds.map(tile => tile.height)).size).toBe(1);
  const summaryFits = await summaryValues.evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth));
  expect(summaryFits).toBe(true);
  const complexityWord = summaryValues.filter({ hasText: 'Intermédiaire' }).locator('span').first();
  await expect(complexityWord).toHaveText('Intermédiaire');
  // Range measures actual rendered text, not the span's full box: no split word at 390 px.
  expect(await complexityWord.evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getClientRects().length;
  })).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('1098-commerce-80.png'), fullPage: true });
  await testInfo.attach('1098-commerce-80', { path: testInfo.outputPath('1098-commerce-80.png'), contentType: 'image/png' });
  const area = page.getByLabel('Surface totale construite');
  await area.fill('400');
  await expect(page.getByRole('tabpanel').getByText('400 000 TND à 480 000 TND').first()).toBeVisible();
  unavailable = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('heading', { name: 'Simulateur momentanément indisponible' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('1098-indisponible.png'), fullPage: true });
  unavailable = false;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText(/Surface totale déclarée : 400 m² sur 2 niveaux/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('tabpanel').getByText('400 000 TND à 480 000 TND').first()).toBeVisible();
});

test('simulateur #1098 : hangar 25 m²', async ({ page }, testInfo) => {
  const data = { ...catalog, rates: [rate({ projectKind: 'other', scope: 'hangar', variant: 'metal', min: 200_000, max: 300_000, label: 'Hangar test' }), rate({ measure: 'duration', projectKind: 'other', scope: 'hangar', variant: 'all', min: 90, max: 240, label: 'Durée test issue de la ligne DEV explicitement fictive' })] };
  await page.route('**/api/public/simulator', route => route.fulfill({ json: { data } }));
  await page.goto('/simulateur?projet=other');
  await page.getByRole('button', { name: /Hangar ou garage/ }).click();
  await page.getByRole('button', { name: /Charpente métallique/ }).click();
  await page.getByRole('textbox', { name: /Autre valeur/ }).fill('25');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^Tunis/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByText(/Hangar à charpente métallique de 25 m²/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('tabpanel').getByText('5 000 TND à 7 500 TND').first()).toBeVisible();
  await expect(page.getByTestId('simulator-kpi-duration')).not.toHaveText('À venir');
  const pdfAction = page.locator('[data-testid="simulator-report-action"]:visible');
  await expect(pdfAction).toHaveCount(1);
  await expect(pdfAction).toHaveCSS('background-color', 'rgb(242, 107, 29)');
  const summaryValues = page.locator('[data-testid^="simulator-kpi-"]');
  await expect(summaryValues).toHaveCount(4);
  const summaryTiles = summaryValues.locator('xpath=../..');
  const summaryBounds = await summaryTiles.evaluateAll(nodes => nodes.map(node => {
    const { top, height } = node.getBoundingClientRect();
    return { top: Math.round(top), height: Math.round(height) };
  }));
  expect(new Set(summaryBounds.map(tile => tile.top)).size).toBe(1);
  expect(new Set(summaryBounds.map(tile => tile.height)).size).toBe(1);
  const summaryFits = await summaryValues.evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth)); 
  expect(summaryFits).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('1098-hangar-25.png'), fullPage: true });
  await testInfo.attach('1098-hangar-25', { path: testInfo.outputPath('1098-hangar-25.png'), contentType: 'image/png' });
});

// Réutilise les prix de recette de la migration canonique, sans créer de prix.
test('simulateur #1098 : salle de bain 4,5 m² avec estimation D.A.O. indicative', async ({ page }, testInfo) => {
  const seed = readFileSync(resolve(process.cwd(), '../dao-backend/supabase/migrations/20261231050000_btp_dao_price_list_v1.sql'), 'utf8');
  const workPrices = [...seed.matchAll(/^ {2}\(\d+,'([a-z0-9_]+)','([a-z0-9]+)','[^']+',(\d+)/gm)].map(m => ({ code: m[1], unitCode: m[2], amount: Number(m[3]) }));
  expect(workPrices.length).toBeGreaterThan(0);
  const source = { code:'estimation-dao', title:'Estimation indicative D.A.O.', publisher:'D.A.O.', kind:'dao_rule', uri:'https://dao.tn/simulateur', publishedOn:null, accessedOn:'2026-12-25' };
  const data = { ...catalog, rates: [], sources: [], workPrices, guides: [{ ...rate({ projectKind:'renovation', scope:'bathroom', variant:'all', basis:'unit', min:7250000, max:12000000, label:'Salle de bains complète' }), source }] };
  await page.route('**/api/public/simulator', route => route.fulfill({ json: { data } }));
  await page.addInitScript(() => { if (!sessionStorage.getItem('dao-simulateur-session')) sessionStorage.setItem('dao-simulateur-session', JSON.stringify({ screen:'report', answers:{ kind:'renovation', dwelling:'apartment', condition:'full', rooms:['bathroom'], sizes:{ bathroom:4.5 }, governorate:'Tunis', timing:'later' } })); });
  await page.goto('/simulateur');
  await expect(page.getByRole('heading', { level:1, name:/Rénovation : salle de bain à Tunis/ })).toBeVisible({timeout:10_000});
  await expect(page.getByText(/salle de bain 4,5 m²/i).first()).toBeVisible();
  await expect(page.getByRole('tabpanel').getByText(/7\s?000 TND à 11\s?500 TND/).first()).toBeVisible();
  await expect(page.getByRole('note')).toContainText('pas encore relus par un professionnel');
  await expect(page.getByRole('tabpanel').getByText('Pas encore chiffrable')).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('1098-salle-de-bain-estimation-indicative.png'),fullPage:true});
  await testInfo.attach('1098-salle-de-bain-estimation-indicative',{path:testInfo.outputPath('1098-salle-de-bain-estimation-indicative.png'),contentType:'image/png'});
});
