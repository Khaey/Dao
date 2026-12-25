import { expect, test, type Page } from '@playwright/test';

// #523 — Annuler une action : un bouton juste après, une question courte sinon, jamais un contrat ou un versement.
const id = '20000000-0000-4000-8000-000000000001', me = '10000000-0000-4000-8000-000000000001', artisan = '30000000-0000-4000-8000-000000000001';
const shots = process.env.UNDO_SHOTS;

async function open(page: Page, role: 'client' | 'contractor', path: string, answers: { rest: (name: string, url: string) => unknown; api: (url: string, method: string, body: any) => unknown }) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: me, aud: 'authenticated', role: 'authenticated', email: 'essai@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: me, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  await page.route('**/api/**', route => {
    const data = answers.api(route.request().url(), route.request().method(), route.request().postDataJSON?.() ?? null);
    return data === undefined ? route.fulfill({ status: 503, json: { error: 'Indisponible' } }) : route.fulfill({ json: { data } });
  });
  await page.route('**/rest/v1/**', route => {
    const url = route.request().url(), name = new URL(url).pathname.split('/').pop()!;
    if (name === 'user_roles') return route.fulfill({ json: [{ role }] });
    if (name === 'profiles') return route.fulfill({ json: { display_name: 'Leïla', last_workspace: role } });
    const data = answers.rest(name, url);
    return route.fulfill({ json: data === undefined ? (url.includes('/rpc/') ? null : []) : data });
  });
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto(path);
}
async function shot(page: Page, name: string, project: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (shots) await page.screenshot({ path: `${shots}/${name}-${project}.png` });
}

test('un lot retiré revient avec « Annuler », et une saisie en cours n’est pas perdue sans question', async ({ page }, info) => {
  const status: Record<string, string> = { r1: 'open', r2: 'open' };
  const titles: Record<string, string> = { r1: 'Maçonnerie', r2: 'Peinture intérieure' };
  await open(page, 'client', `/app/projects/${id}?tab=travaux`, {
    rest: name => name === 'projects' ? { id, status: 'draft', project_type: 'house', project_stage: 'not_started', client_id: me, confirmed_at: '2026-01-01T00:00:00Z', indicative_budget_millimes: 30000000 }
      : name === 'project_versions' ? [{ id: 'v1', project_id: id, version_no: 1, status: 'draft', title: 'Maison à La Marsa', description: 'Essai' }]
      : name === 'project_requests' ? Object.keys(status).map(key => ({ id: key, status: status[key], created_at: '2026-01-01T00:00:00Z', contractor_member_id: null }))
      : name === 'project_request_versions' ? Object.keys(status).map(key => ({ id: `v-${key}`, request_id: key, version_no: 1, trade_id: 't1', title: titles[key], scope: 'Fourniture et pose', budget_millimes: 15000000 }))
      : name === 'trades' ? [{ id: 't1', name_fr: 'Gros œuvre' }] : undefined,
    api: (url, method, body) => {
      if (url.includes('/api/projects/team')) return { members: [{ id: 'm1', user_id: me, name: 'Leïla', participation_role: 'client', status: 'accepted' }], invitations: [], events: [], is_client: true, can_prepare: true, can_view_private_details: true };
      if (url.includes('/api/projects/work-items?')) return url.includes('view=page') ? { total: 0, items: [], nextCursor: null } : { projectId: id, canEdit: false, catalogVersion: null, lots: [], removedCount: 0, totals: { items: 0, toConfirm: 0, custom: 0, measured: 0, validated: 0 } };
      if (url.endsWith('/api/projects/requests/restore')) { status[body.request_id] = 'open'; return {}; }
      if (url.endsWith('/api/projects/requests') && method === 'DELETE') { status[body.request_id] = 'withdrawn'; return {}; }
      return undefined;
    },
  });
  const lots = page.getByRole('region', { name: 'Tableau des lots' });
  const lot = lots.getByText('Peinture intérieure', { exact: true });
  await expect(lot).toBeVisible();
  await lots.getByRole('button', { name: 'Retirer le lot' }).nth(1).click();
  await expect(lot).toHaveCount(0);
  const toast = page.getByRole('status').filter({ hasText: 'Lot retiré.' });
  await expect(toast).toBeInViewport();
  if (shots) await lots.scrollIntoViewIfNeeded();
  await shot(page, '1-lot-retire', info.project.name);
  await toast.getByRole('button', { name: 'Annuler' }).click();
  await expect(lot).toBeVisible();
  await expect(toast).toHaveCount(0);

  await lots.getByRole('button', { name: 'Modifier le lot' }).first().click();
  await page.getByLabel('Intitulé du lot').fill('Maçonnerie et clôture');
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  const question = page.getByRole('dialog', { name: 'Annuler vos modifications ?' });
  await question.getByRole('button', { name: 'Continuer la saisie' }).click();
  await expect(page.getByLabel('Intitulé du lot')).toHaveValue('Maçonnerie et clôture');
  await page.locator('a[href^="/app"]:not([href*="/projects/"]):visible').first().click();
  const leave = page.getByRole('dialog', { name: 'Quitter sans enregistrer ?' });
  await expect(leave).toBeVisible();
  await shot(page, '2-quitter', info.project.name);
  await leave.getByRole('button', { name: 'Quitter' }).click();
  await expect(page).not.toHaveURL(/tab=travaux/);
});

for (const [name, preview] of Object.entries({
  libre: { allowed: true, blockers: [] },
  versement: { allowed: false, blockers: ['payment'] },
  contrat: { allowed: false, blockers: ['signed_contract'] },
})) test(`annuler une attribution : ${name}`, async ({ page }, info) => {
  let active = name !== 'libre', cancelled: any = null;
  const award = { id: 'ai1', award_id: 'aw1', request_id: 'r1', bid_item_id: 'bi1', agreed_millimes: 14500000, bid_items: { bid_version_id: 'bv1' } };
  await open(page, 'client', `/app/publications/${id}`, {
    rest: (table, url) => table === 'publications' ? { id, project_id: id, visibility: 'public', status: 'published', published_at: '2026-01-01T00:00:00Z', safe_title: 'Maison à La Marsa', safe_description: 'Essai', project_type: 'construction' }
      : table === 'projects' ? (url.includes('id=eq.') ? { id, client_id: me, status: 'published' } : [{ id, client_id: me, status: 'published' }])
      : table === 'publication_requests' ? [{ id: 'pr1', request_id: 'r1', request_version_id: 'rv1', trade_id: 't1', safe_title: 'Peinture intérieure', safe_scope: 'Deux couches' }]
      : table === 'publication_lot_availability' ? [{ publication_request_id: 'pr1', request_id: 'r1', status: 'open', accepts_offers: true }]
      : table === 'bids' ? [{ id: 'b1', contractor_id: artisan }]
      : table === 'award_items' ? (cancelled || active ? [{ ...award, active }] : [])
      : table === 'award_cancellations' ? (cancelled ? [{ id: 'c1', award_item_id: 'ai1', created_at: '2026-12-25T10:00:00Z', actor_id: me, reason: cancelled.reason, comment: null }] : [])
      : table === 'bid_versions' ? [{ id: 'bv1', bid_id: 'b1', version_no: 1, submitted_at: '2026-12-20T10:00:00Z', status: 'submitted', validity: 'current', publication_id: id }]
      : table === 'bid_items' ? [{ id: 'bi1', bid_version_id: 'bv1', request_id: 'r1', request_version_id: 'rv1', price_millimes: 14500000, duration_days: 21, inclusions: 'Peinture et main-d’œuvre', exclusions: null }]
      : table === 'award_cancellation_preview_v1' ? { awardItemId: 'ai1', awardId: 'aw1', projectId: id, active, lots: ['Peinture intérieure'], ...preview } : undefined,
    api: (url, _method, body) => {
      if (url.endsWith('/api/awards/cancel')) { cancelled = body; active = false; return { status: 'cancelled' }; }
      if (url.endsWith('/api/awards')) { active = true; return { award_item_id: 'ai1' }; }
      return undefined;
    },
  });
  const offers = page.locator('#offres');
  if (name === 'libre') {
    await offers.getByRole('button', { name: 'Attribuer cette offre' }).click();
    await offers.getByRole('button', { name: 'Confirmer l’attribution' }).click();
    const undo = offers.getByRole('button', { name: 'Je me suis trompé, annuler' });
    await undo.scrollIntoViewIfNeeded();
    await shot(page, '3-juste-attribue', info.project.name);
    await undo.click();
    const dialog = page.getByRole('dialog', { name: 'Annuler l’attribution' });
    await expect(dialog.getByLabel('Motif d’annulation')).toHaveValue('award_error');
    await expect(dialog.getByRole('button', { name: 'Confirmer l’annulation' })).toBeEnabled();
    await shot(page, '4-annuler-attribution', info.project.name);
    await dialog.getByRole('button', { name: 'Confirmer l’annulation' }).click();
    await expect(offers.getByRole('status')).toContainText('Attribution annulée');
    await expect(undo).toHaveCount(0);
    expect(cancelled.reason).toBe('award_error');
  } else {
    await offers.getByRole('button', { name: 'Annuler l’attribution', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Attribution impossible à annuler' });
    await expect(dialog.getByRole('link', { name: name === 'versement' ? 'Voir les versements' : 'Voir le contrat' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Confirmer l’annulation' })).toHaveCount(0);
    await shot(page, `5-bloque-${name}`, info.project.name);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(cancelled).toBeNull();
  }
});

test('l’Artisan retire son offre après une question claire', async ({ page }, info) => {
  let withdrawn = false;
  await open(page, 'contractor', '/app/artisan/offers', {
    rest: name => name === 'my_bid_summaries' ? [{ id: 'bv1', publication_id: id, project_id: id, version_no: 1, status: withdrawn ? 'withdrawn' : 'submitted', validity: 'current', created_at: '2026-12-20T10:00:00Z', submitted_at: '2026-12-20T10:00:00Z', withdrawn_at: withdrawn ? '2026-12-25T10:00:00Z' : null, expires_at: '2027-02-01T00:00:00Z', publication_title: 'Maison à La Marsa', publication_status: 'published', submission_deadline: null, lot_count: 1, total_millimes: 14500000, selected_count: 0, not_selected_count: 0 }] : undefined,
    api: url => { if (url.endsWith('/api/bids/withdraw')) { withdrawn = true; return {}; } return undefined; },
  });
  await page.getByRole('button', { name: 'Retirer l’offre' }).click();
  const dialog = page.getByRole('dialog', { name: 'Retirer cette offre ?' });
  await shot(page, '6-retirer-offre', info.project.name);
  await dialog.getByRole('button', { name: 'Retour' }).click();
  expect(withdrawn).toBe(false);
  await page.getByRole('button', { name: 'Retirer l’offre' }).click();
  await dialog.getByRole('button', { name: 'Retirer l’offre' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Offre retirée.' })).toBeVisible();
});
