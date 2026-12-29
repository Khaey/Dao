import { openSettingsTopic } from '../settings-topic';
import type { Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #986 — Recette DEV de l'argent confié à un intermédiaire, sur le chantier fictif « RECETTE 03/11 ».
// L'Admin allume le mode avec un intermédiaire fictif ; dépôt, réception, étape à corriger, puis retour au Client accepté par l'Artisan.
// À la fin, le lot revient au virement direct et le mode est éteint : aucun versement, aucun argent réel, RIB fictif.
const RIB = "10006035183598478831", HOLDER = "TEST — intermédiaire fictif", MODE = "Argent confié à un intermédiaire", STEP = "Étape 1";
async function openPayments(page: Page, projectId: string) {
  await page.goto(`/app/native-execution/${projectId}?section=versements`);
  await waitForContent(page);
  const section = page.getByTestId("lot-payments");
  await section.waitFor();
  await expect(section.getByText("Chargement des versements…")).toHaveCount(0, { timeout: 20_000 });
  return section;
}

test("Argent confié : dépôt, réception, correction, retour au Client et mode éteint", async ({ as, snap }) => {
  test.setTimeout(300_000);
  const client = await as("clientA"), admin = await as("admin");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  const lotTitle = (await (await openPayments(client, projectId)).getByTestId("payment-lot").getAttribute("aria-label"))!.replace("Versements du lot ", "");
  const row = `Voir les versements : ${lotTitle}`;
  const openLot = async (page: Page) => {
    await (await openPayments(page, projectId)).getByRole("row", { name: row, exact: true }).click();
    return page.getByTestId("payment-lot");
  };
  const titulars: Page[] = [];
  for (const role of ["artisanA", "artisanB"] as const) {
    const page = await as(role);
    if (await (await openPayments(page, projectId)).getByRole("row", { name: row, exact: true }).count()) titulars.push(page);
  }
  expect(titulars, "un seul Artisan de recette est titulaire du lot").toHaveLength(1);
  const artisan = titulars[0];
  const says = (page: Page, text: string) => expect(page.getByTestId("payment-message")).toContainText(text);
  const agree = async (rhythm: RegExp, mode: RegExp, steps?: string) => {
    const plan = (await openLot(client)).getByTestId("payment-plan");
    await plan.getByRole("button", { name: /^(Modifier|Modifier ma proposition|Proposer autre chose)$/ }).click();
    await plan.getByRole("radio", { name: rhythm }).check();
    await plan.getByRole("radio", { name: mode }).check();
    if (steps) await client.getByLabel("Nombre d’étapes").fill(steps);
    await plan.getByRole("button", { name: "Proposer à l’Artisan" }).click();
    await says(client, "Proposition envoyée à l’Artisan.");
    const proposal = (await openLot(artisan)).getByTestId("plan-proposal");
    await proposal.getByRole("button", { name: "Accepter", exact: true }).click();
    await says(artisan, "Façon de payer acceptée.");
  };
  const settings = async () => {
    await admin.goto("/app/dao/settings");
    await waitForContent(admin);
    await openSettingsTopic(admin, "Paiement");
    const toggle = admin.getByRole("switch", { name: MODE });
    await expect(admin.getByLabel("Nom affiché")).toBeVisible();
    return toggle;
  };
  const switchMode = async (on: boolean) => {
    const toggle = await settings();
    if (await toggle.getAttribute("aria-checked") === String(on)) return;
    await toggle.click();
    await admin.getByLabel("Motif (obligatoire)").fill("Recette #986 (test)");
    await admin.getByRole("button", { name: "Confirmer", exact: true }).click();
    await expect(toggle).toHaveAttribute("aria-checked", String(on));
  };
  const team = async () => {
    await admin.goto("/app/dao/held-payments");
    await waitForContent(admin);
    await admin.getByRole("row", { name: `Ouvrir : ${STEP}` }).click();
    return admin.getByRole("dialog", { name: "Argent confié" });
  };
  const transfer = async (button: string, message: string) => {
    const panel = await team();
    await panel.getByLabel("Référence du virement").fill("RECETTE-986");
    await panel.getByRole("button", { name: button }).click();
    await expect(admin.getByText(message)).toBeVisible();
  };

  await expect(await settings(), "le mode est éteint au départ").toHaveAttribute("aria-checked", "false");
  if (await admin.getByLabel("Nom affiché").inputValue() !== HOLDER) {
    await admin.getByRole("radio", { name: /^Un prestataire/ }).check();
    await admin.getByLabel("Nom affiché").fill(HOLDER);
    await admin.getByLabel("Titulaire du compte").fill("TEST compte fictif");
    await admin.getByLabel("RIB (20 chiffres)").fill(RIB);
    await admin.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(admin.getByText("Intermédiaire enregistré.")).toBeVisible();
  }

  try {
    await switchMode(true);
    await snap(admin, "reglages-admin");
    await agree(/^Par étape/, /^Argent confié à/, "2");

    const deposit = (await openLot(client)).getByTestId("held-current").first();
    await expect(deposit).toContainText(HOLDER);
    await snap(client, "depot-client");
    await expectNoHorizontalOverflow(client);
    await deposit.getByRole("button", { name: "J’ai déposé l’argent" }).click();
    await says(client, "Dépôt déclaré.");
    await transfer("Argent reçu", "Dépôt confirmé.");

    let card = (await openLot(artisan)).getByTestId("held-current").first();
    await expect(card).toContainText("Vous pouvez commencer.");
    await expect(card).not.toContainText("TEST compte fictif");
    await snap(artisan, "argent-recu-artisan");
    await expectNoHorizontalOverflow(artisan);
    await card.getByRole("button", { name: "Étape terminée" }).click();
    await card.getByLabel("Titulaire du compte").fill("Artisan de recette");
    await card.getByLabel("RIB (20 chiffres)").fill(RIB);
    await card.getByRole("button", { name: "Envoyer pour vérification" }).click();
    await says(artisan, "Étape envoyée à D.A.O.");

    const panel = await team();
    await panel.getByLabel(/^Votre avis/).fill("Photo manquante (recette, test).");
    await snap(admin, "etape-a-verifier-admin");
    await panel.getByRole("button", { name: "À corriger" }).click();
    await expect(admin.getByText("Correction demandée.")).toBeVisible();

    card = (await openLot(client)).getByTestId("held-current").first();
    await expect(card).toContainText("Photo manquante (recette, test).");
  } finally {
    // Quel que soit le point d'arrêt : l'argent fictif est rendu, le lot redevient direct et le mode s'éteint.
    const card = (await openLot(client)).getByTestId("held-current").first();
    if (await card.count()) {
      const withdraw = card.getByRole("button", { name: "Je n’ai pas fait ce virement" }), back = card.getByRole("button", { name: "Demander le retour de l’argent" });
      if (await withdraw.count()) { await withdraw.click(); await says(client, "Déclaration retirée."); }
      else if (await back.count()) {
        await back.click();
        await card.getByLabel(/^Pourquoi demandez-vous/).fill("Fin de recette #986 (test)");
        await card.getByRole("button", { name: "Demander le retour", exact: true }).click();
        await says(client, "Demande envoyée.");
        const answer = (await openLot(artisan)).getByTestId("held-current").first();
        await expect(answer).toContainText("Fin de recette #986 (test)");
        await snap(artisan, "retour-artisan");
        await answer.getByRole("button", { name: "Accepter le retour" }).click();
        await says(artisan, "Retour accepté.");
        await transfer("Argent rendu au Client", "Argent rendu.");
      }
      await agree(/^Par lot/, /^Virement direct/);
    }
    await switchMode(false);
  }

  for (const page of [client, artisan]) {
    const lot = await openLot(page);
    await expect(lot.getByTestId("held-payments")).toHaveCount(0);
    await lot.getByTestId("payment-plan").getByRole("button", { name: /^(Modifier|Proposer)/ }).first().click();
    await expect(lot.getByRole("radio", { name: /^Virement direct/ })).toBeVisible();
    await expect(lot.getByRole("radio", { name: /^Argent confié/ }), "le mode éteint n’est plus proposé").toHaveCount(0);
  }
  await snap(client, "mode-eteint-client");
});
