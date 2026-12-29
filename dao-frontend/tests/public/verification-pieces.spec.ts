import { openSettingsTopic } from '../settings-topic';
import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// #395 — « Vérifié par D.A.O. » : pièces exigées, API simulée (le refus est prouvé en base et en E2E).
const id = '30000000-0000-4000-8000-000000000001';
const piece = (purpose: string, name: string, status: string, n: number) => ({ id: `60000000-0000-4000-8000-00000000000${n}`, purpose, original_name: name, status, mime_type: 'application/pdf', revision: 2, content_sha256: null, public_consent: false, review_reason: '', created_at: '2026-12-24T09:00:00Z' });
const dossier = (files: object[]) => ({
  admin: true, areas: [], portfolio: [], files,
  profile: { id, business_name: 'Atelier Essai', public_trade_name: 'Atelier Essai', verification_status: 'pending', public_identity_status: 'draft', public_presentation: 'Plomberie et sanitaires.', contractor_type: 'artisan' },
  details: { review_status: 'draft', revision: 1, legal_name: 'Atelier Essai SUARL', city: 'Sousse' },
});
async function open(page: Page, role: 'contractor' | 'dao_admin', path: string, state: { files: object[] }) {
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/contractor_profiles**', route => route.fulfill({ json: dossier([]).profile }));
  await page.route('**/api/notifications?**', route => route.fulfill({ json: { data: { rows: [], workspace: role, unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/professionals**', route => route.fulfill({ json: { data: dossier(state.files) } }));
  await signIn(page, role, role === 'dao_admin' ? 'Équipe D.A.O.' : 'Sami');
  await page.goto(path);
}
const shot = async (page: Page, name: string, device: string) => {
  await noSideScroll(page);
  if (process.env.REVIEW_SHOTS) await page.screenshot({ path: `${process.env.REVIEW_SHOTS}/${name}-${device}.png` });
};

test('l’Admin ne peut pas accorder le badge tant qu’une pièce exigée manque', async ({ page }, info) => {
  const state = { files: [piece('tax', 'patente.pdf', 'approved', 1), piece('identity', 'cin.pdf', 'ready', 2)] };
  await open(page, 'dao_admin', `/app/dao/professionals/${id}/dossier`, state);
  const list = page.getByRole('list', { name: 'Pièces pour le badge' });
  const verify = page.getByRole('button', { name: 'Vérifier le professionnel', exact: true });
  await expect(list.getByRole('listitem').filter({ hasText: 'Pièce d’identité' })).toContainText('À contrôler');
  await expect(list.getByRole('listitem').filter({ hasText: 'RNE ou patente' })).toContainText('Approuvée');
  await expect(list.getByRole('listitem').filter({ hasText: 'assurance' })).toContainText('Manquante');
  await expect(verify).toBeDisabled();
  await expect(page.getByText(/Badge impossible pour l’instant/)).toBeVisible();
  await list.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await shot(page, '5-badge-admin', info.project.name);

  // L'assurance manque toujours : signalée, jamais bloquante.
  state.files = [piece('registration', 'rne.pdf', 'approved', 1), piece('identity', 'cin.pdf', 'approved', 2)];
  await page.reload();
  await expect(verify).toBeEnabled();
  await expect(list.getByRole('listitem').filter({ hasText: 'assurance' })).toContainText('Manquante');
});

test('l’Artisan voit ce qui manque et choisit la bonne pièce en un geste', async ({ page }, info) => {
  await open(page, 'contractor', '/app/artisan/profile', { files: [piece('registration', 'rne.pdf', 'approved', 1)] });
  await page.getByRole('button', { name: 'Vérification', exact: true }).click();
  const list = page.getByRole('list', { name: 'Pièces pour le badge' });
  await expect(list.getByRole('button', { name: 'Ajouter' })).toHaveCount(2);
  await list.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await shot(page, '6-badge-artisan', info.project.name);
  await list.getByRole('listitem').filter({ hasText: 'assurance' }).getByRole('button', { name: 'Ajouter' }).click();
  await expect(page.getByLabel('Type de justificatif')).toHaveValue('insurance');
});

test('l’Admin règle les pièces exigées dans Paramètres', async ({ page }, info) => {
  const sent: any[] = [];
  await open(page, 'dao_admin', '/app', { files: [] });
  await page.route('**/rest/v1/rpc/admin_settings_overview', route => route.fulfill({ json: { catalog_version: 6, version: 1, overrides: [], trades: [], definitions: [] } }));
  await page.route('**/rest/v1/rpc/admin_setting_command', route => { sent.push(route.request().postDataJSON()); return route.fulfill({ json: {} }); });
  await page.goto('/app/dao/settings'); await openSettingsTopic(page, 'Professionnels et avis');
  const pieces = page.getByRole('group', { name: 'Pièces exigées pour « Vérifié par D.A.O. »' });
  await expect(pieces.getByRole('checkbox', { name: 'Pièce d’identité' })).toBeChecked();
  await expect(pieces.getByRole('checkbox', { name: 'RNE ou patente' })).toBeChecked();
  await expect(pieces.getByRole('checkbox', { name: 'Assurance' })).not.toBeChecked();
  await pieces.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await shot(page, '7-badge-parametres', info.project.name);
  await pieces.getByRole('checkbox', { name: 'Assurance' }).click();
  await page.getByLabel('Motif (obligatoire)').fill('Assurance exigée');
  await page.getByRole('button', { name: 'Confirmer', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Enregistré.' })).toBeVisible();
  expect(sent[0].p_input).toMatchObject({ key: 'moderation.badge_pieces', scope: 'global', value: ['identity', 'activity', 'insurance'] });
});
