import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/signed-in';

// Prix tirés des devis (#1012) : annoncés dans les pages légales, et refusables par le professionnel.
async function open(page: Page, role: 'contractor' | 'client') {
  const state = { allowed: true, fail: false };
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'indisponible' } }));
  await page.route('**/rest/v1/**', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop()!;
    if (name === 'my_bid_counter_preference') return route.fulfill({ json: true });
    if (name === 'my_account_preferences_v1') return route.fulfill({ json: { controller: 'me', receptionRule: 'none', acceptsMissions: true } });
    if (name === 'my_market_prices_choice') return route.fulfill({ json: state.allowed });
    if (name === 'set_my_market_prices_choice') {
      if (state.fail) return route.fulfill({ status: 500, json: { message: 'indisponible' } });
      state.allowed = route.request().postDataJSON().p_allowed;
      return route.fulfill({ json: state.allowed });
    }
    return route.fulfill({ json: route.request().url().includes('/rpc/') ? null : [] });
  });
  await signIn(page, role, 'Essai');
  await page.goto('/app/settings');
  return state;
}
async function shot(page: Page, name: string, isMobile: boolean) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${isMobile ? 'telephone' : 'pc'}-${name}.png` });
}

test('Conditions et Confidentialité annoncent l’usage des devis, avec la date de départ', async ({ page, isMobile }) => {
  await page.goto('/conditions');
  const terms = page.getByRole('heading', { name: '5. Prix des devis et prix indicatifs' });
  await expect(terms).toBeVisible();
  await expect(page.getByText(/partir du 29 décembre 2026/)).toBeVisible();
  await expect(page.getByRole('heading', { name: '10. Droit applicable' })).toBeVisible();
  await terms.scrollIntoViewIfNeeded(); await terms.evaluate(node => window.scrollBy(0, node.getBoundingClientRect().top - 90));
  await shot(page, 'conditions', isMobile);
  await page.goto('/confidentialite');
  const data = page.getByText('Prix des devis', { exact: true });
  await expect(data).toBeVisible();
  await expect(page.getByText('Un professionnel peut refuser que les prix de ses devis')).toBeVisible();
  await data.evaluate(node => window.scrollBy(0, node.getBoundingClientRect().top - 90));
  await shot(page, 'confidentialite', isMobile);
});

test('Artisan : refuse, puis accepte de nouveau ; un échec ne change pas le choix affiché', async ({ page, isMobile }) => {
  const state = await open(page, 'contractor');
  const choice = page.getByRole('switch', { name: 'Autoriser D.A.O. à utiliser les prix de mes devis' });
  await expect(choice).toBeChecked();
  await choice.evaluate(node => window.scrollBy(0, node.getBoundingClientRect().top - 420));
  await shot(page, 'parametres-choix', isMobile);
  await choice.click();
  await expect(choice).not.toBeChecked();
  await expect(choice).toBeEnabled();
  expect(state.allowed).toBe(false);
  state.fail = true;
  await choice.click();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(choice).not.toBeChecked();
  state.fail = false;
  await choice.click();
  await expect(choice).toBeChecked();
  expect(state.allowed).toBe(true);
});

test('Client : aucun choix affiché', async ({ page }) => {
  await open(page, 'client');
  await expect(page.getByRole('heading', { name: 'Paramètres', level: 1 })).toBeVisible();
  await expect(page.getByText('Prix indicatifs de D.A.O.')).toHaveCount(0);
});
