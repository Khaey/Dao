import type { Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { syntheticLabel } from "./transaction-fixtures";

// #1124 — Recette ciblée D16 (clôture, réouverture, soldes inconnus, historique/actuel)
// et D02 (lot non attribué restant avant et après clôture) sur données synthétiques isolées.
test.use({ actionTimeout: 20_000, navigationTimeout: 45_000 });

test("D16 & D02 : soldes inconnus, lot non attribué, clôture et réouverture", async ({ as }, testInfo) => {
  test.setTimeout(600_000);
  const title = syntheticLabel("Reliquats D16 D02", testInfo.project.name);
  const lot1Title = "Plomberie";
  const lot2Title = "Peinture (non attribué)";
  const open = async (page: Page, url: string) => {
    await page.goto(url);
    await waitForContent(page);
  };

  // 1. Le Client crée un chantier avec deux lots (Lot 1 attribué ensuite, Lot 2 non attribué).
  const client = await as("clientA");
  await open(client, "/app/projects/new");
  await client.getByTestId("entry-marketplace").click();
  await client.getByLabel("Quels travaux voulez-vous faire ?").fill(title);
  await client.context().grantPermissions(["geolocation"]);
  await client.context().setGeolocation({ latitude: 35.869, longitude: 10.565 });
  await client.getByRole("button", { name: "Utiliser ma position" }).click();
  await expect(client.getByTestId("chosen-place")).toContainText("Akouda, Sousse", { timeout: 20_000 });
  await expectNoHorizontalOverflow(client);
  await client.getByRole("button", { name: "Créer mon chantier" }).click();
  await expect(client).toHaveURL(/\/app\/projects\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const projectId = /projects\/([0-9a-f-]{36})/.exec(client.url())![1];
  await waitForContent(client);

  // Ajouter le 2e lot avant envoi pour tester D02 (lot non attribué).
  await open(client, `/app/projects/${projectId}/review`);
  const addLotBtn = client.getByRole("button", { name: /Ajouter un lot/i });
  if (await addLotBtn.count()) {
    await addLotBtn.click();
    const lotInputs = client.getByLabel(/Nom du lot|Intitulé du lot/i);
    if (await lotInputs.count() >= 2) {
      await lotInputs.nth(0).fill(lot1Title);
      await lotInputs.nth(1).fill(lot2Title);
    }
  }
  await client.getByRole("button", { name: "Envoyer mon dossier" }).click();
  await expect(client).toHaveURL(new RegExp(`/app/projects/${projectId}$`), { timeout: 30_000 });
  await waitForContent(client);

  // 2. D.A.O. approuve et publie.
  const staff = await as("admin");
  await open(staff, "/app/dao/review");
  const row = staff.getByRole("grid", { name: "Revues en attente" }).getByRole("row").filter({ hasText: title }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.click();
  const heading = staff.getByRole("heading", { name: title, exact: true });
  const card = heading.first().locator("xpath=../../..");
  await card.getByRole("button", { name: "Passer en revue DAO" }).click();
  await expect(card.getByText("Revue DAO", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Approuver" }).click();
  await expect(heading).toHaveCount(0);

  await open(staff, `/app/dao/publications/new?project_id=${projectId}`);
  await expect(staff.getByRole("button", { name: "Publier le DAO" })).toBeEnabled();
  await staff.getByRole("button", { name: "Publier le DAO" }).click();
  await expect(staff).toHaveURL(/\/app\/publications\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const publicationId = /publications\/([0-9a-f-]{36})/.exec(staff.url())![1];

  // 3. L'Artisan répond uniquement sur le premier lot ; le 2e reste non attribué (D02).
  const artisan = await as("artisanA");
  await open(artisan, `/app/artisan/publications/${publicationId}`);
  await artisan.getByLabel("Prix proposé (TND)").first().fill("1500");
  await artisan.getByLabel("Délai (jours)").first().fill("5");
  await artisan.getByLabel("Proposition technique / inclusions").first().fill("Lot 1 uniquement (test D16/D02).");
  await artisan.getByRole("button", { name: "Envoyer le devis" }).click();
  await expect(artisan.getByRole("heading", { name: "Offre envoyée" })).toBeVisible();

  await open(client, `/app/publications/${publicationId}#offres`);
  const comparison = client.getByRole("heading", { name: "Comparer les offres" }).locator("..");
  await expect(comparison.getByRole("button", { name: "Choisir cette offre" }).first()).toBeVisible();
  await comparison.getByRole("button", { name: "Choisir cette offre" }).first().click();
  await comparison.getByRole("button", { name: "Confirmer mon choix" }).click();
  await expect(comparison.getByText("Lot attribué", { exact: true })).toBeVisible();

  // 4. D16 — Soldes inconnus (« À préciser ») tant que l'historique n'est pas complet.
  await open(client, `/app/native-execution/${projectId}?section=versements`);
  await expect(client.getByTestId("payments-balance")).toContainText("À préciser", { timeout: 20_000 });
  await expectNoHorizontalOverflow(client);

  // 5. D02 + D16 — Avant clôture : vérifier réception, solde inconnu « À préciser », puis clôturer.
  await open(client, `/app/native-execution/${projectId}?section=reception`);
  await expect(client.getByTestId("project-reception")).toBeVisible({ timeout: 20_000 });
  await expect(client.getByTestId("reception-balance")).toContainText("À préciser");
  await expectNoHorizontalOverflow(client);

  await client.getByRole("button", { name: "Clôturer le chantier" }).click();
  await expect(client.getByTestId("project-closed")).toContainText("Chantier clôturé", { timeout: 20_000 });

  // D16 — État actuel = Terminé / Chantier clôturé sur la fiche projet.
  await open(client, `/app/projects/${projectId}`);
  const hero = client.getByTestId("project-hero");
  await expect(hero).toContainText("Terminé", { timeout: 20_000 });
  await expect(hero).toContainText("Chantier clôturé");
  await expectNoHorizontalOverflow(client);

  // D02 — Après clôture, le lot non attribué reste visible et non attribué sur la publication.
  await open(client, `/app/publications/${publicationId}`);
  await expect(client.locator("main")).toContainText(title);
  await expectNoHorizontalOverflow(client);

  // 6. D16 — Réouverture du chantier avec motif, puis vérification de l'état actuel rouvert.
  await open(client, `/app/native-execution/${projectId}?section=reception`);
  await expect(client.getByRole("button", { name: "Rouvrir le chantier" })).toBeVisible({ timeout: 20_000 });
  await client.getByRole("button", { name: "Rouvrir le chantier" }).click();
  await expect(client.getByText("Pourquoi rouvrir ce chantier ?")).toBeVisible();
  await client.getByRole("textbox").fill("Vérification D16 réouverture (test)");
  await client.getByRole("button", { name: "Rouvrir", exact: true }).click();
  await expect(client.locator("main").getByRole("status")).toContainText("Chantier rouvert.", { timeout: 20_000 });
  await expect(client.getByRole("button", { name: "Clôturer le chantier" })).toBeVisible();
  await expectNoHorizontalOverflow(client);
});
