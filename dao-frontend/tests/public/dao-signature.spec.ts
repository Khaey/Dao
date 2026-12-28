import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// Contrat à trois parties : écrans avec API simulée. D.A.O. signe en dernier, par le compte signataire.
const id = (n: number) => `20000000-0000-4000-8000-0000000000${n}`;
const signer = { userId: id(90), name: 'Nadia Ben Salah', quality: 'Gérante', company: 'Société exemple', taxId: '0000000/A', address: '1 rue de l’Exemple, Tunis' };
const { userId: _u, taxId: _t, address: _a, ...shown } = signer;
const at = '2026-12-28T09:00:00Z', none = { canEdit: false, canDeposit: false, canConfirm: false, canDispute: false, canWithdraw: false, canEsign: false, canEsignRefresh: false, canEsignCancel: false };
const content = { projectTitle: 'Villa R+1 à Sousse', clientName: 'Leïla Trabelsi', contractorName: 'Bâti Sahel', agreedMillimes: '42000000', changesMillimes: '1500000', totalMillimes: '43500000', lots: [{ title: 'Gros œuvre', amountMillimes: '42000000', durationDays: 45 }], termsVersion: 2, clauses: null };
const contract = (state: string, extra: object = {}) => ({ id: id(12), reference: 'CT-1A2B3C4D', state, content, preparedAt: at, document: { id: id(14), status: 'approved', name: 'contrat-signe.pdf', role: 'client', at }, ...none,
  events: [['prepared', 'client'], ['deposited', 'client'], ['confirmed', 'contractor']].map(([event, role]) => ({ event, role, at, reason: null })), dao: { signer: shown, signedAt: null, documentId: null, note: null }, ...extra });
async function shot(page: Page, name: string, full = true) {
  await noSideScroll(page); const dir = process.env.CONTRACT_SHOTS; if (!dir) return;
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/${name}-${test.info().project.name}.png`, fullPage: full });
}
async function party(page: Page, current: object | null) {
  const sent: any[] = []; let now = current;
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/contracts/work**', r => {
    if (r.request().method() === 'POST') { sent.push(r.request().postDataJSON()); now = contract('draft', { document: null, events: [{ event: 'prepared', role: 'client', at, reason: null }], canEdit: true, canDeposit: true, canWithdraw: true, ...(sent[0].parties ? {} : { dao: null }) }); }
    return r.fulfill({ json: { data: { awardId: id(11), projectId: id(13), viewerRole: 'client', open: true, basis: content, contract: now, esign: { available: false, test: true }, canPrepare: !now, daoSigner: shown, previous: [] } } }); });
  await signIn(page, 'client', 'Leïla'); await page.goto(`/app/awards/${id(11)}/contrat`); await expect(page.getByTestId('work-contract')).toBeVisible();
  return sent;
}

test('three parties are offered, and D.A.O. waits for both signatures', async ({ page }) => {
  const sent = await party(page, null);
  await expect(page.getByLabel(/Client, Artisan et D\.A\.O\./)).toBeChecked(); await shot(page, '1-client-choix');
  await page.getByRole('button', { name: 'Préparer le contrat' }).click();
  await expect.poll(() => sent[0]).toMatchObject({ action: 'prepare', parties: 'three' });
  await expect(page.getByTestId('signatures')).toContainText('Signe en dernier'); await shot(page, '2-client-a-signer');
});
test('a simple contract stays between two parties', async ({ page }) => {
  const sent = await party(page, null);
  await page.getByLabel(/Contrat simple à deux/).check(); await page.getByRole('button', { name: 'Préparer le contrat' }).click();
  await expect(page.getByTestId('sign-paper')).toBeVisible(); expect(sent[0].parties).toBeUndefined(); await expect(page.getByTestId('signatures')).toHaveCount(0);
});
test('parties follow the last signature', async ({ page }) => {
  await party(page, contract('dao_signed', { dao: { signer: shown, signedAt: at, documentId: id(15), note: null } }));
  await expect(page.getByRole('button', { name: 'Contrat final' })).toBeVisible(); await expect(page.getByTestId('signatures')).not.toContainText('Signe en dernier'); await shot(page, '5-client-signe');
});

const row = (n: number, projectTitle: string, lot: string, clientName: string, contractorName: string, totalMillimes: string, state: string) => ({ contractId: id(20 + n), reference: `CT-1A2B3C4${n}`, projectTitle, lots: [lot], clientName, contractorName, totalMillimes, state, at, documentId: id(14), finalDocumentId: state === 'dao_signed' ? id(15) : null, note: null });
async function team(page: Page, canSign: boolean) {
  const sent: any[] = [];
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/contracts/work**', r => { if (r.request().method() === 'POST') sent.push(r.request().postDataJSON());
    return r.fulfill({ json: { data: { signer: shown, canSign, rows: [row(1, 'Villa R+1 à Sousse', 'Gros œuvre', 'Leïla Trabelsi', 'Bâti Sahel', '43500000', 'dao_review'), row(2, 'Immeuble Les Jasmins', 'Électricité', 'Karim Mansour', 'Élec Plus', '68400000', 'parties'), row(3, 'Maison à Nabeul', 'Plomberie', 'Sonia Gharbi', 'Hydro Cap', '12800000', 'dao_signed')] } } }); });
  await signIn(page, 'dao_admin', 'Nadia'); await page.goto('/app/dao/contracts'); await page.getByText('Villa R+1 à Sousse').first().click();
  return sent;
}
test('the signer checks everything before signing, or asks for a correction', async ({ page }) => {
  const sent = await team(page, true); const panel = page.getByRole('dialog');
  await expect(panel.getByLabel('Signer et déposer')).toBeDisabled();
  await page.keyboard.press('Escape'); await shot(page, '3-equipe-liste'); await page.getByText('Villa R+1 à Sousse').first().click();
  for (const box of await panel.getByRole('checkbox').all()) await box.check();
  await expect(panel.getByLabel('Signer et déposer')).toBeEnabled(); await shot(page, '4-equipe-signer', false);
  await panel.getByRole('button', { name: 'À corriger' }).click(); await panel.getByLabel('Que faut-il corriger ?').fill('La CIN du Client manque.');
  await panel.getByRole('button', { name: 'Demander la correction' }).click();
  await expect.poll(() => sent[0]).toMatchObject({ action: 'dao_return', reason: 'La CIN du Client manque.' });
});
test('another staff account reads but cannot sign', async ({ page }) => {
  await team(page, false); await expect(page.getByRole('dialog')).toContainText('Seul le compte signataire'); await expect(page.getByRole('dialog').getByRole('checkbox')).toHaveCount(0);
});
test('the Admin ticks the signer account', async ({ page }) => {
  const sent: any[] = [];
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/dao_signer_v1', r => { const input = r.request().postDataJSON().p_input; if (input) sent.push(input); return r.fulfill({ json: { signer: input } }); });
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/dao/backoffice**', r => r.fulfill({ json: { data: { admin: true, limit: 100, rows: [{ id: signer.userId, display_name: signer.name, email: 'signataire@example.test', roles: ['dao_admin'], account_status: 'active', email_confirmed: true }] } } }));
  await signIn(page, 'dao_admin', 'Équipe D.A.O.'); await page.goto('/app/dao/users'); await page.getByRole('button', { name: /Nadia Ben Salah/ }).click();
  const form = page.getByTestId('dao-signer'); await form.getByRole('checkbox').check();
  await form.getByLabel('Fonction').fill(signer.quality); await form.getByLabel('Société', { exact: true }).fill(signer.company); await form.getByLabel('Matricule fiscal').fill(signer.taxId); await form.getByLabel('Adresse de la société').fill(signer.address);
  await shot(page, '0-admin-signataire', false);
  await form.getByRole('button', { name: 'Enregistrer le signataire' }).click(); await expect.poll(() => sent[0]).toEqual(signer);
});
