import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, waitForContent } from "./support";

// #605 T3 — identifiers are discovered through the Client A UI, not embedded
// as stale project UUIDs. These titles identify previously provisioned TEST
// fixtures in Supabase DEV; missing or mis-owned fixtures fail closed.
export const FIXTURES = Object.freeze({
  awarded:"RECETTE 03/11 — Rénovation appartement Sousse (test, ne pas traiter)",
  preparation:"RECETTE 09/12 — Métrés validés par le Gestionnaire (test, ne pas traiter)",
  assistant:"Construction d’une villa à Sousse", // historical Client A fixture; no real user data
});
export async function resolveOwnedFixture(client: Page, title: string) {
  await client.goto("/app/projects");
  await waitForContent(client);
  const link=client.getByRole("link",{name:title,exact:true}).first();
  await expect(link,"Fixture Client A absente : ne pas écrire sur un autre chantier").toBeVisible();
  const match=new RegExp("^/app/projects/([0-9a-f-]{36})$").exec((await link.getAttribute("href"))??"");
  expect(match,"Lien d'un projet Client A de recette obligatoire").not.toBeNull();
  return match![1];
}
export function syntheticLabel(topic:string,device:string){
  const day=new Date().toLocaleDateString("fr-FR",{
    day:"2-digit",month:"2-digit",timeZone:"Africa/Tunis",
  });
  return `RECETTE ${day} — ${topic} ${device} ${randomUUID().slice(0,8)} (test, ne pas traiter)`;
}
