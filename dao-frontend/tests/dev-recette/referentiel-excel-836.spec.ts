import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { readXlsx, writeXlsx, type Cell } from "../../../dao-backend/src/spreadsheet/xlsx";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #836 — Recette DEV des prix par Excel (Admin) : exporter, changer UN prix, réimporter, puis remettre le prix d'origine.
// L'ouvrage choisi ne sert pas au simulateur public : aucune simulation ne bouge pendant l'essai.
const CODE = "btp_work_external_insulation", CODE_COLUMN = 0, LABEL = 3, AMOUNT = 5;
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async function exported(page: Page) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter en Excel" }).click()]);
  const bytes = readFileSync(await file.path());
  return { bytes, rows: await readXlsx(bytes) };
}
const line = (rows: Cell[][]) => rows.find(r => r[CODE_COLUMN] === CODE)!;

/** Importe le fichier, vérifie qu'il ne change qu'un seul prix, puis l'enregistre. */
async function importOnePrice(page: Page, name: string, buffer: Buffer, beforeSave?: () => Promise<void>) {
  await page.getByLabel("Fichier Excel à importer").setInputFiles({ name, mimeType: XLSX, buffer });
  const preview = page.getByRole("region", { name: "Aperçu de l’import" });
  await expect(preview.getByText(/^1 changement\(s\)/)).toBeVisible();
  await expect(preview.getByText("Prix modifiés")).toBeVisible();
  await beforeSave?.();
  await preview.getByRole("button", { name: "Enregistrer ces changements" }).click();
  await expect(page.getByText("1 prix enregistré(s).")).toBeVisible();
  await expect(preview).toHaveCount(0);
}
/** Liste servie au public, lue par le navigateur comme le fait le simulateur. */
const servedPrice = (page: Page) => page.evaluate(async code =>
  (await (await fetch("/api/public/simulator", { cache: "no-store" })).json()).data.workPrices.find((p: { code: string }) => p.code === code).amount, CODE);

/** La lecture publique est partagée pendant 10 s (sharedCatalog, #861) : le nouveau prix arrive à l'expiration, pas avant. */
const expectServed = (page: Page, millimes: number) => expect.poll(() => servedPrice(page), { timeout: 30_000, intervals: [2_000] }).toBe(millimes);

test("Référentiel : un prix changé dans Excel s’applique, puis revient à l’origine", async ({ as, snap }) => {
  const page = await as("admin");
  await page.goto("/app/dao/referential?tab=ouvrages");
  await waitForContent(page);
  await expect(page.getByRole("button", { name: "Exporter en Excel" })).toBeEnabled({ timeout: 30_000 });
  await expectNoHorizontalOverflow(page);
  await snap(page, "referentiel-excel-ouvrages");

  const original = await exported(page), before = Number(line(original.rows)[AMOUNT]), next = Math.round(before * 1.1);
  expect(before).toBeGreaterThan(0);
  await expectServed(page, before * 1000);
  const edited = original.rows.map(r => r[CODE_COLUMN] === CODE ? r.map((c, i) => i === AMOUNT ? next : c) : r);
  try {
    await importOnePrice(page, "recette-prix-modifie.xlsx", Buffer.from(writeXlsx([{ name: "Ouvrages", rows: edited }])), async () => {
      await expectNoHorizontalOverflow(page);
      await snap(page, "referentiel-excel-apercu");
    });
    // Le nouveau prix est dans la fiche, dans l'export suivant et dans la liste servie au public.
    expect(Number(line((await exported(page)).rows)[AMOUNT])).toBe(next);
    await expectServed(page, next * 1000);
    const label = String(line(original.rows)[LABEL]);
    await page.getByLabel("Rechercher un ouvrage ou un synonyme").fill(label);
    await page.getByRole("grid", { name: "Ouvrages" }).getByRole("row", { name: `Ouvrir ${label}`, exact: true }).click();
    const price = page.getByRole("region", { name: "Prix estimé" });
    await expect(price.locator("strong").first()).toHaveText(new RegExp(`^${next}\\D`));
    await expect(price.getByText(/Modifié le/)).toBeVisible();
    await snap(page, "referentiel-excel-fiche");
  } finally {
    // Page neuve : la remise du prix d'origine ne dépend pas de l'étape qui aurait échoué.
    await page.goto("/app/dao/referential?tab=ouvrages");
    await expect(page.getByRole("button", { name: "Exporter en Excel" })).toBeEnabled({ timeout: 30_000 });
    if (Number(line((await exported(page)).rows)[AMOUNT]) !== before) await importOnePrice(page, "recette-prix-origine.xlsx", original.bytes);
  }
  expect((await exported(page)).rows).toEqual(original.rows);
  await expectServed(page, before * 1000);
});
