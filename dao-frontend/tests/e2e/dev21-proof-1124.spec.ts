import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openReview } from './support/flow';
import { actorCommand, adminRows } from './support/collaboration';
import { recordE2EValue } from './support/state';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

// #356 closing edge cases (PILOT 9 recipe): two lots, two Artisans, partial award then award of the other lot to a
// competitor. Each Artisan sees ONLY their own active lot, the catalogue keeps the DAO while a lot is open, and the
// offers are classified from the real decisions. No team membership is created.
test.use({ actionTimeout: 20_000, navigationTimeout: 30_000 });

test('DEV21 #1124 parcours B13 B14 B17 et mobile', async ({ page, browser, e2eClient, e2eOtherClient, e2eReviewer, e2eArtisan, e2eSecondArtisan }, info) => {
  test.skip(!e2eClient || !e2eOtherClient || !e2eReviewer || !e2eArtisan || !e2eSecondArtisan, 'E2E Supabase credentials are not available');
  test.setTimeout(600_000);
  const viewport = info.project.name === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const lotA = `Lot A multi ${info.project.name}`, lotB = `Lot B multi ${info.project.name}`;
  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, info, 'artisan-multilot', 'Électricité du rez-de-chaussée.', lotA);
  const trades = await adminRows('trades', 'code=eq.general_contractor&select=id');
  expect((await actorCommand(page, e2eClient!, '/api/projects/requests', { project_id: project.projectId, trade_id: trades[0].id, title: lotB, scope: 'Électricité de l’étage.', budget_millimes: null })).ok()).toBeTruthy();
  await page.goto(`/app/projects/${project.projectId}/review`);
  await page.getByRole('button', { name: 'Envoyer mon dossier' }).click();

  const rc = await browser.newContext(), reviewer = await rc.newPage();
  await login(reviewer, e2eReviewer!); await reviewer.goto('/app/dao/review');
  await openReview(reviewer, project.title);
  const card = reviewer.getByRole('heading', { name: project.title, exact: true }).locator('xpath=../../..');
  await card.getByRole('button', { name: 'Passer en revue DAO' }).click();
  await expect(card.getByText('Revue DAO', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Approuver' }).click();
  await expect(reviewer.getByRole('heading', { name: project.title, exact: true })).toHaveCount(0);
  await reviewer.goto(`/app/dao/publications/new?project_id=${project.projectId}`);
  await expect(reviewer.getByRole('button', { name: 'Publier le DAO' })).toBeEnabled();
  await reviewer.getByRole('button', { name: 'Publier le DAO' }).click();
  await expect(reviewer).toHaveURL(/\/app\/publications\/[^/]+/);
  const publicationId = reviewer.url().split('/').pop()!;
  recordE2EValue(info, 'publications', publicationId); await rc.close();

  const offerLine = (who: typeof page, title: string) => who.getByRole('region', { name: `Prix du lot ${title}`, exact: true });
  // Artisan 1 answers both lots separately (no package); Artisan 2 answers lot B only.
  const ac = await browser.newContext({ viewport }), first = await ac.newPage();
  await login(first, e2eArtisan!); await first.goto(`/app/artisan/publications/${publicationId}`);
  for (const title of [lotA, lotB]) { const line = offerLine(first, title); await line.getByLabel('Prix proposé (TND)').fill('3000'); await line.getByLabel('Délai (jours)').fill('9'); await line.getByLabel('Proposition technique / inclusions').fill(`Offre ${title}`); }
  await first.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(first.getByRole('heading', { name: 'Offre envoyée' })).toBeVisible();
  const sc = await browser.newContext({ viewport }), second = await sc.newPage();
  await login(second, e2eSecondArtisan!); await second.goto(`/app/artisan/publications/${publicationId}`);
  await second.getByRole('article').filter({ has: second.getByRole('heading', { name: lotA, exact: true }) }).getByLabel('Répondre à ce lot').uncheck();
  const secondLine = offerLine(second, lotB); await secondLine.getByLabel('Prix proposé (TND)').fill('2900'); await secondLine.getByLabel('Délai (jours)').fill('10'); await secondLine.getByLabel('Proposition technique / inclusions').fill('Offre concurrente B');
  await second.getByRole('button', { name: 'Envoyer le devis' }).click();
  await expect(second.getByRole('heading', { name: 'Offre envoyée' })).toBeVisible();

  // Setup ends here. All navigation below uses visible controls.
  await page.goto(`/app/publications/${publicationId}`);
  const comparison = page.getByRole('heading', { name: 'Comparer les offres' }).locator('..');
  for (const [title, offer] of [[lotA, null], [lotB, 'Offre concurrente B']] as const) {
    const section = comparison.getByRole('heading', { name: title, exact: true }).locator('xpath=../..');
    const card = offer ? section.getByTestId('offer-card').filter({ hasText: offer }) : section;
    await card.getByRole('button', { name: 'Choisir cette offre' }).click();
    await section.getByRole('button', { name: 'Confirmer mon choix' }).click();
    await expect(section.getByText('Lot attribué', { exact: true })).toBeVisible();
  }
  const requests = await adminRows<{id:string; request_id:string; title:string}>('project_request_versions', `project_id=eq.${project.projectId}&select=id,request_id,title`);
  const awards = await adminRows<{id:string; request_id:string}>('award_items', `project_id=eq.${project.projectId}&active=eq.true&select=id,request_id`);
  const a = awards.find(x => x.request_id === requests.find(r => r.title === lotA)?.request_id)!.id;
  const b = awards.find(x => x.request_id === requests.find(r => r.title === lotB)?.request_id)!.id;
  expect(a).toBeTruthy(); expect(b).toBeTruthy(); expect(a).not.toBe(b);
  const out = process.env.PROOF_DIR!;
  mkdirSync(out, { recursive: true });
  const evidence: Record<string, unknown> = { projectId: project.projectId, awardA: a, awardB: b };
  async function shot(name: string) {
    const metrics = await page.evaluate(() => ({ innerWidth, innerHeight, dpr: devicePixelRatio, dir: document.documentElement.dir, lang: document.documentElement.lang }));
    expect(metrics.innerWidth).toBe(390); expect(metrics.innerHeight).toBe(844);
    evidence[name] = metrics;
    writeFileSync(`${out}/metrics.json`, JSON.stringify(evidence,null,2));
    await page.screenshot({path: `${out}/${name}.png`, fullPage: false, scale: 'css', animations: 'disabled'});
  }
  // Start on the project synthesis, before entering payments via its menu.
  await page.goto(`/app/projects/${project.projectId}`);
  const openMenu = async () => {
    await page.getByTestId('mobile-tab-bar').locator('button[aria-haspopup=dialog]').click();
    const menu = page.locator('[role=dialog][aria-modal=true]');
    await expect(menu).toBeVisible();
    return menu;
  };
  const enterPayments = async () => {
    const menu = await openMenu();
    await menu.getByTestId('project-payments-link').click();
    await expect(menu).toHaveCount(0);
    await expect(page.getByTestId('lot-payments')).toBeVisible();
  };
  let menu = await openMenu();
  await shot('fr-b13-b14-menu');
  await menu.getByTestId('project-payments-link').click();
  await expect(page.getByTestId('lot-payments')).toBeVisible();
  const selectB = async () => {
    await page.getByRole('grid', {name:'Paiements par lot'}).getByRole('row', {name: `Voir les paiements : ${lotB}`}).click();
    await expect(page.getByTestId('payment-lot')).toContainText(lotB);
  };
  await selectB();
  const detail = page.getByTestId('payment-lot');
  const scopeLink = detail.getByRole('link', {name: `Modifications des travaux — ${lotB}`});
  await expect(scopeLink).toHaveAttribute('href', new RegExp(`lot=${b}`));
  await scopeLink.click();
  await expect(page.getByTestId('scope-changes')).toBeVisible();
  await expect(page.getByTestId('scope-lot').filter({hasText: lotB})).toHaveAttribute('aria-current','true');
  await expect(page).toHaveURL(new RegExp(`/native-execution/${project.projectId}.*lot=${b}`));
  await shot('fr-b17-scope');
  await enterPayments();
  await expect(detail).toContainText(lotB);
  await expect(page).toHaveURL(new RegExp(`/native-execution/${project.projectId}.*lot=${b}`));
  await expect(detail.getByRole('button', {name:'Noter un paiement'})).toBeVisible();
  await detail.scrollIntoViewIfNeeded();
  await shot('fr-b17-return');
  const initialA = (await adminRows('lot_payments', `award_item_id=eq.${a}&select=id,amount_millimes`));
  const note = async (amount: string, complete: boolean) => {
    await detail.getByRole('button', {name:'Noter un paiement'}).click();
    const form = page.getByTestId('payment-form');
    await form.getByLabel('Montant versé (TND)').fill(amount);
    await form.getByLabel('Nature').selectOption('settlement');
    await form.getByLabel('Date du paiement').fill(new Date().toISOString().slice(0,10));
    if (complete) await form.getByRole('checkbox').check();
    await form.getByRole('button', {name:'Noter', exact:true}).click();
    await expect(form).toHaveCount(0);
    const rows = await adminRows<{id:string; amount_millimes:number}>('lot_payments', `award_item_id=eq.${b}&select=id,amount_millimes&order=created_at.desc`);
    return rows[0].id;
  };
  const confirm = async (id: string, complete: boolean) => {
    const response = await actorCommand(page, e2eSecondArtisan!, '/api/projects/payments', {
      action:'confirm', paymentId:id, ...(complete ? {historyComplete:true} : {}), idempotencyKey:'pay-' + randomUUID()
    });
    expect(response.status()).toBe(200);
  };
  const firstPayment = await note('1000', true);
  await confirm(firstPayment, true);
  // Refresh by the visible menu, preserving the selected lot.
  menu = await openMenu(); await menu.getByTestId('project-payments-link').click();
  // Same-page navigation can retain cached state. Navigate through scope and back using the UI.
  await detail.getByRole('link',{name: `Modifications des travaux — ${lotB}`}).click();
  await expect(page.getByTestId('scope-changes')).toBeVisible();
  await enterPayments(); await expect(detail).toContainText(lotB);
  await expect(page.getByTestId('payment-reconciliation').locator('div').filter({has:page.getByText('Payé et confirmé',{exact:true})})).toContainText(/1\s?000\s*TND/);
  await expect(page.getByTestId('payment-reconciliation').locator('div').filter({has:page.getByText('Reste à payer',{exact:true})})).toContainText(/1\s?900\s*TND/);
  await shot('fr-b17-partial');
  const lastPayment = await note('1900', false);
  await confirm(lastPayment, false);
  await detail.getByRole('link',{name: `Modifications des travaux — ${lotB}`}).click();
  await expect(page.getByTestId('scope-changes')).toBeVisible();
  await enterPayments(); await expect(detail).toContainText(lotB);
  await expect(page.getByTestId('payment-reconciliation').locator('div').filter({has:page.getByText('Payé et confirmé',{exact:true})})).toContainText(/2\s?900\s*TND/);
  await expect(page.getByTestId('payment-reconciliation').locator('div').filter({has:page.getByText('Reste à payer',{exact:true})})).toContainText(/^Reste à payer0\s*TND$/);
  const finalA = await adminRows('lot_payments', `award_item_id=eq.${a}&select=id,amount_millimes`);
  expect(finalA).toEqual(initialA);
  evidence.amounts = { A: 'unchanged', B: { engaged: 2900, partialConfirmed:1000, partialRemaining:1900, finalConfirmed:2900, finalRemaining:0 } };
  await detail.evaluate(el => el.scrollIntoView({block:'end',behavior:'instant'}));
  await shot('fr-b17-bottom');
  const returnLink = detail.locator('a[href*="section=perimetre"]');
  await returnLink.scrollIntoViewIfNeeded();
  evidence.linkHit = await returnLink.evaluate(el => { const r=el.getBoundingClientRect(); const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return {rect:{x:r.x,y:r.y,width:r.width,height:r.height},hit:hit?.outerHTML.slice(0,250),direct:!!hit && el.contains(hit)}; });
  writeFileSync(`${out}/metrics.json`, JSON.stringify(evidence,null,2));
  await returnLink.click();
  await expect(page.getByTestId('scope-changes')).toBeVisible();
  await expect(page.getByTestId('scope-lot').filter({hasText:lotB})).toHaveAttribute('aria-current','true');
  await enterPayments(); await expect(detail).toContainText(lotB);
  // The language switch performs the application's normal reload.
  await openMenu();
  await page.locator('[role=dialog][aria-modal=true]').getByRole('button',{name:/afficher en arabe tunisien/}).click();
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(page.locator('html')).toHaveAttribute('lang','ar-TN');
  menu = await openMenu();
  await shot('ar-b13-b14-menu');
  await menu.getByTestId('project-payments-link').click();
  await expect(detail).toContainText('B multi mobile');
  await detail.evaluate(el => el.scrollIntoView({block:'end',behavior:'instant'}));
  await shot('ar-b17-return-bottom');
  await detail.locator('a[href*="section=perimetre"]').click();
  await expect(page.getByTestId('scope-changes')).toBeVisible();
  await expect(page.getByTestId('scope-lot').filter({hasText:'B multi mobile'})).toHaveAttribute('aria-current','true');
  await shot('ar-b17-scope');
  await enterPayments();
  await expect(detail).toContainText('B multi mobile');
  await detail.evaluate(el => el.scrollIntoView({block:'end',behavior:'instant'}));
  await shot('ar-b17-final-bottom');
  writeFileSync(`${out}/metrics.json`, JSON.stringify(evidence,null,2));
  await ac.close(); await sc.close();
});
