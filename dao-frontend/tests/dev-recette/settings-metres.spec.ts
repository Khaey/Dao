import { openSettingsTopic } from '../settings-topic';
import { expect, expectNoHorizontalOverflow, test } from "./support";

// #556 §5.1 / #564 — réglage « Validation des métrés par le Client », en lecture seule :
// l'Admin le trouve dans Paramètres → Plateforme D.A.O. → Fonctions → « Métrés et estimation ».
test("Admin : réglage de validation des métrés visible dans les Paramètres", async ({ as, snap }) => {
  const page = await as("admin");
  await page.goto("/app/dao/settings");
  await openSettingsTopic(page, "Travaux");
  await expect(page.getByRole("heading", { name: "Métrés" })).toBeVisible();
  const label = page.getByText("Validation des métrés par le Client", { exact: true });
  await expect(label).toBeVisible();
  await expect(page.getByText(/seuls le Gestionnaire du chantier et l’Admin les valident/)).toBeVisible();
  await label.scrollIntoViewIfNeeded();
  await snap(page, "admin-parametres-validation-metres");
  await expectNoHorizontalOverflow(page);
});
