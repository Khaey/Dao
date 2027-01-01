import type { Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

test.use({ actionTimeout: 20_000, navigationTimeout: 45_000 });

test("D17/D18 : inscription Client, Artisan, Architecte et ouverture Fournisseur contrôlée", async ({ page, snap }) => {
  // Lecture des vrais écrans DEV ; pas de création Auth, pas d'invitation réelle.
  await page.goto("/auth/register");
  const create = page.getByRole("button", { name: "Créer mon compte" });
  for (const role of [/^Client/, /Artisan \/ Entreprise/, /Architecte \/ Bureau d’études/]) {
    const radio = page.getByRole("radio", { name: role });
    await radio.check();
    await expect(radio).toBeChecked();
    await expect(page.getByLabel("Nom complet")).toBeVisible();
    await expect(page.getByRole("link", { name: "Se connecter" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await page.getByLabel("Nom complet").fill("Architecte recette");
  await page.getByLabel("Adresse e-mail").fill("architecte@exemple.invalid");
  await page.getByLabel("Mot de passe", { exact: true }).fill("Mot-de-passe-9");
  await expect(page.getByLabel("Cabinet ou bureau (facultatif)")).toBeVisible();
  await page.getByRole("checkbox", { name: "Plans et études" }).uncheck();
  await expect(create).toBeEnabled();
  await page.getByRole("checkbox", { name: "Contrôle des travaux" }).uncheck();
  await expect(create).toBeDisabled();
  await snap(page, "D17-architecte-activites");
  // Les deux états de la capacité sont simulés uniquement dans ce navigateur,
  // conformément à #1125. Aucune activation de la capacité DEV.
  let enabled = false;
  await page.route("**/rest/v1/rpc/supplier_open_v1", route => route.fulfill({ json: enabled }));
  // Changer seulement le fragment ne remonte pas le formulaire : la lecture
  // de l'invitation est faite au montage. Forcer une navigation de document.
  await page.goto("/auth/register?recette=d18#fournisseur=" + "a".repeat(40));
  await expect(page.getByRole("status")).toContainText("Les inscriptions Fournisseur / Loueur ne sont pas ouvertes");
  await expect(create).toBeDisabled();
  await snap(page, "D18-fournisseur-ferme");
  enabled = true;
  await page.reload();
  await page.getByLabel("Nom complet").fill("Fournisseur recette");
  await page.getByLabel("Adresse e-mail").fill("fournisseur@exemple.invalid");
  await page.getByLabel("Mot de passe", { exact: true }).fill("Mot-de-passe-9");
  await page.getByLabel("Nom du magasin ou du dépôt").fill("Dépôt recette");
  await expect(create).toBeEnabled();
  await page.getByRole("checkbox", { name: "Vente" }).uncheck();
  await page.getByRole("checkbox", { name: "Location" }).uncheck();
  await expect(create).toBeDisabled();
  await snap(page, "D18-fournisseur-activites");
  await expectNoHorizontalOverflow(page);
});

async function menu(page: Page) {
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    const more = page.getByTestId("mobile-tab-bar").getByRole("button", { name: "Plus", exact: true });
    const staffMenu = page.getByRole("button", { name: "Ouvrir le menu" });
    await expect(more.or(staffMenu)).toBeVisible();
    if (await more.isVisible()) await more.click(); else await staffMenu.click();
    return page.getByRole("dialog", { name: "Menu de navigation" });
  }
  return page.locator("body");
}

test("D17/D18 : Client et Artisan réels, liens propres au rôle et navigation", async ({ as, snap }) => {
  for (const [role, destination, forbidden] of [
    ["clientA", "/app/professionals", "/app/artisan/offers"],
    ["artisanA", "/app/artisan/offers", "/app/dao/users"],
  ] as const) {
    const page = await as(role);
    await page.goto("/app");
    await waitForContent(page);
    const nav = await menu(page);
    const link = nav.locator('a[href="' + destination + '"]:visible').first();
    await expect(link).toBeVisible();
    await expect(nav.locator('a[href="' + forbidden + '"]:visible')).toHaveCount(0);
    await expect(nav.locator('a[href="/app/fournisseur/commandes"]:visible')).toHaveCount(0);
    await expect(nav.locator('a[href="/app/engineering/studies"]:visible')).toHaveCount(0);
    await snap(page, "D17-" + role + "-menu");
    await link.click();
    await expect(page).toHaveURL(new RegExp(destination + "(?:[?#]|$)"));
    await waitForContent(page);
    await expectNoHorizontalOverflow(page);
    await snap(page, "D17-" + role + "-destination");
  }
});
