import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// #1088 — Demande de prix, comparaison, commande, livraison partielle : écrans de l'acheteur et du fournisseur. API simulée.
const id = (n: string) => `40000000-0000-4000-8000-0000000000${n}`;
const P = id('01'), L = id('02'), G = id('03'), R = id('10'), O = id('20'), S = [id('31'), id('32'), id('33')], I = [id('41'), id('42'), id('43')], Q = [id('51'), id('52'), id('53')];
const shots = process.env.SUPPLIER_SHOTS;
const snap = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}-${test.info().project.name}.png`, fullPage: true }); };
const items = [['Ciment', '60000', 'sacs'], ['Fer, 12 mm', '1200000', 'kg'], ['Briques, 12 trous', '3000000', 'pièces']].map(([label, quantityMilli, unit], n) => ({ id: I[n], label, quantityMilli, unit }));
const quote = (n: number, supplier: string, depot: string, prices: (number | null)[], transport: number, total: number) => ({ id: Q[n], state: 'sent', createdAt: '2027-01-02T08:00:00Z', supplier, depotId: null, depot, vatBps: 0, transportMillimes: `${transport}000`, transportTtcMillimes: `${transport}000`, depositMillimes: '0', dayMillimes: null,
  totalMillimes: `${total}000`, complete: prices.every(Boolean), deliveredOn: '2027-02-01', from: null, to: null, validUntil: '2027-01-31', expired: false, lines: Object.fromEntries(prices.flatMap((price, at) => price ? [[I[at], { priceMillimes: `${price}000`, amountMillimes: `${price}000` }]] : [])) });
const request = { id: R, kind: 'sale', title: 'Ciment, Fer et Briques', place: 'La Marsa, Tunis', neededOn: null, from: null, to: null, note: null, createdAt: '2027-01-02T08:00:00Z', closed: false, items };
const quotes = [quote(0, 'Matériaux Exemple', 'Dépôt La Marsa', [1320, 4560, 2700], 180, 8760), quote(1, 'Comptoir du Bâtiment', 'Ariana', [1290, 4680, 2640], 300, 8910), quote(2, 'Dépôt Carthage', 'Tunis', [1260, 4440, null], 150, 5850)];
const order = { id: O, requestId: R, quoteId: Q[0], kind: 'sale', createdAt: '2027-01-20T08:00:00Z', address: '12 rue Exemple, La Marsa', totalMillimes: '8760000', cancelled: false, supplier: 'Matériaux Exemple', buyerName: 'Entreprise Exemple', phone: '+21600000000',
  lines: [['60000', '60000', '5000', '5000'], ['1200000', '800000', '0', '400000'], ['3000000', '3000000', '0', '0']].map(([quantityMilli, deliveredMilli, refusedMilli, leftMilli], n) => ({ itemId: I[n], label: items[n].label, unit: items[n].unit, quantityMilli, cancelledMilli: '0', deliveredMilli, refusedMilli, leftMilli })),
  deliveries: [{ id: id('61'), on: '2027-02-01' }], issues: [] as object[], payments: [{ id: id('62'), amountMillimes: '5000000', paidOn: '2027-02-01', method: 'transfer', state: 'confirmed' }] };
const buyer = (o: object = {}, role = 'contractor', awarded = false) => ({ projectId: P, role, canAsk: true, site: 'Villa Jasmin', governorateId: G, place: 'La Marsa, Tunis', lots: role === 'client' ? [] : [{ id: L, title: 'Gros œuvre', awarded }], requests: [{ ...request, lotId: role === 'client' ? null : L, role, keptQuoteId: null, asked: 3, quotes, orders: [], ...o }] });
async function api(page: Page, rpc: Record<string, unknown>, role: 'contractor' | 'client' | 'supplier') {
  const sent: [string, any][] = [];
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/supply/invitations', r => { sent.push(['invite', r.request().postDataJSON()]); return r.fulfill({ json: { data: r.request().postDataJSON().email ? { state: 'waiting', sent: true } : { state: 'link', token: 'a'.repeat(64) } } }); });
  for (const [name, value] of Object.entries(rpc)) await page.route(`**/rest/v1/rpc/${name}`, r => { sent.push([name, r.request().postDataJSON()]); return r.fulfill({ json: value === undefined ? null : value }); });
  await signIn(page, role, 'Compte Exemple');
  return sent;
}
const inbox = (o: object = {}) => [{ ...request, buyer: 'contractor', trade: 'Gros œuvre', preparing: true, quote: null, order: null, ...o }];
const profile = { businessName: 'Matériaux Exemple', sells: true, rents: true, depots: [['31', 'Dépôt La Marsa'], ['32', 'Dépôt Ben Arous']].map(([n, name]) => ({ id: id(n), name, address: null, sells: true, rents: true, zones: [] })) };

test('l’Artisan demande un prix en une page, à un fournisseur connu et à un invité par lien', async ({ page }) => {
  const sent = await api(page, { supply_buyer_v1: { ...buyer(), requests: [] }, supply_suppliers_v1: [{ id: S[0], name: 'Matériaux Exemple', depot: 'Dépôt La Marsa', used: true }, { id: S[1], name: 'Comptoir du Bâtiment', depot: 'Ariana', used: false }], supply_request_v1: R }, 'contractor');
  await page.goto(`/app/achats/${P}/nouveau`);
  await expect(page.getByRole('heading', { name: 'Demander un prix' })).toBeVisible(); await expect(page.getByText('Pour préparer mon devis')).toBeVisible();
  if (test.info().project.name === 'mobile') await expect(page.getByRole('button', { name: 'Aide D.A.O.' })).toBeVisible();
  await page.getByLabel('Article', { exact: true }).fill('Ciment'); await page.getByLabel('Quantité').fill('1 200'); await page.getByLabel('Unité').fill('sacs');
  await expect(page.getByRole('button', { name: 'Choisissez un fournisseur' })).toBeDisabled();
  await page.getByRole('checkbox', { name: /Matériaux Exemple/ }).check(); await page.getByRole('button', { name: 'Lien à envoyer' }).click();
  await noSideScroll(page); await snap(page, 'demander');
  await page.getByRole('button', { name: 'Envoyer à 2 fournisseurs' }).click();
  await expect(page.getByRole('dialog', { name: 'Votre demande est prête' })).toContainText('/auth/register#fournisseur=aaaa'); await snap(page, 'lien');
  expect(sent.find(([name]) => name === 'supply_request_v1')![1].p_input).toMatchObject({ projectId: P, lotId: L, kind: 'sale', place: 'La Marsa, Tunis', supplierIds: [S[0]], items: [{ label: 'Ciment', quantityMilli: '1200000', unit: 'sacs' }] });
  expect(sent.filter(([name]) => name === 'invite')).toEqual([['invite', { requestId: R, email: null }]]);
  await page.getByRole('button', { name: 'Voir ma demande' }).click(); await expect(page).toHaveURL(new RegExp(`/demande/${R}$`));
});

test('avant l’attribution, l’Artisan compare et garde un prix, sans pouvoir commander', async ({ page }) => {
  const sent = await api(page, { supply_buyer_v1: buyer(), supply_keep_v1: undefined }, 'contractor');
  await page.goto(`/app/achats/${P}/demande/${R}`);
  await expect(page.getByRole('heading', { name: 'Comparer les prix' })).toBeVisible();
  const cheap = page.getByRole('row').filter({ hasText: 'Matériaux Exemple' });
  await expect(cheap).toContainText('Le moins cher'); await expect(page.getByRole('row').filter({ hasText: 'Dépôt Carthage' })).toContainText('Incomplet'); await expect(page.getByText('Pas de prix')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Commander' })).toHaveCount(0); await noSideScroll(page); await snap(page, 'comparer');
  await cheap.getByRole('button', { name: 'Garder' }).click();
  await expect.poll(() => sent.find(([name]) => name === 'supply_keep_v1')?.[1]).toEqual({ p_request_id: R, p_quote_id: Q[0] });
});

test('après l’attribution, il commande au prix gardé avec une adresse', async ({ page }) => {
  const sent = await api(page, { supply_buyer_v1: buyer({ keptQuoteId: Q[0] }, 'contractor', true), supply_order_v1: O }, 'contractor');
  await page.goto(`/app/achats/${P}`); await noSideScroll(page); await snap(page, 'achats');
  await page.getByRole('button', { name: 'Commander' }).click();
  const dialog = page.getByRole('dialog'), go = dialog.getByRole('button', { name: 'Commander' });
  await expect(dialog).toContainText('8 760 TND'); await expect(go).toBeDisabled(); await dialog.getByLabel('Adresse de livraison').fill('12 rue Exemple'); await snap(page, 'commander');
  await go.click(); await expect(page).toHaveURL(new RegExp(`/commande/${O}$`));
  expect(sent.find(([name]) => name === 'supply_order_v1')![1]).toEqual({ p_quote_id: Q[0], p_address: '12 rue Exemple' });
});

test('la livraison en partie montre livré, refusé et reste, et ne dépasse jamais le reste', async ({ page }) => {
  const sent = await api(page, { supply_buyer_v1: buyer({ orders: [order] }, 'contractor', true), supply_delivery_v1: id('70'), supply_issue_v1: id('71') }, 'contractor');
  await page.goto(`/app/achats/${P}/commande/${O}`);
  await expect(page.getByRole('heading', { name: 'Livraison en partie' })).toBeVisible(); await expect(page.getByText('3 760 TND')).toBeVisible(); await noSideScroll(page); await snap(page, 'livraison');
  await page.getByRole('button', { name: 'Noter une livraison' }).click();
  const dialog = page.getByRole('dialog'), save = dialog.getByRole('button', { name: 'Enregistrer' });
  await dialog.getByLabel('Livré : Fer, 12 mm').fill('401'); await expect(save).toBeDisabled();
  await dialog.getByLabel('Livré : Fer, 12 mm').fill('400'); await dialog.getByLabel('Livré : Ciment').fill(''); await snap(page, 'noter');
  await save.click(); await expect(dialog).toHaveCount(0);
  expect(sent.find(([name]) => name === 'supply_delivery_v1')![1].p_lines).toEqual([{ itemId: I[1], deliveredMilli: '400000', refusedMilli: '0' }]);
  await page.getByRole('button', { name: 'Un problème ?' }).click(); await page.getByRole('radio', { name: 'Annuler ce qui reste à livrer' }).check(); await snap(page, 'probleme');
  await page.getByRole('button', { name: 'Envoyer au fournisseur' }).click();
  await expect.poll(() => sent.find(([name]) => name === 'supply_issue_v1')?.[1]).toEqual({ p_order_id: O, p_side: 'buyer', p_kind: 'cancel', p_note: '' });
});

test('le Fournisseur répond : total livré calculé, TVA ajoutée si ses prix sont hors taxes', async ({ page }) => {
  const sent = await api(page, { supply_claim_v1: 0, supply_supplier_v1: inbox(), my_supplier_profile_v1: profile, supply_quote_v1: Q[0] }, 'supplier');
  await page.goto('/app'); await expect(page.getByRole('heading', { name: 'Demandes de prix' })).toBeVisible(); await noSideScroll(page); await snap(page, 'accueil-demandes');
  await page.goto(`/app/fournisseur/demandes/${R}`);
  await expect(page.getByText('Pour préparer un devis')).toBeVisible(); await expect(page.getByText('Villa Jasmin')).toHaveCount(0);
  for (const [label, price] of [['Ciment', '1 320'], ['Fer, 12 mm', '4 560'], ['Briques, 12 trous', '2 700']]) await page.getByLabel(`Prix pour ${label}`).fill(price);
  await page.getByLabel('Transport (TND)').fill('180'); await expect(page.getByText('8 760 TND')).toBeVisible();
  const send = page.getByRole('button', { name: 'Envoyer mon prix' }); await expect(send).toBeDisabled();
  await page.getByLabel('Livré le').fill('2030-02-01'); await page.getByLabel('Prix valable jusqu’au').fill('2030-01-31'); await noSideScroll(page); await snap(page, 'repondre');
  await page.getByRole('button', { name: 'HT', exact: true }).click(); await expect(page.getByText('10 424,4 TND')).toBeVisible();
  await page.getByRole('button', { name: 'TTC', exact: true }).click(); await send.click();
  await expect.poll(() => sent.find(([name]) => name === 'supply_quote_v1')?.[1].p_input).toMatchObject({ requestId: R, vatBps: 0, transportMillimes: '180000', deliveredOn: '2030-02-01', validUntil: '2030-01-31', lines: [{ itemId: I[0], priceMillimes: '1320000' }, { itemId: I[1], priceMillimes: '4560000' }, { itemId: I[2], priceMillimes: '2700000' }] });
});

test('le Loueur répond avec un prix par jour, une caution à part et d’autres dates', async ({ page }) => {
  const sent = await api(page, { supply_claim_v1: 0, supply_supplier_v1: inbox({ kind: 'rent', title: 'Bétonnière 350 L', from: '2030-02-01', to: '2030-02-14', items: [{ id: I[0], label: 'Bétonnière 350 L', quantityMilli: '1000', unit: 'pièces' }] }), my_supplier_profile_v1: profile, supply_quote_v1: Q[0] }, 'supplier');
  await page.goto(`/app/fournisseur/demandes/${R}`);
  await page.getByLabel('Par jour (TND)').fill('45'); await page.getByLabel('Aller-retour (TND)').fill('60'); await page.getByLabel('Caution (TND)').fill('300'); await page.getByLabel('Prix valable jusqu’au').fill('2030-01-31');
  await expect(page.getByText('690 TND')).toBeVisible(); await noSideScroll(page); await snap(page, 'louer');
  await page.getByRole('button', { name: 'Autres dates' }).click(); await page.getByLabel('Au', { exact: true }).fill('2030-02-10'); await expect(page.getByText('510 TND')).toBeVisible();
  await page.getByRole('button', { name: 'Envoyer mon prix' }).click();
  await expect.poll(() => sent.find(([name]) => name === 'supply_quote_v1')?.[1].p_input).toMatchObject({ dayMillimes: '45000', depositMillimes: '300000', from: '2030-02-01', to: '2030-02-10' });
});

test('le Fournisseur voit sa commande, le téléphone, et confirme un paiement', async ({ page }) => {
  const paid = { ...order, payments: [{ ...order.payments[0], state: 'declared' }], issues: [{ id: id('80'), openedBy: 'buyer', kind: 'damaged', note: '5 sacs mouillés', state: 'open', answer: null, createdAt: '2027-02-01T09:00:00Z' }] };
  const sent = await api(page, { supply_claim_v1: 0, supply_supplier_v1: inbox({ quote: quotes[0], order: paid }), my_supplier_profile_v1: profile, supply_payment_answer_v1: undefined, supply_issue_answer_v1: undefined }, 'supplier');
  await page.goto(`/app/fournisseur/commandes/${O}`);
  await expect(page.getByRole('link', { name: '+21600000000' })).toBeVisible(); await expect(page.getByText('Entreprise Exemple')).toBeVisible(); await expect(page.getByRole('button', { name: 'Noter une livraison' })).toHaveCount(0); await noSideScroll(page); await snap(page, 'commande-fournisseur');
  await page.getByRole('button', { name: 'Reçu', exact: true }).click();
  await expect.poll(() => sent.find(([name]) => name === 'supply_payment_answer_v1')?.[1]).toEqual({ p_payment_id: id('62'), p_action: 'confirm' });
  await page.getByRole('button', { name: 'Répondre' }).click(); await page.getByLabel('Votre réponse').fill('Remplacés demain'); await page.getByRole('button', { name: 'Envoyer ma réponse' }).click();
  await expect.poll(() => sent.find(([name]) => name === 'supply_issue_answer_v1')?.[1]).toEqual({ p_issue_id: id('80'), p_action: 'answer', p_answer: 'Remplacés demain' });
});

test('le lien reçu ouvre l’inscription Fournisseur et l’e-mail invité est déjà rempli', async ({ page }) => {
  await page.route('**/rest/v1/rpc/supplier_open_v1', r => r.fulfill({ json: true }));
  await page.goto(`/auth/register#fournisseur=${encodeURIComponent('magasin@exemple.invalid')}`);
  await expect(page.getByRole('radio', { name: /Fournisseur \/ Loueur/ })).toBeChecked(); await expect(page.getByLabel('Adresse e-mail')).toHaveValue('magasin@exemple.invalid');
  await page.goto('about:blank'); await page.goto(`/auth/register#fournisseur=${'b'.repeat(64)}`);
  await expect(page.getByRole('radio', { name: /Fournisseur \/ Loueur/ })).toBeChecked(); await expect(page.getByLabel('Adresse e-mail')).toHaveValue('');
  expect(await page.evaluate(() => localStorage.getItem('dao.supply.link'))).toBe('b'.repeat(64));
});

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' });
const step = (n: string, by: string, on: string, o: object = {}) => ({ id: id(n), by, on, note: null, amountMillimes: null, state: 'confirmed', answer: null, ...o });
const rental = (o: object = {}) => ({ from: inDays(-10), to: inDays(3), dayMillimes: '45000', vatBps: 0, depositMillimes: '300000', transportTtcMillimes: '60000', steps: { received: step('90', 'buyer', inDays(-10)) }, extension: null, ...o });
const rented = (o: object = {}) => ({ ...order, kind: 'rent', totalMillimes: '690000', lines: [], deliveries: [], payments: [], rental: rental(o) });
const rentRequest = { kind: 'rent', title: 'Bétonnière 350 L', from: inDays(-10), to: inDays(3), items: [{ id: I[0], label: 'Bétonnière 350 L', quantityMilli: '1000', unit: 'pièce' }] };
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function photos(page: Page) {
  const sent: any[] = [];
  await page.route('**/api/supply/photos**', r => { const post = r.request().method() === 'POST'; if (post) sent.push(r.request().postDataJSON()); return r.fulfill({ json: { data: !post ? [{ id: id('95'), step: 'received', by: 'supplier', url: '/simulateur/chantier.webp' }] : sent.at(-1).action === 'upload' ? { id: id('96'), path: 'supply/x.jpg', token: null } : { ready: true } } }); });
  return sent;
}

test('la location en cours : prolonger au même prix, ajouter une photo, rendre le matériel', async ({ page }) => {
  const sent = await api(page, { supply_buyer_v1: buyer({ ...rentRequest, orders: [rented()] }, 'client'), supply_extend_v1: id('91'), supply_rental_v1: id('92') }, 'client'), uploads = await photos(page);
  await page.goto(`/app/achats/${P}/commande/${O}`);
  await expect(page.getByRole('heading', { name: 'Retour dans 3 jours' })).toBeVisible(); await expect(page.getByText('En location')).toBeVisible(); await expect(page.getByText('630 TND')).toBeVisible(); await expect(page.getByText('Noté par les deux')).toBeVisible();
  if (test.info().project.name === 'mobile') { const help = page.getByRole('button', { name: 'Aide D.A.O.' }); await expect(help).toHaveCount(1); await help.click(); await expect(page.getByRole('dialog', { name: 'Aide D.A.O.' })).toBeVisible(); await page.getByRole('button', { name: 'Fermer l’aide' }).click(); }
  await page.getByRole('button', { name: 'Prolonger' }).click(); await page.getByLabel('Nouvelle fin').fill(inDays(7)); await expect(page.getByText('180 TND')).toBeVisible(); await noSideScroll(page); await snap(page, 'location');
  await page.getByRole('button', { name: 'Demander' }).click(); await expect.poll(() => sent.find(([name]) => name === 'supply_extend_v1')?.[1]).toEqual({ p_order_id: O, p_new_end: inDays(7) });
  await page.locator('input[type=file]').last().setInputFiles({ name: 'retour.png', mimeType: 'image/png', buffer: pixel });
  await expect.poll(() => uploads.map(row => [row.action, row.step ?? row.photoId, row.mime])).toEqual([['upload', 'returned', 'image/jpeg'], ['ready', id('96'), undefined]]);
  await page.getByRole('button', { name: 'Je rends le matériel' }).click(); const dialog = page.getByRole('dialog'), save = dialog.getByRole('button', { name: 'Enregistrer' });
  await dialog.getByRole('radio', { name: 'Il y a un défaut' }).check(); await expect(save).toBeDisabled(); await dialog.getByLabel('Explication').fill('Une roue abîmée'); await snap(page, 'rendre'); await save.click(); await expect(dialog).toHaveCount(0);
  expect(sent.find(([name]) => name === 'supply_rental_v1')![1]).toEqual({ p_order_id: O, p_side: 'buyer', p_step: 'returned', p_on: inDays(0), p_note: 'Une roue abîmée', p_amount_millimes: null });
  await page.getByRole('button', { name: 'Un problème ?' }).click(); await expect(page.getByRole('radio', { name: 'Annuler la location' })).toHaveCount(0);
});

test('le Loueur accepte une prolongation, confirme le retour et rend la caution en partie avec une raison', async ({ page }) => {
  let current: object = rental({ extension: { id: id('93'), to: inDays(7), days: 4, amountMillimes: '180000', state: 'open' } });
  const sent = await api(page, { supply_claim_v1: 0, my_supplier_profile_v1: profile, supply_extend_answer_v1: undefined, supply_rental_answer_v1: undefined, supply_rental_v1: id('94') }, 'supplier'); await photos(page);
  await page.route('**/rest/v1/rpc/supply_supplier_v1', r => r.fulfill({ json: inbox({ ...rentRequest, quote: quotes[0], order: { ...rented(), rental: current } }) }));
  await page.goto(`/app/fournisseur/commandes/${O}`);
  await expect(page.getByText('Votre client veut prolonger')).toBeVisible(); await expect(page.getByRole('button', { name: 'Prolonger' })).toHaveCount(0); await noSideScroll(page); await snap(page, 'location-loueur');
  if (test.info().project.name === 'mobile') { const help = page.getByRole('button', { name: 'Aide D.A.O.' }); await expect(help).toHaveCount(1); await help.click(); await expect(page.getByRole('dialog', { name: 'Aide D.A.O.' })).toBeVisible(); await page.getByRole('button', { name: 'Fermer l’aide' }).click(); }
  current = rental({ steps: { received: step('90', 'buyer', inDays(-10)), returned: step('97', 'buyer', inDays(0), { state: 'noted', note: 'Une roue abîmée' }) } });
  await page.getByRole('button', { name: 'Accepter' }).click(); await expect.poll(() => sent.find(([name]) => name === 'supply_extend_answer_v1')?.[1]).toEqual({ p_extension_id: id('93'), p_action: 'accept' });
  await expect(page.getByRole('heading', { name: 'Matériel rendu' })).toBeVisible(); await page.getByRole('button', { name: 'Confirmer' }).click(); await expect.poll(() => sent.find(([name]) => name === 'supply_rental_answer_v1')?.[1]).toMatchObject({ p_step_id: id('97'), p_action: 'confirm' });
  await page.getByRole('button', { name: 'Rendre la caution' }).click(); const dialog = page.getByRole('dialog'), save = dialog.getByRole('button', { name: 'Enregistrer' });
  await dialog.getByLabel('Montant rendu (TND)').fill('301'); await expect(save).toBeDisabled(); await dialog.getByLabel('Montant rendu (TND)').fill('200'); await expect(save).toBeDisabled(); await dialog.getByLabel('Explication').fill('Roue à changer'); await snap(page, 'caution'); 
  current = rental({ steps: { received: step('90', 'buyer', inDays(-10)), returned: step('97', 'buyer', inDays(0)), deposit: step('98', 'supplier', inDays(0), { amountMillimes: '200000', note: 'Roue à changer', state: 'disputed', answer: 'La roue était déjà abîmée' }) } });
  await save.click(); await expect(page.getByText('La roue était déjà abîmée')).toBeVisible(); await expect(page.getByText('À vérifier ensemble')).toBeVisible(); await expect(page.getByRole('button', { name: 'Corriger' })).toBeVisible(); await noSideScroll(page); await snap(page, 'caution-refusee');
  expect(sent.find(([name]) => name === 'supply_rental_v1')![1]).toMatchObject({ p_side: 'supplier', p_step: 'deposit', p_note: 'Roue à changer', p_amount_millimes: 200000 });
});
