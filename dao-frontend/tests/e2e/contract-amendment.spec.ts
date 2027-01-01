import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from '../public/support/signed-in';

// Avenant : écrans avec API simulée. Le contrat signé reste intact ; les mêmes parties signent, D.A.O. en dernier.
const id = (n: number) => `20000000-0000-4000-8000-0000000000${n}`;
const signer = { name: 'Nadia Ben Salah', quality: 'Gérante', company: 'Société exemple' };
const at = '2026-12-10T09:00:00Z', later = '2026-12-28T09:00:00Z';
const none = { canEdit: false, canDeposit: false, canConfirm: false, canDispute: false, canWithdraw: false, canEsign: false, canEsignRefresh: false, canEsignCancel: false };
const content = { projectTitle: 'Villa R+1 à Sousse', clientName: 'Leïla Trabelsi', contractorName: 'Bâti Sahel', agreedMillimes: '42000000', changesMillimes: '0', totalMillimes: '42000000', lots: [{ title: 'Gros œuvre', amountMillimes: '42000000', durationDays: 45 }], termsVersion: 2, clauses: null };
const changes = 'Dalle de la terrasse agrandie de 12 m², avec son étanchéité.';
const step = (event: string, role: string, when: string) => ({ event, role, at: when, reason: null });
const file = { id: id(14), status: 'approved', name: 'signe.pdf', role: 'client', at };
const contract = (dao: boolean) => ({ id: id(12), reference: 'CT-1A2B3C4D', state: dao ? 'dao_signed' : 'confirmed', content, preparedAt: at, document: file, ...none,
  events: [step('prepared', 'client', at), step('deposited', 'client', at), step('confirmed', 'contractor', at), ...(dao ? [step('dao_signed', 'dao', at)] : [])], dao: dao ? { signer, signedAt: at, documentId: id(15), note: null } : null });
const amendment = (state: string, extra: object = {}) => ({ id: id(16), reference: 'AV-5E6F7A8B', state, preparedAt: later, document: null, ...none, events: [step('prepared', 'client', later)],
  content: { ...content, changesMillimes: '1500000', totalMillimes: '43500000', amendment: { number: 1, changes, extraDays: 6, previousMillimes: '42000000' } }, dao: { signer, signedAt: null, documentId: null, note: null }, ...extra });
const draft = { canEdit: true, canDeposit: true, canWithdraw: true };
async function shot(page: Page, name: string) {
  await noSideScroll(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); const size = page.viewportSize()!;
  await page.setViewportSize({ ...size, height: await page.evaluate(() => { scrollTo(0, 0); return document.documentElement.scrollHeight; }) }); await page.waitForTimeout(400);
  // Save each PNG in the uploaded test-results folder and attach it to the Playwright report.
  const imagePath = test.info().outputPath(`1083-${name}-${test.info().project.name}.png`);
  await page.screenshot({ path: imagePath, fullPage: true });
  await test.info().attach(`1083-${name}-${test.info().project.name}`, { path: imagePath, contentType: 'image/png' });
  await page.setViewportSize(size);
}
async function open(page: Page, { dao = true, items = [] as object[], total = '43500000', canAmend = true } = {}) {
  const sent: any[] = []; let now = items;
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/contracts/work**', r => {
    if (r.request().method() === 'POST') { sent.push(r.request().postDataJSON()); now = sent[sent.length - 1].action === 'withdraw' ? [] : [amendment('draft', { ...draft, ...(dao ? {} : { dao: null }) })]; }
    return r.fulfill({ json: { data: { awardId: id(11), projectId: id(13), viewerRole: 'client', open: true, basis: content, contract: contract(dao), esign: { available: false, test: true }, canPrepare: false, daoSigner: signer, previous: [], canAmend, amendments: now, amendmentBasis: { number: 1, previousMillimes: '42000000', totalMillimes: total } } } }); });
  await signIn(page, 'client', 'Leïla'); await page.goto(`/app/awards/${id(11)}/contrat`); await expect(page.getByTestId('work-contract')).toBeVisible();
  return sent;
}

test('a signed contract offers an amendment, signed by the three parties', async ({ page }) => {
  const sent = await open(page); const box = page.getByTestId('amendments');
  await shot(page, '1-contrat-signe'); await box.getByRole('button', { name: 'Préparer un avenant' }).click();
  await expect(box.getByRole('button', { name: 'Préparer l’avenant' })).toBeDisabled(); await expect(box).toContainText('Le contrat signé reste intact');
  await box.getByLabel('Ce qui change').fill(changes); await box.getByLabel(/Jours en plus/).fill('6'); await shot(page, '2-preparer');
  await box.getByRole('button', { name: 'Préparer l’avenant' }).click();
  await expect.poll(() => sent[0]).toMatchObject({ action: 'amend', awardId: id(11), changes, extraDays: 6 });
  await expect(box.getByTestId('signatures')).toContainText('Signe en dernier'); await expect(box.getByLabel('Déposer l’avenant signé')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Contrat final' })).toBeVisible(); await shot(page, '3-signer');
});
test('withdrawing an amendment leaves the contract signed', async ({ page }) => {
  const sent = await open(page, { items: [amendment('draft', draft)] });
  await page.getByRole('button', { name: 'Retirer cet avenant' }).click(); await expect(page.getByText('Le contrat signé reste valable, sans changement.')).toBeVisible();
  await page.getByRole('button', { name: 'Retirer l’avenant' }).click(); await expect.poll(() => sent[0]).toMatchObject({ action: 'withdraw', contractId: id(16) });
});
test('a signed amendment is listed under the untouched contract', async ({ page }) => {
  await open(page, { items: [amendment('dao_signed', { document: file, dao: { signer, signedAt: later, documentId: id(17), note: null }, events: [step('prepared', 'client', later), step('dao_signed', 'dao', later)] })], total: '43500000' });
  await expect(page.getByTestId('amendments')).toContainText('+6 jours'); await expect(page.getByText('Montant à jour, avenant n° 1 compris')).toBeVisible(); await expect(page.getByRole('button', { name: 'Ouvrir l’avenant n° 1' })).toBeVisible(); await shot(page, '4-signe');
});
test('a two-party contract keeps two signatures, and an unchanged price stays unchanged', async ({ page }) => {
  await open(page, { dao: false, total: '42000000' }); const box = page.getByTestId('amendments');
  await box.getByRole('button', { name: 'Préparer un avenant' }).click(); await expect(box).toContainText('Le Client et l’Artisan signent l’avenant.'); await expect(box).toContainText('Inchangé');
});
test('the amendment reads in Tunisian Arabic', async ({ page }) => {
  await open(page, { items: [amendment('dao_signed', { document: file, dao: { signer, signedAt: later, documentId: id(17), note: null }, events: [step('prepared', 'client', later), step('dao_signed', 'dao', later)] }), amendment('draft', draft)] });
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar')); await page.reload(); await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const box = page.getByTestId('amendments'); await expect(box).toContainText('الملاحق'); await page.waitForTimeout(400);
  // Restent en français : les textes et les noms saisis, le PDF et D.A.O.
  const left = (await page.getByTestId('work-contract').innerText()).split('\n').filter(line => /[a-zà-ÿ]{3}/i.test(line.replace(/Villa R\+1 à Sousse|Gros œuvre|Leïla Trabelsi|Bâti Sahel|Nadia Ben Salah|Gérante|Société exemple|PDF|D\.A\.O\./gi, '')) && line !== changes);
  expect(left).toEqual([]); await shot(page, '6-arabe');
});
test('D.A.O. checks the amendment against its contract before signing', async ({ page }) => {
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/contracts/work**', r => r.fulfill({ json: { data: { signer, canSign: true, rows: [{ contractId: id(16), reference: 'AV-5E6F7A8B', projectTitle: content.projectTitle, lots: ['Gros œuvre'], clientName: content.clientName, contractorName: content.contractorName,
    totalMillimes: '43500000', state: 'dao_review', at: later, documentId: id(14), finalDocumentId: null, note: null, amendment: { number: 1, changes, extraDays: 6, previousMillimes: '42000000', contractReference: 'CT-1A2B3C4D' } }] } } }));
  await signIn(page, 'dao_admin', 'Nadia'); await page.goto('/app/dao/contracts'); await expect(page.getByText('Avenant n° 1')).toBeVisible(); await shot(page, '5-equipe-liste'); await page.getByText('Villa R+1 à Sousse').first().click();
  const panel = page.getByRole('dialog'); for (const text of ['CT-1A2B3C4D', changes, '+6 jours', 'Montant avant']) await expect(panel).toContainText(text);
  await expect(panel.getByRole('checkbox')).toHaveCount(4); for (const box of await panel.getByRole('checkbox').all()) await box.check();
  await expect(panel.getByLabel('Signer et déposer')).toBeEnabled(); if (process.env.CONTRACT_SHOTS) await page.screenshot({ path: `${process.env.CONTRACT_SHOTS}/5-equipe-signer-${test.info().project.name}.png` });
});
