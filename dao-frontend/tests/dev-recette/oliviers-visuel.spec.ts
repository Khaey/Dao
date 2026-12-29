import { test, expect, waitForContent, expectNoHorizontalOverflow } from "./support";

// Lecture seule. Les scénarios de création et d'attribution ne sont jamais rejoués ici.
const project = "e22e3f86-3c75-4f90-8391-56325b7e318e";
const name = "Villa Oliviers";
for (const role of ["gestionnaire", "artisanA", "artisanB"] as const) {
  test("Villa Oliviers — contrôle visuel " + role, async ({ as, snap }, info) => {
    const page = await as(role);
    const mobile = info.project.name === "mobile";
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    const sections = role === "gestionnaire" ? ["dossier"] : ["journal", "versements", "reception"];
    for (const section of sections) {
      await page.goto(section === "dossier" ? "/app/dao/projects/" + project :
        "/app/native-execution/" + project + "?section=" + section);
      await waitForContent(page);
      await expect(page).toHaveURL(new RegExp(project));
      await expect(page.locator("main")).toContainText(name, { timeout: 25_000 });
      await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0); });
      await snap(page, "oliviers-" + role + "-" + section);
      await expectNoHorizontalOverflow(page);
      if (section === "dossier") {
        await expect(page.locator("h3").filter({ hasText: /— Villa Oliviers$/ })).toHaveCount(9);
      }
    }
  });
}
