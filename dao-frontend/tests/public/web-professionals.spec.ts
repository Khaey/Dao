import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// Fiches lisibles sans compte et date de fin d'assurance : API simulée, noms d'exemple (les droits sont prouvés en base).
const uid = (n: number) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const card = (n: number, name: string, type: string, trades: string[], areas: string[], rating: number | null, reviews: number, years: number, works: number, photo = true) => ({ id: uid(n), name, type, trades, areas, city: 'Nabeul', rating, reviews, years, works, photo_id: photo ? uid(n) : null });
const rows = [
  card(1, 'Exemple Carrelage', 'artisan', ['Revêtements'], ['Nabeul', 'Sousse'], 4.7, 6, 12, 8), card(2, 'Exemple Électricité', 'company', ['Électricité'], ['Tunis', 'Ariana', 'Ben Arous'], 4.5, 4, 9, 5),
  card(3, 'Exemple Plomberie', 'artisan', ['Plomberie', 'Électricité'], ['Sousse', 'Monastir'], null, 0, 6, 3, false), card(4, 'Exemple Gros œuvre', 'company', ['Gros œuvre'], ['Sfax', 'Mahdia'], 3.2, 9, 18, 11),
  card(5, 'Exemple Peinture', 'artisan', ['Revêtements'], ['Bizerte'], 4.8, 5, 7, 6),
];
const pictures = ['sdb', 'moderniser', 'cuisine', 'chantier', 'sejour'];
async function api(page: Page, list: object[] = rows) {
  await page.route('**/api/public/professionals**', route => {
    const query = new URL(route.request().url()).searchParams, photo = query.get('photo'), id = query.get('id');
    if (photo) {
      const photoNumber = Number(photo.split('-').pop());
      const picture = Number.isInteger(photoNumber) && photoNumber > 0 ? pictures[(photoNumber - 1) % pictures.length] : undefined;
      return picture ? route.fulfill({ path: `public/simulateur/${picture}.webp` }) : route.fulfill({ status: 404 });
    }
    if (!id) return route.fulfill({ json: { data: list } });
    const row = rows.find(r => r.id === id);
    return row ? route.fulfill({ json: { data: { ...row, portfolio: [{ title: 'Salle de bains', year: 2026, place: 'Nabeul', photos: [uid(1)] }, { title: 'Cuisine', year: 2025, place: 'Sousse', photos: [uid(3)] }],
      comments: [{ rating: 5, comment: 'Travail propre, délais tenus.', month: '2026-11', response: 'Merci pour votre confiance.' }] } } }) : route.fulfill({ status: 404, json: { error: 'Fiche introuvable.' } });
  });
}
const shot = async (page: Page, name: string, device: string) => {
  await noSideScroll(page);
  if (process.env.REVIEW_SHOTS) await page.screenshot({ path: `${process.env.REVIEW_SHOTS}/${name}-${device}.png`, fullPage: device === 'mobile' });
};

test('liste sans compte : filtres, tableau par métier et ouverture d’une fiche', async ({ page }, info) => {
  await api(page);
  await page.goto('/professionnels');
  const table = page.getByRole('grid', { name: 'Professionnels' });
  await expect(page.getByRole('heading', { level: 1, name: /Trouver un professionnel/ })).toBeVisible();
  for (const row of rows) await expect(table.getByText(row.name, { exact: true })).toHaveCount(1);
  await page.waitForLoadState('networkidle');
  await shot(page, 'liste', info.project.name);
  const trades = page.getByRole('group', { name: 'Métiers' });
  await trades.getByRole('button', { name: /Électricité 2/ }).click();
  await expect(table.getByText('Exemple Plomberie', { exact: true })).toBeVisible();
  await expect(table.getByText('Exemple Carrelage', { exact: true })).toHaveCount(0);
  await trades.getByRole('button', { name: /Tous/ }).click();
  await page.getByLabel('Avis', { exact: true }).selectOption('4');
  await expect(table.getByText('Exemple Gros œuvre', { exact: true })).toHaveCount(0);
  await page.getByLabel('Zone', { exact: true }).selectOption('Bizerte');
  await expect(page.getByText('1 professionnel ·')).toBeVisible();
  await page.getByLabel('Zone', { exact: true }).selectOption('');
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('carrelage nabeul');
  await table.getByRole('link', { name: 'Voir la fiche de Exemple Carrelage' }).click();
  await expect(page).toHaveURL(new RegExp(`/professionnels/${uid(1)}$`));
  await expect(page.getByRole('heading', { level: 1, name: /Exemple Carrelage/ })).toBeVisible();
  await expect(page.getByText('Client D.A.O. · novembre 2026')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Demander une offre' })).toHaveAttribute('href', '/auth/register?returnTo=' + encodeURIComponent('/app/professionals/' + uid(1)));
  await page.waitForLoadState('networkidle');
  await shot(page, 'fiche', info.project.name);
});


test('fiche publique → inscription : conserve le professionnel choisi sur PC et mobile', async ({ page }, info) => {
  await api(page);
  const target = '/app/professionals/' + uid(1);
  await page.goto('/professionnels/' + uid(1));
  await expect(page.getByRole('heading', { level: 1, name: /Exemple Carrelage/ })).toBeVisible();

  const request = page.getByRole('link', { name: 'Demander une offre' });
  const registerUrl = '/auth/register?returnTo=' + encodeURIComponent(target);
  await expect(request).toHaveAttribute('href', registerUrl);
  await request.click();
  await expect(page).toHaveURL(new URL(registerUrl, page.url()).toString());
  await expect(page.getByRole('radio', { name: /Client/ })).toBeChecked();
  await expect(page.getByRole('link', { name: 'Connexion' })).toHaveAttribute('href', '/auth/login?retour=' + encodeURIComponent(target));
  await page.waitForLoadState('networkidle');
  await shot(page, 'inscription-pro-conserve', info.project.name);
  const signupButton = page.getByRole('button', { name: 'Créer mon compte' });
  await expect(signupButton).toBeInViewport();
  const heroPhoto = page.locator('section[aria-label="Votre futur espace de chantier"] img');
  await expect(heroPhoto).toBeVisible();
  await expect.poll(() => heroPhoto.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  if (info.project.name === 'mobile') {
    const ratioDifference = await heroPhoto.evaluate(image => {
      const box = image.getBoundingClientRect();
      return Math.abs(box.width / box.height - (image as HTMLImageElement).naturalWidth / (image as HTMLImageElement).naturalHeight);
    });
    expect(ratioDifference).toBeLessThan(0.01);
  }
  await page.screenshot({ path: info.outputPath('signup-selected-professional.png'), fullPage: false });

  await page.goto('/auth/register?returnTo=' + encodeURIComponent('//external.example'));
  await expect(page.getByRole('radio', { name: /Client/ })).not.toBeChecked();
  await expect(page.getByRole('link', { name: 'Connexion' })).toHaveAttribute('href', '/auth/login');
});

test('annuaire : 20 entrées de recette isolées restent filtrables sur PC et mobile', async ({ page }, info) => {
  const fixtures = Array.from({ length: 20 }, (_, index) => {
    const number = index + 1;
    const electrician = number % 2 === 0;
    return card(number, 'Recette isolée ' + String(number).padStart(2, '0'), electrician ? 'company' : 'artisan',
      [electrician ? 'Électricité' : 'Plomberie'], [electrician ? 'Sousse' : 'Nabeul'], 4.6, 2, 5, 1);
  });
  await api(page, fixtures);
  await page.goto('/professionnels');
  const table = page.getByRole('grid', { name: 'Professionnels' });
  await expect(page.getByRole('heading', { level: 1, name: /Trouver un professionnel/ })).toBeVisible();
  await expect(table.getByRole('link', { name: /Voir la fiche de Recette isolée/ })).toHaveCount(20);
  await expect(page.getByText('20 professionnels ·')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await shot(page, 'annuaire-20-fixtures', info.project.name);
  await page.screenshot({ path: info.outputPath('directory-20-fixtures.png'), fullPage: true });

  await page.getByRole('group', { name: 'Métiers' }).getByRole('button', { name: 'Électricité 10' }).click();
  await expect(table.getByRole('link', { name: /Voir la fiche de Recette isolée/ })).toHaveCount(10);
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('Recette isolée 20 Sousse');
  await expect(table.getByRole('link', { name: 'Voir la fiche de Recette isolée 20' })).toHaveCount(1);
});
test('aucune fiche, ou fiche retirée : message clair', async ({ page }) => {
  await api(page, []);
  await page.goto('/professionnels');
  await expect(page.getByRole('heading', { name: 'Les premières fiches arrivent' })).toBeVisible();
  await noSideScroll(page);
  await page.goto(`/professionnels/${uid(9)}`);
  await expect(page.getByText('Cette fiche n’est pas ou plus visible.')).toBeVisible();
});

const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
test('professionnel : accord explicite, retrait, et rappel d’assurance', async ({ page }, info) => {
  const sent: any[] = [], details = { review_status: 'approved', revision: 1, web_visible: false };
  const file = { id: uid(8), purpose: 'insurance', original_name: 'assurance.pdf', status: 'approved', mime_type: 'application/pdf', revision: 3, content_sha256: null, public_consent: false, review_reason: '', created_at: '2026-01-05T09:00:00Z', valid_until: inDays(30) };
  const profile = { id: uid(1), business_name: 'Exemple Carrelage', public_trade_name: 'Exemple Carrelage', verification_status: 'verified', public_identity_status: 'approved', public_presentation: 'Carrelage.', contractor_type: 'artisan' };
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/contractor_profiles**', route => route.fulfill({ json: profile }));
  await page.route('**/api/notifications?**', route => route.fulfill({ json: { data: { rows: [], workspace: 'contractor', unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/professionals**', route => {
    if (route.request().method() === 'POST') { const body = route.request().postDataJSON(); sent.push(body); if (body.action === 'web_visibility') details.web_visible = body.input.visible; return route.fulfill({ json: { data: {} } }); }
    if (route.request().url().includes('view=public')) return route.fulfill({ json: { data: { id: uid(1), name: 'Exemple Carrelage', preview: true, portfolio: [], trades: [], areas: [] } } });
    return route.fulfill({ json: { data: { profile, details, areas: [], portfolio: [], files: [file], on_web: details.web_visible, insurance_reminder_days: 30 } } });
  });
  await signIn(page, 'contractor', 'Sami');
  await page.goto('/app/artisan/profile?section=verification');
  await expect(page.getByText(/Votre assurance se termine le/)).toBeVisible();
  const line = page.getByRole('list', { name: 'Pièces pour le badge' }).getByRole('listitem').filter({ hasText: 'assurance' });
  await expect(line).toContainText('Finit dans 30 jours');
  await line.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'assurance', info.project.name);
  await line.getByRole('button', { name: 'Remplacer' }).click();
  await expect(page.getByLabel('Type de justificatif')).toHaveValue('insurance');
  await expect(page.getByLabel(/Valable jusqu’au \(facultatif\)/)).toHaveValue('');

  await page.getByRole('button', { name: 'Aperçu client', exact: true }).click();
  const web = page.getByTestId('web-visibility');
  const show = web.getByRole('button', { name: 'Rendre ma fiche visible' });
  await expect(web.getByRole('checkbox')).not.toBeChecked();
  await expect(show).toBeDisabled();
  await web.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'accord', info.project.name);
  await web.getByRole('checkbox').check();
  await show.click();
  await expect(web.getByRole('link', { name: 'Voir ma fiche en ligne' })).toHaveAttribute('href', `/professionnels/${uid(1)}`);
  await web.getByRole('button', { name: 'Retirer ma fiche d’Internet' }).click();
  await expect(show).toBeDisabled();
  expect(sent.filter(x => x.action === 'web_visibility').map(x => x.input)).toEqual([{ visible: true }, { visible: false }]);
});

test('Admin : assurances, les plus proches de la fin d’abord', async ({ page }, info) => {
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/api/notifications?**', route => route.fulfill({ json: { data: { rows: [], workspace: 'staff', unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/professionals**', route => route.fulfill({ json: { data: { reminder_days: 30, rows: [
    { contractor_id: uid(4), name: 'Exemple Gros œuvre', valid_until: inDays(-5), to_review: false }, { contractor_id: uid(1), name: 'Exemple Carrelage', valid_until: inDays(30), to_review: false },
    { contractor_id: uid(2), name: 'Exemple Électricité', valid_until: inDays(90), to_review: false }, { contractor_id: uid(3), name: 'Exemple Plomberie', valid_until: null, to_review: true }] } } }));
  await signIn(page, 'dao_admin', 'Équipe D.A.O.');
  await page.goto('/app/dao/professionals/assurances');
  const table = page.getByRole('grid', { name: 'Assurances' });
  for (const label of ['Expirée', 'Finit dans 30 jours', 'Valable', 'À contrôler']) await expect(table.getByText(label, { exact: true })).toBeVisible();
  await shot(page, 'assurances-admin', info.project.name);
});
