import { expect, test, type Page } from '@playwright/test';
import { analyseOffer, caughtUp } from '../../lib/offer-analysis';
import { summarizeComparableOfferPrices } from '../../lib/offer-summary';
import { noSideScroll, signIn } from './support/signed-in';

// Analyse D.A.O. d'une offre (#1012) : calcul pur, puis écran du Client avec une base simulée.
const uuid = (n: number) => `40000000-0000-4000-8000-00000000000${n}`;
const id = '20000000-0000-4000-8000-000000000001', project = '20000000-0000-4000-8000-000000000002';
const works = ['Maçonnerie en briques', 'Enduit intérieur', 'Enduit de façade', 'Chape'].map((label, n) => ({ id: `w${n}`, label, unitCode: 'm2', workCode: `btp_work_${n}`, custom: false, toConfirm: false, subLotId: null }));
const range = (n: number, low: number, high: number, trust: 'medium' | 'low' = 'medium') => ({ workId: `w${n}`, low: low * 1000, high: high * 1000, trust });
const ranges = [range(0, 40, 55), range(1, 17, 24), range(2, 24, 32), range(3, 16, 22)];
const quantities = [120, 260, 140, 90];
const line = (offer: number, n: number, price: number, more = {}) => ({ id: `q${offer}${n}`, bid_item_id: `i${offer}`, section: 'other', designation: works[n].label, unit: 'm²', quantity_milli: quantities[n] * 1000, unit_price_millimes: price * 1000, total_millimes: quantities[n] * price * 1000, position: n + 1, work_item_id: works[n].id, price_tax: 'ht' as string | null, supply: 'included' as string | null, quality: null, delivery: null as string | null, ...more });
const offer = (n: number, price: number, lines: ReturnType<typeof line>[]) => ({ itemId: `i${n}`, number: n + 1, priceMillimes: price * 1000, durationDays: 20, lines });
const first = offer(0, 15360, [line(0, 0, 52), line(0, 1, 20), line(0, 2, 28)]);
const second = offer(1, 17130, [line(1, 0, 50), line(1, 1, 21), line(1, 2, 27), line(1, 3, 21)]);
const third = offer(2, 18900, [line(2, 0, 57), line(2, 1, 22), line(2, 2, 30), line(2, 3, 24)]);
const all = [first, second, third];

test('un prix partiel ne fausse ni l’offre complète la moins chère ni l’écart', () => {
  expect(summarizeComparableOfferPrices([
    { priceMillimes: 18_920_000, complete: true },
    { priceMillimes: 17_130_000, complete: true },
    { priceMillimes: 5_000_000, complete: false },
  ])).toEqual({ completeCount: 2, lowestMillimes: 17_130_000, spreadMillimes: 1_790_000 });

  expect(summarizeComparableOfferPrices([
    { priceMillimes: 5_000_000, complete: false },
    { priceMillimes: 6_000_000, complete: false },
  ])).toEqual({ completeCount: 0, lowestMillimes: null, spreadMillimes: null });
});


test('un ouvrage oublié est estimé avec la quantité des autres offres', () => {
  const result = analyseOffer(first, null, all, works, ranges, 19);
  expect(result.works.map(work => work.verdict)).toEqual(['in', 'in', 'in', 'missing']);
  expect([result.compared, result.inside, result.trust, result.lotWorks]).toEqual([3, 3, 'medium', 4]);
  expect(result.added).toEqual({ low: 1440000, high: 1980000 });
  expect(result.probable).toEqual({ low: 16800000, high: 17340000 });
  expect(result.lot).toEqual({ low: 14020000, high: 19300000 });
  expect(caughtUp(first, result, all, works)?.number).toBe(2);
  expect(result.questions.map(question => question.kind)).toEqual(['missing']);
});

test('au-dessus et en dessous donnent une question, sans jamais citer le prix D.A.O.', () => {
  const low = offer(3, 9000, [line(3, 0, 30), line(3, 1, 25), line(3, 2, 24), line(3, 3, 22)]);
  const result = analyseOffer(low, ' Échafaudage ', [low], works, ranges, 19);
  expect(result.works.map(work => work.verdict)).toEqual(['low', 'high', 'in', 'in']);
  expect(result.questions).toEqual([{ kind: 'high', labels: ['Enduit intérieur'], price: 25000, unit: 'm²' }, { kind: 'low', labels: ['Maçonnerie en briques'], price: 30000, unit: 'm²' }, { kind: 'exclusions', labels: ['Échafaudage'] }]);
  expect(result.probable).toBeNull();
});

test('un prix TTC est ramené en HT, et le total reste dans la taxe de l’Artisan', () => {
  const ttc = offer(3, 15000, [line(3, 0, 59.5, { price_tax: 'ttc' }), line(3, 1, 23.8, { price_tax: 'ttc' }), line(3, 2, 29.75, { price_tax: 'ttc' })]);
  const result = analyseOffer(ttc, null, [ttc, second], works, ranges, 19);
  expect(result.works.slice(0, 3).map(work => work.ht)).toEqual([50000, 20000, 25000]);
  expect(result.added).toEqual({ low: 1714000, high: 2356000 });
  expect(caughtUp(ttc, result, [ttc, second], works)).toBeNull();
});

test('rien n’est comparé ni estimé quand l’offre ne dit pas ce que le prix comprend', () => {
  const vague = offer(3, 9000, [line(3, 0, 50, { supply: 'labour_only' }), line(3, 1, 20, { price_tax: null }), line(3, 2, 28, { delivery: 'extra' })]);
  const result = analyseOffer(vague, null, [vague, second], works, ranges, 19);
  expect(result.works.map(work => work.verdict)).toEqual(['labour', 'tax', 'delivery', 'missing']);
  expect([result.compared, result.added, result.probable]).toEqual([0, null, null]);
  expect(result.questions.map(question => question.kind)).toEqual(['tax', 'missing', 'delivery']);
  // Aucune autre offre ne donne de quantité, ou aucun prix D.A.O. : pas d'estimation.
  expect(analyseOffer(first, null, [first], works, ranges, 19).added).toBeNull();
  expect(analyseOffer(first, null, all, works, ranges.slice(0, 3), 19).added).toBeNull();
  expect(analyseOffer(first, null, all, works, [...ranges.slice(0, 3), range(3, 16, 22, 'low')], 19).trust).toBe('low');
  const single = analyseOffer(offer(4, 16000, []), null, [second], works, ranges, 19);
  expect([single.detailed, single.missing.length, single.lotWorks]).toEqual([false, 0, 4]); expect(single.questions.map(question => question.kind)).toEqual(['detail']);
});

const terms = { role: 'client', termsId: uuid(9), mode: 'percent', rateBps: 200, fixedMillimes: null, vatBps: 1900, accepted: false, inForce: null, locked: false, contractSigned: false, remainingMillimes: '0', declaredMillimes: '0', confirmedMillimes: '0', rejected: null, account: null };
const opened = { state: 'open', vatPercent: 19, prices: ranges, reachable: [uuid(3)] };
async function open(page: Page, analysis: object, commission: object = terms, arabic = false) {
  const sent: Array<{ path: string; body: any }> = []; let state = analysis;
  const tables: Record<string, unknown> = {
    publications: { id, project_id: project, visibility: 'public', status: 'published', published_at: '2026-12-01T00:00:00Z', safe_title: 'Villa à Sousse', safe_description: 'Gros œuvre terminé, murs et enduits à faire.', project_type: 'construction', surface_m2: 150, desired_start_date: null, indicative_budget_millimes: null, submission_deadline: null },
    projects: { client_id: '10000000-0000-4000-8000-000000000001' },
    publication_requests: [{ id: 'l1', request_version_id: 'rv1', trade_id: 't1', safe_title: 'Maçonnerie et enduits', safe_scope: 'Murs et enduits.', technical_scope: [], works_scope: works }],
    publication_lot_availability: [{ publication_request_id: 'l1', request_id: 'r1', accepts_offers: true }], publication_verified_contractors: [uuid(2), uuid(3)],
    bids: all.map((_, n) => ({ id: `b${n}`, contractor_id: uuid(n + 1) })),
    bid_versions: all.map((_, n) => ({ id: `v${n}`, bid_id: `b${n}`, version_no: 1, status: 'submitted', validity: 'current', submitted_at: '2026-12-10T10:00:00Z', publication_id: id })),
    bid_items: all.map((item, n) => ({ id: `i${n}`, bid_version_id: `v${n}`, request_id: 'r1', request_version_id: 'rv1', price_millimes: item.priceMillimes, duration_days: 20, inclusions: 'Ouvrages détaillés dans le devis.', exclusions: n === 1 ? 'Échafaudage' : null })),
    bid_quote_lines: all.flatMap(item => item.lines),
  };
  await page.route('**/rest/v1/**', route => { const name = new URL(route.request().url()).pathname.split('/').pop()!; return route.fulfill({ json: name === 'offer_analysis_v1' ? state : tables[name] ?? (route.request().url().includes('/rpc/') ? null : []) }); });
  await page.route('**/api/**', route => {
    const requestUrl = new URL(route.request().url()), path = requestUrl.pathname;
    if (path === '/api/professionals' && requestUrl.searchParams.get('view') === 'public') {
      const contractorId = requestUrl.searchParams.get('id');
      if (contractorId === uuid(2)) return route.fulfill({ json: { data: { id: contractorId, name: 'Artisan publié' } } });
      return route.fulfill({ status: contractorId === uuid(3) ? 404 : 403, json: { error: 'Fiche indisponible' } });
    }
    if (route.request().method() === 'POST') { sent.push({ path, body: route.request().postDataJSON() }); if (path === '/api/projects/commission') state = opened; }
    const data = path === '/api/messages/conversations' ? 'c1' : path === '/api/projects/commission' ? commission : path === '/api/messages' ? { id: 'm1' } : null;
    return data ? route.fulfill({ json: { data } }) : route.fulfill({ status: 503, json: { error: 'indisponible' } });
  });
  await signIn(page, 'client', 'Essai');
  if (arabic) await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.goto(`/app/publications/${id}`);
  await expect(page.getByTestId('offer-card')).toHaveCount(3);
  return sent;
}
/** Captures à montrer, seulement à la demande : SHOTS=<dossier>. */
async function shot(page: Page, name: string, part: string) {
  await noSideScroll(page); if (!process.env.SHOTS) return;
  const size = page.viewportSize()!; await page.setViewportSize({ width: size.width, height: 6000 }); await page.waitForTimeout(1200);
  await page.getByTestId(part).screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` }); await page.setViewportSize(size);
}

test('Client : chaque offre analysée, question envoyée ou copiée selon l’Artisan', async ({ page }) => {
  const sent = await open(page, opened), card = page.getByTestId('offer-analysis'), question = card.getByRole('listitem').filter({ hasText: '?' });
  const profileLinks = page.getByRole('link', { name: 'Consulter la fiche professionnelle' });
  await expect(profileLinks).toHaveCount(1);
  await expect(profileLinks).toHaveAttribute('href', `/app/professionals/${uuid(2)}`);
  await page.screenshot({ path: test.info().outputPath(`offres-fiche-accessible-${test.info().project.name}.png`), fullPage: true });
  await expect(card).toContainText('16 800 à 17 340'); await expect(card).toContainText('3 sur 3'); await expect(card).toContainText('14 020 à 19 300');
  await expect(card.getByRole('note')).toContainText('« Chape » n’a pas de prix dans cette offre.'); await expect(card.getByRole('note')).toContainText('Comptez 1 440 à 1 980 TND HT de plus.');
  await expect(card.getByRole('note')).toContainText('L’Offre 1 peut donc coûter autant que l’Offre 2.');
  await expect(question).toHaveText(['Chape : est-ce compris ? Sinon, quel est votre prix ?']); await expect(card.getByRole('button', { name: 'Copier les questions' })).toBeVisible();
  await expect(card).toContainText('confiance moyenne'); await expect(card).not.toContainText(/trop cher|arnaque/i);
  await shot(page, 'offre-1', 'offer-analysis');
  await card.getByRole('button', { name: 'Offre 3' }).click();
  await expect(card).toContainText('2 sur 4'); await expect(question).toHaveCount(2); await expect(card.getByRole('note')).toHaveCount(0);
  await shot(page, 'offre-3', 'offer-analysis');
  expect(sent).toEqual([]);
  await card.getByRole('button', { name: 'Envoyer à l’Artisan' }).click();
  await expect(card.getByRole('link', { name: 'Voir la conversation' })).toHaveAttribute('href', '/app/messages/c1');
  expect(sent[0]).toEqual({ path: '/api/messages/conversations', body: { project_id: project, contractor_id: uuid(3) } });
  expect(sent[1].body.body).toContain('- Maçonnerie en briques : que comprend votre prix de 57'); expect(sent[1].body.body).not.toMatch(/40|55|D\.A\.O/);
});

test('Client : la commission s’accepte d’abord, sans rien payer aujourd’hui', async ({ page }) => {
  const sent = await open(page, { state: 'locked', works: 4 }), card = page.getByTestId('offer-analysis-locked');
  await expect(card).toContainText('Analyse D.A.O. de vos 3 offres'); await expect(card).toContainText('Rien à payer aujourd’hui'); await expect(card).toContainText('Ensuite, la commission de votre chantier : 2 % HT de chaque paiement à l’Artisan.');
  await expect(card.getByText('0 TND', { exact: true })).toHaveCount(0); await expect(page.getByTestId('offer-analysis')).toHaveCount(0);
  await shot(page, 'avant', 'offer-analysis-locked');
  await card.getByRole('button', { name: 'Voir les conditions' }).click(); await shot(page, 'conditions', 'offer-analysis-locked');
  await card.getByRole('button', { name: 'Accepter, sans rien payer aujourd’hui' }).click();
  await expect(page.getByTestId('offer-analysis')).toBeVisible(); await expect(card).toHaveCount(0);
  expect(sent).toHaveLength(1); expect(sent[0].body).toMatchObject({ action: 'accept', termsId: uuid(9), projectId: project });
});

test('Client : analyse fermée ou sans ouvrage comparable, la comparaison reste seule', async ({ page }) => {
  await open(page, { state: 'off' }); await expect(page.getByTestId('offer-analysis')).toHaveCount(0); await expect(page.getByTestId('offer-analysis-locked')).toHaveCount(0);
  await open(page, { state: 'locked', works: 0 }); await expect(page.getByTestId('offer-analysis-locked')).toHaveCount(0);
});

for (const [name, analysis, part] of [['analyse', opened, 'offer-analysis'], ['commission', { state: 'locked', works: 4 }, 'offer-analysis-locked']] as const) test(`en arabe tunisien : ${name}`, async ({ page }) => {
  await open(page, analysis, terms, true);
  const card = page.getByTestId(part); await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const french = async () => (await card.innerText()).split('\n').map(text => text.replace(/D\.A\.O\.?|TVA/g, '').trim()).filter(text => /[a-zà-ÿ]{3}/i.test(text) && !works.some(work => text.includes(work.label)));
  if (part === 'offer-analysis') { await expect.poll(french).toEqual([]); await card.getByRole('button').nth(2).click(); }
  await expect.poll(french).toEqual([]); await shot(page, `arabe-${name}`, part);
});
