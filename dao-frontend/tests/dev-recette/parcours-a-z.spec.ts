import type { Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { syntheticLabel } from "./transaction-fixtures";

// #915 — Recette DEV du parcours entier, sur un chantier neuf créé par la recette :
// création, envoi, revue, publication, offre, attribution, conditions, travaux, versement confirmé, réception, clôture.
// Chaque passage laisse un chantier fictif clôturé, au titre RECETTE. À lancer à la main uniquement.
test.use({ actionTimeout: 20_000, navigationTimeout: 45_000 });

const PRICE = "2 100";

test("De A à Z : un chantier neuf, de la création à la clôture", async ({ as, snap }, testInfo) => {
  test.setTimeout(600_000);
  const title = syntheticLabel("Refaire la salle de bain", testInfo.project.name);
  let step = 0;
  const show = async (page: Page, name: string) => {
    await expectNoHorizontalOverflow(page);
    await snap(page, `az-${String(++step).padStart(2, "0")}-${name}`);
  };
  const open = async (page: Page, url: string) => { await page.goto(url); await waitForContent(page); };

  // 1. Le Client crée son chantier en un écran.
  const client = await as("clientA");
  await open(client, "/app/projects/new");
  await client.getByTestId("entry-marketplace").click();
  await client.getByLabel("Quels travaux voulez-vous faire ?").fill(title);
  await client.context().grantPermissions(["geolocation"]);
  await client.context().setGeolocation({ latitude: 35.869, longitude: 10.565 });
  await client.getByRole("button", { name: "Utiliser ma position" }).click();
  await expect(client.getByTestId("chosen-place")).toContainText("Akouda, Sousse", { timeout: 20_000 });
  await show(client, "client-cree");
  await client.getByRole("button", { name: "Créer mon chantier" }).click();
  await expect(client).toHaveURL(/\/app\/projects\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const projectId = /projects\/([0-9a-f-]{36})/.exec(client.url())![1];
  await waitForContent(client);
  await show(client, "client-chantier-cree");

  // 2. Il envoie son dossier.
  await open(client, `/app/projects/${projectId}/review`);
  await show(client, "client-relit");
  await client.getByRole("button", { name: "Envoyer mon dossier" }).click();
  await expect(client).toHaveURL(new RegExp(`/app/projects/${projectId}$`), { timeout: 30_000 });
  await waitForContent(client);
  await expect(client.getByRole("heading", { name: title }).first()).toBeVisible({ timeout: 20_000 });
  await show(client, "client-dossier-envoye");

  // 3. D.A.O. relit et publie.
  const staff = await as("admin");
  await open(staff, "/app/dao/review");
  const row = staff.getByRole("grid", { name: "Revues en attente" }).getByRole("row").filter({ hasText: title }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.click();
  const heading = staff.getByRole("heading", { name: title, exact: true });
  const card = heading.first().locator("xpath=../../..");
  await card.getByRole("button", { name: "Passer en revue DAO" }).click();
  await expect(card.getByText("Revue DAO", { exact: true })).toBeVisible();
  await show(staff, "dao-relit");
  await card.getByRole("button", { name: "Approuver" }).click();
  await expect(heading).toHaveCount(0);
  await open(staff, `/app/dao/publications/new?project_id=${projectId}`);
  await expect(staff.getByRole("button", { name: "Publier le DAO" })).toBeEnabled();
  await show(staff, "dao-publie");
  await staff.getByRole("button", { name: "Publier le DAO" }).click();
  await expect(staff).toHaveURL(/\/app\/publications\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const publicationId = /publications\/([0-9a-f-]{36})/.exec(staff.url())![1];

  // 4. L'Artisan envoie son prix.
  const artisan = await as("artisanA");
  await open(artisan, `/app/artisan/publications/${publicationId}`);
  await artisan.getByLabel("Prix proposé (TND)").fill("2100");
  await artisan.getByLabel("Délai (jours)").fill("6");
  await artisan.getByLabel("Proposition technique / inclusions").fill("Dépose, étanchéité, carrelage et raccordements (test).");
  await show(artisan, "artisan-prix");
  await artisan.getByRole("button", { name: "Soumettre l’offre" }).click();
  await expect(artisan.getByRole("heading", { name: "Offre envoyée" })).toBeVisible();
  await show(artisan, "artisan-offre-envoyee");

  // 5. Le Client choisit l'Artisan.
  await open(client, `/app/publications/${publicationId}#offres`);
  const comparison = client.getByRole("heading", { name: "Comparer et attribuer les offres" }).locator("..");
  await expect(comparison.getByRole("button", { name: "Attribuer cette offre" })).toBeVisible();
  await show(client, "client-compare");
  await comparison.getByRole("button", { name: "Attribuer cette offre" }).click();
  await comparison.getByRole("button", { name: "Confirmer l’attribution" }).click();
  await expect(comparison.getByText("Lot attribué", { exact: true })).toBeVisible();
  await show(client, "client-artisan-choisi");

  // 6. Conditions convenues (facultatives) : même version acceptée par les deux.
  await comparison.getByRole("link", { name: "Conditions et calendrier" }).click();
  await expect(client).toHaveURL(/\/app\/awards\/[0-9a-f-]{36}\/conditions/);
  const conditions = client.url();
  await client.getByRole("button", { name: "Proposer des conditions" }).click();
  await client.getByLabel("Date de début souhaitée").fill(new Date().toISOString().slice(0, 10));
  await client.getByLabel("Durée des travaux (jours)").fill("6");
  await client.getByLabel("Modalité de paiement de référence").selectOption("lot_end");
  await client.getByRole("button", { name: "Relire avant envoi" }).click();
  await show(client, "client-conditions");
  await client.getByRole("button", { name: "Envoyer à l’Artisan" }).click();
  await client.getByRole("button", { name: "Accepter la version 1" }).click();
  await client.getByRole("button", { name: "Confirmer mon accord" }).click();
  await expect(client.getByText("En attente de l’accord de l’Artisan", { exact: true })).toBeVisible();
  await open(artisan, conditions);
  await artisan.getByRole("button", { name: "Accepter la version 1" }).click();
  await artisan.getByRole("button", { name: "Confirmer mon accord" }).click();
  await expect(artisan.getByRole("heading", { name: "Le Client et l’Artisan ont accepté la version 1" })).toBeVisible();
  await show(artisan, "artisan-conditions-acceptees");

  // 7. L'Artisan note ses travaux, terminés.
  await open(artisan, `/app/native-execution/${projectId}?section=journal`);
  const work = artisan.locator("details").filter({ hasText: "Consigner une intervention" });
  await work.locator("summary").first().click();
  await work.getByLabel("Rapport court").fill("Salle de bain terminée et nettoyée (test).");
  await work.getByLabel(/^Progression après intervention/).fill("100");
  await show(artisan, "artisan-travaux");
  await work.getByRole("button", { name: "Ajouter l’intervention" }).click();
  await expect(artisan.getByRole("status").filter({ hasText: "Intervention ajoutée" })).toBeVisible();
  // Régression : ce pourcentage doit se lire chez le Client, sans deuxième saisie de l'Artisan.
  await open(client, `/app/projects/${projectId}`);
  await expect(client.getByRole("img", { name: "Avancement global 100 %" })).toBeVisible({ timeout: 20_000 });
  await show(client, "client-suit-travaux");

  // 8. Le Client déclare son versement, l'Artisan confirme l'avoir reçu.
  const payments = async (page: Page) => {
    await open(page, `/app/native-execution/${projectId}?section=versements`);
    const lot = page.getByTestId("lot-payments").getByTestId("payment-lot");
    await expect(lot).toBeVisible({ timeout: 20_000 });
    return lot;
  };
  let lot = await payments(client);
  await lot.getByRole("button", { name: "Déclarer un versement" }).click();
  const form = lot.getByTestId("payment-form");
  await form.getByLabel("Montant versé (TND)").fill(PRICE);
  await form.getByLabel("Date du versement").fill(new Date().toISOString().slice(0, 10));
  await show(client, "client-versement");
  await form.getByRole("button", { name: "Déclarer", exact: true }).click();
  await expect(client.getByTestId("payment-message")).toContainText("après la confirmation de l’Artisan");
  lot = await payments(artisan);
  await lot.getByRole("row", { name: /^Ouvrir le versement/ }).first().click();
  const received = artisan.getByRole("dialog", { name: "Détail du versement" });
  await expect(received.getByRole("button", { name: "J’ai reçu ce montant" })).toBeVisible();
  await show(artisan, "artisan-versement-a-confirmer");
  await received.getByRole("button", { name: "J’ai reçu ce montant" }).click();
  await expect(artisan.getByTestId("payment-message")).toContainText("Réception confirmée");
  lot = await payments(client);
  await lot.getByRole("button", { name: "Tous les versements sont saisis" }).click();
  await expect(lot.getByRole("button", { name: "Tous les versements sont saisis" })).toHaveCount(0);
  lot = await payments(artisan);
  await lot.getByRole("button", { name: "Oui, l’historique est complet" }).click();
  await expect(artisan.getByTestId("payment-message")).toContainText("Historique complet");
  lot = await payments(client);
  await expect(lot.getByTestId("payment-reconciliation")).toContainText(/Solde du contrat\s*0\sTND/);
  await show(client, "client-tout-est-paye");

  // 9. Réception : procès-verbal demandé par le Client, envoyé par l'Artisan, accepté par le Client.
  const reception = async (page: Page) => {
    await open(page, `/app/native-execution/${projectId}?section=reception`);
    await expect(page.getByTestId("project-reception")).toBeVisible({ timeout: 20_000 });
  };
  await reception(client);
  await client.getByLabel("Procès-verbal obligatoire").click();
  await expect(client.getByLabel("Exemplaire signé obligatoire")).toBeVisible();
  await expect(client.getByRole("button", { name: "Clôturer le chantier" })).toBeDisabled();
  await reception(artisan);
  let report = artisan.getByTestId("lot-reception");
  await report.getByRole("button", { name: "Ajouter une garantie" }).click();
  await report.getByLabel("Travaux garantis").fill("Étanchéité de la douche");
  await report.getByLabel("Mois").fill("12");
  await show(artisan, "artisan-proces-verbal");
  await report.getByRole("button", { name: "Envoyer le procès-verbal" }).click();
  await expect(artisan.locator("main").getByRole("status")).toContainText("Le Client doit maintenant");
  await reception(client);
  report = client.getByTestId("lot-reception");
  await expect(report.getByRole("button", { name: "Accepter la réception" })).toBeVisible();
  await show(client, "client-recoit");
  await report.getByRole("button", { name: "Accepter la réception" }).click();
  await expect(client.locator("main").getByRole("status")).toContainText("Réception acceptée par les deux parties");

  // 10. Clôture : plus aucun point ouvert, aucune explication demandée.
  await show(client, "client-pret-a-cloturer");
  await client.getByRole("button", { name: "Clôturer le chantier" }).click();
  await expect(client.getByTestId("project-closed")).toContainText("Chantier clôturé");
  await show(client, "client-cloture");
  await reception(artisan);
  await expect(artisan.getByTestId("project-closed")).toContainText("Chantier clôturé");
  await open(client, `/app/projects/${projectId}`);
  const hero = client.getByTestId("project-hero");
  await expect(hero).toContainText("Terminé", { timeout: 20_000 });
  await expect(hero).toContainText("Chantier clôturé");
  await show(client, "client-chantier-termine");
});
