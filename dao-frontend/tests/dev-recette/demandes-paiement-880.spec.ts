import type { Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture, syntheticLabel } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #880 — Recette DEV d'une demande de paiement, sur le chantier fictif « RECETTE 03/11 ».
// L'Artisan demande 1 TND, le Client déclare son virement puis le retire et refuse la demande :
// aucun montant du lot ne change et l'historique reste. RIB fictif ; aucun mouvement d'argent.

const RIB = "10006035183598478831";
async function openPayments(page: Page, projectId: string) {
  await page.goto(`/app/native-execution/${projectId}?section=versements`);
  await waitForContent(page);
  const section = page.getByTestId("lot-payments");
  await section.waitFor();
  await expect(section.getByText("Chargement des versements…")).toHaveCount(0, { timeout: 20_000 });
  return section;
}

test("Demande de paiement : envoi, RIB, virement déclaré, retrait et refus", async ({ as, snap }, testInfo) => {
  const subject = syntheticLabel("Demande", testInfo.project.name);
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  const lotTitle = (await (await openPayments(client, projectId)).getByTestId("payment-lot").getAttribute("aria-label"))!.replace("Versements du lot ", "");
  const row = `Voir les versements : ${lotTitle}`;
  const openLot = async (page: Page) => {
    const own = await openPayments(page, projectId);
    await own.getByRole("row", { name: row, exact: true }).click();
    return own.getByTestId("payment-lot");
  };
  const holders: Page[] = [];
  for (const role of ["artisanA", "artisanB"] as const) {
    const page = await as(role);
    if (await (await openPayments(page, projectId)).getByRole("row", { name: row, exact: true }).count()) holders.push(page);
  }
  expect(holders, "un seul Artisan de recette est titulaire du lot").toHaveLength(1);
  const artisan = holders[0];

  let lot = await openLot(artisan);
  await lot.getByRole("button", { name: "Demander un paiement" }).click();
  const form = lot.getByTestId("payment-request-form");
  await form.getByLabel("Pour quels travaux ?").fill(subject);
  await form.getByLabel("Montant demandé (TND)").fill("1");
  await form.getByLabel("Titulaire du compte").fill("Artisan de recette");
  await form.getByLabel("RIB (20 chiffres)").fill("10006035183598478832");
  await expect(form.getByRole("button", { name: "Envoyer la demande" })).toBeDisabled();
  await form.getByLabel("RIB (20 chiffres)").fill(RIB);
  await form.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(artisan.getByTestId("payment-message")).toContainText("Demande envoyée au Client");
  await snap(artisan, "demande-envoyee-artisan");
  await expectNoHorizontalOverflow(artisan);

  lot = await openLot(client);
  const card = lot.getByTestId("payment-request").filter({ hasText: subject });
  await expect(card).toContainText("À payer");
  await expect(card).toContainText("10 006 0351835984788 31");
  await expect(card.getByTestId("lot-validation")).toContainText(/Lot (validé|pas encore validé)/);
  await snap(client, "demande-a-payer-client");
  await expectNoHorizontalOverflow(client);

  await card.getByRole("button", { name: "J’ai fait le virement" }).click();
  const declare = lot.getByTestId("payment-form");
  await expect(declare.getByLabel("Montant versé (TND)")).toHaveValue("1");
  await declare.getByLabel("Date du versement").fill("2026-12-01");
  await declare.getByLabel(/^Note/).fill(subject);
  await declare.getByRole("button", { name: "Déclarer", exact: true }).click();
  await expect(card).toContainText("Paiement à confirmer");

  // Retrait de la déclaration : la demande redevient à payer, puis le Client la refuse.
  const rows = lot.getByRole("grid").getByRole("row", { name: /^Ouvrir le versement/ }).filter({ hasText: "À confirmer" });
  const panel = client.getByRole("dialog", { name: "Détail du versement" });
  for (let i = 0; i < await rows.count(); i++) {
    await rows.nth(i).click();
    if (await panel.getByText(subject, { exact: true }).count()) break;
    await panel.getByRole("button", { name: "Fermer" }).click();
  }
  await panel.getByRole("button", { name: "Retirer", exact: true }).click();
  await panel.getByLabel("Pourquoi retirez-vous cette déclaration ?").fill("Fin de recette #880 (test)");
  await panel.getByRole("button", { name: "Retirer", exact: true }).click();
  await expect(client.getByTestId("payment-message")).toContainText("Déclaration retirée");
  lot = await openLot(client);
  await expect(card).toContainText("À payer");
  await card.getByRole("button", { name: "Refuser" }).click();
  await card.getByLabel("Pourquoi refusez-vous cette demande ?").fill("Fin de recette #880 (test, ne pas traiter)");
  await card.getByRole("button", { name: "Refuser la demande" }).click();
  await expect(client.getByTestId("payment-message")).toContainText("Demande refusée");

  // Demande terminée : motif visible par l'Artisan, RIB de cette demande masqué.
  lot = await openLot(artisan);
  await lot.getByText(/^Demandes terminées/).click();
  const closed = lot.getByRole("listitem").filter({ hasText: subject });
  await expect(closed).toContainText("Refusée");
  await expect(closed).toContainText("Fin de recette #880");
  await expect(closed).not.toContainText("0351835984788");
});
