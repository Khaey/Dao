import type { Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture, syntheticLabel } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #900 — Recette DEV du contrat facultatif, sur le chantier fictif « RECETTE 03/11 ».
// Le Client prépare, l'Artisan dépose un PDF fictif, le Client le conteste puis retire le contrat : le chantier
// redevient « Sans contrat ». Jamais de confirmation (irréversible) ni d'envoi au prestataire de signature (e-mails).

const PDF = Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj
trailer<</Root 1 0 R>>
%%EOF
`);

async function openContract(page: Page, url: string) {
  await page.goto(url);
  await waitForContent(page);
  const panel = page.getByTestId("work-contract");
  await panel.waitFor({ timeout: 20_000 });
  return panel;
}
async function dispute(page: Page) {
  await page.getByRole("button", { name: "Contester" }).click();
  await page.getByLabel("Qu’est-ce qui ne va pas dans ce document ?").fill("Fin de recette #900 (test, ne pas traiter)");
  await page.getByRole("button", { name: "Contester" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("Document contesté");
}
async function withdraw(page: Page) {
  await page.getByRole("button", { name: /^Retirer (ce|le) contrat$/ }).click();
  await page.getByRole("button", { name: "Retirer le contrat", exact: true }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("Contrat retiré");
}

test("Contrat facultatif : préparation, PDF, dépôt, contestation et retrait", async ({ as, snap }, testInfo) => {
  test.setTimeout(300_000); // Trois comptes, dépôt et contrôle du fichier.
  const subject = syntheticLabel("Contrat", testInfo.project.name);
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  await client.goto("/app/contracts");
  await waitForContent(client);
  const link = client.getByRole("grid", { name: "Contrats de travaux" }).getByRole("link", { name: FIXTURES.awarded }).first();
  await expect(link).toBeVisible({ timeout: 20_000 });
  await snap(client, "contrats-liste-client");
  await expectNoHorizontalOverflow(client);
  const url = (await link.getAttribute("href"))!;
  expect(url).toMatch(/^\/app\/awards\/[0-9a-f-]{36}\/contrat$/);

  // Reste d'une recette interrompue : le retirer avant de commencer.
  await openContract(client, url);
  if (await client.getByRole("button", { name: "Contester" }).count()) { await dispute(client); await openContract(client, url); }
  if (await client.getByRole("button", { name: /^Retirer (ce|le) contrat$/ }).count()) { await withdraw(client); await openContract(client, url); }
  await snap(client, "contrat-sans-contrat-client");
  await client.getByLabel("Conditions particulières (facultatif)").fill(subject);
  await client.getByRole("button", { name: "Préparer le contrat" }).click();
  await expect(client.locator("main").getByRole("status")).toContainText("Contrat préparé");
  await expect(client.getByTestId("sign-paper")).toBeVisible();
  await expect(client.getByTestId("sign-online")).toBeVisible();
  await snap(client, "contrat-prepare-client");
  await expectNoHorizontalOverflow(client);
  const download = client.waitForEvent("download");
  await client.getByRole("button", { name: "Télécharger le PDF" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);

  // Seul l'Artisan titulaire voit ce contrat dans sa liste.
  const holders: Page[] = [];
  for (const role of ["artisanA", "artisanB"] as const) {
    const page = await as(role);
    await page.goto("/app/contracts");
    await waitForContent(page);
    await expect(page.getByText(/Chargement/)).toHaveCount(0, { timeout: 20_000 });
    if (await page.locator(`a[href="${url}"]`).count()) holders.push(page);
  }
  expect(holders, "un seul Artisan de recette est titulaire").toHaveLength(1);
  const artisan = holders[0];
  await artisan.goto("/app/notifications");
  await waitForContent(artisan);
  await expect(artisan.getByText("Contrat de travaux à lire").first()).toBeVisible({ timeout: 20_000 });

  await expect(await openContract(artisan, url)).toContainText(subject);
  await artisan.getByLabel("Déposer le contrat signé").setInputFiles({ name: "contrat-recette.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(artisan.locator("main").getByRole("status")).toContainText("Document déposé", { timeout: 30_000 });
  await expect(artisan.getByRole("button", { name: "Confirmer ce document" })).toHaveCount(0);
  await snap(artisan, "contrat-depose-artisan");
  await expectNoHorizontalOverflow(artisan);

  // Le document s'ouvre au Client après le contrôle du fichier ; la confirmation n'est proposée qu'ensuite.
  await expect(async () => {
    await openContract(client, url);
    await expect(client.getByRole("button", { name: "Confirmer ce document" })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000, intervals: [3_000, 10_000] });
  await expect(client.getByRole("button", { name: "Document signé" })).toBeVisible();
  await snap(client, "contrat-a-confirmer-client");
  await dispute(client);

  await expect(await openContract(artisan, url)).toContainText("Fin de recette #900");
  await openContract(client, url);
  await withdraw(client);
  await expect(client.getByRole("button", { name: "Préparer le contrat" })).toBeVisible();

  // Sans contrat, le chantier continue : le suivi s'ouvre normalement.
  await client.goto(`/app/native-execution/${projectId}`);
  await waitForContent(client);
});
