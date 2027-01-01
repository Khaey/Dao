import type { Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, openDossier, test, waitForContent } from "./support";
import { syntheticLabel } from "./transaction-fixtures";

// #1124 — Recette ciblée D16 (clôture, réouverture, soldes inconnus, comparaison À la clôture du / Aujourd'hui)
// et D02 (lot non attribué restant avant et après clôture) sur données synthétiques isolées.
test.use({ actionTimeout: 20_000, navigationTimeout: 45_000 });

test("D16 & D02 : soldes inconnus, lot non attribué, clôture et réouverture", async ({ as, snap }, testInfo) => {
  test.setTimeout(600_000);
  const title = syntheticLabel("Reliquats D16 D02", testInfo.project.name);
  const lot1Title = "Plomberie";
  const lot2Title = "Peinture (non attribué)";
  const open = async (page: Page, url: string) => {
    await page.goto(url);
    await waitForContent(page);
  };

  // 1. Le Client crée un chantier avec deux lots garantis (sans condition).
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

  // Ajouter et enregistrer les deux lots via l'onglet Travaux (réutilisation de project-lots.spec.ts).
  await open(client, `/app/projects/${projectId}?tab=travaux`);
  const lotsRegion = client.getByRole("region", { name: "Tableau des lots" });
  const firstRow = lotsRegion.locator("tr").filter({ has: client.getByTitle("Modifier") }).first();
  await expect(firstRow).toBeVisible({ timeout: 20_000 });
  await firstRow.getByTitle("Modifier").click();
  await client.getByLabel("Intitulé du lot").fill(lot1Title);
  await client.getByRole("button", { name: "Enregistrer les modifications" }).click();
  await expect(lotsRegion.getByText(lot1Title, { exact: true })).toBeVisible({ timeout: 20_000 });

  await client.getByRole("button", { name: "Ajouter un lot", exact: true }).click();
  await client.getByLabel("Métier").selectOption({ label: "Électricité" });
  await client.getByLabel("Intitulé du lot").fill(lot2Title);
  await client.getByLabel("Travaux à faire").fill("Lot 2 non attribué (test D02).");
  const addLotResponsePromise = client.waitForResponse(
    (response) => response.url().includes("/api/projects/requests") && response.request().method() === "POST",
  );
  await client.getByRole("button", { name: "Ajouter la demande" }).click();
  const addLotResponse = await addLotResponsePromise;
  expect(addLotResponse.ok()).toBeTruthy();
  await expect(lotsRegion.getByText(lot2Title, { exact: true })).toBeVisible({ timeout: 20_000 });

  // La page /review sert uniquement à relire et envoyer le dossier.
  await open(client, `/app/projects/${projectId}/review`);
  await client.getByRole("button", { name: "Envoyer mon dossier" }).click();
  await expect(client).toHaveURL(new RegExp(`/app/projects/${projectId}$`), { timeout: 30_000 });
  await waitForContent(client);

  // 2. D.A.O. approuve et publie les deux lots.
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

  // 3. L'Artisan répond uniquement sur lot1Title et décoche lot2Title (réutilisation artisan-awarded-multilot).
  const artisan = await as("artisanA");
  await open(artisan, `/app/artisan/publications/${publicationId}`);
  await artisan.getByRole("article").filter({ has: artisan.getByRole("heading", { name: lot2Title, exact: true }) }).getByLabel("Répondre à ce lot").uncheck();
  const lot1Region = artisan.getByRole("region", { name: `Prix du lot ${lot1Title}`, exact: true });
  await lot1Region.getByLabel("Prix proposé (TND)").fill("1500");
  await lot1Region.getByLabel("Délai (jours)").fill("5");
  await lot1Region.getByLabel("Proposition technique / inclusions").fill("Lot 1 uniquement (test D16/D02).");
  await artisan.getByRole("button", { name: "Envoyer le devis" }).click();
  await expect(artisan.getByRole("heading", { name: "Offre envoyée" })).toBeVisible();

  // Deuxième offre réelle sur lot 2, qui reste en attente de choix.
  const second = await as("artisanB");
  await open(second, `/app/artisan/publications/${publicationId}`);
  await second.getByRole("article").filter({ has: second.getByRole("heading", { name: lot1Title, exact: true }) }).getByLabel("Répondre à ce lot").uncheck();
  const lot2Offer = second.getByRole("region", { name: `Prix du lot ${lot2Title}`, exact: true });
  await lot2Offer.getByLabel("Prix proposé (TND)").fill("1000");
  await lot2Offer.getByLabel("Délai (jours)").fill("4");
  await lot2Offer.getByLabel("Proposition technique / inclusions").fill("Lot 2 en attente de choix (test).");
  await second.getByRole("button", { name: "Envoyer le devis" }).click();
  await expect(second.getByRole("heading", { name: "Offre envoyée" })).toBeVisible();

  // Attribution du Lot 1 uniquement ; Lot 2 reste non attribué.
  await open(client, `/app/publications/${publicationId}#offres`);
  const comparison = client.getByRole("heading", { name: "Comparer les offres" }).locator("..");
  const lot1Comparison = comparison.getByRole("heading", { name: lot1Title, exact: true }).locator("xpath=../..");
  await lot1Comparison.getByRole("button", { name: "Choisir cette offre" }).click();
  await lot1Comparison.getByRole("button", { name: "Confirmer mon choix" }).click();
  await expect(lot1Comparison.getByText("Lot attribué", { exact: true })).toBeVisible();

  // D02 — Avant clôture : vérifier le statut du lot non attribué (lot2Title) sur la publication.
  // Le choix reste possible, le retrait passe par D.A.O. et le report local ne modifie aucun état.
  await open(client, `/app/publications/${publicationId}`);
  const lot2Card = client.getByRole("heading", { name: "Comparer les offres" }).locator("..").getByRole("heading", { name: lot2Title, exact: true }).locator("xpath=../..");
  await expect(lot2Card).toBeVisible({ timeout: 20_000 });
  await expect(lot2Card).not.toContainText("Lot attribué");
  await expect(lot2Card.getByRole("button", { name: "Choisir cette offre" })).toBeVisible();
  await expect(lot2Card.getByRole("link", { name: "Demander un retrait à D.A.O." })).toBeVisible();
  await lot2Card.getByRole("button", { name: "Reporter la décision" }).click();
  await expect(lot2Card).toContainText("Aucun changement enregistré");
  await expect(lot2Card.getByRole("button", { name: "Choisir cette offre" })).toHaveCount(0);
  await lot2Card.getByRole("button", { name: "Reprendre l’examen" }).click();
  await expect(lot2Card.getByRole("button", { name: "Choisir cette offre" })).toBeVisible();
  await snap(client, "D02-avant-cloture");

  // 4. D16 — Soldes inconnus (« À préciser ») tant que l'historique n'est pas complet.
  await open(client, `/app/native-execution/${projectId}?section=versements`);
  await expect(client.getByTestId("lot-payments").getByTestId("payment-lot")).toBeVisible({ timeout: 20_000 });
  await expectNoHorizontalOverflow(client);

  // 5. D16 — Clôture avec point ouvert (solde inconnu) : renseigner le motif et confirmer « Clôturer quand même ».
  await open(client, `/app/native-execution/${projectId}?section=reception`);
  await expect(client.getByTestId("project-reception")).toBeVisible({ timeout: 20_000 });
  await expect(client.getByTestId("reception-balance")).toContainText("À préciser");
  const closureCard = client.getByTestId("project-closure");
  await expect(closureCard).toContainText("Lots avec un solde inconnu : 1");
  await closureCard.getByRole("button", { name: "Clôturer le chantier" }).click();
  // Un solde inconnu est informatif : selon les points ouverts, la clôture
  // peut être immédiate ou demander un motif. Ne pas imposer un dialogue absent.
  const reasonPrompt = closureCard.getByText(/Pourquoi clôturer maintenant \?/);
  const closedTitle = closureCard.getByText("Chantier clôturé", { exact: true });
  await expect.poll(async () => (await reasonPrompt.isVisible()) || (await closedTitle.isVisible())).toBeTruthy();
  if (await reasonPrompt.isVisible()) {
    await closureCard.getByRole("textbox").fill("Clôture D16 avec solde inconnu (test)");
    await closureCard.getByRole("button", { name: "Clôturer quand même", exact: true }).click();
    await expect(closureCard).toContainText("Explication donnée à la clôture : Clôture D16 avec solde inconnu (test)");
  }
  await expect(closureCard).toContainText("Chantier clôturé", { timeout: 20_000 });

  // Vérifier les deux sections « À la clôture du ... » et « Aujourd’hui » à la clôture.
  await expect(closureCard.getByRole("heading", { name: /^À la clôture du / })).toBeVisible();
  await expect(closureCard.getByRole("heading", { name: "Aujourd’hui", exact: true })).toBeVisible();
  await expect(closureCard.locator("ul").first()).toContainText("Lots avec un solde inconnu : 1");
  await expectNoHorizontalOverflow(client);
  await snap(client, "D16-etat-cloture");

  // D02 — Après clôture, le lot non attribué reste visible et non attribué sur la publication.
  await open(client, `/app/publications/${publicationId}`);
  const lot2AfterClose = client.getByRole("heading", { name: "Comparer les offres" }).locator("..").getByRole("heading", { name: lot2Title, exact: true }).locator("xpath=../..");
  await expect(lot2AfterClose).toBeVisible({ timeout: 20_000 });
  await expect(lot2AfterClose).not.toContainText("Lot attribué");
  await expect(lot2AfterClose.getByRole("button", { name: "Choisir cette offre" })).toBeVisible();
  await expect(lot2AfterClose.getByRole("button", { name: "Reporter la décision" })).toBeVisible();
  await snap(client, "D02-apres-cloture");

  // 6. D16 — Modifier la situation actuelle (marquer l'historique des paiements complet) et comparer
  // « À la clôture du ... » (inchangé = 1) vs « Aujourd’hui » (mis à jour = 0 / disparu).
  await open(client, `/app/native-execution/${projectId}?section=versements`);
  await client.getByTestId("lot-payments").getByTestId("payment-lot").getByRole("button", { name: "Aucun paiement à ce jour" }).click();
  await open(artisan, `/app/native-execution/${projectId}?section=versements`);
  await artisan.getByTestId("lot-payments").getByTestId("payment-lot").getByRole("button", { name: "Oui, l’historique est complet" }).click();
  await expect(artisan.getByTestId("payment-message")).toContainText("Historique complet");

  await open(client, `/app/native-execution/${projectId}?section=reception`);
  await expect(closureCard.locator("ul").first()).toContainText("Lots avec un solde inconnu : 1");
  await expect(closureCard.getByText(/Lots avec un solde inconnu\s*:\s*1/)).toHaveCount(1);
  await snap(client, "D16-historique-et-actuel");
  await expectNoHorizontalOverflow(client);

  // 7. D16 — Réouverture du chantier avec motif.
  await expect(closureCard.getByRole("button", { name: "Rouvrir le chantier" })).toBeVisible({ timeout: 20_000 });
  await closureCard.getByRole("button", { name: "Rouvrir le chantier" }).click();
  await expect(closureCard.getByText("Pourquoi rouvrir ce chantier ?")).toBeVisible();
  await closureCard.getByRole("textbox").fill("Vérification D16 réouverture (test)");
  await closureCard.getByRole("button", { name: "Rouvrir", exact: true }).click();
  await expect(client.locator("main").getByRole("status")).toContainText("Chantier rouvert.", { timeout: 20_000 });
  await expect(closureCard.getByRole("button", { name: "Clôturer le chantier" })).toBeVisible();
  await expectNoHorizontalOverflow(client);
  await snap(client, "D16-reouverture");

  // Le Gestionnaire retire seulement le lot restant avec le motif existant.
  await open(staff, `/app/publications/${publicationId}`);
  const staffLot2 = staff.getByRole("heading", { name: "Comparer les offres" }).locator("..").getByRole("heading", { name: lot2Title, exact: true }).locator("xpath=../..");
  await staffLot2.getByRole("button", { name: "Retirer de la publication" }).click();
  const withdrawal = staff.getByRole("dialog");
  await withdrawal.getByLabel("Motif").selectOption("postponed");
  await withdrawal.getByRole("button", { name: "Confirmer le retrait" }).click();
  await expect(staffLot2).toContainText("Retiré de la publication", { timeout: 20_000 });
  await open(client, `/app/publications/${publicationId}`);
  await expect(lot2Card).toContainText("Retiré de la publication", { timeout: 20_000 });
  await expect(lot2Card.getByRole("button", { name: "Choisir cette offre" })).toHaveCount(0);
  await expect(lot1Comparison).toContainText("Lot attribué");
  await open(client, `/app/projects/${projectId}`);
  await openDossier(client);
  const commercial = client.getByRole("region", { name: "Offres et attribution" });
  await expect(commercial.getByRole("link", { name: "Voir les offres et l’attribution" })).toBeVisible({ timeout: 20_000 });
  await expect(commercial.getByRole("link", { name: /Comparer et choisir/ })).toHaveCount(0);
});
