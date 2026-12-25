import { expect, test, type Page } from '@playwright/test';

// #900 — Contrat de travaux facultatif : écrans du Client et de l'Artisan, API simulée (droits et états prouvés en base).
const awardId = '20000000-0000-4000-8000-000000000001', contractId = '20000000-0000-4000-8000-000000000002', projectId = '20000000-0000-4000-8000-000000000003';
type Role = 'client' | 'contractor';
const content = { projectTitle: 'Villa R+1 à Sousse', clientName: 'Leïla Trabelsi', contractorName: 'Bâti Sahel', agreedMillimes: '42000000', changesMillimes: '1500000', totalMillimes: '43500000',
  lots: [{ title: 'Gros œuvre', amountMillimes: '42000000', durationDays: 45 }], termsVersion: 2, clauses: null as string | null };
const none = { canEdit: false, canDeposit: false, canConfirm: false, canDispute: false, canWithdraw: false, canEsign: false, canEsignRefresh: false, canEsignCancel: false };
const free = { ...none, canEdit: true, canDeposit: true, canWithdraw: true };
const event = (name: string, role: Role, reason: string | null = null) => ({ event: name, role, at: '2026-12-25T09:00:00Z', reason });

async function open(page: Page, role: Role, start: 'none' | 'to_confirm' | 'draft', esign = false) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'essai@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  const commands: any[] = [];
  let contract: any = null;
  const draft = (clauses: string | null) => ({ id: contractId, reference: 'CT-1A2B3C4D', state: 'draft', content: { ...content, clauses }, preparedAt: '2026-12-25T09:00:00Z', document: null, events: [event('prepared', 'client')], ...free, canEsign: esign });
  if (start !== 'none') contract = draft('Nettoyage du chantier chaque semaine.');
  if (start === 'to_confirm') contract = { ...contract, ...none, canConfirm: true, canDispute: true, state: 'to_confirm',
    document: { id: '20000000-0000-4000-8000-000000000004', status: 'approved', name: 'contrat-signe.pdf', role: 'client', at: '2026-12-25T10:00:00Z' }, events: [event('prepared', 'client'), event('deposited', 'client')] };
  const snapshot = () => ({ awardId, projectId, viewerRole: role, open: true, basis: content, contract, esign: { available: esign, test: true }, canPrepare: !contract, previous: [] });
  const row = (id: string, projectTitle: string, lot: string, total: string, state: string, mine = false) => ({ awardId: id, projectId, projectTitle, viewerRole: role, otherParty: role === 'client' ? 'Bâti Sahel' : 'Leïla Trabelsi', lots: [lot], totalMillimes: total, reference: null, state, mine, open: true });

  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role }] }));
  await page.route('**/rest/v1/profiles**', route => route.fulfill({ json: { display_name: role === 'client' ? 'Leïla' : 'Sami', last_workspace: role } }));
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.route('**/api/support/summary', route => route.fulfill({ json: { data: { unread: 0, open: 0 } } }));
  await page.route('**/api/notifications?**', route => route.fulfill({ json: { data: { rows: [], workspace: role, unread_count: 0, next_cursor: null } } }));
  await page.route(/\/api\/contracts$/, route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/contracts/work**', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: route.request().url().includes('award_id') ? snapshot()
      : [row(awardId, 'Villa R+1 à Sousse', 'Gros œuvre', '43500000', contract?.state ?? 'none', start === 'to_confirm'), row('20000000-0000-4000-8000-000000000011', 'Immeuble Les Jasmins', 'Électricité', '68400000', 'confirmed'), row('20000000-0000-4000-8000-000000000012', 'Salle de bain · La Marsa', 'Plomberie', '4200000', 'none')] } });
    const body = route.request().postDataJSON(); commands.push(body);
    if (body.action === 'upload') return route.fulfill({ json: { data: { documentId: '20000000-0000-4000-8000-000000000004', path: 'project/x/contrat.pdf', token: 'jeton' } } });
    if (body.action === 'deposit') contract = { ...contract, ...none, canDeposit: true, canWithdraw: true, state: 'to_confirm', document: { id: body.documentId, status: 'quarantined', name: 'contrat-signe.pdf', role, at: '2026-12-25T10:00:00Z' }, events: [...contract.events, event('deposited', role)] };
    if (body.action === 'prepare') contract = draft(body.clauses ?? null);
    if (body.action === 'confirm') contract = { ...contract, ...none, state: 'confirmed', events: [...contract.events, event('confirmed', role)] };
    if (body.action === 'dispute') contract = { ...contract, ...free, state: 'disputed', events: [...contract.events, event('disputed', role, body.reason)] };
    if (body.action === 'esign_send') contract = { ...contract, ...none, canEsignRefresh: true, canEsignCancel: true, state: 'esign_sent', events: [...contract.events, event('esign_started', role), event('esign_sent', role)] };
    return route.fulfill({ json: { data: snapshot() } });
  });
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto('/app/contracts');
  return commands;
}
const shot = async (page: Page, name: string, device: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.CONTRACT_SHOTS) await page.screenshot({ path: `${process.env.CONTRACT_SHOTS}/${name}-${device}.png` });
};

test('le Client ajoute un contrat seulement s’il le souhaite, puis choisit comment signer', async ({ page }, info) => {
  const commands = await open(page, 'client', 'none', true);
  const table = page.getByRole('grid', { name: 'Contrats de travaux' });
  await expect(table.getByText('Sans contrat').filter({ visible: true })).toHaveCount(2);
  const listTop = (await page.getByTestId('project-hero').boundingBox())!.y;
  await shot(page, '1-liste-client', info.project.name);
  await page.getByRole('link', { name: 'Villa R+1 à Sousse' }).click();
  await expect(page.getByText(/sans contrat, rien n’est bloqué\./i).filter({ visible: true })).toBeVisible();
  // Le bandeau reste à la même hauteur d'un écran à l'autre, et l'action principale tient dans le premier écran.
  expect((await page.getByTestId('project-hero').boundingBox())!.y).toBe(listTop);
  if (info.project.name === 'mobile') await expect(page.getByRole('button', { name: 'Préparer le contrat' })).toBeInViewport({ ratio: 1 });
  await shot(page, '2-sans-contrat', info.project.name);
  await page.getByLabel('Conditions particulières (facultatif)').fill('Nettoyage du chantier chaque semaine.');
  await page.getByRole('button', { name: 'Préparer le contrat' }).click();
  await expect(page.getByRole('status')).toContainText('Contrat préparé');
  await expect(page.getByTestId('sign-paper').getByLabel('Déposer le contrat signé')).toBeEnabled();
  if (info.project.name === 'mobile') await expect(page.getByText('Déposer le contrat signé')).toBeInViewport();
  await shot(page, '3-choix-signature', info.project.name);
  await page.getByRole('button', { name: 'Essayer la signature en ligne' }).click();
  await expect(page.getByTestId('sign-online')).toContainText('aucune valeur juridique');
  expect(commands.map(c => c.action)).toEqual(['prepare']);
  await page.getByRole('button', { name: 'Envoyer l’essai' }).click();
  await expect(page.getByRole('button', { name: 'Voir où en est l’essai' })).toBeVisible();
  expect(commands.at(-1)).toMatchObject({ action: 'esign_send', contractId, viewAwardId: awardId });
  await shot(page, '5-essai-en-ligne', info.project.name);
});

test('l’Artisan confirme ou conteste le document déposé', async ({ page }, info) => {
  const commands = await open(page, 'contractor', 'to_confirm');
  await expect(page.getByText('Votre réponse est attendue').filter({ visible: true })).toBeVisible();
  await page.getByRole('link', { name: 'Villa R+1 à Sousse' }).click();
  await expect(page.getByTestId('contract-answer')).toContainText('vérifiez les deux signatures');
  await shot(page, '4-artisan-confirme', info.project.name);
  await page.getByRole('button', { name: 'Contester' }).click();
  await expect(page.getByRole('button', { name: 'Contester' })).toBeDisabled();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await page.getByRole('button', { name: 'Confirmer ce document' }).click();
  await expect(page.getByText(/^Confirmé( par les deux)?$/).filter({ visible: true })).toBeVisible();
  expect(commands.map(c => c.action)).toEqual(['confirm']);
});

test('sans prestataire connecté, seul le papier est proposé', async ({ page }) => {
  await open(page, 'client', 'draft');
  await page.getByRole('link', { name: 'Villa R+1 à Sousse' }).click();
  await expect(page.getByTestId('sign-online')).toContainText('Pas encore ouverte');
  await expect(page.getByRole('button', { name: /signature en ligne/ })).toHaveCount(0);
});

test('l’Artisan dépose le contrat signé, sans être membre du chantier', async ({ page }) => {
  const commands = await open(page, 'contractor', 'draft');
  await page.route('**/storage/v1/object/upload/sign/**', route => route.fulfill({ json: { Key: 'dao-private/project/x/contrat.pdf' } }));
  await page.getByRole('link', { name: 'Villa R+1 à Sousse' }).click();
  await page.getByLabel('Déposer le contrat signé').setInputFiles({ name: 'contrat-signe.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await expect(page.locator('main').getByRole('status')).toContainText('Document déposé');
  expect(commands).toMatchObject([{ action: 'upload', contractId, name: 'contrat-signe.pdf', mime: 'application/pdf', size: 8 }, { action: 'deposit', contractId, documentId: '20000000-0000-4000-8000-000000000004' }]);
});

test('en arabe tunisien, l’état et l’historique du contrat sont traduits', async ({ page }, info) => {
  await open(page, 'client', 'to_confirm', true);
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  // Restent en français : les noms, les titres et les clauses saisis par les participants.
  const typed = /La Marsa|Villa|Sousse|Leïla|Bâti Sahel|Gros œuvre|Immeuble|Jasmins|Électricité|Nettoyage|contrat-signe|CT-|D\.A\.O|PDF|Français/;
  for (const path of ['/app/contracts', `/app/awards/${awardId}/contrat`]) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByTestId('project-hero')).toContainText(/[\u0600-\u06ff]/);
    await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
    await expect.poll(() => page.locator('main').evaluate(main => {
      const found: string[] = [], walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) if (walker.currentNode.parentElement?.getClientRects().length && /[a-zà-ÿ]{3}/i.test(walker.currentNode.nodeValue!)) found.push(walker.currentNode.nodeValue!.trim());
      return found;
    }).then(texts => texts.filter(text => !typed.test(text))), { message: path }).toEqual([]);
    await shot(page, `6-arabe-${path.includes('awards') ? 'contrat' : 'liste'}`, info.project.name);
  }
});
