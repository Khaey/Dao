import type { Response } from "@playwright/test";
import { expect, test } from "./support";

// Fixture privée DEV. Ne jamais sélectionner le premier dossier en attente.
const project = "e22e3f86-3c75-4f90-8391-56325b7e318e";
const version = "ca0193ab-02fd-4ea8-a92a-f862ddc98062";
const title = "Villa Oliviers – Monastir (TEST OPT 5)";
const origin = "https://dao-dev.logiclab.fr";
const spec = "tests/dev-recette/villa-oliviers.spec.ts";
const budgets = {
  "Terrassement": 12, "Gros œuvre": 115, "Étanchéité": 13,
  "Plomberie et sanitaires": 24, "Électricité": 21, "Menuiserie aluminium": 25,
  "Menuiserie bois": 18, "Revêtements": 32, "Peinture": 20,
};
const expected = Object.entries(budgets).map(([name, amount]) => ({
  title: name + " — Villa Oliviers", amount: amount * 1_000_000,
}));

function isProjectRead(response: Response) {
  const url = new URL(response.url());
  return response.request().method() === "GET" && url.origin === origin &&
    url.pathname === "/api/dao/backoffice" && url.searchParams.get("view") === "project" &&
    url.searchParams.get("project_id") === project;
}

test("Gestionnaire : revue privée Villa Oliviers OPT 5", async ({ as, snap }, info) => {
  test.skip(process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
    process.env.GITHUB_REF !== "refs/heads/main" ||
    process.env.INPUT_SPECS?.trim().replace(/^dao-frontend\//, "") !== spec ||
    process.env.INPUT_APPAREILS !== "desktop" || info.project.name !== "desktop",
    "Écriture uniquement sur demande explicite, fichier seul et desktop sur main");
  test.setTimeout(120_000);
  expect(info.project.use.baseURL?.replace(/\/$/, "")).toBe(origin);
  const page = await as("gestionnaire");
  const path = "/app/dao/projects/" + project;

  async function inspect(action: () => Promise<unknown>) {
    const [response] = await Promise.all([page.waitForResponse(isProjectRead), action()]);
    expect(response.ok()).toBe(true);
    const payload = await response.json();
    const { rows, actor_id, admin } = payload.data ?? payload;
    expect(admin).toBe(false);
    expect(Boolean(actor_id)).toBe(true);
    expect(rows.project.id).toBe(project);
    expect(rows.version.id).toBe(version);
    expect(rows.version.title).toBe(title);
    expect(Number(rows.version.indicative_budget_millimes)).toBe(280_000_000);
    const lots = rows.lots.map((lot: { title: string; budget_millimes: number | string }) =>
      ({ title: lot.title, amount: Number(lot.budget_millimes) }));
    expect(lots).toHaveLength(expected.length);
    expect(lots).toEqual(expect.arrayContaining(expected));
    const reviewer = rows.assignment?.reviewer_id;
    if (reviewer || rows.version.status !== "client_review") {
      expect(reviewer === actor_id).toBe(true);
      expect(rows.can_manage).toBe(true);
    }
    await expect(page).toHaveURL(origin + path);
    await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    await expect(page.locator("h3").filter({ hasText: /— Villa Oliviers$/ })).toHaveCount(9);
    return { status: rows.version.status, assigned: Boolean(reviewer) };
  }

  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  let state = await inspect(() => page.goto(path));
  if (state.status === "client_review" && !state.assigned) {
    state = await inspect(() => click("Prendre en charge"));
    expect(state.assigned).toBe(true);
    expect(state.status).toBe("dao_review");
  }
  if (state.status === "client_review") {
    state = await inspect(() => click("Passer en revue DAO"));
    expect(state.status).toBe("dao_review");
  }
  if (state.status === "dao_review") {
    await expect(page.getByRole("button", { name: "Approuver", exact: true })).toBeEnabled();
    await page.getByLabel("Commentaire de revue").fill("Recette DEV OPT 5 — neuf lots contrôlés. Ne pas publier.");
    state = await inspect(() => click("Approuver"));
  }
  expect(state.status).toBe("approved");
  expect((await inspect(() => page.reload())).status).toBe("approved");
  await expect(page.getByRole("button", { name: "Approuver", exact: true })).toHaveCount(0);
  await expect(page.getByText("Aucune publication.", { exact: true })).toBeVisible();
  await snap(page, "opt5-villa-oliviers-approuvee");
});
