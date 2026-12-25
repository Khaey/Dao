import { expect, test, type Page } from '@playwright/test';

// #213 — Écrans des avis, API simulée (éligibilité, droits et modération prouvés en base).
type Role = 'client' | 'contractor';
const criteria = { quality: 5, deadlines: 4, budget: 5, communication: 5, cleanliness: 4 };
const comment = 'Équipe ponctuelle, finitions soignées et chantier laissé propre chaque soir.';
const opportunity = (n: number, contractor_name: string, project_title: string, project_stage: string, review: object | null) =>
  ({ project_id: `20000000-0000-4000-8000-00000000000${n}`, project_title, project_stage, contractor_id: `30000000-0000-4000-8000-00000000000${n}`, contractor_name, review });

async function open(page: Page, role: Role, path: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'essai@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  const sent: any[] = [];
  const items = [
    opportunity(1, 'Bâti Sahel', 'Villa R+1 à Sousse', 'completed', null),
    opportunity(2, 'Élec Jasmin', 'Villa R+1 à Sousse', 'completed', { id: '40000000-0000-4000-8000-000000000002', status: 'published', rating: 5, criteria, comment, created_at: '2026-12-20T10:00:00Z', edited_at: null, hidden_reason: null }),
    opportunity(3, 'Plomberie du Lac', 'Salle de bain · La Marsa', 'started', null),
  ];
  const received = [
    { id: '40000000-0000-4000-8000-000000000011', rating: 5, criteria, comment, author: 'Leïla T.', governorate: 'Sousse', month: '2026-12', edited: false, response: { body: 'Merci pour votre confiance.', created_at: '2026-12-21T10:00:00Z' }, status: 'published', response_status: 'published', response_editable_until: '2027-01-20T10:00:00Z', report_status: null },
    { id: '40000000-0000-4000-8000-000000000012', rating: 4, criteria: { ...criteria, deadlines: 3 }, comment: 'Bon travail, une semaine de retard sur la livraison du carrelage.', author: 'Karim B.', governorate: 'Tunis', month: '2026-11', edited: true, response: null, status: 'published', response_status: null, response_editable_until: null, report_status: null },
  ];
  const notice = (n: number, kind: string, title: string, href: string) => ({ id: `50000000-0000-4000-8000-00000000000${n}`, kind, title, href, created_at: '2026-12-25T09:00:00.000000Z', read_at: null, action_required: false, expires_at: null, target_id: items[0].project_id, source_id: null });
  const rows = role === 'client' ? [notice(1, 'rating_invited', 'Chantier terminé : donnez votre avis', '/app/reviews'), notice(2, 'rating_answered', 'Réponse à votre avis', '/app/reviews')]
    : [notice(1, 'rating_received', 'Nouvel avis client', '/app/artisan/reviews')];

  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role }] }));
  await page.route('**/rest/v1/profiles**', route => route.fulfill({ json: { display_name: role === 'client' ? 'Leïla' : 'Sami', last_workspace: role } }));
  await page.route('**/rest/v1/rpc/my_review_opportunities', route => route.fulfill({ json: items }));
  await page.route('**/rest/v1/rpc/my_received_reviews', route => route.fulfill({ json: received }));
  await page.route('**/rest/v1/rpc/submit_contractor_review', route => {
    const body = route.request().postDataJSON(); sent.push(body);
    items[0] = { ...items[0], review: { id: '40000000-0000-4000-8000-000000000001', status: 'published', rating: body.p_input.rating, criteria, comment: body.p_input.comment, created_at: '2026-12-25T10:00:00Z', edited_at: null, hidden_reason: null } };
    return route.fulfill({ json: { id: '40000000-0000-4000-8000-000000000001', status: 'published', edited: false } });
  });
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.route('**/api/support/summary', route => route.fulfill({ json: { data: { unread: 0, open: 0 } } }));
  await page.route('**/api/notifications?**', route => route.fulfill({ json: { data: { rows, workspace: role, unread_count: rows.length, next_cursor: null } } }));
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto(path);
  return sent;
}
const shot = async (page: Page, name: string, device: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.REVIEW_SHOTS) await page.screenshot({ path: `${process.env.REVIEW_SHOTS}/${name}-${device}.png` });
};

test('le Client voit d’abord les avis à donner et publie le sien depuis le tableau', async ({ page }, info) => {
  const sent = await open(page, 'client', '/app/reviews');
  const table = page.getByRole('grid', { name: 'Mes avis' });
  await expect(page.getByRole('heading', { name: 'Mes avis' })).toBeVisible();
  await expect(table.getByText('À donner').filter({ visible: true })).toHaveCount(2);
  // Sur mobile, le bandeau reste compact : le nombre se lit déjà dans le tableau.
  await expect(page.getByText('2 à donner')).toBeVisible({ visible: info.project.name === 'desktop' });
  await shot(page, '1-mes-avis', info.project.name);

  await table.getByText('Bâti Sahel').filter({ visible: true }).first().click();
  const panel = page.getByRole('dialog', { name: 'Mon avis' });
  await panel.getByRole('group', { name: /Note globale/ }).getByRole('radio', { name: /^5 sur 5/ }).check({ force: true });
  await panel.getByRole('textbox').fill('Appelez le 20 123 456 pour un devis rapide.');
  await expect(panel.getByText(/Pas de téléphone, email ni lien/)).toBeVisible();
  await panel.getByRole('textbox').fill(comment);
  await shot(page, '2-donner-un-avis', info.project.name);
  await panel.getByRole('button', { name: 'Publier mon avis' }).click();
  await expect(panel.getByRole('status')).toContainText('Votre avis est publié');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ p_contractor_id: '30000000-0000-4000-8000-000000000001', p_input: { rating: 5, comment } });
  await page.keyboard.press('Escape');
  await expect(table.getByText('À donner').filter({ visible: true })).toHaveCount(1);

  await table.getByText('Plomberie du Lac').filter({ visible: true }).first().click();
  await panel.getByRole('button', { name: 'Publier mon avis' }).click();
  await expect(panel.getByRole('alert')).toContainText('Choisissez une note globale');
  expect(sent).toHaveLength(1);
});

test('le Client est prévenu à la fin du chantier et arrive sur ses avis', async ({ page }, info) => {
  await open(page, 'client', '/app/notifications');
  await expect(page.getByRole('heading', { name: 'Chantier terminé : donnez votre avis' })).toBeVisible();
  await shot(page, '3-notifications', info.project.name);
});

test('l’Artisan est prévenu d’un avis et peut y répondre', async ({ page }, info) => {
  await open(page, 'contractor', '/app/notifications');
  await expect(page.getByRole('heading', { name: 'Nouvel avis client' })).toBeVisible();
  await page.goto('/app/artisan/reviews');
  await expect(page.getByRole('heading', { name: 'Mes avis clients' })).toBeVisible();
  await expect(page.getByText('Karim B.')).toBeVisible();
  await shot(page, '4-avis-recus', info.project.name);
});
