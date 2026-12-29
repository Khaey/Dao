import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// Référentiel › Prix du marché, API simulée. Le calcul, les droits et l'historique sont couverts par market-prices-cases.mjs.
const LOTS = ['Maçonnerie et gros œuvre', 'Revêtements et finitions'];
const none = { high: 0, low: 0, other: 0 };
const ready = { quantityMin: 20000, quantityMax: 400000, trend: null, capped: false, linked: false, regions: ['Sousse', 'Monastir', 'Nabeul'], byRegion: null, byQuality: null, revision: 3, decision: null, excluded: none, outside: null };
const works = [
  { lot: 0, label: 'Maçonnerie en briques', amount: 45000, market: 51000, low: 48000, high: 55000, artisans: 5, projects: 4, trust: 'good', state: 'todo', excluded: { high: 1, low: 0, other: 0 }, outside: { kind: 'paper', amount: 50000 } },
  { lot: 0, label: 'Démolition de cloison', amount: 18000, artisans: 2, projects: 2, trust: 'low', state: 'wait' },
  { lot: 1, label: 'Carrelage au sol', amount: 60000, market: 69000, low: 58000, high: 80000, artisans: 7, projects: 5, trust: 'medium', state: 'todo', trend: 'rise', linked: true, excluded: { high: 0, low: 1, other: 2 } },
  { lot: 1, label: 'Enduit intérieur', amount: 19000, market: 20000, low: 18000, high: 22000, artisans: 8, projects: 6, trust: 'good', state: 'ok' },
  { lot: 1, label: 'Enduit de façade', amount: 26000, market: 22000, low: 19000, high: 25000, artisans: 6, projects: 4, trust: 'medium', state: 'todo' },
  { lot: 1, label: 'Chape', amount: 18000, artisans: 3, projects: 2, trust: 'low', state: 'wait' },
].map((w, n) => ({ ...ready, code: `btp_work_exemple_${n}`, unitCode: 'm2', proposed: (w as any).market, ...w }));
const settings = { id: 4, quotesFrom: '2027-01-05', effect: 'propose', minArtisans: 5, minProjects: 3, months: 12, minGap: 10, maxChange: 20, vat: 19, weightRecent: true, weightAwarded: true, weightDone: true, splitRegion: false, splitQuality: false, clientAnalysis: false };
const common = { description: '', relevance: 'usual', projectTypes: ['construction'], position: 1, sourceRef: 'Exemple', active: true };
const catalog = { countryCode: 'TN', versions: [], trades: [], rules: [], dependencies: [], measurementTemplates: [], priceBooks: 0, validation: null, events: [],
  version: { id: 'v', code: 'TN-2026.4', countryCode: 'TN', status: 'published', effectiveFrom: '2026-12-28', effectiveTo: null, provenance: {}, counts: { lots: 10, subLots: 24, works: 56, rules: 5 } },
  units: [{ code: 'm2', symbol: 'm²', label: 'mètre carré' }], lots: LOTS.map((label, n) => ({ ...common, id: `l${n}`, code: `l${n}`, label, tradeId: 't' })), subLots: LOTS.map((label, n) => ({ ...common, id: `s${n}`, code: `s${n}`, label, lotId: `l${n}` })),
  works: works.map((w, n) => ({ ...common, id: `w${n}`, code: w.code, label: w.label, subLotId: `s${w.lot}`, unitCode: 'm2', aliases: [], requiredInputs: [], measurementNote: '' })) };
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` }); };

async function open(page: Page, market: { rows: any[]; settings: any }) {
  const sent: any[] = [];
  let refuse = false;
  await page.route('**/api/**', route => route.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/rest/v1/rpc/btp_admin_catalog', route => route.fulfill({ json: catalog }));
  await page.route('**/api/dao/simulator', route => {
    const body = route.request().postDataJSON();
    if (body.action !== 'market_list') {
      sent.push(body);
      if (refuse) return route.fulfill({ status: 409, json: { error: 'La valeur a changé entre-temps. Rechargez la page.' } });
      if (body.action === 'market_settings') { const { expectedId, ...values } = body.input; market.settings = { ...values, id: Number(expectedId) + 1 }; }
      else market.rows = market.rows.map(r => r.code !== body.input.code ? r : body.action === 'market_accept' ? { ...r, amount: r.proposed, revision: r.revision + 1, state: 'ok', decision: { kind: 'accepted', at: '2027-02-01T09:00:00Z' } } : { ...r, state: 'kept', decision: { kind: 'kept', at: '2027-02-01T09:00:00Z' } });
    }
    return route.fulfill({ json: { data: market } });
  });
  await signIn(page, 'dao_admin', 'Admin');
  await page.goto('/app/dao/referential?tab=marche');
  await expect(page.getByRole('tab', { name: 'Prix du marché' })).toHaveAttribute('aria-selected', 'true');
  return { sent, refuse: (value: boolean) => { refuse = value; } };
}

test('prix du marché : voir, accepter ou garder un prix proposé', async ({ page }) => {
  const api = await open(page, { rows: works, settings });
  const table = page.getByRole('grid', { name: 'Prix du marché' }), line = (name: string) => table.getByRole('row').filter({ hasText: name });
  await expect(line('Maçonnerie en briques')).toContainText('51 TND/m²'); await expect(line('Maçonnerie en briques')).toContainText('+13 %');
  await expect(line('Démolition de cloison')).toContainText('2 sur 5'); await expect(line('Démolition de cloison').getByRole('button')).toHaveCount(0);
  await expect(line('Carrelage au sol').getByLabel('Hausse à vérifier')).toBeVisible();
  await noSideScroll(page); await shot(page, 'liste');
  await page.getByRole('button', { name: 'À valider 3' }).click(); await expect(line('Chape')).toHaveCount(0);
  await page.getByRole('button', { name: 'Voir Maçonnerie en briques' }).click();
  const panel = page.getByRole('dialog');
  for (const text of ['Nouveau prix proposé', '5 Artisans, 4 chantiers', '48 à 55 TND/m²', '1 (trop haut)', 'Sousse, Monastir, Nabeul', 'Devis papier : 50 TND/m²', 'Bonne']) await expect(panel).toContainText(text);
  await shot(page, 'prix-propose');
  api.refuse(true); await panel.getByRole('button', { name: 'Accepter ce prix' }).click();
  await expect(panel.getByRole('alert')).toContainText('changé entre-temps');
  api.refuse(false); await panel.getByRole('button', { name: 'Accepter ce prix' }).click();
  await expect(panel).toHaveCount(0); await expect(page.getByText('Nouveau prix enregistré : Maçonnerie en briques, 51 TND/m².')).toBeVisible();
  expect(api.sent.at(-1)).toEqual({ action: 'market_accept', input: { code: 'btp_work_exemple_0', expectedRevision: 3, proposed: 51000 } });
  await page.getByRole('button', { name: 'Voir Enduit de façade' }).click();
  await panel.getByRole('button', { name: 'Garder 26 TND' }).click();
  await page.getByRole('button', { name: 'Tous 6' }).click(); await expect(line('Enduit de façade')).toContainText('Prix gardé');
  await page.getByRole('button', { name: 'Voir Carrelage au sol' }).click();
  for (const text of ['Hausse rapide depuis trois mois', 'Comptes liés, comptés une seule fois', '2 (pose seule', '1 (trop bas)', 'Aucune']) await expect(panel).toContainText(text);
  await noSideScroll(page);
});

test('prix du marché : éteint sans date, réglages contrôlés', async ({ page }) => {
  const api = await open(page, { rows: works.map(w => ({ ...w, artisans: 0, projects: 0, state: 'wait', trust: 'low', market: undefined, proposed: undefined })), settings: { ...settings, quotesFrom: null } });
  await expect(page.getByText('Aucun devis n’est encore utilisé.')).toBeVisible();
  await shot(page, 'eteint');
  await page.getByRole('button', { name: 'Réglages' }).click();
  const panel = page.getByRole('dialog'), save = panel.getByRole('button', { name: 'Enregistrer' });
  await shot(page, 'reglages');
  await panel.getByLabel('Artisans différents, au moins').fill('2'); await expect(save).toBeDisabled(); await expect(panel.getByText('de 3 à 50')).toBeVisible();
  await panel.getByLabel('Artisans différents, au moins').fill('6');
  await panel.getByLabel('Utiliser les devis envoyés à partir du').fill('2026-01-01'); await expect(panel.getByText('La date ne peut pas être passée')).toBeVisible();
  await panel.getByLabel('Utiliser les devis envoyés à partir du').fill('2099-01-05');
  await panel.getByRole('radio', { name: /Aucun effet/ }).check(); await expect(panel.getByLabel('Changement maximum en une fois')).toHaveCount(0);
  await panel.getByLabel('Par région').check(); await panel.getByLabel('Montrer l’analyse aux Clients').check(); await shot(page, 'reglages-analyse'); await save.click();
  await expect(page.getByText('Réglages enregistrés.')).toBeVisible();
  const { id, ...values } = settings;
  expect(api.sent).toEqual([{ action: 'market_settings', input: { ...values, expectedId: '4', quotesFrom: '2099-01-05', minArtisans: 6, effect: 'none', splitRegion: true, clientAnalysis: true } }]);
  await noSideScroll(page);
});
