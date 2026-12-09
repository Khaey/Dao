import { expect, expectNoHorizontalOverflow, test } from './support';

// Consultation sur le chantier de recette #577. Aucun choix sauvegardé.
const project = '0f9fd432-a6c2-4fa4-a54a-3b92af3f4fb6';
const scenarios = [
  { title: 'Villa R+1 à Sousse, 180 m², isolation envisagée', usage: 'house', text: 'ITE', label: 'Isolation extérieure' },
  { title: 'Appartement, rénovation de la salle de bains', usage: 'apartment', text: 'salle de bains', label: 'Équipements sanitaires' },
  { title: 'Fuite ponctuelle, intervention à préciser', usage: 'free', text: 'تسرب', label: null },
];

for (const scenario of scenarios) {
  test(scenario.title, async ({ as, snap }) => {
    const page = await as('clientA');
    await page.goto(`/app/projects/${project}?tab=lots`);
    await page.getByRole('button', { name: /Ajouter des ouvrages au lot/ }).first().click();
    const picker = page.getByTestId('work-picker');
    await expect(picker.getByTestId('guided-note')).toContainText('Référentiel TN-');
    await picker.getByLabel('Type de lieu').selectOption(scenario.usage);
    await picker.getByLabel('Rechercher un ouvrage').fill(scenario.text);
    const results = picker.getByRole('group', { name: 'Ouvrages du référentiel', exact: true });
    await expect(results.getByRole('checkbox')).toHaveCount(scenario.label ? 1 : 0);
    if (scenario.label) await expect(results.getByText(scenario.label, { exact: true })).toBeVisible();
    else await expect(results.getByText(/Aucun ouvrage correspondant/)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await snap(page, `referentiel-599-${scenario.usage}`);
  });
}
