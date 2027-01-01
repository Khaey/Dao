import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login } from './support/flow';

import { signOut } from './support/collaboration';

test('Gestionnaire : navigation mobile avec dossier rempli, portrait et écran court', async ({ page, e2eClient, e2eReviewer, e2eDualRole }, info) => {
  test.setTimeout(180_000);
  expect(e2eClient).toBeTruthy();
  expect(e2eReviewer).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, info, 'navigation-responsive-dossier-rempli');
  await page.goto(`/app/projects/${project.projectId}/review`);
  await page.getByRole('button', { name: 'Envoyer mon dossier', exact: true }).click();
  await expect(page).toHaveURL(`/app/projects/${project.projectId}`);
  await signOut(page);
  await login(page, e2eReviewer!);
  await page.goto('/app/dao');
  await expect(page.getByRole('heading', { name: 'Pilotage D.A.O' })).toBeVisible();
  await expect(page.getByText(project.title, { exact: true })).toBeVisible();

  const menu = page.getByRole('button', { name: /^(Ouvrir le menu|Plus)$/ });
  const dialog = page.getByRole('dialog', { name: 'Menu de navigation' });
  const menuPanel = page.locator('#mobile-workspace-menu');
  const assertNoHorizontalOverflow = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  };
  await assertNoHorizontalOverflow();
  await expect(page.getByRole('link', { name: 'Mon compte', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Déconnexion', exact: true })).toHaveCount(0);
  await menu.click();
  await expect(dialog).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(dialog.getByRole('button', { name: 'Fermer le menu' })).toBeFocused();
  await expect(dialog.getByRole('link', { name: 'Utilisateurs & rôles', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: 'Avis', exact: true })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Historique', exact: true })).toBeVisible();
  await assertNoHorizontalOverflow();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  await dialog.getByRole('button', { name: 'Déconnexion', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('link', { name: 'D.A.O.', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menuPanel).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  await expect(menu).toBeFocused();

  await page.setViewportSize({ width: 320, height: 568 });
  await menu.click();
  await assertNoHorizontalOverflow();
  await dialog.getByRole('link', { name: 'Avis', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dao\/reviews$/);
  await expect(page.getByRole('heading', { name: 'Modération des avis', exact: true })).toBeVisible();
  await expect(menuPanel).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');

  await page.setViewportSize({ width: 568, height: 320 });
  await menu.click();
  const navigation = dialog.getByRole('navigation', { name: 'Espace Gestionnaire DAO' });
  expect(await navigation.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  const bounds = await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(321);
  await expect(dialog.getByRole('button', { name: 'Déconnexion', exact: true })).toBeInViewport();
  await navigation.getByRole('link', { name: 'Historique', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dao\/history$/);
  await expect(menuPanel).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  await assertNoHorizontalOverflow();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('banner').getByRole('link', { name: /D\.A\.O/ }).click();
  await expect(page).toHaveURL(/\/app\/dao$/);
  await menu.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(menuPanel).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  await expect(menu).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Espace Gestionnaire DAO' }).getByRole('link', { name: 'Avis', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Espace Gestionnaire DAO' }).getByRole('link', { name: 'Historique', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Espace Gestionnaire DAO' }).getByRole('link', { name: 'Suivi terrain', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dao\/tracking$/);
  await expect(page.getByRole('heading', { name: 'Suivi terrain', exact: true })).toBeVisible();
  await expect(page.getByRole('search').getByLabel('Rechercher un chantier suivi')).toBeVisible();
  if (e2eDualRole) {
    await signOut(page);
    await login(page, e2eDualRole);
    await runFollowUpNavigation(page, info);
  }
});

test('Avis : navigation Admin visible et accès Client refusé', async ({ page, e2eAdmin, e2eClient }, info) => {
  test.setTimeout(180_000);
  expect(e2eAdmin).toBeTruthy();
  expect(e2eClient).toBeTruthy();

  await login(page, e2eAdmin!);
  await page.goto('/app/dao');
  const menu = page.getByRole('button', { name: /^(Ouvrir le menu|Plus)$/ });
  const reviewsLink = page.getByRole('link', { name: 'Avis', exact: true });
  // Wait for the layout to settle (mobile menu button OR desktop link) before branching: isVisible() does not wait.
  await expect(menu.or(reviewsLink.filter({ visible: true })).first()).toBeVisible();
  if (await menu.isVisible()) await menu.click();
  await reviewsLink.filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/app\/dao\/reviews$/);
  await expect(page.getByRole('heading', { name: 'Modération des avis', exact: true })).toBeVisible();
  await signOut(page);

  await login(page, e2eClient!);
  await expect(menu.or(page.getByRole('navigation').first()).first()).toBeVisible();
  if (await menu.isVisible()) await menu.click();
  await expect(page.getByRole('link', { name: 'Avis', exact: true })).toHaveCount(0);
  await page.goto('/app/dao/reviews');
  await expect(page.getByRole('alert').filter({ hasText: 'Action non autorisée pour cet avis.' })).toBeVisible();
  // OPT5 #1115 : carte chantier ancrée, défilement indépendant, RTL et mobile.
  await page.setViewportSize({width:1440,height:900});
  const project = await createProjectWithMainLot(page,info,'carte-chantier-titre-long-avec-plusieurs-mots-pour-verifier-la-hauteur-du-menu');
  const todayRead = page.waitForResponse(response => response.url().includes('/rest/v1/rpc/project_today_v1') && response.request().method() === 'POST');
  await page.goto('/app/projects/'+project.projectId);
  await todayRead;
  const card = page.getByTestId('sidebar-project-card');
  const progress = card.getByRole('progressbar');
  const nav = card.locator('xpath=ancestor::aside').getByRole('navigation');
  const projectsLink = nav.getByRole('link', {name:'Mes chantiers', exact:true});
  await expect(card).toContainText(project.title);
  await expect(card.locator('img')).toBeVisible();
  await expect(card.getByRole('link')).toHaveCount(0);
  await expect(progress).toBeVisible();
  await expect(progress).toHaveAccessibleName('Avancement global');
  await expect(progress).toHaveAttribute('aria-valuemin','0');
  await expect(progress).toHaveAttribute('aria-valuemax','100');
  // No tracked progress on this draft: keep an honest neutral gauge, not a fictional 0%.
  await expect(progress).toHaveAttribute('aria-valuetext','Non disponible');
  await expect(progress).not.toHaveAttribute('aria-valuenow', /.+/);
  await expect(projectsLink).toHaveAttribute('href','/app/projects');
  // Simulate the long synthesis independently of the data returned by the environment.
  await page.locator('main').evaluate(el=>{el.style.minHeight='220vh';});
  const fits = async () => {
    await expect.poll(()=>card.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.top>=-1 && r.bottom<=innerHeight+1 && r.left>=-1 && r.right<=innerWidth+1;
    })).toBe(true);
    await expect(progress).toBeInViewport();
  };
  for (const width of [1280,1440,1520,1920]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>window.scrollTo(0,0));
    await fits();
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    await fits();
  }
  await page.setViewportSize({width:1280,height:480});
  await fits();
  await nav.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await fits();
  await projectsLink.focus();
  await expect(projectsLink).toBeFocused();
  // Smaller viewport approximates desktop zoom; navigation remains independently scrollable.
  await page.setViewportSize({width:1100,height:400});
  await fits();
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:info.outputPath('1115-menu-PC.png')});
  await page.evaluate(()=>localStorage.setItem('dao:langue','ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(card).toBeVisible();
  await fits();
  await page.evaluate(()=>localStorage.removeItem('dao:langue'));
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await expect(page.locator('html')).not.toHaveAttribute('dir','rtl');
  await expect(card).toBeHidden();
  await expect(page.getByRole('button',{name:'Plus',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath('1115-menu-mobile.png')});
});

async function runFollowUpNavigation(page: any, info: any) {
  const followUpProject = await createProjectWithMainLot(page, info, 'follow-up-navigation');
  const projectId = followUpProject.projectId;
  const projectTitle = followUpProject.title;
  await page.setViewportSize({ width: 1440, height: 900 });
  const nativeUrl = `/app/native-execution/${projectId}?section=versements&lot=award-second`;
  await page.goto(nativeUrl);
  const projectMenu = page.getByRole('group', { name: 'Ce chantier' });
  await expect(projectMenu).toBeVisible();
  await expect(projectMenu).toContainText(projectTitle);
  const paymentLink = projectMenu.getByTestId('project-payments-link');
  await expect(paymentLink).toHaveAttribute('href', nativeUrl);
  await expect(paymentLink).toHaveAttribute('aria-current', 'page');
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-pc-1440-fr.png'), fullPage: true });

  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('project-payments-link')).toHaveAttribute('aria-current', 'page');
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-pc-1440-ar-tn.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/app/projects/${projectId}`);
  await expect(page).toHaveURL(new RegExp(`/app/projects/${projectId}(?:\\?.*)?import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login } from './support/flow';

import { signOut } from './support/collaboration';

test('Gestionnaire : navigation mobile avec dossier rempli, portrait et écran court', async ({ page, e2eClient, e2eReviewer, e2eDualRole }, info) => {
  test.setTimeout(180_000);
  expect(e2eClient).toBeTruthy();
  expect(e2eReviewer).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, e2eClient!);
  const project = await createProjectWithMainLot(page, info, 'navigation-responsive-dossier-rempli');
  await page.goto(`/app/projects/${project.projectId}/review`);
  await page.getByRole('button', { name: 'Envoyer mon dossier', exact: true }).click();
  await expect(page).toHaveURL(`/app/projects/${project.projectId}`);
  await signOut(page);
  await login(page, e2eReviewer!);
  await page.goto('/app/dao');
  await expect(page.getByRole('heading', { name: 'Pilotage D.A.O' })).toBeVisible();
  await expect(page.getByText(project.title, { exact: true })).toBeVisible();

  const menu = page.getByRole('button', { name: /^(Ouvrir le menu|Plus)$/ });
  const dialog = page.getByRole('dialog', { name: 'Menu de navigation' });
  const menuPanel = page.locator('#mobile-workspace-menu');
  const assertNoHorizontalOverflow = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  };
  await assertNoHorizontalOverflow();
  await expect(page.getByRole('link', { name: 'Mon compte', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Déconnexion', exact: true })).toHaveCount(0);
  await menu.click();
  await expect(dialog).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(dialog.getByRole('button', { name: 'Fermer le menu' })).toBeFocused();
  await expect(dialog.getByRole('link', { name: 'Utilisateurs & rôles', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: 'Avis', exact: true })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Historique', exact: true })).toBeVisible();
  await assertNoHorizontalOverflow();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  await dialog.getByRole('button', { name: 'Déconnexion', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('link', { name: 'D.A.O.', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menuPanel).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  await expect(menu).toBeFocused();

  await page.setViewportSize({ width: 320, height: 568 });
  await menu.click();
  await assertNoHorizontalOverflow();
  await dialog.getByRole('link', { name: 'Avis', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dao\/reviews$/);
  await expect(page.getByRole('heading', { name: 'Modération des avis', exact: true })).toBeVisible();
  await expect(menuPanel).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');

  await page.setViewportSize({ width: 568, height: 320 });
  await menu.click();
  const navigation = dialog.getByRole('navigation', { name: 'Espace Gestionnaire DAO' });
  expect(await navigation.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  const bounds = await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(321);
  await expect(dialog.getByRole('button', { name: 'Déconnexion', exact: true })).toBeInViewport();
  await navigation.getByRole('link', { name: 'Historique', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dao\/history$/);
  await expect(menuPanel).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  await assertNoHorizontalOverflow();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('banner').getByRole('link', { name: /D\.A\.O/ }).click();
  await expect(page).toHaveURL(/\/app\/dao$/);
  await menu.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(menuPanel).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  await expect(menu).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Espace Gestionnaire DAO' }).getByRole('link', { name: 'Avis', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Espace Gestionnaire DAO' }).getByRole('link', { name: 'Historique', exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Espace Gestionnaire DAO' }).getByRole('link', { name: 'Suivi terrain', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dao\/tracking$/);
  await expect(page.getByRole('heading', { name: 'Suivi terrain', exact: true })).toBeVisible();
  await expect(page.getByRole('search').getByLabel('Rechercher un chantier suivi')).toBeVisible();
  if (e2eDualRole) {
    await signOut(page);
    await login(page, e2eDualRole);
    await runFollowUpNavigation(page, info);
  }
});

test('Avis : navigation Admin visible et accès Client refusé', async ({ page, e2eAdmin, e2eClient }, info) => {
  test.setTimeout(180_000);
  expect(e2eAdmin).toBeTruthy();
  expect(e2eClient).toBeTruthy();

  await login(page, e2eAdmin!);
  await page.goto('/app/dao');
  const menu = page.getByRole('button', { name: /^(Ouvrir le menu|Plus)$/ });
  const reviewsLink = page.getByRole('link', { name: 'Avis', exact: true });
  // Wait for the layout to settle (mobile menu button OR desktop link) before branching: isVisible() does not wait.
  await expect(menu.or(reviewsLink.filter({ visible: true })).first()).toBeVisible();
  if (await menu.isVisible()) await menu.click();
  await reviewsLink.filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/app\/dao\/reviews$/);
  await expect(page.getByRole('heading', { name: 'Modération des avis', exact: true })).toBeVisible();
  await signOut(page);

  await login(page, e2eClient!);
  await expect(menu.or(page.getByRole('navigation').first()).first()).toBeVisible();
  if (await menu.isVisible()) await menu.click();
  await expect(page.getByRole('link', { name: 'Avis', exact: true })).toHaveCount(0);
  await page.goto('/app/dao/reviews');
  await expect(page.getByRole('alert').filter({ hasText: 'Action non autorisée pour cet avis.' })).toBeVisible();
  // OPT5 #1115 : carte chantier ancrée, défilement indépendant, RTL et mobile.
  await page.setViewportSize({width:1440,height:900});
  const project = await createProjectWithMainLot(page,info,'carte-chantier-titre-long-avec-plusieurs-mots-pour-verifier-la-hauteur-du-menu');
  const todayRead = page.waitForResponse(response => response.url().includes('/rest/v1/rpc/project_today_v1') && response.request().method() === 'POST');
  await page.goto('/app/projects/'+project.projectId);
  await todayRead;
  const card = page.getByTestId('sidebar-project-card');
  const progress = card.getByRole('progressbar');
  const nav = card.locator('xpath=ancestor::aside').getByRole('navigation');
  const projectsLink = nav.getByRole('link', {name:'Mes chantiers', exact:true});
  await expect(card).toContainText(project.title);
  await expect(card.locator('img')).toBeVisible();
  await expect(card.getByRole('link')).toHaveCount(0);
  await expect(progress).toBeVisible();
  await expect(progress).toHaveAccessibleName('Avancement global');
  await expect(progress).toHaveAttribute('aria-valuemin','0');
  await expect(progress).toHaveAttribute('aria-valuemax','100');
  // No tracked progress on this draft: keep an honest neutral gauge, not a fictional 0%.
  await expect(progress).toHaveAttribute('aria-valuetext','Non disponible');
  await expect(progress).not.toHaveAttribute('aria-valuenow', /.+/);
  await expect(projectsLink).toHaveAttribute('href','/app/projects');
  // Simulate the long synthesis independently of the data returned by the environment.
  await page.locator('main').evaluate(el=>{el.style.minHeight='220vh';});
  const fits = async () => {
    await expect.poll(()=>card.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.top>=-1 && r.bottom<=innerHeight+1 && r.left>=-1 && r.right<=innerWidth+1;
    })).toBe(true);
    await expect(progress).toBeInViewport();
  };
  for (const width of [1280,1440,1520,1920]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>window.scrollTo(0,0));
    await fits();
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    await fits();
  }
  await page.setViewportSize({width:1280,height:480});
  await fits();
  await nav.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await fits();
  await projectsLink.focus();
  await expect(projectsLink).toBeFocused();
  // Smaller viewport approximates desktop zoom; navigation remains independently scrollable.
  await page.setViewportSize({width:1100,height:400});
  await fits();
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:info.outputPath('1115-menu-PC.png')});
  await page.evaluate(()=>localStorage.setItem('dao:langue','ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(card).toBeVisible();
  await fits();
  await page.evaluate(()=>localStorage.removeItem('dao:langue'));
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await expect(page.locator('html')).not.toHaveAttribute('dir','rtl');
  await expect(card).toBeHidden();
  await expect(page.getByRole('button',{name:'Plus',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath('1115-menu-mobile.png')});
});

async function runFollowUpNavigation(page: any, info: any) {
  const followUpProject = await createProjectWithMainLot(page, info, 'follow-up-navigation');
  const projectId = followUpProject.projectId;
  const projectTitle = followUpProject.title;
  await page.setViewportSize({ width: 1440, height: 900 });
  const nativeUrl = `/app/native-execution/${projectId}?section=versements&lot=award-second`;
  await page.goto(nativeUrl);
  const projectMenu = page.getByRole('group', { name: 'Ce chantier' });
  await expect(projectMenu).toBeVisible();
  await expect(projectMenu).toContainText(projectTitle);
  const paymentLink = projectMenu.getByTestId('project-payments-link');
  await expect(paymentLink).toHaveAttribute('href', nativeUrl);
  await expect(paymentLink).toHaveAttribute('aria-current', 'page');
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-pc-1440-fr.png'), fullPage: true });

  await page.evaluate(() => localStorage.setItem('dao:langue', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('project-payments-link')).toHaveAttribute('aria-current', 'page');
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-pc-1440-ar-tn.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
));
  await expect(page.getByTestId('mobile-tab-bar')).toBeVisible();
  const openMobileMenu = async () => {
    await page.getByTestId('mobile-tab-bar').locator('button').last().click();
    const group = page.getByRole('dialog', { name: 'Menu de navigation' }).getByRole('group', { name: 'Ce chantier' });
    await expect(group).toBeVisible();
    await expect(group.getByTestId('project-payments-link')).toHaveAttribute('href', `/app/native-execution/${projectId}?section=versements`);
  };
  await openMobileMenu();
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-mobile-390-ar-tn.png'), fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Menu de navigation' })).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('dao:langue'));
  await page.reload();
  await openMobileMenu();
  await page.screenshot({ path: info.outputPath('1124-b13-b14-client-mobile-390-fr.png'), fullPage: true });
}
