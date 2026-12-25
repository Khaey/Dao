import { expect, test, type Page } from '@playwright/test';

// #911 — Réception des lots et clôture : écrans du Client et de l'Artisan, API simulée (droits et états prouvés en base).
const projectId = '20000000-0000-4000-8000-000000000003', receptionId = '20000000-0000-4000-8000-000000000002', documentId = '20000000-0000-4000-8000-000000000004';
const item = (n: number) => `20000000-0000-4000-8000-00000000001${n}`;
type Role = 'client' | 'contractor';
type Rule = 'none' | 'agreement' | 'signed';
const other = (role: Role): Role => role === 'client' ? 'contractor' : 'client';
const event = (name: string, role: Role, reason: string | null = null) => ({ event: name, role, at: '2026-12-22T09:00:00Z', reason });
const reserves = [{ id: item(8), title: 'Joint de dilatation à reprendre', severity: 'minor', location: 'Terrasse', dueDate: '2027-01-15' }];
const none = { canEdit: false, canConfirm: false, canDispute: false, canWithdraw: false, canAttach: false };

async function open(page: Page, role: Role, start: { rule: Rule; report?: 'to_confirm' | 'confirmed'; balance?: string; simple?: boolean }) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'essai@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  const commands: any[] = [];
  let rule = start.rule; let closed: any = null;
  const money = (total: string, paid: string, balance: string | null) => ({ revisedMillimes: total, confirmedMillimes: paid, balanceMillimes: balance });
  const amounts = money('43500000', '40000000', start.balance ?? '3500000');
  const report = (state: string, by: Role, input: any = {}): any => ({ id: receptionId, reference: 'PV-1A2B3C4D', state, preparedAt: '2026-12-22T09:00:00Z', preparedBy: by, confirmedAt: state === 'confirmed' ? '2026-12-23T09:00:00Z' : null, outdated: false,
    content: { receivedOn: input.receivedOn ?? '2026-12-22', outcome: 'with_reserves', notes: input.notes ?? 'Clés remises au Client.', money: amounts,
      warranties: (input.warranties ?? [{ label: 'Étanchéité de la terrasse', months: 12 }]).map((w: any) => ({ ...w, endsOn: '2027-12-22' })) },
    reserves: reserves.map(r => ({ ...r, status: 'open', lifted: false })), reservesSince: 0, documents: [], events: [event('prepared', by)],
    ...none, ...(state === 'to_confirm' ? by === role ? { canEdit: true, canWithdraw: true } : { canConfirm: true, canDispute: true } : { canAttach: true }) });
  let reception = start.report ? report(start.report, other(role)) : null;
  const lot = (id: string, title: string, contractorName: string, extra: any) => ({ awardItemId: id, awardId: id, title, contractorName, active: true, viewerRole: role, openReserves: [], reserveCount: 0, reception: null, done: false, canPrepare: false, previous: [], ...extra });
  const snapshot = () => {
    // Petit chantier : ni réserve, ni versement déclaré, ni procès-verbal.
    if (start.simple && rule === 'none') return { projectId, rule, lots: [lot(item(1), 'Peinture', 'Bâti Sahel', { money: money('2400000', '0', null) })],
      closure: { closed: Boolean(closed), at: closed && '2026-12-25T09:00:00Z', reason: null, canSetRule: role === 'client', canClose: role === 'client' && !closed, canReopen: role === 'client' && Boolean(closed),
        remaining: role === 'client' ? { lots: 1, withoutReception: 0, openReserves: 0, unknownBalance: 1, unsettled: 0, pendingPayments: 0 } : null } };
    const done = reception?.state === 'confirmed' && (rule !== 'signed' || reception.documents.length > 0);
    const lots = [lot(item(1), 'Gros œuvre', 'Bâti Sahel', { openReserves: reserves, reserveCount: 3, money: amounts, reception, done, canPrepare: rule !== 'none' && !reception }),
      ...(role === 'client' ? [lot(item(2), 'Électricité', 'Sami Électricité', { money: money('12400000', '12400000', '0'), reserveCount: 1, done: rule !== 'none',
        reception: rule === 'none' ? null : { ...report('confirmed', 'contractor'), id: item(9), reference: 'PV-5E6F7A8B', reserves: [], documents: [{ id: item(7), name: 'pv.pdf', status: 'approved', role: 'client', at: '2026-12-23T09:00:00Z' }], canAttach: false } })] : [])];
    const missing = rule === 'none' ? 0 : lots.filter(l => !l.done).length;
    return { projectId, rule, lots, closure: { closed: Boolean(closed), at: closed && '2026-12-25T09:00:00Z', reason: closed?.reason ?? null, canSetRule: role === 'client', canClose: role === 'client' && !closed, canReopen: role === 'client' && Boolean(closed),
      remaining: role === 'client' ? { lots: lots.length, withoutReception: missing, openReserves: 1, unknownBalance: 0, unsettled: start.balance === '0' ? 0 : 1, pendingPayments: 0 } : null } };
  };
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role }] }));
  await page.route('**/rest/v1/profiles**', route => route.fulfill({ json: { display_name: role === 'client' ? 'Leïla' : 'Sami', last_workspace: role } }));
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.route('**/api/**', route => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/support/summary', route => route.fulfill({ json: { data: { unread: 0, open: 0 } } }));
  await page.route('**/api/notifications?**', route => route.fulfill({ json: { data: { rows: [], workspace: role, unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/projects/native-execution?**', route => route.fulfill({ json: { data: { schemaVersion: 1, projectId, viewer: { role }, lots: [], activities: { supported: true, items: [], truncated: false }, dependencies: [], milestones: [], changeProposals: [], agreementsByAward: [], page: { hasMore: false, nextCursor: null } } } }));
  await page.route('**/api/projects/reception**', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: snapshot() } });
    const body = route.request().postDataJSON(); commands.push(body);
    if (body.action === 'upload') return route.fulfill({ json: { data: { documentId, path: 'project/x/pv.pdf', token: 'jeton' } } });
    if (body.action === 'set_rule') rule = body.rule;
    if (body.action === 'prepare') reception = report('to_confirm', role, body);
    if (body.action === 'confirm') reception = { ...report('confirmed', other(role)), events: [event('prepared', other(role)), event('confirmed', role)] };
    if (body.action === 'dispute') reception = { ...reception, ...none, canEdit: true, canWithdraw: true, state: 'disputed', events: [...reception.events, event('disputed', role, body.reason)] };
    if (body.action === 'attach') reception = { ...reception, documents: [{ id: documentId, name: 'pv-signe.pdf', status: 'approved', role, at: '2026-12-24T09:00:00Z' }], events: [...reception.events, event('attached', role)] };
    if (body.action === 'close') closed = { reason: body.reason };
    if (body.action === 'reopen') closed = null;
    return route.fulfill({ json: { data: snapshot() } });
  });
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto(`/app/native-execution/${projectId}?section=reception`);
  await expect(page.getByTestId('project-reception')).toBeVisible();
  return commands;
}
const shot = async (page: Page, name: string, device: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (!process.env.RECEPTION_SHOTS) return;
  // Fenêtre à la hauteur de la page : la barre fixe reste à sa place sur la capture.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, await page.evaluate(() => document.documentElement.scrollHeight)) });
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.RECEPTION_SHOTS}/${name}-${device}.png` });
  await page.setViewportSize(size);
};

test('petit chantier : le Client clôture en un clic, sans rien remplir', async ({ page }, info) => {
  const commands = await open(page, 'client', { rule: 'none', simple: true });
  await expect(page.getByLabel('Procès-verbal obligatoire')).toBeHidden();
  await expect(page.getByTestId('project-reception').getByRole('grid')).toHaveCount(0);
  await shot(page, '0-simple', info.project.name);
  await page.getByRole('button', { name: 'Clôturer le chantier' }).click();
  await expect(page.getByTestId('project-closed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rouvrir le chantier' })).toBeVisible();
  await shot(page, '0-simple-cloture', info.project.name);
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({ action: 'close', projectId }); expect(commands[0].reason).toBeUndefined();
});

test('petit chantier : le procès-verbal reste proposé au Client', async ({ page }) => {
  await open(page, 'client', { rule: 'none', simple: true });
  await page.getByText('Demander un procès-verbal de réception (facultatif)').click();
  await page.getByLabel('Procès-verbal obligatoire').click();
  await expect(page.getByTestId('lot-reception')).toBeVisible();
});

test('petit chantier : l’Artisan n’a rien à faire', async ({ page }) => {
  await open(page, 'contractor', { rule: 'none', simple: true });
  await expect(page.getByTestId('project-reception')).toHaveText('Le Client ne demande pas de procès-verbal sur ce chantier.');
});

test('par défaut rien n’est demandé ; le Client coche, prépare et envoie le procès-verbal', async ({ page }, info) => {
  const commands = await open(page, 'client', { rule: 'none' });
  await expect(page.getByTestId('lot-reception')).toHaveCount(0);
  await expect(page.getByLabel('Procès-verbal obligatoire')).not.toBeChecked();
  await shot(page, '1-rien-demande', info.project.name);
  await page.getByLabel('Procès-verbal obligatoire').click();
  await expect(page.getByLabel('Exemplaire signé obligatoire')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clôturer le chantier' })).toBeDisabled();
  await expect(page.getByTestId('lot-reception')).toContainText('Joint de dilatation à reprendre');
  await page.getByLabel('Date de réception').fill('2026-12-20');
  await page.getByRole('button', { name: 'Ajouter une garantie' }).click();
  await page.getByLabel('Travaux garantis').fill('Étanchéité de la terrasse');
  await expect(page.getByRole('button', { name: 'Envoyer le procès-verbal' })).toBeDisabled();
  await page.getByLabel('Mois').fill('12');
  await shot(page, '2-preparer', info.project.name);
  await page.getByRole('button', { name: 'Envoyer le procès-verbal' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('L’Artisan doit maintenant');
  expect(commands).toMatchObject([{ action: 'set_rule', projectId, rule: 'agreement' }, { action: 'prepare', awardItemId: item(1), receivedOn: '2026-12-20', warranties: [{ label: 'Étanchéité de la terrasse', months: 12 }] }]);
});

test('l’Artisan accepte, puis ajoute l’exemplaire signé demandé', async ({ page }, info) => {
  const commands = await open(page, 'contractor', { rule: 'signed', report: 'to_confirm' });
  await expect(page.getByTestId('reception-rule').getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByTestId('project-closure')).toHaveCount(0);
  await shot(page, '3-artisan-repond', info.project.name);
  await page.getByRole('button', { name: 'Contester' }).click();
  await expect(page.getByRole('button', { name: 'Contester' })).toBeDisabled();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await page.getByRole('button', { name: 'Accepter la réception' }).click();
  await expect(page.getByTestId('lot-reception')).toContainText('Il reste à imprimer le PDF');
  await page.route('**/storage/v1/object/upload/sign/**', route => route.fulfill({ json: { Key: 'dao-private/project/x/pv.pdf' } }));
  await page.getByLabel('Ajouter l’exemplaire signé').setInputFiles({ name: 'pv-signe.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await expect(page.locator('main').getByRole('status')).toContainText('Exemplaire signé ajouté');
  expect(commands.map(c => c.action)).toEqual(['confirm', 'upload', 'attach']);
});

test('le Client clôture avec une explication s’il reste des points, puis peut rouvrir', async ({ page }, info) => {
  const commands = await open(page, 'client', { rule: 'agreement', report: 'confirmed' });
  await shot(page, '4-receptionne', info.project.name);
  await page.getByRole('button', { name: 'Clôturer le chantier' }).click();
  await expect(page.getByRole('button', { name: 'Clôturer quand même' })).toBeDisabled();
  await page.getByLabel(/Pourquoi clôturer maintenant/).fill('Le joint sera repris au printemps.');
  await page.getByRole('button', { name: 'Clôturer quand même' }).click();
  await expect(page.getByTestId('project-closed')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Donner mon avis' })).toBeVisible();
  await shot(page, '5-cloture', info.project.name);
  await page.getByRole('button', { name: 'Rouvrir le chantier' }).click();
  await page.getByLabel(/Pourquoi rouvrir/).fill('Fissure à reprendre');
  await page.getByRole('button', { name: 'Rouvrir', exact: true }).click();
  await expect(page.getByTestId('project-closed')).toHaveCount(0);
  expect(commands.map(c => c.action)).toEqual(['close', 'reopen']);
});

for (const role of ['client', 'contractor'] as const) test(`réception en arabe tunisien, espace ${role}`, async ({ page }, info) => {
  await open(page, role, { rule: 'signed', report: role === 'client' ? 'confirmed' : 'to_confirm' });
  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  const section = page.getByTestId('project-reception');
  await expect(section).toContainText('محضر');
  // Seuls restent en français les noms, les titres et les textes écrits par les participants.
  const written = /Bâti Sahel|Sami Électricité|Gros œuvre|Électricité|Joint de dilatation à reprendre|Terrasse|Étanchéité de la terrasse|Clés remises au Client\.|PV-\w+|PDF|TND|D\.A\.O\.|pv\.pdf/g;
  await expect.poll(() => section.evaluate(root => (root as HTMLElement).innerText.split('\n')).then(lines => lines.filter(line => /[A-Za-zÀ-ÿ]{3}/.test(line.replace(written, ''))))).toEqual([]);
  await shot(page, `6-arabe-${role}`, info.project.name);
});
