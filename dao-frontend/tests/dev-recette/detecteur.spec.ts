import type { Page } from "@playwright/test";
import { expect, test } from "./support";
import { ROLES, type Role } from "./roles";

// Détecteur de bugs : parcourt, pour chaque compte de test, tous les écrans atteignables
// par les liens de l'application et relève ce qui ne va pas. Il suit des liens et déplie des
// panneaux ; il ne remplit rien et n'envoie aucun formulaire. Une seule page à la fois, avec
// une pause, pour ne pas saturer la base DEV partagée (#891). Lancement manuel uniquement.
const MAX_PAGES = 45;
const PER_MODEL = 2; // exemplaires visités par modèle d'adresse (/app/projects/:id…)
const BUDGET_MS = 6 * 60_000;
const SLOW_MS = 8_000;

// Adresses connues, y compris celles qu'aucun lien n'atteint pour un rôle donné.
const COMMON = ["/app", "/app/messages", "/app/notifications", "/app/notifications/preferences", "/app/invitations", "/app/profile"];
const STAFF = ["/app/dao", "/app/dao/projects", "/app/dao/publications", "/app/dao/review", "/app/dao/tracking", "/app/dao/support", "/app/dao/professionals", "/app/dao/professionals/dossiers"];
const START: Record<Role, string[]> = {
  clientA: [...COMMON, "/app/projects", "/app/projects/new", "/app/contracts", "/app/professionals", "/app/reviews"],
  clientB: [...COMMON, "/app/projects", "/app/contracts"],
  artisanA: [...COMMON, "/app/artisan", "/app/artisan/offers", "/app/artisan/counter-proposals", "/app/artisan/profile", "/app/artisan/reviews", "/app/contracts"],
  artisanB: [...COMMON, "/app/artisan", "/app/artisan/offers", "/app/artisan/profile"],
  gestionnaire: [...COMMON, ...STAFF],
  admin: [...COMMON, ...STAFF, "/app/dao/users", "/app/dao/clients", "/app/dao/history", "/app/dao/history/emails", "/app/dao/prices", "/app/dao/referential", "/app/dao/reviews", "/app/dao/settings", "/app/dao/simulator"],
};

const LEVELS = ["GRAVE", "MOYEN", "MINEUR"] as const;
type Level = (typeof LEVELS)[number];
type Finding = { level: Level; path: string; what: string };

const UUID = /[0-9a-f]{8}-[0-9a-f-]{27}/gi;
const model = (path: string) => path.replace(UUID, ":id");
// Le journal du dépôt est public : ni adresse e-mail, ni jeton, ni texte long.
const clean = (text: string) =>
  text.replace(/[\w.+%-]+@[\w.-]+/g, "[email]").replace(/eyJ[\w.-]{20,}/g, "[jeton]").replace(/\s+/g, " ").trim().slice(0, 180);

async function inspect(page: Page) {
  return page.evaluate(() => {
    const visible = (el: Element) => el.getClientRects().length > 0;
    const text = document.body.innerText;
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      titles: [...document.querySelectorAll("h1")].filter(visible).length,
      length: (document.querySelector("main") ?? document.body).innerText.trim().length,
      crash: !!document.querySelector('[data-testid="app-error"]') || /Application error|This page could not be found/.test(text),
      alerts: [...document.querySelectorAll('main [role="alert"]')].filter(visible).map(el => (el as HTMLElement).innerText.trim()).filter(Boolean),
      raw: text.match(/\bundefined\b|\bNaN\b|\[object |Invalid Date/g) ?? [],
      images: [...document.images].filter(img => visible(img) && img.complete && !img.naturalWidth).length,
      unnamed: [...document.querySelectorAll("button, a[href]")].filter(el => visible(el)
        && !(el as HTMLElement).innerText.trim() && !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")
        && !el.getAttribute("title") && !el.textContent?.trim() && !el.querySelector('img[alt]:not([alt=""])')).length,
      links: [...document.querySelectorAll('a[href^="/app"]')].map(el => el.getAttribute("href")!),
    };
  });
}

for (const role of Object.keys(ROLES) as Role[]) {
  test(`Détecteur ${ROLES[role].label} : tous les écrans atteignables`, async ({ as }, testInfo) => {
    test.setTimeout(BUDGET_MS + 60_000);
    const page = await as(role);
    const findings: Finding[] = [];
    let current = "/app";
    const add = (level: Level, what: string) => {
      const entry = { level, path: model(current), what: clean(what) };
      if (!findings.some(f => f.path === entry.path && f.what === entry.what)) findings.push(entry);
    };
    page.on("pageerror", error => add("GRAVE", `erreur JavaScript : ${error.message}`));
    page.on("console", message => {
      if (message.type() === "error" && !/Failed to load resource/.test(message.text())) add("MINEUR", `console : ${message.text()}`);
    });
    page.on("response", response => {
      if (response.status() < 400) return;
      const url = new URL(response.url());
      add(response.status() >= 500 ? "GRAVE" : "MOYEN", `HTTP ${response.status()} ${response.request().method()} ${model(url.pathname)}`);
    });

    const started = Date.now();
    const queue = [...START[role]];
    const queued = new Set(queue);
    const perModel = new Map<string, number>();
    const visited: string[] = [];
    while (queue.length && visited.length < MAX_PAGES && Date.now() - started < BUDGET_MS) {
      current = queue.shift()!;
      const key = model(current.split("#")[0]);
      if ((perModel.get(key) ?? 0) >= PER_MODEL) continue;
      perModel.set(key, (perModel.get(key) ?? 0) + 1);
      visited.push(current);
      const before = findings.length;
      const t0 = Date.now();
      try {
        await page.goto(current, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await expect(page.locator("h1:visible").first()).toBeVisible({ timeout: 20_000 });
        await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
        const elapsed = Date.now() - t0;
        if (elapsed > SLOW_MS) add("MOYEN", `écran lent (plus de ${SLOW_MS / 1000} s)`);
      } catch {
        add("GRAVE", "écran sans titre ou resté en chargement après 20 s");
      }
      if (/\/auth\/login/.test(page.url())) {
        add("GRAVE", "renvoi vers la connexion alors que la session est ouverte");
        break;
      }
      // Onglets et panneaux repliés : ouverture seule, aucune validation.
      for (const summary of (await page.locator("main details:not([open]) > summary:visible").all()).slice(0, 4)) {
        await summary.click({ timeout: 2_000 }).catch(() => undefined);
      }
      await page.waitForTimeout(400);
      const state = await inspect(page).catch(() => null);
      if (!state) add("GRAVE", "écran illisible");
      else {
        if (state.crash) add("GRAVE", "page d'erreur ou page introuvable");
        if (state.length < 40) add("GRAVE", "écran presque vide");
        if (state.overflow > 1) add("MOYEN", `débordement horizontal de ${state.overflow} px`);
        for (const alert of state.alerts) add("MOYEN", `alerte affichée : ${alert}`);
        for (const raw of new Set(state.raw)) add("MOYEN", `valeur technique visible : ${raw}`);
        if (state.images) add("MOYEN", `${state.images} image(s) cassée(s)`);
        if (state.titles > 1) add("MINEUR", `${state.titles} titres principaux`);
        if (state.unnamed) add("MINEUR", `${state.unnamed} bouton(s) ou lien(s) sans nom accessible`);
        for (const link of state.links) {
          if (!queued.has(link)) { queued.add(link); queue.push(link); }
        }
      }
      if (findings.slice(before).some(f => f.level !== "MINEUR")) {
        await testInfo.attach(`${testInfo.project.name}-${role}-${model(current).replace(/\W+/g, "-")}`, {
          body: await page.screenshot({ type: "jpeg", quality: 60 }), contentType: "image/jpeg",
        });
      }
    }

    findings.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.path.localeCompare(b.path));
    console.log(`DETECTEUR ${testInfo.project.name} ${role} : ${visited.length} écrans, ${findings.length} anomalie(s), ${queue.length} lien(s) non visité(s)`);
    for (const f of findings) console.log(`DETECTEUR ${testInfo.project.name} ${role} ${f.level} ${f.path} | ${f.what}`);
    await testInfo.attach("detecteur.json", { body: JSON.stringify({ role, visited: visited.map(model), findings }, null, 2), contentType: "application/json" });
    expect(visited.length, "au moins les écrans de départ").toBeGreaterThanOrEqual(START[role].length);
    expect(findings.filter(f => f.level === "GRAVE").map(f => `${f.path} : ${f.what}`), "anomalies graves").toEqual([]);
  });
}
