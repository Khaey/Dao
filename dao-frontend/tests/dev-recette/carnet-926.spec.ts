import type { Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture, syntheticLabel } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #926 — Recette DEV du carnet photo, sur le chantier fictif « RECETTE 03/11 », avec le vrai stockage :
// l'Artisan envoie une photo, le Client la voit, pose une question puis dit « J'ai vu », l'Artisan répond.

/** Une vraie image, dessinée par le navigateur : le serveur vérifie le contenu du fichier. */
const drawnPhoto = async (page: Page) => Buffer.from(await page.evaluate(() => {
  const canvas = document.createElement("canvas"); canvas.width = 1200; canvas.height = 900;
  const pen = canvas.getContext("2d")!; pen.fillStyle = "#e9e3da"; pen.fillRect(0, 0, 1200, 900);
  pen.fillStyle = "#b84e0b"; for (let x = 0; x < 1200; x += 200) for (let y = 0; y < 900; y += 150) pen.fillRect(x + 6, y + 6, 188, 138);
  return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
}), "base64");
const loadedPhoto = (page: Page, note: string) => expect.poll(() => page.getByTestId("carnet-entry").filter({ hasText: note }).locator("img").first().evaluate((image: HTMLImageElement) => image.naturalWidth), { timeout: 20_000 }).toBeGreaterThan(0);

test("Carnet photo : envoi, lecture, question et réponse", async ({ as, snap }, testInfo) => {
  test.setTimeout(240_000);
  const note = syntheticLabel("Carnet", testInfo.project.name);
  const client = await as("clientA");
  const url = `/app/carnet/${await resolveOwnedFixture(client, FIXTURES.awarded)}`;

  let artisan: Page | undefined;
  for (const role of ["artisanA", "artisanB"] as const) {
    const page = await as(role);
    await page.goto(url);
    await waitForContent(page);
    await expect(page.getByText("Chargement du carnet de chantier…")).toHaveCount(0, { timeout: 20_000 });
    if (await page.getByTestId("carnet-camera").count()) { artisan = page; break; }
  }
  expect(artisan, "un Artisan de recette est titulaire").toBeDefined();
  await artisan!.getByTestId("carnet-camera").setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: await drawnPhoto(artisan!) });
  await artisan!.getByLabel("Ce qui est fait").fill(note);
  await snap(artisan!, "carnet-envoyer");
  await artisan!.getByRole("button", { name: "Envoyer" }).click();
  await expect(artisan!.getByText("Photo envoyée. Le Client est prévenu.")).toBeVisible({ timeout: 40_000 });
  await loadedPhoto(artisan!, note);
  await expectNoHorizontalOverflow(artisan!);
  await snap(artisan!, "carnet-artisan");

  await client.goto("/app/notifications");
  await waitForContent(client);
  await expect(client.getByText("Nouvelles photos du chantier").first()).toBeVisible({ timeout: 20_000 });
  await client.goto(url);
  await loadedPhoto(client, note);
  await client.getByRole("link", { name: note }).click();
  await snap(client, "carnet-client-photo");
  await client.getByRole("button", { name: "Question" }).click();
  await client.getByLabel("Votre question").fill("Question de recette (test, ne pas traiter)");
  await client.getByRole("button", { name: "Envoyer" }).click();
  await expect(client.getByTestId("carnet-thread")).toContainText("Question de recette", { timeout: 20_000 });
  await client.getByRole("button", { name: "J’ai vu" }).click();
  await expect(client.getByRole("button", { name: /^Vu à/ })).toBeDisabled({ timeout: 20_000 });
  await expectNoHorizontalOverflow(client);

  await artisan!.reload();
  await artisan!.getByRole("link", { name: note }).click();
  await artisan!.getByLabel("Votre réponse").fill("Réponse de recette (test, ne pas traiter)");
  await artisan!.getByRole("button", { name: "Répondre" }).click();
  await expect(artisan!.getByTestId("carnet-thread")).toContainText("Réponse de recette", { timeout: 20_000 });
  await snap(artisan!, "carnet-reponse");
});
