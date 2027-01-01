import type { Locator, Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, test, waitForContent } from "./support";
import { syntheticLabel } from "./transaction-fixtures";
import { openProjectTab } from "../e2e/support/flow";

// Recette transactionnelle sur un chantier RECETTE neuf, jamais sur une fiche
// existante. Pas de publication, d'envoi d'e-mail ni de paiement bancaire.
// Les deux configurations sont suivies telles qu'elles sont servies sur DEV.
const spec = "tests/dev-recette/private-journey-1124.spec.ts";
const site = "https://dao-dev.logiclab.fr";

test.use({ screenshot: "off", trace: "off", video: "off", actionTimeout: 20_000 });

test("#1124 DEV : chantier privé, du premier écran au suivi et à la clôture", async ({ as }, info) => {
  test.skip(process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
    process.env.GITHUB_REF !== "refs/heads/main" || process.env.INPUT_SPECS?.trim() !== spec,
    "Recette transactionnelle manuelle, isolée sur main uniquement");
  test.setTimeout(900_000);
  expect(info.project.use.baseURL).toBe(site);
  const email = process.env.DAO_RECETTE_ARTISAN_A_EMAIL?.trim();
  if (!email || !process.env.DAO_RECETTE_CLIENT_A_EMAIL ||
      email.toLowerCase() === process.env.DAO_RECETTE_CLIENT_A_EMAIL.trim().toLowerCase())
    throw Error("Comptes de recette distincts requis");

  const client = await as("clientA");
  const artisan = await as("artisanA");
  const title = syntheticLabel("Rénovation privée 1124", info.project.name);
  const name = "Artisan fictif RECETTE 1124";
  const lots = ["Étanchéité RECETTE", "Carrelage RECETTE"];
  const start = Date.now();
  let clicks = 0, stage = "accueil";
  const click = async (target: Locator) => { await target.click(); clicks++; };
  const checkpoint = async (page: Page, name: string) => {
    stage = name;
    await expectNoHorizontalOverflow(page);
    // Aucun nom de compte, lien d'invitation ou jeton dans le rapport.
    console.log(`#1124 ${info.project.name} : ${name} ; clics_suivis=${clicks} ; secondes=${Math.round((Date.now() - start) / 1000)}`);
  };
  const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

  try {
    await client.goto("/app");
    await waitForContent(client);
    // Le tableau de bord des clients ayant déjà un lot attribué n'affiche pas
    // « Nouveau chantier ». La liste reste l'entrée commune, y compris sur mobile.
    await click(client.getByRole("link", { name: "Mes chantiers", exact: true }).first());
    await click(client.getByRole("link", { name: "Nouveau chantier" }).first());
    await click(client.getByTestId("entry-existing"));
    await expect(client.getByLabel("Quels travaux ?")).toBeVisible();
    const v2 = await client.getByRole("heading", { name: "J’ai déjà mon artisan", exact: true }).isVisible();
    await client.getByLabel("Quels travaux ?").fill(title);
    await click(button(client, "Choisir dans une liste"));
    await client.getByLabel("Gouvernorat").selectOption({ label: "Sousse" });
    if (v2) {
      await client.getByLabel("Nom de votre artisan").fill(name);
      await click(client.getByText("Ajouter des précisions"));
      // Aucun e-mail envoyé : le lien affiché sera ouvert dans la session Artisan.
      await client.getByLabel("Nom du lot").first().fill(lots[0]);
      await click(button(client, "Ajouter un lot à cet artisan"));
      await client.getByLabel("Nom du lot").last().fill(lots[1]);
      await click(button(client, "Commencer le suivi"));
      await expect(client.getByTestId("notebook-journey-guide")).toContainText("Votre carnet reste privé");
    } else {
      await client.getByLabel("Nom de l’artisan 1").fill(name);
      await client.getByLabel("Email de l’artisan 1").fill(email);
      await client.getByLabel("Métier de l’artisan 1").selectOption({ label: "Entreprise générale" });
      await click(client.getByText("Lot et budget"));
      await client.getByLabel("Nom du lot de l’artisan 1").fill(lots[0]);
      await click(button(client, "Créer mon chantier"));
      await expect(client.getByRole("heading", { name: "Chantier et invitations prêts" })).toBeVisible();
    }
    await checkpoint(client, v2 ? "carnet-v2-prive" : "invitation-classique");
    if (v2) {
      // Mélange explicite : un lot séparé reste en brouillon, sans publication.
      await click(button(client, "Ajouter d’autres travaux"));
      await expect(client.getByLabel("Travaux à consulter")).toBeVisible();
      await client.getByLabel("Nom du lot", { exact: true }).fill("Plomberie consultation RECETTE");
      await client.getByLabel("Métier", { exact: true }).selectOption({ label: "Plomberie" });
      await client.getByLabel("Travaux à consulter").fill("Réseau fictif de recette, à ne pas publier.");
      await click(button(client, "Choisir ce lot pour consultation"));
      await expect(client.getByRole("heading", { name: "Plomberie consultation RECETTE" })).toBeVisible();
      await expect(client.getByText("Consultation souhaitée", { exact: true })).toBeVisible();
      await click(button(client, "Inviter cet artisan"));
    }
    const invitation = await client.getByLabel(/Lien d’invitation/).inputValue();
    // Le lien est un secret à usage unique. Ne jamais le joindre au rapport.
    const url = new URL(invitation);
    if (url.origin !== site || !/^\/invite\/[a-f0-9]{64}$/.test(url.pathname)) throw Error("Lien inattendu");
    if (!v2) await click(client.getByRole("link", { name: "Ouvrir le chantier" }));
    await artisan.goto("/app");
    await waitForContent(artisan);
    // Simule le lien que l'Artisan a reçu, sans le faire figurer dans un goto Playwright.
    await artisan.evaluate(link => window.location.assign(link), invitation);
    if (v2) {
      await click(button(artisan, "Confirmer mon identité"));
      await expect(artisan.getByText("Identité transmise.", { exact: false })).toBeVisible();
      await client.reload();
      await click(button(client, "C’est bien mon artisan"));
      await click(client.getByRole("dialog").getByRole("button", { name: "Confirmer", exact: true }));
      await expect(client.getByText("Identité confirmée · attente Artisan")).toBeVisible();
      await click(button(artisan, "Actualiser la confirmation"));
    }
    await click(button(artisan, "Confirmer et rejoindre le chantier"));
    await checkpoint(artisan, "artisan-rattache");
    await client.reload();

    // Les ouvrages se règlent depuis l'entrée proposée dans le chantier.
    if (v2) {
      await click(client.getByRole("link", { name: "Ouvrages et quantités" }));
    } else {
      await openProjectTab(client, "Travaux"); clicks++;
      await click(button(client, "Ajouter un lot"));
      await client.getByLabel("Métier", { exact: true }).selectOption({ label: "Plomberie" });
      await client.getByLabel("Intitulé du lot").fill(lots[1]);
      await client.getByLabel("Travaux à faire").fill("Travaux fictifs de recette, aucun chantier réel.");
      await click(button(client, "Ajouter la demande"));
      const assignment = client.getByLabel(`Professionnel de ${lots[1]}`);
      await expect(assignment.getByRole("option")).toHaveCount(2);
      await assignment.selectOption({ index: 1 });
      await click(client.getByRole("link", { name: "Ouvrir « Ouvrages et quantités »" }));
    }
    await expect(client.getByRole("heading", { name: "Ouvrages et quantités" })).toBeVisible();
    for (const [i, lot] of lots.entries()) {
      await client.getByLabel("Ajouter des ouvrages dans un lot").filter({ visible: true }).first().selectOption({ label: lot });
      const picker = client.getByTestId("work-picker");
      await click(picker.getByText("L’ouvrage n’est pas dans la liste"));
      await picker.getByLabel("Ouvrage hors référentiel").fill(`Ouvrage fictif ${i + 1} RECETTE`);
      await click(picker.getByRole("button", { name: "Ajouter", exact: true }));
      await expect(client.getByText(`Ouvrage fictif ${i + 1} RECETTE`, { exact: true }).first()).toBeVisible();
    }
    await checkpoint(client, "deux-lots-et-ouvrages");
    await click(client.getByRole("link", { name: v2 ? "Retour au carnet privé" : "Retour au chantier" }));
    if (!v2) await openProjectTab(client, "Aujourd’hui");
    await expect(client.getByTestId(v2 ? "notebook-journey-guide" : "private-journey-guide")).toBeVisible();

    // Retrouver le chantier depuis la liste, et non une URL de projet connue.
    await artisan.goto("/app");
    await waitForContent(artisan);
    await click(artisan.getByRole("link", { name: "Voir mes chantiers" }));
    await click(artisan.getByRole("link", { name: title }).first());
    for (const [i, lot] of lots.entries()) {
      const guide = artisan.getByTestId(v2 ? "notebook-journey-guide" : "private-journey-guide");
      await click(guide.getByRole("button", { name: "Préparer mon offre privée" }));
      await artisan.getByLabel("Lot", { exact: true }).selectOption({ label: lot });
      await artisan.getByLabel("Prix en TND").fill(String(1000 + i * 100));
      await artisan.getByLabel("Prestations incluses").fill("Prestation fictive RECETTE, sans intervention réelle.");
      await click(button(artisan, "Envoyer l'offre au Client"));
      await expect(artisan.getByText("Offre envoyée au Client. Elle reste privée.")).toBeVisible();
      await artisan.reload();
      if (!v2) await openProjectTab(artisan, "Aujourd’hui");
    }
    await checkpoint(artisan, "offres-privees-envoyees");
    await client.reload();
    for (const lot of lots) {
      await click(client.getByTestId(v2 ? "notebook-journey-guide" : "private-journey-guide")
        .getByRole("button", { name: "Examiner les offres privées" }));
      const offer = client.locator("li").filter({ hasText: lot }).filter({ has: button(client, "Accepter et attribuer") });
      await click(offer.getByRole("button", { name: "Accepter et attribuer" }));
      await expect(client.locator("li").filter({ hasText: lot }).filter({ hasText: "Attribuée" })).toBeVisible();
      await client.reload();
      if (!v2) await openProjectTab(client, "Aujourd’hui");
    }
    await checkpoint(client, "attribution-privee");
    if (v2) {
      // Seul le lot de consultation est envoyé en revue ; aucune publication automatique.
      await click(button(client, "Envoyer pour revue"));
      await click(client.getByRole("dialog").getByRole("button", { name: "Envoyer pour revue", exact: true }));
      await expect(client.getByText("En revue", { exact: true })).toBeVisible();
      const manager = await as("gestionnaire");
      await manager.goto("/app/dao");
      await waitForContent(manager);
      await click(manager.getByRole("link", { name: /Ouvrir la file/ }));
      const row = manager.getByRole("grid", { name: "Revues en attente" }).getByRole("row").filter({ hasText: title });
      await click(row);
      const panel = manager.getByRole("dialog", { name: "Examen du dossier" });
      await expect(panel.getByText("Plomberie consultation RECETTE", { exact: true })).toBeVisible();
      if (await panel.getByRole("button", { name: "Prendre en charge" }).isVisible())
        await click(panel.getByRole("button", { name: "Prendre en charge" }));
      await click(panel.getByRole("button", { name: "Passer en revue DAO" }));
      await click(panel.getByRole("button", { name: "Approuver", exact: true }));
      await expect(row).toHaveCount(0);
      // La revue peut voir le dossier complet, mais seuls les lots éligibles
      // doivent être proposés à la publication. Ne pas publier.
      await click(manager.getByRole("link", { name: "Préparer la publication" }));
      await expect(manager.getByRole("checkbox", { name: /Plomberie consultation RECETTE/ })).toBeVisible();
      await expect(manager.getByRole("checkbox", { name: new RegExp(lots[0]) })).toHaveCount(0);
      await checkpoint(manager, "consultation-revue-sans-publication");
      await client.reload();
    }
    await click(client.getByTestId(v2 ? "notebook-journey-guide" : "private-journey-guide")
      .getByRole("link", { name: "Ouvrir le suivi du chantier" }));
    await artisan.reload();
    if (!v2) await openProjectTab(artisan, "Aujourd’hui");
    await click(artisan.getByTestId(v2 ? "notebook-journey-guide" : "private-journey-guide")
      .getByRole("link", { name: "Ouvrir le suivi du chantier" }));
    const section = async (page: Page, label: string) =>
      click(page.getByRole("navigation", { name: "Sections du suivi" }).getByRole("button", { name: label, exact: true }));
    const selectPayment = async (page: Page, lot: string) => {
      await click(page.getByRole("grid", { name: "Paiements par lot" }).getByRole("row", { name: `Voir les paiements : ${lot}` }));
      const detail = page.getByTestId("payment-lot").filter({ hasText: lot });
      await expect(detail).toBeVisible();
      return detail;
    };
    await section(artisan, "Carnet de chantier");
    for (const lot of lots) {
      const entry = artisan.locator("details").filter({ hasText: "Consigner une intervention" });
      await click(entry.locator("summary").first());
      await entry.getByLabel("Lot attribué").selectOption({ label: lot });
      await entry.getByLabel("Rapport court").fill("Travaux fictifs terminés, contrôle de recette.");
      await entry.getByLabel(/^Progression après intervention/).fill("100");
      await click(entry.getByRole("button", { name: "Ajouter l’intervention" }));
      await expect(artisan.getByRole("status").filter({ hasText: "Intervention ajoutée" })).toBeVisible();
    }
    await checkpoint(artisan, "avancement-declare");
    await client.reload();
    await section(client, "Paiements");
    for (const [i, lot] of lots.entries()) {
      const payment = await selectPayment(client, lot);
      await click(payment.getByRole("button", { name: "Noter un paiement" }));
      const form = payment.getByTestId("payment-form");
      await form.getByLabel("Montant versé (TND)").fill(String(1000 + i * 100));
      await form.getByLabel("Date du paiement").fill(new Date().toISOString().slice(0, 10));
      await click(form.getByRole("button", { name: "Noter", exact: true }));
      await expect(client.getByTestId("payment-message")).toContainText("après la confirmation de l’Artisan");
    }
    await section(artisan, "Paiements");
    for (const lot of lots) {
      const payment = await selectPayment(artisan, lot);
      await click(payment.getByRole("row", { name: /^Ouvrir le paiement/ }).first());
      await click(artisan.getByRole("dialog", { name: "Détail du paiement" }).getByRole("button", { name: "J’ai reçu ce montant" }));
      await expect(artisan.getByTestId("payment-message")).toContainText("Réception confirmée");
    }
    await checkpoint(artisan, "versements-fictifs-confirmes");
    await client.reload();
    for (const lot of lots) {
      const payment = await selectPayment(client, lot);
      await click(payment.getByRole("button", { name: "Tous les paiements sont saisis" }));
      await expect(client.getByTestId("payment-message")).toContainText("Indication envoyée");
    }
    await artisan.reload();
    for (const lot of lots) {
      const payment = await selectPayment(artisan, lot);
      await click(payment.getByRole("button", { name: "Oui, l’historique est complet" }));
      await expect(artisan.getByTestId("payment-message")).toContainText("Historique complet");
    }
    await client.reload();
    await section(client, "Réception");
    const pv = client.getByLabel("Procès-verbal obligatoire");
    await expect(pv).toBeVisible();
    if (!(await pv.isChecked())) await click(pv);
    await expect(pv).toBeChecked();
    await section(artisan, "Réception");
    await artisan.reload();
    for (let i = 0; i < lots.length; i++) {
      const rows = artisan.getByRole("grid", { name: "Réception par lot" }).getByRole("row");
      await click(rows.filter({ hasText: lots[i] }).first());
      const report = artisan.getByTestId("lot-reception");
      await click(report.getByRole("button", { name: "Envoyer le procès-verbal" }));
      await expect(artisan.getByText("Le Client doit maintenant", { exact: false })).toBeVisible();
      await client.reload();
      await click(client.getByRole("grid", { name: "Réception par lot" }).getByRole("row").filter({ hasText: lots[i] }).first());
      await click(client.getByTestId("lot-reception").getByRole("button", { name: "Accepter la réception" }));
      await expect(client.getByText("Réception acceptée par les deux parties", { exact: false })).toBeVisible();
    }
    await click(button(client, "Clôturer le chantier"));
    await expect(client.getByTestId("project-closed")).toContainText("Chantier clôturé");
    await checkpoint(client, "cloture");
  } catch {
    // Les erreurs navigateur peuvent contenir le lien d’invitation : ne pas les republier.
    throw Error(`Recette #1124 interrompue à l’étape « ${stage} » ; clics=${clicks}. Vérifier le parcours sur DEV.`);
  }
});
