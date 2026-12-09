import fs from "node:fs";
import path from "node:path";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { hasSession, outputRoot } from "./roles";

// #577 — deux scénarios restés non testés sur DEV (09/12/2026) :
//  1. création d'un métré d'exécution sur un ouvrage attribué (Suivi du chantier, Client propriétaire) ;
//  2. validation d'un métré par le Gestionnaire affecté (compte facultatif DAO_RECETTE_GESTIONNAIRE_*).
// Écrit uniquement des métrés d'exécution fictifs « RECETTE jj/mm — … (test, ne pas traiter) » ; aucune suppression, aucun prix.
// Chantier « RECETTE 03/11 — Rénovation appartement Sousse » (Client A), lots attribués : l'ouvrage
// « Carrelage et faïence » y est entré par une modification de périmètre acceptée (#587).
const AWARDED_PROJECT = "a5aed924-00b0-4a5c-b976-314bea21a514";
const WORK = "Carrelage et faïence";
const day = new Date().toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Africa/Tunis" });

// Le nom du métré créé par le Client est transmis au scénario Gestionnaire du même appareil.
const handoff = (device: string) => path.join(outputRoot(), "sessions-non-publiees", `metre-execution-${device}.txt`);

test.describe.configure({ mode: "serial" });

test("Suivi du chantier : le Client crée et soumet un métré d’exécution sur un ouvrage attribué", async ({ as, snap }, info) => {
  const page = await as("clientA");
  await page.goto(`/app/native-execution/${AWARDED_PROJECT}?section=metres`);
  await waitForContent(page);
  await expect(page.getByText("Métrés d’exécution, à partir des dimensions relevées sur le chantier.")).toBeVisible();
  await expect(page.getByTestId("takeoff-budget")).toHaveCount(0);

  await page.getByRole("button", { name: `Nouveau métré : ${WORK}`, exact: true }).first().click();
  const name = `RECETTE ${day} — Exécution sol ${info.project.name} ${Date.now() % 100000} (test, ne pas traiter)`;
  const editor = page.getByTestId("takeoff-editor");
  await editor.getByLabel("Nom du métré").fill(name);
  await editor.getByLabel("Surface — valeur", { exact: true }).fill("12,5");
  await editor.getByLabel("Surface — unité", { exact: true }).selectOption("m2");
  await editor.getByLabel("Surface — provenance", { exact: true }).selectOption("survey");
  await editor.getByLabel("Surface — référence", { exact: true }).fill("Relevé fictif de recette");
  await editor.getByRole("button", { name: "Calculer et enregistrer" }).click();

  const detail = page.getByTestId("takeoff-detail");
  await expect(detail.getByRole("heading", { name })).toBeVisible();
  await expect(detail.getByTestId("takeoff-result")).toHaveText(/^12,5(0*)? m²$/);
  await detail.getByRole("button", { name: "Soumettre pour validation" }).click();
  await expect(detail.getByText("En attente de validation technique").first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/\bTND\b/);
  await snap(page, "execution-cree-soumis-client");
  await expectNoHorizontalOverflow(page);

  fs.mkdirSync(path.dirname(handoff(info.project.name)), { recursive: true });
  fs.writeFileSync(handoff(info.project.name), name);
});

test("Suivi du chantier : le Gestionnaire affecté valide le métré d’exécution soumis", async ({ as, snap }, info) => {
  test.skip(!hasSession("gestionnaire"), "Compte Gestionnaire de recette non configuré (DAO_RECETTE_GESTIONNAIRE_EMAIL)");
  const name = fs.readFileSync(handoff(info.project.name), "utf8");
  const page = await as("gestionnaire");
  await page.goto(`/app/native-execution/${AWARDED_PROJECT}?section=metres`);
  await waitForContent(page);
  await page.getByRole("button", { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).click();
  const detail = page.getByTestId("takeoff-detail");
  await detail.getByLabel("Note").fill("Relevé contrôlé (recette)");
  await detail.getByRole("button", { name: "Valider la révision 1" }).click();
  await expect(detail.getByText("Révision validée de référence : 1")).toBeVisible();
  await snap(page, "execution-valide-gestionnaire");
  await expectNoHorizontalOverflow(page);
});
