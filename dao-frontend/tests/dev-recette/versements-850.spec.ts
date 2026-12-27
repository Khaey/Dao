import type { Locator, Page } from "@playwright/test";
import { FIXTURES, resolveOwnedFixture, syntheticLabel } from "./transaction-fixtures";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";

// #850 — Recette DEV des versements déclarés, sur le chantier fictif « RECETTE 03/11 » du Client A.
// Chaque passage déclare un versement au libellé unique, le confirme, puis l'annule d'un commun accord :
// les montants du lot reviennent à leur valeur de départ et l'historique reste. Aucun mouvement d'argent.

const millimes = (text: string) => { const m = /([\d\s\u00a0\u202f]+(?:,\d{1,3})?)\s*TND/.exec(text); return m ? Math.round(Number(m[1].replace(/\s/g, "").replace(",", ".")) * 1000) : null; };
const LEFTOVER = /^RECETTE .*Versement .*\(test, ne pas traiter\)$/;
async function openPayments(page: Page, projectId: string) {
  await page.goto(`/app/native-execution/${projectId}?section=versements`);
  await waitForContent(page);
  const section = page.getByTestId("lot-payments");
  await section.waitFor();
  await expect(section.getByText("Chargement des versements…")).toHaveCount(0, { timeout: 20_000 });
  return section;
}
// #880 : situation du paiement du chantier, calculée d'après les versements (Planning › Suivi déclaratif).
async function openTracking(page: Page, projectId: string) {
  await page.goto(`/app/projects/${projectId}?tab=planning`);
  await waitForContent(page);
  await page.locator("summary").filter({ hasText: "Suivi déclaratif du chantier" }).click();
  await expect(page.locator("#planning-tracking")).not.toContainText("Chargement…", { timeout: 20_000 });
  return page.locator("#planning-tracking");
}
const figure = (detail: Locator, name: string) => detail.getByTestId("payment-reconciliation").locator("div").filter({ has: detail.page().getByText(name, { exact: true }) }).locator("dd");

test("Versements : déclaration en attente, confirmation, solde, rechargement et annulation", async ({ as, snap }, testInfo) => {
  const note = syntheticLabel("Versement", testInfo.project.name);
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  let section = await openPayments(client, projectId);
  let detail = section.getByTestId("payment-lot");
  const lotName = (await detail.getAttribute("aria-label"))!;
  const lotTitle = lotName.replace("Versements du lot ", "");

  // L'Artisan titulaire du lot ouvert ; l'autre Artisan ne doit pas voir ce lot.
  const holders: Page[] = [];
  for (const role of ["artisanA", "artisanB"] as const) {
    const page = await as(role);
    const own = await openPayments(page, projectId);
    if (await own.getByRole("row", { name: `Voir les versements : ${lotTitle}`, exact: true }).count()) holders.push(page);
    else await expect(page.locator("main")).not.toContainText(lotTitle);
  }
  expect(holders, "un seul Artisan de recette est titulaire du lot").toHaveLength(1);
  const artisan = holders[0];
  const openLot = async (page: Page) => {
    const own = await openPayments(page, projectId);
    await own.getByRole("row", { name: `Voir les versements : ${lotTitle}`, exact: true }).click();
    return own.getByTestId("payment-lot");
  };

  // Un passage interrompu laisse ses versements fictifs ouverts : les solder d'abord, par les mêmes gestes.
  const openLeftover = async (page: Page, state: string) => {
    const lot = await openLot(page);
    const rows = lot.getByRole("grid").getByRole("row", { name: /^Ouvrir le versement/ }).filter({ hasText: state });
    for (let i = 0; i < await rows.count(); i++) {
      await rows.nth(i).click();
      const panel = page.getByRole("dialog", { name: "Détail du versement" });
      if (await panel.getByText(LEFTOVER).count()) return panel;
      await panel.getByRole("button", { name: "Fermer" }).click();
    }
    return null;
  };
  const cancelLabel = "Pourquoi annuler ce versement confirmé ?";
  for (let left; (left = await openLeftover(client, "À confirmer"));) {
    await left.getByRole("button", { name: "Retirer" }).click();
    await left.getByLabel("Pourquoi retirez-vous cette déclaration ?").fill("Reste d'une recette interrompue (test)");
    await left.getByRole("button", { name: "Retirer", exact: true }).click();
    await expect(client.getByTestId("payment-message")).toContainText("Déclaration retirée");
  }
  for (let left; (left = await openLeftover(client, "Confirmé"));) {
    await left.getByRole("button", { name: "Demander l’annulation" }).click();
    await left.getByLabel(cancelLabel).fill("Reste d'une recette interrompue (test)");
    await left.getByRole("button", { name: "Demander l’annulation" }).click();
    await expect(client.getByTestId("payment-message")).toContainText("Demande envoyée");
    const answer = await openLeftover(artisan, "Annulation demandée");
    await answer!.getByRole("button", { name: "Accepter l’annulation" }).click();
    await expect(artisan.getByTestId("payment-message")).toContainText("annulé d’un commun accord");
  }
  detail = await openLot(client);

  const before = millimes(await figure(detail, "Payé et confirmé").innerText()) ?? 0;
  const engaged = millimes(await figure(detail, "Engagé").innerText())!;
  await detail.getByRole("button", { name: "Déclarer un versement" }).click();
  const form = detail.getByTestId("payment-form");
  await form.getByLabel("Montant versé (TND)").fill("2 100");
  await form.getByLabel("Date du versement").fill("2026-12-01");
  await form.getByLabel(/^Note/).fill(note);
  await form.getByRole("button", { name: "Déclarer", exact: true }).click();
  await expect(section.getByTestId("payment-message")).toContainText("après la confirmation de l’Artisan");
  // Une déclaration ne change pas le payé.
  expect(millimes(await figure(detail, "Payé et confirmé").innerText()) ?? 0).toBe(before);
  await snap(client, "versement-declare-client");
  await expectNoHorizontalOverflow(client);
  await expect((await openTracking(client, projectId)).getByTestId("payment-status-auto")).toContainText(before ? "Partiellement payé" : "Non payé");

  // La ligne la plus récente à confirmer est ouverte et vérifiée par sa note unique.
  const openPayment = async (page: Page, lot: Locator, state: string) => {
    const rows = lot.getByRole("grid").getByRole("row", { name: /^Ouvrir le versement/ }).filter({ hasText: state });
    for (let i = 0; i < await rows.count(); i++) {
      await rows.nth(i).click();
      const panel = page.getByRole("dialog", { name: "Détail du versement" });
      if (await panel.getByText(note, { exact: true }).count()) return panel;
      await panel.getByRole("button", { name: "Fermer" }).click();
    }
    throw new Error("Versement de recette introuvable");
  };
  let own = await openLot(artisan);
  let panel = await openPayment(artisan, own, "À confirmer");
  await snap(artisan, "versement-a-confirmer-artisan");
  await panel.getByRole("button", { name: "J’ai reçu ce montant" }).click();
  await expect(artisan.getByTestId("payment-message")).toContainText("Réception confirmée");

  // Historique complet : attesté par une partie, confirmé par l'autre (une seule fois par lot).
  detail = await openLot(client);
  if (await detail.getByRole("button", { name: "Tous les versements sont saisis" }).count()) {
    await detail.getByRole("button", { name: "Tous les versements sont saisis" }).click();
    own = await openLot(artisan);
    await own.getByRole("button", { name: "Oui, l’historique est complet" }).click();
    await expect(artisan.getByTestId("payment-message")).toContainText("Historique complet");
  }

  // Stable après rechargement : le versement compte une seule fois et le solde suit.
  for (let i = 0; i < 2; i++) {
    detail = await openLot(client);
    expect(millimes(await figure(detail, "Payé et confirmé").innerText())).toBe(before + 2_100_000);
    expect(millimes(await figure(detail, "Solde du contrat").innerText())).toBe(Math.abs(engaged - before - 2_100_000));
  }
  await snap(client, "versement-confirme-client");
  await expect((await openTracking(client, projectId)).getByTestId("payment-status-auto")).toContainText("Partiellement payé");
  await snap(client, "situation-paiement-client");
  await expectNoHorizontalOverflow(client);
  // Titulaire d'un lot mais pas membre du chantier : la page du chantier, donc sa situation globale, lui reste fermée.
  await artisan.goto(`/app/projects/${projectId}?tab=planning`);
  await expect(artisan.locator("main")).toContainText("Chantier indisponible", { timeout: 20_000 });
  await expect(artisan.locator("main")).not.toContainText("Partiellement payé");
  detail = await openLot(client);

  // Annulation d'un commun accord : retour aux montants de départ.
  panel = await openPayment(client, detail, "Confirmé");
  await panel.getByRole("button", { name: "Demander l’annulation" }).click();
  await panel.getByLabel(cancelLabel).fill("Fin de recette #850 (test, ne pas traiter)");
  await panel.getByRole("button", { name: "Demander l’annulation" }).click();
  await expect(client.getByTestId("payment-message")).toContainText("Demande envoyée");
  own = await openLot(artisan);
  panel = await openPayment(artisan, own, "Annulation demandée");
  await panel.getByRole("button", { name: "Accepter l’annulation" }).click();
  await expect(artisan.getByTestId("payment-message")).toContainText("annulé d’un commun accord");
  detail = await openLot(client);
  expect(millimes(await figure(detail, "Payé et confirmé").innerText()) ?? 0).toBe(before);
});

test("Versements : rapprochement dans Budget et Synthèse, bilan de réception, refus d’un tiers", async ({ as, snap }) => {
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  await client.goto(`/app/projects/${projectId}?tab=budget`);
  await waitForContent(client);
  await expect(client.getByTestId("budget-payments").getByRole("link", { name: /Versements et justificatifs/ })).toBeVisible({ timeout: 20_000 });
  await snap(client, "versements-budget");
  await expectNoHorizontalOverflow(client);
  await client.goto(`/app/projects/${projectId}`);
  await waitForContent(client);
  await expect(client.getByTestId("today-money")).toContainText("Reste à payer", { timeout: 20_000 });
  await snap(client, "versements-synthese");
  await expectNoHorizontalOverflow(client);
  await client.goto(`/app/native-execution/${projectId}/reception`);
  await waitForContent(client);
  await expect(client.getByRole("grid", { name: "Bilan technique par lot" })).toBeVisible({ timeout: 30_000 });
  // Limité au contenu : Next.js garde un annonceur de page role=alert, vide, hors de <main>.
  await expect(client.locator("main").getByRole("alert")).toHaveCount(0);
  await snap(client, "bilan-reception");
  await expectNoHorizontalOverflow(client);

  const stranger = await as("clientB");
  const section = await openPayments(stranger, projectId);
  await expect(section).toContainText("Les versements sont réservés");
  await expect(section).not.toContainText("TND");
});

// #992 : un trop versé sur un lot ne cache pas ce qui reste à payer sur un autre. Les deux versements sont ensuite annulés.
test("Versements : reste à payer et trop versé séparés entre deux lots", async ({ as, snap }, testInfo) => {
  // Deux lots, deux Artisans, puis remise en état : plus long que les autres scénarios, surtout quand DEV est lent.
  test.setTimeout(300_000);
  const note = syntheticLabel("Versement", testInfo.project.name);
  const client = await as("clientA");
  const projectId = await resolveOwnedFixture(client, FIXTURES.awarded);
  const lots = (await openPayments(client, projectId)).getByRole("grid", { name: "Versements par lot" }).getByRole("row", { name: /^Voir les versements : / });
  const names = await lots.evaluateAll(rows => rows.map(row => row.getAttribute("aria-label")!));
  expect(names, "le chantier de recette a deux lots attribués").toHaveLength(2);
  const openLot = async (page: Page, name: string) => {
    const section = await openPayments(page, projectId);
    await section.getByRole("row", { name, exact: true }).click();
    const detail = section.getByTestId("payment-lot");
    await expect(detail).toHaveAccessibleName(name.replace("Voir les versements : ", "Versements du lot "));
    return detail;
  };
  const openPayment = async (page: Page, name: string, state: string) => {
    const rows = (await openLot(page, name)).getByRole("grid").getByRole("row", { name: /^Ouvrir le versement/ }).filter({ hasText: state });
    for (let i = 0; i < await rows.count(); i++) {
      await rows.nth(i).click();
      const panel = page.getByRole("dialog", { name: "Détail du versement" });
      if (await panel.getByText(note, { exact: true }).count()) return panel;
      await panel.getByRole("button", { name: "Fermer" }).click();
    }
    return null;
  };
  const holders = new Map<string, Page>();
  const holderOf = async (name: string) => {
    if (holders.has(name)) return holders.get(name)!;
    for (const role of ["artisanA", "artisanB"] as const) {
      const page = await as(role);
      if (await (await openPayments(page, projectId)).getByRole("row", { name, exact: true }).count()) { holders.set(name, page); return page; }
    }
    throw new Error("Aucun Artisan de recette n'est titulaire du lot");
  };

  try {
    // 1 000 TND de trop sur le premier lot, 1 000 TND encore dus sur le second.
    for (const [index, name] of names.entries()) {
      const artisan = await holderOf(name);
      let detail = await openLot(client, name);
      const due = millimes(await figure(detail, "Engagé").innerText())! - (millimes(await figure(detail, "Payé et confirmé").innerText()) ?? 0);
      await detail.getByRole("button", { name: "Déclarer un versement" }).click();
      const form = detail.getByTestId("payment-form");
      await form.getByLabel("Montant versé (TND)").fill(String((due + (index ? -1_000_000 : 1_000_000)) / 1000));
      await form.getByLabel("Date du versement").fill("2026-12-01");
      await form.getByLabel(/^Note/).fill(note);
      await form.getByRole("button", { name: "Déclarer", exact: true }).click();
      await expect(client.getByTestId("payment-message")).toContainText("après la confirmation de l’Artisan");
      await (await openPayment(artisan, name, "À confirmer"))!.getByRole("button", { name: "J’ai reçu ce montant" }).click();
      await expect(artisan.getByTestId("payment-message")).toContainText("Réception confirmée");
      detail = await openLot(client, name);
      const attest = detail.getByRole("button", { name: "Tous les versements sont saisis" });
      if (await attest.count()) {
        await attest.click();
        await (await openLot(artisan, name)).getByRole("button", { name: "Oui, l’historique est complet" }).click();
        await expect(artisan.getByTestId("payment-message")).toContainText("Historique complet");
      }
    }
    await client.goto(`/app/projects/${projectId}`);
    const money = client.getByTestId("today-money");
    await expect(money).toContainText(/Reste à payer\s*1\s000\sTND\s*Versé en trop\s*1\s000\sTND\s*Solde net\s*0\sTND/, { timeout: 30_000 });
    await snap(client, "versements-trop-verse-synthese");
    await expectNoHorizontalOverflow(client);
    await client.goto(`/app/projects/${projectId}?tab=budget`);
    await expect(client.getByTestId("budget-payments")).toContainText(/Reste à payer\s*1\s000\sTND\s*Versé en trop\s*1\s000\sTND/, { timeout: 30_000 });
    await snap(client, "versements-trop-verse-budget");
    await expectNoHorizontalOverflow(client);
  } finally {
    // Remise en état d'un commun accord : aucun versement fictif ne reste compté.
    for (const name of names) {
      const waiting = await openPayment(client, name, "À confirmer");
      if (waiting) {
        await waiting.getByRole("button", { name: "Retirer" }).click();
        await waiting.getByLabel("Pourquoi retirez-vous cette déclaration ?").fill("Fin de recette #992 (test, ne pas traiter)");
        await waiting.getByRole("button", { name: "Retirer", exact: true }).click();
        await expect(client.getByTestId("payment-message")).toContainText("Déclaration retirée");
        continue;
      }
      const confirmed = await openPayment(client, name, "Confirmé");
      if (!confirmed) continue;
      await confirmed.getByRole("button", { name: "Demander l’annulation" }).click();
      await confirmed.getByLabel("Pourquoi annuler ce versement confirmé ?").fill("Fin de recette #992 (test, ne pas traiter)");
      await confirmed.getByRole("button", { name: "Demander l’annulation" }).click();
      await expect(client.getByTestId("payment-message")).toContainText("Demande envoyée");
      const artisan = await holderOf(name);
      await (await openPayment(artisan, name, "Annulation demandée"))!.getByRole("button", { name: "Accepter l’annulation" }).click();
      await expect(artisan.getByTestId("payment-message")).toContainText("annulé d’un commun accord");
    }
  }
});
