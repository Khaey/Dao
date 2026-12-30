import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// #992 : décisions, reste à payer et avancement disent la vérité, API simulée. Les calculs sont couverts par project-dashboard.test.ts.
const id = '20000000-0000-4000-8000-000000000001', userId = '10000000-0000-4000-8000-000000000001';
const lot = (n: number, title: string, agreed: number, percent: number) => ({ award_item_id: `a${n}`, request_id: `r${n}`, title, contractor_name: 'Bâti Sahel', agreed_millimes: agreed, percent, status: percent === 100 ? 'completed' : 'not_started', evidence_count: 0 });
const lots = [lot(1, 'Gros œuvre', 200_000_000, 100), lot(2, 'Portail', 900_000, 0)];
const today = { project_id: id, global_percent: 100, weighted_by: 'agreed_millimes', lots_total: 2, lots_running: 0, lots_done: 1, decisions_pending: 0, lots, latest_proofs: [] };
const project = { id, status: 'open', project_type: 'construction', project_stage: 'in_progress', client_id: userId, initiator_id: userId, project_origin: 'client', confirmed_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z' };
const paid = (n: number, revised: number, confirmed: number) => ({ awardItemId: `a${n}`, title: lots[n - 1].title, active: true, viewerRole: 'client', canAnswerHistory: false, payments: [], requests: [], plan: null,
  summary: { revisedMillimes: String(revised), confirmedMillimes: String(confirmed), pendingMillimes: '0', pendingCount: 0, disputedMillimes: '0', disputedCount: 0, balanceMillimes: String(revised - confirmed), maxBalanceMillimes: String(revised - confirmed), history: { state: 'complete' } } });

async function open(page: Page, decisions: () => number | null) {
  const state = { broken: false };
  await page.route('**/rest/v1/**', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop()!, one = route.request().headers().accept?.includes('vnd.pgrst.object');
    const table: Record<string, unknown> = {
      projects: one ? project : [project], project_today_v1: today, schedule_delays_v1: { projectId: id, items: [] },
      project_versions: one ? { project_type: 'construction' } : [{ id: 'v1', project_id: id, version_no: 1, status: 'approved', title: 'Villa à Sousse', project_type: 'construction' }],
      project_requests: lots.map(item => ({ id: item.request_id, project_id: id, status: 'open', created_at: '2026-01-01T00:00:00Z' })),
      award_items: lots.map(item => ({ project_id: id, request_id: item.request_id })),
    };
    if (name === 'project_decisions_v1') { const count = decisions(); return count === null ? route.fulfill({ status: 500, json: { message: 'indisponible' } }) : route.fulfill({ json: { items: [], total: count, mineCount: count, byKind: {}, truncated: false } }); }
    return route.fulfill({ json: table[name] ?? (route.request().url().includes('/rpc/') || one ? null : []) });
  });
  await page.route('**/api/**', route => {
    const url = route.request().url();
    if (url.includes('/api/projects/team')) return route.fulfill({ json: { data: { members: [], invitations: [], events: [], is_client: true, can_prepare: true, can_view_private_details: true } } });
    if (url.includes('/api/projects/payments')) return state.broken ? route.fulfill({ status: 503, json: { error: 'indisponible' } }) : route.fulfill({ json: { data: { projectId: id, lots: [paid(1, 10_000_000, 11_000_000), paid(2, 8_000_000, 7_000_000)] } } });
    return route.fulfill({ json: { data: { rows: [], lots: [], unread_count: 0, next_cursor: null } } });
  });
  await signIn(page, 'client', 'Client');
  return state;
}

test('accueil : une décision du chantier est comptée, disparaît une fois prise, reste inconnue si illisible', async ({ page }) => {
  let count: number | null = 1;
  await open(page, () => count);
  const tile = page.getByTestId('dashboard-counters');
  const todo = page.getByRole('region', { name: 'À faire maintenant' });
  await page.goto('/app');
  await expect(tile).toContainText(/1\s*Décision en attente/i);
  await expect(todo.getByRole('link', { name: /Ouvrir les décisions/ })).toHaveAttribute('href', `/app/projects/${id}?tab=decisions`);
  await noSideScroll(page);
  count = 0; await page.reload();
  await expect(tile).toContainText(/0\s*Décision en attente/i);
  await expect(todo).not.toContainText('décision à traiter');
  count = null; await page.reload();
  await expect(tile).toContainText(/—\s*vérification incomplète/i);
});

test('avancement : jamais 100 % quand un lot n’a pas commencé', async ({ page }) => {
  await open(page, () => 0);
  await page.goto('/app');
  await expect(page.getByText(/1 chantier suivi à 99 % d’avancement moyen pondéré par les montants/)).toBeVisible();
  await page.goto(`/app/projects/${id}`);
  await expect(page.getByText(/Avancement global à 99 %/)).toBeVisible();
});

test('argent : reste à payer et trop versé séparés, puis une panne dite avec un nouvel essai', async ({ page }) => {
  const state = await open(page, () => 0);
  await page.goto(`/app/projects/${id}`);
  const money = page.getByTestId('today-money');
  for (const [name, value] of [['Reste à payer', '1 000 TND'], ['Versé en trop', '1 000 TND'], ['Solde net', '0 TND']])
    await expect(money.locator('dl > div').filter({ hasText: name })).toContainText(value.replace(/ /g, '\u00a0'));
  state.broken = true; await page.reload();
  const failed = page.getByTestId('today-money-error');
  await expect(failed).toContainText('Les paiements n’ont pas pu être chargés.');
  await noSideScroll(page);
  state.broken = false; await failed.getByRole('button', { name: 'Réessayer' }).click();
  await expect(money).toBeVisible();
});

for (const [profile, roles, narrowed] of [['le Client', ['client'], true], ['le Gestionnaire', ['dao_reviewer'], false]] as const) {
  test(`chantiers lus par ${profile} : ${narrowed ? 'seulement les siens' : 'tous, sans restriction'}`, async ({ page }) => {
    await open(page, () => 0);
    await page.route('**/rest/v1/user_roles**', route => route.fulfill({ json: roles.map(role => ({ role })) }));
    const reads: URL[] = [];
    await page.goto('about:blank'); // L'accueil ouvert par la connexion ne compte pas.
    page.on('request', request => { const url = new URL(request.url()); if (/\/rest\/v1\/(projects|project_versions|project_requests)$/.test(url.pathname) && !url.searchParams.has('client_id')) reads.push(url); });
    await page.goto('/app/projects');
    await expect(page.getByText('Villa à Sousse').first()).toBeVisible();
    const filters = (table: string, column: string) => reads.filter(url => url.pathname.endsWith(`/${table}`) && url.searchParams.has('order') || url.pathname.endsWith(`/${table}`) && url.searchParams.has('status')).map(url => url.searchParams.get(column));
    for (const [table, column] of [['projects', 'id'], ['project_versions', 'project_id'], ['project_requests', 'project_id']]) {
      expect(filters(table, column).length).toBeGreaterThan(0);
      for (const filter of filters(table, column)) expect(filter).toBe(narrowed ? `in.(${id})` : null);
    }
  });
}
