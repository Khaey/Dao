import { createServerClient } from "@supabase/ssr";
import type { Page } from "@playwright/test";
import { test, expect } from "./support";

const project = "e22e3f86-3c75-4f90-8391-56325b7e318e";
const version = "ca0193ab-02fd-4ea8-a92a-f862ddc98062";
const dev = "https://nmbpjdltirotoifwuzat.supabase.co";
const path = "/app/dao/projects/" + project;
const title = "Villa Oliviers – Monastir (TEST OPT 5)";
// Montants fictifs de recette en milliers de dinars, puis durée en jours.
const plan: Record<string, [number, number]> = {
  "Terrassement": [12, 8], "Gros œuvre": [115, 95], "Étanchéité": [13, 9],
  "Plomberie et sanitaires": [24, 21], "Électricité": [21, 19],
  "Menuiserie aluminium": [25, 16], "Menuiserie bois": [18, 14],
  "Revêtements": [32, 24], "Peinture": [20, 18],
};

function read<T>(result: { data: T; error: { code?: string; message: string } | null }): NonNullable<T> {
  if (result.error) throw Error(result.error.code + " " + result.error.message);
  if (result.data == null) throw Error("Résultat absent");
  return result.data;
}

// Utiliser les sessions Playwright du setup, sans persistance supplémentaire.
async function actor(page: Page, key: string) {
  const db = createServerClient(dev, key, {
    cookies: { getAll: () => page.context().cookies("https://dao-dev.logiclab.fr"),
      setAll: () => { throw Error("Session de recette à renouveler"); } },
  });
  const { data: { user }, error } = await db.auth.getUser();
  if (error || !user) throw Error("Session DEV non authentifiée");
  return { db, uid: user.id };
}

test("Villa Oliviers OPT 5 : consultation privée, offres et attribution", async ({ as, snap }, info) => {
  test.skip(process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
    process.env.GITHUB_REF !== "refs/heads/main" ||
    process.env.INPUT_SPECS?.trim() !== "tests/dev-recette/villa-offres.spec.ts" ||
    process.env.INPUT_APPAREILS !== "desktop" || info.project.name !== "desktop",
    "Exécution manuelle isolée sur main uniquement");
  test.setTimeout(240_000);
  expect(info.project.use.baseURL).toBe("https://dao-dev.logiclab.fr");
  const manager = await as("gestionnaire");
  const [request] = await Promise.all([
    manager.waitForRequest(r => r.url().startsWith(dev + "/rest/v1/") && !!r.headers().apikey),
    manager.goto(path),
  ]);
  const key = request.headers().apikey;
  await expect(manager.getByText(title, { exact: true }).first()).toBeVisible();
  const { db, uid } = await actor(manager, key);
  const outsider = await actor(await as("clientB"), key);
  const pros = [];
  for (const role of ["artisanA", "artisanB"] as const) {
    const a = await actor(await as(role), key);
    const cp = read(await a.db.from("contractor_profiles").select("id,verification_status")
      .eq("user_id", a.uid).single());
    expect(cp.verification_status).toBe("verified");
    pros.push({ ...a, id: cp.id });
  }
  expect(new Set([uid, outsider.uid, ...pros.map(p => p.uid)]).size).toBe(4);
  const assignment = read(await db.from("review_assignments").select("reviewer_id")
    .eq("project_id", project).single());
  expect(assignment.reviewer_id === uid).toBe(true);
  const v = read(await db.from("project_versions").select("id,title,status,indicative_budget_millimes")
    .eq("project_id", project).single());
  expect(v).toMatchObject({ id: version, title, status: "approved", indicative_budget_millimes: 280000000 });
  const rows = read(await db.from("project_request_versions").select("id,request_id,title,budget_millimes")
    .eq("project_id", project));
  expect(rows).toHaveLength(9);
  const lots = Object.entries(plan).map(([name, [budget, days]], i) => {
    const row = rows.find(r => r.title === name + " — Villa Oliviers");
    if (!row || row.budget_millimes !== budget * 1000000) throw Error("Lot inattendu " + name);
    return { ...row, days, name, winner: i % 2 };
  });
  const existing = read(await db.from("publications").select("id").eq("project_id", project));
  expect(existing.length).toBeLessThanOrEqual(1);
  const ids = pros.map(p => p.id);
  const publication = existing[0] ?? read(await db.rpc("publish_project", {
    p_project_id: project, p_visibility: "invite_only", p_request_ids: lots.map(l => l.request_id),
    p_contractor_ids: ids, p_submission_deadline: new Date(Date.now() + 14 * 86400000).toISOString(),
  }));
  const pub = publication.id;
  const check = read(await db.from("publications").select("visibility,status,project_version_id")
    .eq("id", pub).single());
  expect(check).toMatchObject({ visibility: "invite_only", status: "published", project_version_id: version });
  const recipients = read(await db.from("publication_recipients").select("contractor_id")
    .eq("publication_id", pub).is("revoked_at", null));
  expect(recipients.map(r => r.contractor_id).sort()).toEqual([...ids].sort());
  expect(read(await outsider.db.from("publications").select("id").eq("id", pub))).toHaveLength(0);
  const lines = read(await db.from("publication_requests").select("id,request_version_id").eq("publication_id", pub));
  expect(lines.map(l => l.request_version_id).sort()).toEqual(lots.map(l => l.id).sort());
  const winners = new Map<string, { id: string; price: number }>();
  for (const [index, pro] of pros.entries()) {
    const versions = read(await pro.db.from("bid_versions").select("id,status")
      .eq("publication_id", pub).eq("contractor_id", pro.id));
    expect(versions.length).toBeLessThanOrEqual(1);
    const bid = versions[0] ?? read(await pro.db.rpc("create_bid_draft", { p_publication_id: pub }));
    expect(["draft", "submitted"]).toContain(bid.status);
    for (const lot of lots) {
      const price = lot.budget_millimes / 100 * (lot.winner === index ? 97 : 101);
      if (bid.status === "draft") {
        read(await pro.db.rpc("upsert_bid_item", {
          p_publication_id: pub, p_version_id: bid.id,
          p_publication_request_id: lines.find(l => l.request_version_id === lot.id)!.id,
          p_price_millimes: price, p_duration_days: lot.days + (index === lot.winner ? 0 : 2),
          p_inclusions: "TEST OPT 5 — " + lot.name + ", fourniture, pose et contrôle selon descriptif.",
          p_exclusions: "Hors modifications ultérieures. Simulation sans intervention réelle.",
        }));
      }
    }
    const items = read(await pro.db.from("bid_items").select("id,request_id,price_millimes")
      .eq("bid_version_id", bid.id));
    expect(items).toHaveLength(9);
    for (const lot of lots) {
      const item = items.find(i => i.request_id === lot.request_id);
      const price = lot.budget_millimes / 100 * (lot.winner === index ? 97 : 101);
      expect(item?.price_millimes).toBe(price);
      if (item && lot.winner === index) winners.set(lot.request_id, { id: item.id, price });
    }
    if (bid.status === "draft") {
      const sent = read(await pro.db.rpc("submit_bid_version", { p_version_id: bid.id }));
      expect(sent.status).toBe("submitted");
    }
  }
  expect(winners.size).toBe(9);
  const awards = async () => read(await db.from("award_items").select("request_id,bid_item_id,agreed_millimes")
    .eq("project_id", project).eq("active", true));
  const previous = await awards();
  for (const row of previous) expect(row.bid_item_id).toBe(winners.get(row.request_id)?.id);
  for (const [requestId, item] of winners) {
    if (previous.some(a => a.request_id === requestId)) continue;
    read(await db.rpc("award_bid_item_atomic", {
      p_idempotency_key: "opt5-villa-" + item.id, p_bid_item_id: item.id,
    }));
  }
  const final = await awards();
  expect(final).toHaveLength(9);
  for (const [requestId, item] of winners) {
    expect(final.find(a => a.request_id === requestId)).toMatchObject({
      bid_item_id: item.id, agreed_millimes: item.price,
    });
  }
  expect(final.reduce((sum, a) => sum + a.agreed_millimes, 0)).toBe(271600000);
  await manager.reload();
  await expect(manager.getByText(title, { exact: true }).first()).toBeVisible();
  await snap(manager, "villa-oliviers-attributions");
});
