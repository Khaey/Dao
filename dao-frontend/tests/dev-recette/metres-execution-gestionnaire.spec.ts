import { randomUUID } from "node:crypto";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { hasSession } from "./roles";

// #605 T3 / #577 : transaction tests are INDEPENDENT (no serial ordering,
// cross-test handoff files, or reuse of a previously submitted takeoff).
// Each execution creates a uniquely named synthetic measurement and leaves
// approved history immutable. Tests run only in explicitly selected DEV recipes,
// never as part of the automatic read-only smoke. Do not delete shared DEV rows.
//
// Remaining fixture prerequisite (explicit and fail-closed): the existing
// RECETTE project fixtures must still belong to Client A and have the expected
// attribution/manager. No generic historical UUID is suitable for real Clients.
const AWARDED_PROJECT = "a5aed924-00b0-4a5c-b976-314bea21a514";
const PREPARATION_PROJECT = "282fb60d-f704-4554-8ac5-d0cfcbd2af21";
const WORK = "Carrelage et faïence";
const day = new Date().toLocaleDateString("fr-FR", {
  day:"2-digit", month:"2-digit", timeZone:"Africa/Tunis",
});
const escape = (value:string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function testName(kind:"Exécution"|"Prévisionnel", device:string){
  return `RECETTE ${day} — ${kind} sol ${device} ${randomUUID().slice(0,8)} (test, ne pas traiter)`;
}
async function projectTakeoffs(page:import("@playwright/test").Page,project:string,execution:boolean){
  await page.goto(execution
    ?`/app/native-execution/${project}?section=metres`
    :`/app/projects/${project}/metres`);
  await waitForContent(page);
}
async function createAndSubmit(page:import("@playwright/test").Page,name:string){
  await page.getByRole("button",{name:`Nouveau métré : ${WORK}`,exact:true}).first().click();
  const editor=page.getByTestId("takeoff-editor");
  await editor.getByLabel("Nom du métré").fill(name);
  await editor.getByLabel("Surface — valeur",{exact:true}).fill("12,5");
  await editor.getByLabel("Surface — unité",{exact:true}).selectOption("m2");
  await editor.getByLabel("Surface — provenance",{exact:true}).selectOption("survey");
  await editor.getByLabel("Surface — référence",{exact:true}).fill("Relevé fictif de recette");
  await editor.getByRole("button",{name:"Calculer et enregistrer"}).click();
  const detail=page.getByTestId("takeoff-detail");
  await expect(detail.getByRole("heading",{name})).toBeVisible();
  await expect(detail.getByTestId("takeoff-result")).toHaveText(/^12,5(0*)? m²$/);
  await detail.getByRole("button",{name:"Soumettre pour validation"}).click();
  await expect(detail.getByText("En attente de validation technique").first()).toBeVisible();
}
async function validateAsManager(page:import("@playwright/test").Page,name:string){
  await page.getByRole("button",{name:new RegExp(escape(name))}).click();
  const detail=page.getByTestId("takeoff-detail");
  await detail.getByLabel("Note").fill("Relevé contrôlé (recette)");
  await detail.getByRole("button",{name:"Valider la révision 1"}).click();
  await expect(detail.getByText("Révision validée de référence : 1")).toBeVisible();
}

test("Suivi du chantier : le Client crée et soumet un métré d’exécution sur un ouvrage attribué",async ({as,snap},info)=>{
  const client=await as("clientA");
  await projectTakeoffs(client,AWARDED_PROJECT,true);
  await expect(client.getByText("Métrés d’exécution, à partir des dimensions relevées sur le chantier.")).toBeVisible();
  await expect(client.getByTestId("takeoff-budget")).toHaveCount(0);
  await createAndSubmit(client,testName("Exécution",info.project.name));
  await expect(client.locator("main")).not.toContainText(/\bTND\b/);
  await snap(client,"execution-cree-soumis-client");
  await expectNoHorizontalOverflow(client);
});

test("Suivi du chantier : le Gestionnaire affecté valide SON métré d’exécution frais et indépendant",async ({as,snap},info)=>{
  test.skip(!hasSession("gestionnaire"),"Compte Gestionnaire de recette non configuré");
  const name=testName("Exécution",info.project.name);
  const client=await as("clientA");
  await projectTakeoffs(client,AWARDED_PROJECT,true);
  await createAndSubmit(client,name);
  const manager=await as("gestionnaire");
  await projectTakeoffs(manager,AWARDED_PROJECT,true);
  await validateAsManager(manager,name);
  await snap(manager,"execution-valide-gestionnaire");
  await expectNoHorizontalOverflow(manager);
});

test("Métrés prévisionnels : le Client soumet sur un chantier en préparation avec Gestionnaire affecté",async ({as,snap},info)=>{
  const client=await as("clientA");
  await projectTakeoffs(client,PREPARATION_PROJECT,false);
  await expect(client.getByTestId("validation-policy")).toContainText(/gestionnaire D\.A\.O\. est affecté|le gestionnaire affecté peut aussi les valider/);
  await createAndSubmit(client,testName("Prévisionnel",info.project.name));
  await snap(client,"previsionnel-soumis-client");
  await expectNoHorizontalOverflow(client);
});

test("Métrés prévisionnels : le Gestionnaire affecté valide SON métré frais et indépendant",async ({as,snap},info)=>{
  test.skip(!hasSession("gestionnaire"),"Compte Gestionnaire de recette non configuré");
  const name=testName("Prévisionnel",info.project.name);
  const client=await as("clientA");
  await projectTakeoffs(client,PREPARATION_PROJECT,false);
  await createAndSubmit(client,name);
  const manager=await as("gestionnaire");
  await projectTakeoffs(manager,PREPARATION_PROJECT,false);
  await expect(manager.getByTestId("validation-policy")).toContainText("Vous êtes le gestionnaire affecté à ce chantier");
  await validateAsManager(manager,name);
  await snap(manager,"previsionnel-valide-gestionnaire");
  await expectNoHorizontalOverflow(manager);
});
