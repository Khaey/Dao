import { expect, type Locator, type Page } from '@playwright/test';

async function presentation(node: Locator) {
  await expect(node).toBeVisible({timeout:15000});
  return node.evaluate(async el => {
    await document.fonts.ready;
    const style = getComputedStyle(el);
    return {
      tag:el.tagName, classes:el.className, color:style.color, background:style.backgroundColor,
      font:style.fontFamily, size:style.fontSize, weight:style.fontWeight, padding:style.padding,
      fields:[...el.querySelectorAll('input,textarea,select,button')].map(field=>[field.tagName,field.getAttribute('type')]),
    };
  });
}

// Compare the same components in two documents. The outer demo controls and
// project-specific text are deliberately outside the comparison.
export async function compareDemo(client:Page, artisan:Page, projectId:string) {
  const demo = await artisan.context().newPage();
  const live = await artisan.context().newPage();
  const owner = await client.context().newPage();
  const view = demo.frameLocator('iframe');
  try {
    await demo.goto('/demo',{waitUntil:'networkidle'});
    await demo.getByRole('button',{name:/Artisan/}).click();
    const awarded = view.getByRole('region',{name:'Mes chantiers attribués'});
    expect(await presentation(awarded)).toEqual(await presentation(artisan.getByRole('region',{name:'Mes chantiers attribués'})));
    await Promise.all([live.goto('/app/native-execution/'+projectId),awarded.getByRole('link',{name:'Suivi du chantier'}).first().click()]);
    expect(await presentation(view.locator('#follow-up-title'))).toEqual(await presentation(live.locator('#follow-up-title')));
    for (const surface of [view,live]) {
      await surface.getByRole('button',{name:'Carnet de chantier'}).click();
      await surface.getByText('Déclarer un avancement',{exact:true}).click();
    }
    const form='form:has(button:text-is("Ajouter l’avancement"))';
    expect(await presentation(view.locator(form))).toEqual(await presentation(live.locator(form)));
    await demo.getByRole('button',{name:'Changer de rôle'}).click();
    await Promise.all([owner.goto('/app'),demo.getByRole('button',{name:/Client/}).click()]);
    expect(await presentation(view.getByTestId('dashboard-counters'))).toEqual(await presentation(owner.getByTestId('dashboard-counters')));
    await Promise.all([owner.goto('/app/projects/'+projectId),view.locator('a[href^="/app/projects/"]').filter({hasText:'Villa Jasmin'}).first().click()]);
    expect(await presentation(view.getByTestId('today-counters'))).toEqual(await presentation(owner.getByTestId('today-counters')));
  } finally {
    await Promise.all([live.close(),owner.close(),demo.close()]);
  }
}
