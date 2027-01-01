import type { Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture, syntheticLabel } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #911 — Recette DEV de la réception, sur le chantier fictif « RECETTE 03/11 » du Client A.
// Le procès-verbal est contesté puis retiré, et le choix du Client remis à « rien n'est demandé » : le chantier peut resservir.
// Accord et clôture ne sont pas joués ici (ils resteraient dans l'historique) : base simulée et Supabase jetable les prouvent.
async function openReception(page: Page, projectId: string) {
  await page.goto(`/app/native-execution/${projectId}?section=reception`);
  await waitForContent(page);
  const ready = page.getByTestId("project-reception");
  // L'absence instantanée du texte de chargement ne prouve pas que le
  // composant a monté. Attendre la réponse autorisée OU le refus explicite.
  await expect(ready.or(page.getByText("La réception est réservée au Client", { exact: false }))).toBeVisible({ timeout: 20_000 });
  return ready;
}

test("Réception : rien par défaut, choix du Client, contestation, retrait et refus d’un tiers", async ({ as, snap }, testInfo) => {
  const note = syntheticLabel("Réception", testInfo.project.name);
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  let section = await openReception(client, projectId);
  const required = client.getByLabel("Procès-verbal obligatoire");
  if (await required.isChecked()) { await required.click(); await expect(required).not.toBeChecked(); } // reste d'une recette interrompue
  await expect(section.getByRole("button", { name: "Envoyer le procès-verbal" })).toHaveCount(0);
  await snap(client, "reception-non-demandee-client");
  await expectNoHorizontalOverflow(client);
  await required.click();
  await expect(client.getByLabel("Exemplaire signé obligatoire")).toBeVisible();
  await expect(required).toBeChecked();
  await expect(required).toBeEnabled();

  try {
    // Un Artisan titulaire prépare le procès-verbal de son lot.
    let artisan: Page | null = null; let lot = "";
    for (const role of ["artisanA", "artisanB"] as const) {
      const page = await as(role);
      const reception = await openReception(page, projectId);
      if (!await reception.isVisible()) continue; // refus explicite, pas de course de chargement
      await expect(page.getByTestId("reception-rule")).toContainText("Le Client demande un procès-verbal");
      const card = page.getByTestId("lot-reception");
      const prepare = reception.getByRole("row", { name: /Voir la réception/ }).filter({ hasText: "À préparer" });
      if (await prepare.count()) await prepare.first().click();
      if (!await card.count()) continue;
      await expect(card).toBeVisible();
      const leftover = card.getByRole("button", { name: "Retirer", exact: true });
      if (await leftover.count()) { await leftover.click(); await card.getByRole("button", { name: "Retirer", exact: true }).click(); await expect(page.locator("main").getByRole("status")).toContainText("Procès-verbal retiré"); }
      const send = card.getByRole("button", { name: "Envoyer le procès-verbal" });
      if (await card.getByText("À préparer", { exact: true }).count()) await expect(send).toBeVisible();
      if (!await send.count()) continue;
      artisan = page; lot = (await card.getByRole("heading", { level: 2 }).innerText()).split("\n")[0].trim(); break;
    }
    expect(artisan, "un Artisan de recette peut préparer un procès-verbal").not.toBeNull();
    const card = artisan!.getByTestId("lot-reception");
    await card.getByRole("button", { name: "Ajouter une garantie" }).click();
    await card.getByLabel("Travaux garantis").fill("Étanchéité (test)");
    await card.getByLabel("Mois").fill("12");
    await card.getByLabel("Remarques (facultatif)").fill(note);
    await card.getByRole("button", { name: "Envoyer le procès-verbal" }).click();
    await expect(artisan!.locator("main").getByRole("status")).toContainText("Le Client doit maintenant");
    await expect(card.getByRole("button", { name: "Accepter la réception" })).toHaveCount(0);

    section = await openReception(client, projectId);
    await section.getByRole("row", { name: `Voir la réception : ${lot}`, exact: true }).click();
    const report = client.getByTestId("lot-reception");
    await expect(report).toContainText(note);
    await expect(report.getByRole("button", { name: "Accepter la réception" })).toBeVisible();
    await expect(client.getByRole("button", { name: "Clôturer le chantier" })).toBeDisabled();
    const download = client.waitForEvent("download");
    await report.getByRole("button", { name: "Lire le PDF" }).click();
    expect((await download).suggestedFilename()).toMatch(/^reception-pv-\w+\.pdf$/);
    await snap(client, "reception-a-repondre-client");
    await expectNoHorizontalOverflow(client);
    await report.getByRole("button", { name: "Contester" }).click();
    await report.getByLabel("Qu’est-ce qui ne va pas dans ce procès-verbal ?").fill("Fin de recette #911 (test, ne pas traiter)");
    await report.getByRole("button", { name: "Contester" }).click();
    await expect(client.locator("main").getByRole("status")).toContainText("Procès-verbal contesté");

    await openReception(artisan!, projectId);
    await expect(card).toContainText("Fin de recette #911");
    await snap(artisan!, "reception-contestee-artisan");
    await expectNoHorizontalOverflow(artisan!);
    await card.getByRole("button", { name: "Retirer", exact: true }).click();
    await card.getByRole("button", { name: "Retirer", exact: true }).click();
    await expect(artisan!.locator("main").getByRole("status")).toContainText("Procès-verbal retiré");
  } finally {
    await openReception(client, projectId);
    if (await required.isChecked()) await required.click();
    await expect(required).not.toBeChecked();
  }

  const stranger = await as("clientB");
  await stranger.goto(`/app/native-execution/${projectId}?section=reception`);
  await waitForContent(stranger);
  await expect(stranger.locator("main")).toContainText("La réception est réservée au Client", { timeout: 20_000 });
  await expect(stranger.locator("main")).not.toContainText("TND");
});
