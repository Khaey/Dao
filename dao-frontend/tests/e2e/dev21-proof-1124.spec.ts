import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openReview } from './support/flow';
import { actorCommand, adminRows } from './support/collaboration';
import { mkdirSync, writeFileSync } from 'node:fs';

// #1154 B17 only: disposable setup for two real awards, then verify the exact touch point
// of "Pièces du lot" in FR and ar-TN. No payment is created, changed, or confirmed.
test('DEV7 #1154 B17 : cible tactile au-dessus de la barre fixe en FR et ar-TN', async ({ page, browser, e2eClient, e2eReviewer, e2eArtisan, e2eSecondArtisan }, info) => {
  test.setTimeout(300_000);
  expect(info.project.name).toBe('mobile');
  page.on('pageerror', error => console.error('B17 pageerror:', error.message));
  page.on('console', message => { if (message.type() === 'error') console.error('B17 console:', message.text()); });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(e2eClient).toBeTruthy();
  expect(e2eReviewer).toBeTruthy();
  expect(e2eArtisan).toBeTruthy();
  expect(e2eSecondArtisan).toBeTruthy();

  // Disposable fixture setup only: two active awards so B is a genuine second lot.
  const lotA = 'Lot A multi mobile';
  const lotB = 'Lot B multi mobile';
  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, info, 'artisan-multilot-b17-proof', 'Électricité du rez-de-chaussée.', lotA);
  const trades = await adminRows<{ id: string }>('trades', 'code=eq.general_contractor&select=id');
  expect(trades[0]?.id).toBeTruthy();
  expect((await actorCommand(page, e2eClient!, '/api/projects/requests', {
    project_id: project.projectId, trade_id: trades[0].id, title: lotB, scope: 'Électricité de l’étage.', budget_millimes: null,
  })).ok()).toBeTruthy();

  await page.goto(`/app/projects/${project.projectId}/review`);
  await page.getByRole('button', { name: 'Envoyer mon dossier' }).click();
  const rc = await browser.newContext();
  const reviewer = await rc.newPage();
  await login(reviewer, e2eReviewer!);
  await reviewer.goto('/app/dao/review');
  await openReview(reviewer, project.title);
  const card = reviewer.getByRole('heading', { name: project.title, exact: true }).locator('xpath=../../..');
  await card.getByRole('button', { name: 'Passer en revue DAO' }).click();
  await card.getByRole('button', { name: 'Approuver' }).click();
  await expect(reviewer.getByRole('heading', { name: project.title, exact: true })).toHaveCount(0);
  await reviewer.goto(`/app/dao/publications/new?project_id=${project.projectId}`);
  await expect(reviewer.getByRole('button', { name: 'Publier le DAO' })).toBeEnabled();
  await reviewer.getByRole('button', { name: 'Publier le DAO' }).click();
  await expect(reviewer).toHaveURL(/\/app\/publications\/[^/]+/);
  const publicationId = reviewer.url().split('/').pop()!;
  await rc.close();

  const offerLine = (who: typeof page, title: string) => who.getByRole('region', { name: `Prix du lot ${title}`, exact: true });
  const ac = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const artisanA = await ac.newPage();
  await login(artisanA, e2eArtisan!);
  await artisanA.goto(`/app/artisan/publications/${publicationId}`);
  for (const title of [lotA, lotB]) {
    const line = offerLine(artisanA, title);
    await line.getByLabel('Prix proposé (TND)').fill('3000');
    await line.getByLabel('Délai (jours)').fill('9');
    await line.getByLabel('Proposition technique / inclusions').fill(`Offre ${title}`);
  }
  await artisanA.getByRole('button', { name: 'Envoyer le devis' }).click();

  const bc = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const artisanB = await bc.newPage();
  await login(artisanB, e2eSecondArtisan!);
  await artisanB.goto(`/app/artisan/publications/${publicationId}`);
  await artisanB.getByRole('article').filter({ has: artisanB.getByRole('heading', { name: lotA, exact: true }) }).getByLabel('Répondre à ce lot').uncheck();
  const offerB = offerLine(artisanB, lotB);
  await offerB.getByLabel('Prix proposé (TND)').fill('2900');
  await offerB.getByLabel('Délai (jours)').fill('10');
  await offerB.getByLabel('Proposition technique / inclusions').fill('Offre concurrente B');
  await artisanB.getByRole('button', { name: 'Envoyer le devis' }).click();

  await page.goto(`/app/publications/${publicationId}`);
  const comparison = page.getByRole('heading', { name: 'Comparer les offres' }).locator('..');
  for (const [title, offer] of [[lotA, null], [lotB, 'Offre concurrente B']] as const) {
    const section = comparison.getByRole('heading', { name: title, exact: true }).locator('xpath=../..');
    const card = offer ? section.getByTestId('offer-card').filter({ hasText: offer }) : section;
    await card.getByRole('button', { name: 'Choisir cette offre' }).click();
    await section.getByRole('button', { name: 'Confirmer mon choix' }).click();
    await expect(section.getByText('Lot attribué', { exact: true })).toBeVisible();
  }
  const requests = await adminRows<{ id: string; request_id: string; title: string }>('project_request_versions', `project_id=eq.${project.projectId}&select=id,request_id,title`);
  const awards = await adminRows<{ id: string; request_id: string }>('award_items', `project_id=eq.${project.projectId}&active=eq.true&select=id,request_id`);
  const requestB = requests.find(row => row.title === lotB);
  const awardB = awards.find(row => row.request_id === requestB?.request_id)?.id;
  expect(awardB).toBeTruthy();
  await ac.close();
  await bc.close();

  await page.goto(`/app/projects/${project.projectId}`);
  const openMenu = async () => {
    const bar = page.getByTestId('mobile-tab-bar');
    await expect(bar).toBeVisible();
    await bar.locator('button[aria-haspopup=dialog]').click();
    const menu = page.locator('[role=dialog][aria-modal=true]');
    await expect(menu).toBeVisible();
    return menu;
  };
  const enterPayments = async () => {
    const menu = await openMenu();
    const snapshotResponse = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/projects/payments' && response.request().method() === 'GET',
      { timeout: 30_000 },
    );
    await menu.getByTestId('project-payments-link').click();
    await expect(menu).toHaveCount(0);
    const response = await snapshotResponse;
    expect(response.status(), 'payments snapshot must load for the authorized synthetic Client').toBe(200);
    const payload = await response.json();
    const data = payload?.data;
    console.log('B17 synthetic payments snapshot:', JSON.stringify({ keys: Object.keys(payload ?? {}), dataKeys: Object.keys(data ?? {}), lotCount: Array.isArray(data?.lots) ? data.lots.length : null, lotTitles: Array.isArray(data?.lots) ? data.lots.map((lot: { title?: string }) => lot.title) : null }));
    await expect(page.getByTestId('lot-payments')).toBeVisible();
    const paymentsGrid = page.getByRole('grid', { name: 'Paiements par lot' });
    await expect(paymentsGrid).toBeVisible({ timeout: 30_000 });
    const lotRow = paymentsGrid.locator('tbody tr[aria-label]').filter({ hasText: lotB });
    await expect(lotRow).toHaveCount(1);
    await lotRow.click();
    const detail = page.getByTestId('payment-lot');
    await expect(detail).toContainText(lotB);
    return detail;
  };

  const output = process.env.PROOF_DIR!;
  mkdirSync(output, { recursive: true });
  const evidence: Record<string, unknown> = { productSha: '6a5f3cb9dfcf67520f9d65ab2ab9efaa477da2fd', projectId: project.projectId, awardB };
  const verifyAndTap = async (lang: 'fr' | 'ar-TN') => {
    const detail = await enterPayments();
    const link = detail.getByRole('link', { name: `Modifications des travaux — ${lotB}` });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', new RegExp(`lot=${awardB}`));
    await link.scrollIntoViewIfNeeded();
    const geometry = await link.evaluate(el => {
      const r = el.getBoundingClientRect();
      const nav = el.closest('nav[aria-label="Pièces du lot"]');
      const navRect = nav?.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      const bar = document.querySelector('[data-testid="mobile-tab-bar"]');
      const barRect = bar?.getBoundingClientRect();
      return {
        innerWidth, innerHeight, dpr: devicePixelRatio,
        dir: document.documentElement.dir, direction: getComputedStyle(document.documentElement).direction, lang: document.documentElement.lang,
        scrollY, centerX: x, centerY: y, width: r.width, height: r.height, linkBottom: r.bottom, navBottom: navRect?.bottom ?? null,
        direct: !!hit && (hit === el || el.contains(hit)),
        hitTag: hit?.tagName ?? null, toolbarTop: barRect?.top ?? null,
        toolbarPosition: bar ? getComputedStyle(bar).position : null,
      };
    });
    expect(geometry.innerWidth).toBe(390);
    expect(geometry.innerHeight).toBe(844);
    expect(geometry.dpr).toBeCloseTo(2.75, 2);
    expect(geometry.direction).toBe(lang === 'fr' ? 'ltr' : 'rtl');
    expect(geometry.lang).toMatch(lang === 'fr' ? /^fr(?:-|$)/ : /^ar-TN$/);
    expect(geometry.toolbarPosition).toBe('fixed');
    expect(geometry.toolbarTop).not.toBeNull();
    expect(geometry.centerY).toBeLessThan(geometry.toolbarTop!);
    expect(geometry.linkBottom).toBeLessThan(geometry.toolbarTop!);
    expect(geometry.navBottom).not.toBeNull();
    expect(geometry.navBottom).toBeLessThan(geometry.toolbarTop!);
    expect(geometry.direct).toBe(true);
    await page.screenshot({ path: `${output}/b17-${lang}.png`, fullPage: false, scale: 'css', animations: 'disabled' });

    const beforeScrollY = geometry.scrollY;
    const key = `dao-b17-tap-${lang}`;
    await link.evaluate((el, storageKey) => {
      el.addEventListener('pointerdown', event => {
        const target = event.currentTarget as HTMLAnchorElement;
        const hit = document.elementFromPoint(event.clientX, event.clientY);
        sessionStorage.setItem(storageKey, JSON.stringify({
          direct: !!hit && (hit === target || target.contains(hit)),
          x: event.clientX, y: event.clientY, scrollY: window.scrollY, href: target.href,
        }));
      }, { once: true });
    }, key);
    await page.touchscreen.tap(Math.round(geometry.centerX), Math.round(geometry.centerY));
    await expect(page).toHaveURL(new RegExp(`/app/native-execution/${project.projectId}.*lot=${awardB}`));
    await expect(page.getByTestId('scope-changes')).toBeVisible();
    await expect(page.getByTestId('scope-lot').filter({ hasText: lotB })).toHaveAttribute('aria-current', 'true');
    const tap = await page.evaluate(storageKey => JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'), key);
    expect(tap?.direct).toBe(true);
    expect(Math.abs(tap.x - geometry.centerX)).toBeLessThanOrEqual(1);
    expect(Math.abs(tap.y - geometry.centerY)).toBeLessThanOrEqual(1);
    expect(tap.scrollY).toBe(beforeScrollY);
    evidence[lang] = { ...geometry, tap };
  };

  await verifyAndTap('fr');
  const menu = await openMenu();
  await menu.getByTestId('project-payments-link').click();
  await expect(page.getByTestId('lot-payments')).toBeVisible();
  const languageMenu = await openMenu();
  await languageMenu.getByRole('button', { name: /afficher en arabe tunisien/i }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar-TN');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await verifyAndTap('ar-TN');

  writeFileSync(`${output}/metrics.json`, JSON.stringify(evidence, null, 2));
  await page.context().close();
});
