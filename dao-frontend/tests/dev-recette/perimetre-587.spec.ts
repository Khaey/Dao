import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #587 — Recette DEV de la modification de périmètre validée (décision du propriétaire, 07/11/2026).
// Chantier de recette « RECETTE 03/11 » du Client A, lots attribués avant les ouvrages par lot.
// Écrit uniquement un ouvrage fictif « RECETTE jj/mm — … (test, ne pas traiter) » ; aucun prix, aucune suppression.
const MANUAL_FIXTURE = "RECETTE 03/11 — Rénovation appartement Sousse (test, ne pas traiter)";
const day = new Date().toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Africa/Tunis" });


// La carte s'affiche dès le chargement : attendre la fin de « Chargement… » avant de compter les lots.
async function fixtureProject(client: Page) {
  await client.goto("/app/projects");
  await waitForContent(client);
  const link=client.getByRole("link",{name:MANUAL_FIXTURE,exact:true}).first();
  await expect(link).toBeVisible();
  const match=new RegExp("^/app/projects/([0-9a-f-]{36})$").exec((await link.getAttribute("href"))??"");
  expect(match,"Chantier de recette doit appartenir au Client A").not.toBeNull();
  return match![1];
}
async function loadedScope(page: Page) {
  const section = page.getByTestId("scope-changes");
  await section.waitFor();
  await expect(section.getByText("Chargement…", { exact: true })).toHaveCount(0, { timeout: 20_000 });
  return section;
}

test("Périmètre : le Client propose, l’Artisan titulaire accepte, l’ouvrage devient mesurable", async ({ as, snap }) => {
  const label = `RECETTE ${day} — Ouvrage ajouté après attribution ${randomUUID().slice(0,8)} (test, ne pas traiter)`;
  const client = await as("clientA");
  const projectId = await fixtureProject(client);
  await client.goto(`/app/native-execution/${projectId}?section=perimetre`);
  await waitForContent(client);
  const section = await loadedScope(client);
  await expect(section.getByTestId("scope-no-price")).toContainText("ne change ni le prix attribué, ni le contrat");
  const fresh = section.getByTestId("scope-lot").filter({ has: client.getByRole("button", { name: "Proposer un nouvel ouvrage" }) });
  await expect(fresh.first(),"Lot de recette doit accepter une nouvelle proposition").toBeVisible();
  const lotName = await fresh.first().getAttribute("aria-label");
  {
    // Le bouton disparaît à l'ouverture du formulaire : le lot est ensuite repéré par son nom, pas par le bouton.
    const lot = section.getByRole("region", { name: lotName!, exact: true });
    await lot.getByRole("button", { name: "Proposer un nouvel ouvrage" }).click();
    const form = lot.getByTestId("scope-propose");
    await form.getByLabel("Rechercher un ouvrage").fill("Carrelage");
    await form.getByRole("checkbox").first().check();
    await form.getByLabel("Ouvrage hors référentiel").fill(label);
    await form.getByRole("button", { name: "Ajouter", exact: true }).click();
    await form.getByLabel(/Motif de la modification/).fill("Recette #587 : ajout demandé par le Client (test, ne pas traiter)");
    await form.getByRole("button", { name: /Envoyer la proposition/ }).click();
  }
  const lot = section.getByRole("region", { name: lotName!, exact: true });
  const pending = lot.getByTestId("scope-pending");
  await expect(pending).toContainText("en attente de l’Artisan");
  await expect(pending.getByRole("button", { name: "Accepter" })).toHaveCount(0);
  await expect(client.locator("main")).not.toContainText(/\bTND\b/);
  await snap(client, "perimetre-proposition-client");
  await expectNoHorizontalOverflow(client);

  // L'Artisan titulaire de ce lot accepte ; l'autre Artisan ne voit pas ce lot.
  let accepted = false;
  for (const role of ["artisanA", "artisanB"] as const) {
    const page = await as(role);
    await page.goto(`/app/native-execution/${projectId}?section=perimetre`);
    await waitForContent(page);
    await loadedScope(page);
    const region = page.getByRole("region", { name: lotName!, exact: true });
    if (!(await region.count())) continue;
    await region.getByTestId("scope-pending").getByRole("button", { name: "Accepter" }).click();
    await expect(page.getByTestId("scope-message")).toContainText("Modification acceptée");
    await expect(region.getByTestId("scope-pending")).toHaveCount(0);
    await snap(page, `perimetre-acceptation-${role}`);
    await expectNoHorizontalOverflow(page);
    accepted = true;
    break;
  }
  expect(accepted, "un Artisan de recette doit être titulaire du lot").toBe(true);

  await client.goto(`/app/native-execution/${projectId}?section=metres`);
  await waitForContent(client);
  await expect(client.getByText(label).first()).toBeVisible();
  await expect(client.getByRole("button", { name: /^Nouveau métré/ }).first()).toBeVisible();
  await snap(client, "perimetre-metres-execution");
});
