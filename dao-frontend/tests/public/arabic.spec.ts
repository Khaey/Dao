import { test, expect, type Frame, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTranslator } from '../../lib/i18n/translate';

const dictionary = JSON.parse(readFileSync(join(__dirname, '../../lib/i18n/ar-tn.json'), 'utf8')) as Record<string, string>;
test.setTimeout(100_000);
const clean = (text: string | undefined | null) => (text ?? '').replace(/[\u200c\u200e\u200f\u2066-\u2069]/g, '');

test('le moteur traduit les textes, les valeurs et les pluriels, et laisse les noms saisis', () => {
  const translate = createTranslator(dictionary);
  expect(clean(translate('Mes chantiers'))).toBe('مرمّاتي');
  expect(clean(translate('  Mes chantiers  '))).toContain('مرمّاتي');
  expect(translate('Atelier Mosaïque')).toBeFalsy();
  // Résumé du simulateur : chaque phrase est traduite, durées comprises (recette du 29/12/2026).
  for (const [text, expected] of [['3 à 8 mois', 'من 3 لـ 8 أشهرة'], ['18 à 30 mois', 'من 18 لـ 30 شهر'], ['2 à 9 semaines', 'من 2 لـ 9 جمعات']]) expect(clean(translate(text))).toBe(expected);
  for (const text of ['Vous avez le terrain ; les plans restent à faire. Envies : piscine, garage. Vous suivrez le chantier depuis l’étranger. Démarrage souhaité dans 3 à 6 mois.',
    'À rafraîchir : cuisine, salle de bain. Surfaces déclarées : cuisine 12 m², salle de bain 6 m². Vous suivrez le chantier depuis l’étranger.',
    'Taille non précisée : durée donnée pour environ 150 m². Durées estimées par D.A.O. selon la taille du chantier, à confirmer par un professionnel.',
    'Clôture, mur en parpaings enduit, hauteur 2 m. Démarrage plus tard, sans date.']) expect(clean(translate(text)).replace('D.A.O', ''), text).not.toMatch(/[A-Za-zÀ-ÿ]{2}/);
  expect(clean(translate('Villa de plain-pied à Tunis'))).toBe('فيلّا أرضي في تونس');
  expect(clean(translate('120 m²'))).toBe('120 م²');
  expect(translate('1 227 000 TND à 1 637 000 TND')).toBe('\u20661 227 000 – 1 637 000\u2069 د.ت');
  expect(translate('14 020 à 19 300')).toBe('\u206614 020 – 19 300\u2069');
  expect(translate('16 à 22 TND')).toBe('\u206616 – 22\u2069 د.ت');
  for (const label of ['Plans architecturaux', 'Terrassement et gros œuvre', 'Réseaux alimentation et évacuation']) expect(translate(label), label).toMatch(/[\u0600-\u06ff]/);
  expect(clean(translate('2. État'))).toBe('2. الحالة');
  for (const state of ['À signer', 'Signé déposé, à confirmer', 'Confirmé par les deux', 'Document contesté', 'Essai en ligne en cours', 'Retiré', 'Remplacé']) expect(translate(state), state).toMatch(/[\u0600-\u06ff]/);
  for (const state of ['Avancement officiel', 'Avancement à confirmer', 'Confirmer l’avancement', 'Décision du Client sur cet avancement', 'Justificatifs demandés par le Client', 'Plusieurs déclarations récentes']) expect(translate(state), state).toMatch(/[\u0600-\u06ff]/);
  const plural = createTranslator({ '{} lots': '{0:قسم|أقسام|قسم}' });
  expect(clean(plural('1 lots'))).toContain('قسم');
  expect(clean(plural('5 lots'))).toContain('أقسام');
});

test('le dictionnaire garde le vocabulaire validé et des valeurs bien placées', () => {
  // Ahmed (25/12/2026) : مرمّة, البانو, تجريبية ; une seule graphie par mot courant.
  // Ahmed (28/12/2026) : espace = اسباس, mission = خدمة.
  const banned = /فضاء|(?<![\u0621-\u064a])مهم[ةت]|حضير[ةت]|حضاير|حظاير|بانيو|(?<![\u0621-\u064a])(هذا|هذي|برشة|توا|هنا|إسم|شغل|حسب)(?![\u0621-\u064a])/;
  const wrong = Object.entries(dictionary).filter(([french, arabic]) => {
    const values = french.split('{}').length - 1;
    return arabic.includes('{}') || [...arabic.matchAll(/\{(\d+)/g)].some(match => Number(match[1]) >= values) || banned.test(arabic.replace(/[\u064b-\u0652\u0670]/g, ''));
  });
  expect(wrong).toEqual([]);
});

test('le français reste la langue par défaut et le lien change la langue dans les deux sens', async ({ page }) => {
  const loaded: string[] = [];
  page.on('response', response => { if (response.url().endsWith('.js')) loaded.push(response.url()); });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Votre chantier.');
  const before = loaded.length;
  await page.getByRole('button', { name: 'afficher en arabe tunisien' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('مرمّتك.');
  expect(loaded.length).toBeGreaterThan(before);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('مرمّتك.');
  await page.getByRole('button', { name: 'Français' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Votre chantier.');
});

/** Textes d'interface restés en français : le chrome (menus, titres, boutons, en-têtes), pas les noms ni les messages des participants. */
async function frenchLeft(target: Page | Frame) {
  return target.evaluate(() => [...document.querySelectorAll('nav a, h1, h2, button, th, label')]
    .filter(element => element.getClientRects().length && !element.closest('[translate="no"]'))
    .map(element => (element.textContent ?? '').trim())
    .filter(text => /[a-zà-ÿ]{3}/i.test(text) && !/[\u0600-\u06ff]/.test(text)));
}
const fits = (target: Page | Frame) => target.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

test('accueil, connexion et inscription en arabe : rien en français, aucun débordement', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('dao:langue', 'ar'));
  for (const path of ['/', '/auth/login', '/auth/register']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).not.toHaveAttribute('data-langue');
    expect(await frenchLeft(page), path).toEqual([]);
    expect(await fits(page), path).toBe(true);
  }
});

for (const [role, name] of [['Client', /الكليون/], ['Artisan', /صنايعي/]] as const) {
  test(`démonstration ${role} en arabe, de droite à gauche`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => { try { localStorage.setItem('dao:langue', 'ar'); } catch { /* cadre isolé */ } });
    await page.goto('/demo', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name }).first().click();
    const frame = (await (await page.waitForSelector('iframe')).contentFrame())!;
    await frame.waitForSelector('[data-app-content]');
    await expect.poll(() => frame.evaluate(() => document.documentElement.dir)).toBe('rtl');
    for (const href of ['/app', '/app/projects', '/app/messages']) {
      await frame.evaluate(target => [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].find(link => link.getAttribute('href') === target)?.click(), href);
      await expect(frame.locator('h1').first()).toContainText(/[\u0600-\u06ff]/);
      await expect.poll(() => frenchLeft(frame).then(texts => texts.filter(text => !/^(Aqua|Atelier|Couleur|Sahel|Villa|Maison|Résidence|Appartement|Karim|Inès|Leïla|Syndic)/.test(text))), { message: href }).toEqual([]);
      expect(await fits(frame), href).toBe(true);
    }
    await page.screenshot({ path: info.outputPath(`arabe-${role}.png`) });
    expect(errors).toEqual([]);
  });
}

test('langue remise à « fr » pendant le démarrage : la page repasse en arabe', async ({ page }) => {
  // React reconstruit parfois tout le document à l'ouverture et perd la langue posée avant l'affichage.
  await page.addInitScript(() => {
    localStorage.setItem('dao:langue', 'ar');
    const observer = new MutationObserver(() => {
      const root = document.documentElement;
      if (root?.lang !== 'ar-TN') return;
      observer.disconnect(); root.lang = 'fr'; root.removeAttribute('dir'); root.removeAttribute('data-langue');
      document.addEventListener('DOMContentLoaded', () => { (window as unknown as { reset: boolean }).reset = true; });
    });
    observer.observe(document, { attributes: true, childList: true, subtree: true });
  });
  await page.goto('/auth/login');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar-TN');
  await expect(page.locator('main h1, main h2').first()).toHaveText(/[\u0600-\u06ff]/);
  expect(await page.evaluate(() => (window as unknown as { reset?: boolean }).reset)).toBe(true);
});

// #993 : sans Fragment à clé, une page arrivée pendant la reprise du HTML fait reconstruire tout l'écran par React.
test('la page est isolée de son cadre dans ce que reçoit le navigateur', async ({ request }) => {
  const html = (await (await request.get('/app/telephone')).text()).replaceAll('\\"', '"');
  expect(html.match(/"\$","\$[0-9a-f]+","page",\{"children":/g)).toHaveLength(2);
});
