import type { Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture, syntheticLabel } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #936 — Recette DEV du choix des matériaux, sur le chantier fictif « RECETTE 03/11 » du Client A.
// Le choix est retiré à la fin : plus rien ne s'affiche, le chantier peut resservir.
async function openChoices(page: Page, projectId: string) {
  await page.goto(`/app/native-execution/${projectId}?section=choix`);
  await waitForContent(page);
  await expect(page.locator("main").getByText("Chargement…")).toHaveCount(0, { timeout: 20_000 });
}

// #992 : une décision à prendre compte aussi sur l'accueil, pas seulement dans l'onglet Décisions.
async function dashboardDecisions(client: Page) {
  await client.goto("/app");
  const counters = client.getByTestId("dashboard-counters");
  await expect(counters).toContainText(/Décisions? en attente/i, { timeout: 30_000 });
  return Number(/(\d+)\s+Décisions? en attente/i.exec(await counters.innerText())?.[1] ?? NaN);
}

test("Matériaux : l’Artisan propose avec photo, le Client choisit puis change d’avis, un tiers ne voit rien", async ({ as, snap }, testInfo) => {
  const title = syntheticLabel("Matériau", testInfo.project.name);
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);

  const waiting = await dashboardDecisions(client);

  // Un Artisan titulaire du chantier.
  let artisan: Page | null = null;
  for (const role of ["artisanA", "artisanB"] as const) {
    const page = await as(role);
    await openChoices(page, projectId);
    if (await page.getByRole("link", { name: "Faire choisir le Client" }).count()) { artisan = page; break; }
  }
  expect(artisan, "un Artisan de recette peut proposer un choix").not.toBeNull();
  await artisan!.getByRole("link", { name: "Faire choisir le Client" }).click();
  await expect(artisan!.getByLabel("Que doit-il choisir ?")).toBeVisible({ timeout: 20_000 });
  const lot = artisan!.getByLabel("Pour quel lot ?");
  if (await lot.count()) await lot.selectOption({ index: 1 });
  await artisan!.getByLabel("Que doit-il choisir ?").fill(title);
  await artisan!.getByLabel("Nom de l’option 1").fill("Grès sable (test)");
  await artisan!.getByLabel("Photo de l’option 1").setInputFiles("public/simulateur/mat-sable.webp");
  await artisan!.getByLabel("Nom de l’option 2").fill("Grès marbre (test)");
  await artisan!.getByLabel("Supplément de l’option 2").fill("120");
  await artisan!.getByRole("button", { name: "Envoyer au Client" }).click();
  const link = artisan!.getByRole("link", { name: new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
  await expect(link).toBeVisible({ timeout: 30_000 });
  const choiceId = new URL((await link.getAttribute("href"))!, "https://dao.invalid").searchParams.get("choix")!;
  await snap(artisan!, "materiaux-artisan");
  await expectNoHorizontalOverflow(artisan!);

  try {
    expect(await dashboardDecisions(client)).toBe(waiting + 1);
    await snap(client, "materiaux-accueil-client");
    await client.goto(`/app/projects/${projectId}?tab=decisions`);
    await waitForContent(client);
    await expect(client.locator("main").getByText(title).first()).toBeVisible({ timeout: 20_000 });
    await snap(client, "materiaux-decisions-client");
    await expectNoHorizontalOverflow(client);

    await client.goto(`/app/projects/${projectId}?tab=decisions&choix=${choiceId}`);
    await waitForContent(client);
    await expect(client.getByRole("heading", { name: title })).toBeVisible({ timeout: 20_000 });
    const photo = client.locator("[data-option] img");
    await expect(photo).toHaveCount(1);
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 20_000 }).toBeGreaterThan(0);
    await snap(client, "materiaux-options-client");
    await expectNoHorizontalOverflow(client);
    await client.getByRole("button", { name: "Choisir Grès marbre (test)" }).click();
    await expect(client.getByText("C’est noté. L’Artisan est prévenu.")).toBeVisible();
    expect(await dashboardDecisions(client)).toBe(waiting);

    await artisan!.goto(`/app/native-execution/${projectId}?section=choix&choix=${choiceId}`);
    await expect(artisan!.getByText("Le Client a choisi.")).toBeVisible({ timeout: 20_000 });
    await expect(artisan!.getByRole("button", { name: "C’est commandé" })).toBeVisible();

    const stranger = await as("clientB");
    await stranger.goto(`/app/projects/${projectId}?tab=decisions&choix=${choiceId}`);
    // Page de refus : elle n'a pas de titre h1, on attend donc son message.
    await expect(stranger.locator("main").getByText("Projet inaccessible ou introuvable").first()).toBeVisible({ timeout: 20_000 });
    await expect(stranger.locator("main")).not.toContainText(title);
    await expect(stranger.locator("main")).not.toContainText("Grès marbre");
  } finally {
    // Remise en état : le Client revient sur son choix, l'Artisan retire la proposition.
    await client.goto(`/app/projects/${projectId}?tab=decisions&choix=${choiceId}`);
    await expect(client.getByRole("heading", { name: title })).toBeVisible({ timeout: 20_000 });
    const undo = client.getByRole("button", { name: "Changer d’avis" });
    if (await undo.count()) { await undo.click(); await expect(client.getByRole("button", { name: "Aucun ne me plaît" })).toBeVisible(); }
    await artisan!.goto(`/app/native-execution/${projectId}?section=choix&choix=${choiceId}`);
    await artisan!.getByRole("button", { name: "Retirer ce choix" }).click({ timeout: 20_000 });
    await artisan!.getByRole("dialog").getByRole("button", { name: "Retirer", exact: true }).click();
    await expect(artisan!.getByRole("link", { name: "Faire choisir le Client" })).toBeVisible({ timeout: 20_000 });
    await expect(artisan!.locator("main").getByText(title)).toHaveCount(0);
  }
});
