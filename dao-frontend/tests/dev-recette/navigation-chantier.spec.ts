import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// Recette en lecture seule (CLAUDE 2, #619) : navigation en six entrées,
// menu latéral, page Aujourd'hui (retards) et filtre des pastilles de « Mes chantiers ».
const ENTRIES = ["Aujourd’hui", "Décisions", "Travaux", "Planning", "Budget", "Preuves"];

test("Client A : pastilles d'état de Mes chantiers filtrent la liste", async ({ as, snap }) => {
  const page = await as("clientA");
  await page.goto("/app");
  await waitForContent(page);
  // Maquette validée : avec des lots attribués, le tableau de bord n'a plus de liste « Mes chantiers » ; recherche,
  // filtre par statut et « Nouveau chantier » vivent sur la page Mes chantiers (menu).
  const list = page.getByRole("list", { name: "État de mes chantiers" });
  await expect(list.or(page.getByTestId("dashboard-counters"))).toBeVisible({ timeout: 20_000 });
  if ((await list.count()) === 0) {
    await page.goto("/app/projects");
    await waitForContent(page);
    await expect(page.getByLabel("Rechercher un projet")).toBeVisible();
    await expect(page.getByLabel("Filtrer par statut")).toBeVisible();
    await expect(page.getByRole("link", { name: "Nouveau chantier" }).first()).toBeVisible();
    await snap(page, "mes-chantiers-filtres");
    return;
  }
  const cards = page.locator('a[href^="/app/projects/"]:not([href="/app/projects/new"])');
  await expect(cards.first()).toBeVisible();
  const count = await list.getByRole("button").count();
  let tested = false;
  for (let i = 0; i < count; i++) {
    // Position fixe : le localisateur ne doit pas dépendre de l'état aria-pressed.
    const pill = list.getByRole("listitem").nth(i).getByRole("button");
    if (await pill.isDisabled()) continue;
    await pill.click();
    await expect(pill).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Tout afficher" })).toBeVisible();
    tested = true;
    await snap(page, "client-a-pastille-active");
    await page.getByRole("button", { name: "Tout afficher" }).click();
    await expect(page.getByRole("button", { name: "Tout afficher" })).toHaveCount(0);
    break;
  }
  expect(tested, "au moins une pastille non vide").toBe(true);
});

test("Client A : chantier en six entrées, menu latéral et Aujourd'hui", async ({ as, snap }, testInfo) => {
  const page = await as("clientA");
  await page.goto("/app");
  await waitForContent(page);
  await page.locator('a[href^="/app/projects/"]:not([href="/app/projects/new"])').first().click();
  await expect(page).toHaveURL(/\/app\/projects\/[0-9a-f-]{36}/);
  await waitForContent(page);
  const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
  const group = page.getByRole("complementary").getByRole("group", { name: "Ce chantier" });
  for (const label of ENTRIES) {
    let entry;
    if (desktop) {
      entry = label === "Aujourd’hui" ? group.getByTestId("project-synthesis-link") : group.getByRole("link", { name: new RegExp(`^${label}( \\d+)?$`) });
    } else {
      const bar = page.getByTestId("mobile-tab-bar");
      if (["Aujourd’hui", "Décisions", "Travaux", "Planning"].includes(label)) {
        // La pastille de décisions précède le libellé dans le nom accessible.
        entry = bar.getByRole("link", { name: new RegExp(label === "Aujourd’hui" ? "Synthèse" : label) });
      } else {
        await bar.getByRole("button", { name: /^Plus/ }).click();
        entry = page.getByRole("dialog", { name: "Menu de navigation" }).getByRole("group", { name: "Ce chantier" }).getByRole("link", { name: new RegExp(`^${label}( \\d+)?$`) });
      }
    }
    await expect(entry, label).toBeVisible();
    await entry.click();
    if (desktop) await expect(entry).toHaveAttribute("aria-current", "page");
    // Le seul rôle alert toléré est l'annonceur de route de Next.js.
    await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
    await snap(page, `chantier-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`);
  }
  if (!desktop) await expect(page.getByTestId("mobile-tab-bar").getByRole("button", { name: /^Plus/ })).toBeVisible();
  if (desktop) {
    await group.getByTestId("project-synthesis-link").click();
    // Avec lots attribués : écran Aujourd'hui (titre) ; sinon : résumé du dossier. Le contenu dépend des données DEV.
    await expect(page.getByRole("heading", { name: "Avancement par lot", level: 2 }).or(page.getByRole("heading", { name: /Votre dossier en un coup d’œil/ })).first()).toBeVisible();
  }
  await expectNoHorizontalOverflow(page);
  testInfo.annotations.push({ type: "dao.viewport", description: desktop ? "desktop" : "mobile" });
});
