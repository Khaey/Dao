import type { Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// Recette DEV du contrat à trois signatures, sur le chantier fictif « RECETTE 03/11 ».
// L'Admin coche un compte signataire fictif ; Client et Artisan signent, D.A.O. demande une correction, puis le contrat est retiré.
// Jamais de signature finale : elle est définitive. Un vrai signataire déjà en place n'est jamais remplacé.
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const NAME = "TEST Signataire fictif", REASON = "Fin de recette (test, ne pas traiter)";
const status = (page: Page) => page.locator("main").getByRole("status");

async function openContract(page: Page, url: string) {
  await page.goto(url);
  await waitForContent(page);
  await page.getByTestId("work-contract").waitFor({ timeout: 20_000 });
}
async function withdraw(page: Page) {
  await page.getByRole("button", { name: /^Retirer (ce|le) contrat$/ }).click();
  await page.getByRole("button", { name: "Retirer le contrat", exact: true }).click();
  await expect(status(page)).toContainText("Contrat retiré");
}
async function openSigner(admin: Page, email: string) {
  await admin.goto("/app/dao/users");
  await waitForContent(admin);
  await admin.getByRole("textbox", { name: /^Rechercher / }).fill(email);
  await admin.getByRole("textbox", { name: /^Rechercher / }).press("Enter");
  await admin.getByRole("grid").getByRole("button").filter({ hasText: email }).first().click();
  await expect(admin.getByRole("dialog", { name: "Dossier du compte" })).toContainText(email);
  const form = admin.getByTestId("dao-signer");
  await expect(form.getByRole("checkbox")).toBeVisible({ timeout: 20_000 });
  return form;
}

test("Contrat à trois : signataire coché, deux signatures, correction demandée, retrait", async ({ as, snap }) => {
  test.setTimeout(300_000);
  const client = await as("clientA"), admin = await as("admin");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  expect(projectId).toBeTruthy();
  const email = process.env.DAO_RECETTE_ADMIN_EMAIL!.trim();

  await admin.goto("/app/dao/contracts");
  await waitForContent(admin);
  await expect(admin.getByText(/Signataire de D\.A\.O\.|Aucun compte signataire/)).toBeVisible({ timeout: 20_000 });
  const real = await admin.getByText("Signataire de D.A.O.").count() > 0 && await admin.getByText(NAME).count() === 0;
  test.skip(real, "Un vrai signataire est en place : la recette ne le remplace pas.");

  const form = await openSigner(admin, email);
  const tick = form.getByRole("checkbox");
  if (!await tick.isChecked()) {
    await tick.check();
    for (const [label, value] of [["Nom et prénom", NAME], ["Fonction", "Gérant"], ["Société", "Société fictive de recette"], ["Matricule fiscal", "0000000/T"], ["Adresse de la société", "1 rue fictive, Tunis"]])
      await form.getByLabel(label, { exact: true }).fill(value);
    await form.getByRole("button", { name: "Enregistrer le signataire" }).click();
    await expect(form.getByRole("status")).toContainText("Compte signataire enregistré");
  }
  // Les captures du dépôt public se téléchargent : l'adresse du compte n'y paraît pas.
  await admin.evaluate(address => {
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) texts.currentNode.nodeValue = texts.currentNode.nodeValue!.replaceAll(address, "compte de test");
    document.querySelectorAll("input").forEach(input => { if (input.value === address) input.style.visibility = "hidden"; });
  }, email);
  await snap(admin, "signataire-admin");

  await client.goto("/app/contracts");
  await waitForContent(client);
  const link = client.getByRole("grid", { name: "Contrats de travaux" }).getByRole("link", { name: FIXTURES.awarded }).first();
  await expect(link).toBeVisible({ timeout: 20_000 });
  const url = (await link.getAttribute("href"))!;
  await openContract(client, url);
  if (await client.getByRole("button", { name: /^Retirer (ce|le) contrat$/ }).count()) { await withdraw(client); await openContract(client, url); }
  await expect(client.getByLabel(/Client, Artisan et D\.A\.O\./)).toBeChecked();
  await snap(client, "contrat-trois-choix-client");
  await client.getByRole("button", { name: "Préparer le contrat" }).click();
  await expect(status(client)).toContainText("Contrat préparé");
  await expect(client.getByTestId("signatures")).toContainText("Signe en dernier");
  const download = client.waitForEvent("download");
  await client.getByRole("button", { name: "Télécharger le PDF" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);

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
  await openContract(artisan, url);
  await artisan.getByLabel("Déposer le contrat signé").setInputFiles({ name: "contrat-recette.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(status(artisan)).toContainText("Document déposé", { timeout: 30_000 });
  await openContract(client, url);
  await client.getByRole("button", { name: "Confirmer ce document" }).click();
  await expect(client.getByTestId("signatures")).toContainText("Vérification", { timeout: 20_000 });
  await snap(client, "contrat-trois-chez-dao-client");
  await expectNoHorizontalOverflow(client);

  await admin.goto("/app/dao/contracts");
  await waitForContent(admin);
  await admin.getByRole("grid", { name: "Contrats à signer" }).getByText(FIXTURES.awarded).first().click();
  const panel = admin.getByRole("dialog");
  await expect(panel.getByLabel("Signer et déposer")).toBeDisabled();
  for (const box of await panel.getByRole("checkbox").all()) await box.check();
  await expect(panel.getByLabel("Signer et déposer")).toBeEnabled();
  await snap(admin, "contrat-trois-verification-equipe");
  await panel.getByRole("button", { name: "À corriger" }).click();
  await panel.getByLabel("Que faut-il corriger ?").fill(REASON);
  await panel.getByRole("button", { name: "Demander la correction" }).click();
  await expect(status(admin)).toContainText("Correction demandée");

  await openContract(artisan, url);
  await expect(artisan.getByTestId("work-contract")).toContainText(REASON);
  await snap(artisan, "contrat-trois-a-corriger-artisan");
  await openContract(client, url);
  await withdraw(client);

  const end = await openSigner(admin, email);
  await end.getByRole("checkbox").uncheck();
  await end.getByRole("button", { name: "Retirer le signataire" }).click();
  await expect(end.getByRole("status")).toContainText("ne signe plus");
});
