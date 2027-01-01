import type { Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { FIXTURES, resolveOwnedFixture } from "./transaction-fixtures";

// #1124 — recettes sur DEV : lectures réelles des comptes autorisés, puis
// injection de pannes/réponses synthétiques dans le navigateur uniquement.
// Aucune écriture d'accord, situation ou preuve sur le chantier partagé.
test.use({ actionTimeout: 20_000, navigationTimeout: 45_000 });

async function dashboard(page: Page) {
  await page.goto("/app");
  await waitForContent(page);
  await expect(page.getByTestId("dashboard-counters")).toBeVisible({ timeout: 30_000 });
}

async function expandTodos(page: Page) {
  const section = page.getByRole("region", { name: "À faire maintenant" });
  const all = section.getByRole("button", { name: /Afficher tout/ });
  if (await all.isVisible()) await all.click();
  return section;
}

test("D03 : deux lectures d’accord, panne ciblée et compteur inconnu, reprise sans doublon", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  const targetAwards = new Set<string>();
  let failing = false;
  let failedAward = "";
  let healthyAward = "";
  let interceptedCounter = 0;
  let failedReads = 0;
  // Conserver les ID provenant des réponses autorisées de ce seul chantier.
  await client.route("**/api/contracts/agreements?*", async route => {
    if (route.request().method() !== "GET") return route.continue();
    const id = new URL(route.request().url()).searchParams.get("award_id") ?? "";
    // Au rejeu, la panne est locale au navigateur et limitée à l'accord déjà lu.
    if (failing && id === failedAward) { failedReads++; return route.fulfill({ status: 503, json: { error: "Recette D03 : lecture indisponible" } }).catch(() => undefined); }
    if (failing && id !== healthyAward) return route.continue().catch(() => undefined);
    const response = await route.fetch().catch(() => null);
    // Une navigation peut annuler une lecture encore en cours sur mobile.
    if (!response) return route.abort().catch(() => undefined);
    const payload = await response.json().catch(() => null);
    const snapshot = payload?.data ?? payload;
    if (!response.ok() || !id || (snapshot?.reference?.project_id ?? snapshot?.agreement?.project_id) !== projectId) return route.fulfill({ response });
    targetAwards.add(id);
    if (!failing || (id !== failedAward && id !== healthyAward)) return route.fulfill({ response });
    // Une lecture saine avec une action à faire : état d'écran synthétique,
    // uniquement sur l'accord réel identifié (jamais de mutation / POST).
    const healthy = { ...snapshot, agreement: null };
    return route.fulfill({ response, json: payload?.data ? { ...payload, data: healthy } : healthy });
  });
  await client.route("**/rest/v1/rpc/project_decisions_v1", async route => {
    if (failing && route.request().postDataJSON()?.p_project_id === projectId) {
      interceptedCounter++;
      return route.fulfill({ status: 503, json: { message: "Recette D03 : compteur indisponible" } });
    }
    await route.continue();
  });
  await dashboard(client);
  await expect.poll(() => targetAwards.size, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  [failedAward, healthyAward] = [...targetAwards];
  failing = true;
  await dashboard(client);
  const counters = client.getByTestId("dashboard-counters");
  await expect(counters).toContainText("vérification incomplète");
  const todos = await expandTodos(client);
  const failedLink = todos.locator('a[href="/app/awards/' + failedAward + '/conditions"]');
  const healthyLink = todos.locator('a[href="/app/awards/' + healthyAward + '/conditions"]');
  await expect(failedLink).toHaveText(/Réessayer/);
  await expect(healthyLink).toHaveCount(1);
  await expect(healthyLink).toContainText("Définir les conditions");
  await expect(todos).toContainText("Vérification des décisions incomplète");
  expect(failedReads).toBeGreaterThan(0);
  expect(interceptedCounter).toBeGreaterThan(0);
  await snap(client, "D03-lecture-partielle");
  await expectNoHorizontalOverflow(client);
  // Reprise sur les données réelles : une lecture saine par accord, aucune
  // duplication de tâche (un accord déjà convenu n'a plus de tâche).
  failing = false;
  await dashboard(client);
  const retry = await expandTodos(client);
  await expect(retry.locator('a[href="/app/awards/' + failedAward + '/conditions"]').filter({ hasText: "Réessayer" })).toHaveCount(0);
  await expect(retry.locator('a[href="/app/projects/' + projectId + '?tab=decisions"]').filter({ hasText: "Réessayer" })).toHaveCount(0);
  for (const id of [failedAward, healthyAward]) {
    expect(await retry.locator('a[href="/app/awards/' + id + '/conditions"]').count()).toBeLessThanOrEqual(1);
  }
  await snap(client, "D03-reprise");
});

test("D04 : situation, preuve au rang 51, période/lot, panne distincte et saisie conservée", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  // Le titulaire dépend des attributions réelles, pas du nom du compte.
  let artisan: Page | undefined;
  for (const role of ["artisanA", "artisanB"] as const) {
    const candidate = await as(role);
    await candidate.goto("/app/native-execution/" + projectId);
    await waitForContent(candidate);
    const button = candidate.getByRole("button", { name: "Nouvelle situation de travaux" });
    if (await button.waitFor({ state: "visible", timeout: 15_000 }).then(() => true, () => false)) { artisan = candidate; break; }
  }
  if (!artisan) throw new Error("D04 : aucun Artisan de recette titulaire avec droit de déclaration sur ce chantier");
  const create = artisan.getByRole("button", { name: "Nouvelle situation de travaux" });
  await expect(create).toBeVisible({ timeout: 30_000 });
  let outage = true, lotId = "", journalFailures = 0, docFailures = 0, pageTwo = 0;
  const event = (id: string, awardId: string, date: string, designation: string) => ({
    id, kind: "intervention", award_item_id: awardId, work_date: date, created_at: date + "T12:00:00Z",
    quantity: { executed_quantity_milli: 12500, unit: "m²", designation },
  });
  const useful = "D04 preuve utile rang 51";
  await artisan.route("**/api/projects/execution?*", async route => {
    const query = new URL(route.request().url()).searchParams;
    if (route.request().method() !== "GET" || query.get("project_id") !== projectId || query.get("limit") !== "50") return route.continue();
    if (outage) { journalFailures++; return route.fulfill({ status: 503, json: { error: "Recette D04 : carnet indisponible" } }); }
    if (query.get("before") === "d04-page-2") {
      pageTwo++;
      return route.fulfill({ json: { data: { events: [event("d04-51", lotId, "2026-12-15", useful)], next_cursor: null } } });
    }
    const items = Array.from({ length: 50 }, (_, index) => event("d04-" + index, index === 0 ? lotId : "autre-lot-recette", index === 0 ? "2026-11-15" : "2026-12-15", index === 0 ? "D04 hors période" : "D04 autre lot"));
    return route.fulfill({ json: { data: { events: items, next_cursor: "d04-page-2" } } });
  });
  await artisan.route("**/rest/v1/documents?*", async route => {
    const query = new URL(route.request().url()).searchParams;
    if (route.request().method() !== "GET" || query.get("project_id") !== "eq." + projectId || !query.has("owner_id")) return route.continue();
    if (outage) { docFailures++; return route.fulfill({ status: 503, json: { message: "Recette D04 : documents indisponibles" } }); }
    return route.fulfill({ json: [] });
  });
  await create.click();
  const editor = artisan.getByRole("form", { name: "Nouvelle situation de travaux" });
  await expect(editor).toBeVisible();
  lotId = await editor.getByLabel("Lot", { exact: true }).inputValue();
  expect(lotId).not.toBe("");
  await editor.getByLabel("Début de période").fill("2026-12-01");
  await editor.getByLabel("Fin de période").fill("2026-12-31");
  await editor.getByLabel("Intitulé").fill("D04 saisie conservée");
  await editor.getByLabel("Unité").fill("m²");
  await editor.getByLabel("Quantité déclarée").fill("7");
  await editor.getByText("Interventions et justificatifs — facultatif").click();
  await expect(editor).toContainText("Lecture du carnet indisponible");
  await expect(editor).toContainText("Lecture des justificatifs indisponible");
  expect(journalFailures).toBeGreaterThan(0);
  expect(docFailures).toBeGreaterThan(0);
  await snap(artisan, "D04-panne");
  outage = false;
  await editor.getByRole("group", { name: "Interventions du carnet" }).getByRole("button", { name: "Réessayer" }).click();
  await expect(editor).toContainText("Aucune intervention avec quantité");
  await expect(editor).toContainText("Aucun justificatif approuvé");
  await expect(editor.getByLabel("Intitulé")).toHaveValue("D04 saisie conservée");
  await expect(editor.getByLabel("Quantité déclarée")).toHaveValue("7");
  await editor.getByRole("button", { name: "Charger les interventions précédentes" }).click();
  const proof = editor.getByRole("checkbox", { name: new RegExp(useful) });
  await expect(proof).toBeVisible();
  await expect(editor.getByText("D04 autre lot")).toHaveCount(0);
  await expect(editor.getByText("D04 hors période")).toHaveCount(0);
  expect(pageTwo).toBe(1);
  await proof.check();
  await expect(editor.getByLabel("Quantité déclarée")).toHaveValue("12,5");
  await expect(editor.getByLabel("Intitulé")).toHaveValue("D04 saisie conservée");
  await snap(artisan, "D04-rang-51");
  await expectNoHorizontalOverflow(artisan);
  // Ne jamais enregistrer les preuves fictives sur DEV.
  await editor.getByRole("button", { name: "Annuler" }).click();
  await expect(editor).toHaveCount(0);
});

test("D12 : retard maximal et couverture exacte après une lecture manquante puis reprise", async ({ as, snap }) => {
  const client = await as("clientA");
  await resolveOwnedFixture(client, FIXTURES.awarded);
  const successful = new Set<string>();
  let outageId = "", failures = 0;
  await client.route("**/rest/v1/rpc/schedule_delays_v1", async route => {
    const id = route.request().postDataJSON()?.p_project_id;
    if (id === outageId) { failures++; return route.fulfill({ status: 503, json: { message: "Recette D12 : lecture indisponible" } }); }
    const response = await route.fetch();
    if (response.ok() && id) successful.add(id);
    return route.fulfill({ response });
  });
  await dashboard(client);
  const counters = client.getByTestId("dashboard-counters");
  const coverage = /(\d+)\/(\d+) vérifiés/;
  await expect(counters).toContainText(coverage);
  const before = coverage.exec(await counters.innerText())!;
  const known = Number(before[1]), total = Number(before[2]);
  expect(known, "Deux chantiers lisibles nécessaires pour prouver un retard partiel").toBeGreaterThanOrEqual(2);
  for (const id of successful) {
    // Garantir que la lecture défaillante concerne un chantier suivi parmi
    // ceux dont la synthèse est effectivement visible au tableau de bord.
    if (await client.locator('a[href="/app/projects/' + id + '"]').count()) { outageId = id; break; }
  }
  expect(outageId).not.toBe("");
  await dashboard(client);
  await expect(counters).toContainText((known - 1) + "/" + total + " vérifiés");
  expect(failures).toBeGreaterThan(0);
  await snap(client, "D12-couverture-partielle");
  await expectNoHorizontalOverflow(client);
  outageId = "";
  await dashboard(client);
  await expect(counters).toContainText(known + "/" + total + " vérifiés");
  await snap(client, "D12-reprise");
});
