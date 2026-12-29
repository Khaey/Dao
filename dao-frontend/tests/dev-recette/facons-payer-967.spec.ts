import { openSettingsTopic } from '../settings-topic';
import type { Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture, syntheticLabel } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #967 — Recette DEV des façons de payer, sur le chantier fictif « RECETTE 03/11 ».
// Le Client propose des étapes vérifiées par D.A.O., l'Artisan accepte et demande 1 TND, l'Admin demande une correction puis vérifie.
// La demande est refusée et le lot revient au virement direct, en une fois : aucun versement, aucun montant changé, RIB fictif.
const RIB = "10006035183598478831";
async function openPayments(page: Page, projectId: string) {
  await page.goto(`/app/native-execution/${projectId}?section=versements`);
  await waitForContent(page);
  const section = page.getByTestId("lot-payments");
  await section.waitFor();
  await expect(section.getByText("Chargement des versements…")).toHaveCount(0, { timeout: 20_000 });
  return section;
}

test("Façons de payer : étapes vérifiées, demande, avis de D.A.O. et retour au virement direct", async ({ as, snap }, testInfo) => {
  test.setTimeout(240_000);
  const subject = syntheticLabel("Étape", testInfo.project.name);
  const client = await as("clientA"), admin = await as("admin");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  const lotTitle = (await (await openPayments(client, projectId)).getByTestId("payment-lot").getAttribute("aria-label"))!.replace("Versements du lot ", "");
  const row = `Voir les versements : ${lotTitle}`;
  const openLot = async (page: Page) => {
    await (await openPayments(page, projectId)).getByRole("row", { name: row, exact: true }).click();
    return page.getByTestId("payment-lot");
  };
  const holders: Page[] = [];
  for (const role of ["artisanA", "artisanB"] as const) {
    const page = await as(role);
    if (await (await openPayments(page, projectId)).getByRole("row", { name: row, exact: true }).count()) holders.push(page);
  }
  expect(holders, "un seul Artisan de recette est titulaire du lot").toHaveLength(1);
  const artisan = holders[0];
  const agree = async (rhythm: RegExp, mode: RegExp, prepare?: (page: Page) => Promise<void>) => {
    const plan = (await openLot(client)).getByTestId("payment-plan");
    await plan.getByRole("button", { name: /^(Modifier|Modifier ma proposition|Proposer autre chose)$/ }).click();
    await plan.getByRole("radio", { name: rhythm }).check();
    await plan.getByRole("radio", { name: mode }).check();
    await prepare?.(client);
    await plan.getByRole("button", { name: "Proposer à l’Artisan" }).click();
    await expect(client.getByTestId("payment-message")).toContainText("Proposition envoyée à l’Artisan.");
    const proposal = (await openLot(artisan)).getByTestId("plan-proposal");
    await expect(proposal).toContainText("Proposition du Client");
    await snap(artisan, `proposition-${prepare ? "etapes" : "retour"}-artisan`);
    await proposal.getByRole("button", { name: "Accepter", exact: true }).click();
    await expect(artisan.getByTestId("payment-message")).toContainText("Façon de payer acceptée.");
  };
  const queue = async () => {
    await admin.goto("/app/dao/payment-checks");
    await waitForContent(admin);
    await admin.getByRole("row", { name: `Vérifier : ${subject}` }).click();
    return admin.getByRole("dialog", { name: "Étape à vérifier" });
  };

  await agree(/^Par étape/, /^Virement après vérification/, async page => {
    await page.getByLabel("Nombre d’étapes").fill("2");
    await expect(page.getByTestId("plan-preview").getByRole("listitem")).toHaveCount(2);
    await snap(page, "choix-client");
    await expectNoHorizontalOverflow(page);
  });

  try {
    let lot = await openLot(artisan);
    await lot.getByRole("button", { name: "Demander : Étape 1" }).click();
    const form = lot.getByTestId("payment-request-form");
    await form.getByLabel("Pour quels travaux ?").fill(subject);
    await form.getByLabel("Montant demandé (TND)").fill("1");
    await form.getByLabel("Titulaire du compte").fill("Artisan de recette");
    await form.getByLabel("RIB (20 chiffres)").fill(RIB);
    await form.getByRole("button", { name: "Envoyer la demande" }).click();
    await expect(artisan.getByTestId("payment-message")).toContainText("qui contrôle l’étape");

    let card = (await openLot(client)).getByTestId("payment-request").filter({ hasText: subject });
    await expect(card).toContainText("Attendez son avis avant de payer.");
    await expect(card.getByRole("button", { name: "Payer sans attendre" })).toBeVisible();
    await snap(client, "attente-avis-client");

    let panel = await queue();
    await snap(admin, "etape-a-verifier-admin");
    await panel.getByLabel(/^Votre avis/).fill("Photo manquante (recette, test).");
    await panel.getByRole("button", { name: "À corriger" }).click();
    await expect(admin.getByText("Correction demandée. L’Artisan est prévenu.")).toBeVisible();

    card = (await openLot(artisan)).getByTestId("payment-request").filter({ hasText: subject });
    await expect(card).toContainText("Photo manquante (recette, test).");
    await card.getByRole("button", { name: "J’ai corrigé, revérifier" }).click();
    await expect(artisan.getByTestId("payment-message")).toContainText("Étape renvoyée à D.A.O.");

    panel = await queue();
    await panel.getByRole("button", { name: "Étape vérifiée" }).click();
    await expect(admin.getByText("Étape vérifiée. Le Client et l’Artisan sont prévenus.")).toBeVisible();

    card = (await openLot(client)).getByTestId("payment-request").filter({ hasText: subject });
    await expect(card).toContainText("Étape vérifiée par l’équipe D.A.O.");
    await expect(card.getByRole("button", { name: "J’ai fait le virement" })).toBeVisible();
    await snap(client, "etape-verifiee-client");
    await expectNoHorizontalOverflow(client);
  } finally {
    const card = (await openLot(client)).getByTestId("payment-request").filter({ hasText: subject });
    if (await card.count()) {
      await card.getByRole("button", { name: "Refuser", exact: true }).click();
      await card.getByLabel("Pourquoi refusez-vous cette demande ?").fill("Fin de recette #967 (test, ne pas traiter)");
      await card.getByRole("button", { name: "Refuser la demande" }).click();
      await expect(client.getByTestId("payment-message")).toContainText("Demande refusée");
    }
    await agree(/^Par lot/, /^Virement direct/);
  }

  await admin.goto("/app/dao/settings");
  await waitForContent(admin);
  await openSettingsTopic(admin, "Paiement");
  await expect(admin.getByRole("switch", { name: "Argent confié à un intermédiaire" })).toHaveAttribute("aria-checked", "false");
  await snap(admin, "reglages-paiement-admin");
});
