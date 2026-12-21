import type { Page, Response } from '@playwright/test';
import { consultGuidedBuildingTemplate, guidedBuildingTemplates } from '../../../dao-backend/src/btp-reference/guided-templates';
import type { GuidedCatalog } from '../../../dao-backend/src/btp-reference/guided-selection';
import { expect, expectNoHorizontalOverflow, test, waitForContent } from './support';
import { FIXTURES, resolveOwnedFixture } from './transaction-fixtures';

// #629/#614 — live DEV catalog + real read-only estimate preview.
// No fixture creation, publish, email, save, approval, or pricing write.
const flat = (groups: GuidedCatalog['groups']) => groups.flatMap(g => g.subLots.flatMap(s => s.works));
function getResponse(page: Page, path: string, method = 'GET') {
  return page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === method);
}
async function data(response: Response) {
  expect(response.status(), 'API DEV must succeed').toBe(200);
  return (await response.json()).data;
}

test('#614 : quatre gabarits consultatifs sur le catalogue DEV publié', async ({as, snap}) => {
  const page = await as('clientA');
  // Same owned, already-proven consultation fixture as referentiel-599.spec.ts.
  await page.goto('/app/projects/0f9fd432-a6c2-4fa4-a54a-3b92af3f4fb6?tab=lots');
  const pending = getResponse(page, '/api/btp/catalog/guided');
  await page.getByRole('button', {name: /Ajouter des ouvrages au lot/}).first().click();
  const catalog: GuidedCatalog = await data(await pending);
  expect(catalog.state).toBe('available');
  expect(catalog.catalogVersion?.code).toBeTruthy();
  const published = new Map(flat(catalog.groups).map(w => [w.workId, w]));
  expect(published.size).toBeGreaterThan(0);
  expect(guidedBuildingTemplates.map(t => t.id)).toEqual([
    'house_construction', 'house_renovation', 'apartment_construction', 'apartment_renovation',
  ]);
  const idsByNature = new Map<string, string[]>();
  for (const t of guidedBuildingTemplates) {
    const result = consultGuidedBuildingTemplate(catalog, t.id);
    expect(result.catalogVersion).toEqual(catalog.catalogVersion);
    expect(result.profile.usageCode).toBe('unspecified');
    expect(result.profile.scaleCode).toBe('unspecified');
    expect(result.profile.confirmation).toBe('explicit_client_required');
    expect(result.qualification.usage).toBe('not_documented');
    expect(result.qualification.scope).toBe('unspecified');
    const works = result.groups.flatMap(g => g.subLots.flatMap(s => s.works));
    expect(works.length).toBeGreaterThan(0);
    for (const w of works) {
      expect(w.lifecycle).toBe('active');
      expect(w.relevance.status).toBe('to_confirm');
      expect(w.relevance.usage).toBe('not_documented');
      expect(w.path.lot.projectTypes).toContain(t.nature);
      expect(w.path.subLot.projectTypes).toContain(t.nature);
      expect(w.applicability.projectTypes).toContain(t.nature);
      expect(w.catalogVersion).toEqual(catalog.catalogVersion);
      expect(w.unit).toEqual(published.get(w.workId)?.unit);
      expect(w.sourceRef).toBe(published.get(w.workId)?.sourceRef);
      expect(w.sourceRef).toBeTruthy();
    }
    const ids = works.map(w => w.workId).sort();
    expect(new Set(ids).size).toBe(ids.length);
    if (idsByNature.has(t.nature)) expect(ids).toEqual(idsByNature.get(t.nature));
    else idsByNature.set(t.nature, ids);
    expect(JSON.stringify(result)).not.toMatch(/"(quantity|price|duration|selected)"\s*:/);
    if (t.usage === 'apartment') {
      const unit = consultGuidedBuildingTemplate(catalog, t.id, {scope: 'unit_in_existing_building'});
      expect(unit.qualification.scopeSource).toBe('caller_reported');
      expect(unit.groups).toEqual(result.groups);
    }
  }
  const picker = page.getByTestId('work-picker');
  await expect(picker.getByTestId('guided-note')).toContainText('Référentiel ' + catalog.catalogVersion!.code);
  for (const usage of ['house','apartment']) {
    await picker.getByLabel('Type de lieu').selectOption(usage);
    await expect(picker.getByTestId('guided-note')).toContainText('chaque ouvrage reste à confirmer');
    await expect(picker.getByRole('group',{name:'Ouvrages du référentiel'}).locator('input[type="checkbox"]:checked')).toHaveCount(0);
  }
  await expectNoHorizontalOverflow(page);
  await snap(page,'bis4-gabarits-consultatifs');
});

test('#629 : façade publique sans coût non qualifié', async ({request}) => {
  const response = await request.get('/api/public/simulator', {maxRedirects:0});
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toMatch(/\bno-store\b/i);
  const {data: catalog} = await response.json();
  expect(Array.isArray(catalog.lots)).toBe(true);
  expect(Array.isArray(catalog.rates)).toBe(true);
  expect(Array.isArray(catalog.sources)).toBe(true);
  expect(catalog.rates.length).toBeGreaterThan(0);
  expect(catalog.rates.every((r: {measure:string}) => r.measure === 'duration')).toBe(true);
  expect([...new Set<string>(catalog.rates.map((r: {sourceCode:string})=>r.sourceCode))].sort()).toEqual(catalog.sources.map((s:{code:string})=>s.code).sort());
});

for (const fixture of [{name:'Villa',title:FIXTURES.assistant},{name:'Rénovation appartement',title:FIXTURES.awarded}]) {
  test('#629 : aperçu sans prix réel ni nouvelle révision — '+fixture.name, async ({as,snap}) => {
    const page=await as('clientA');
    const browserErrors: string[] = [];
    page.on('pageerror', error => browserErrors.push(`pageerror: ${error.stack ?? error.message}`));
    page.on('console', message => { if (message.type() === 'error') browserErrors.push(`console: ${message.text()}`); });
    try {
    const projectId=await resolveOwnedFixture(page,fixture.title);
    const open=async()=>{
      const pending=getResponse(page,'/api/btp/estimates');
      await page.goto('/app/projects/'+projectId+'/estimate');
      const snapshot=await data(await pending);
      await waitForContent(page);
      await expect(page.getByRole('button',{name:'Calculer un aperçu',exact:true})).toBeVisible();
      return snapshot;
    };
    const revisions=(s:any)=>(s.estimates??[]).map((e:any)=>({
      id:e.id,currentRevision:e.currentRevision,approvedRevision:e.approvedRevision,status:e.status,
      history:(e.history??[]).map((h:any)=>h.revision),
    })).sort((a:any,b:any)=>a.id.localeCompare(b.id));
    const before=revisions(await open());
    await page.getByRole('radio',{name:'Tarifs sourcés et vérifiés'}).check();
    await page.getByRole('checkbox',{name:/Utiliser mes hypothèses privées/}).uncheck();
    await page.getByLabel('Date de référence').fill('');
    // Edit only unsaved local form state. Never click save/approve.
    const remove=page.getByRole('button',{name:/^Retirer la ligne /});
    while(await remove.count()) await remove.first().click();
    await page.getByRole('button',{name:'Ajouter un ouvrage',exact:true}).click();
    const select=page.getByLabel('Ouvrage ligne 1',{exact:true});
    const option=select.locator('option').filter({hasText:'Carrelage et faïence'});
    await expect(option).toHaveCount(1);
    const workId=await option.getAttribute('value');
    if (!workId) throw Error('Ouvrage publié absent');
    await select.selectOption(workId);
    await page.getByLabel('Source de quantité ligne 1',{exact:true}).selectOption('none');
    const preview=getResponse(page,'/api/btp/estimates','POST');
    await page.getByRole('button',{name:'Calculer un aperçu',exact:true}).click();
    const response=await preview;
    // The real server's preview branch returns before receipt/revision writes.
    expect(response.request().postDataJSON().action).toBe('preview');
    const out=await data(response);
    expect(out.verification.ok).toBe(true);
    expect(out.result.mode).toBe('reference');
    expect(out.result.coverage.totalLines).toBeGreaterThan(0);
    expect(out.result.coverage.pricedLines).toBe(0);
    expect(out.result.coverage.status).toBe('unavailable');
    expect(out.result.totals.scope).toBe('none');
    for (const key of ['htMinMinor','htMaxMinor','ttcMinMinor','ttcMaxMinor']) expect(out.result.totals[key]).toBeNull();
    const panel=page.getByTestId('estimate-result');
    await expect(panel.getByText('Aperçu non enregistré',{exact:true})).toBeVisible();
    await expect(panel.getByText('Aucun montant ne peut être annoncé.',{exact:true})).toBeVisible();
    await expect(panel.getByText('Calcul revérifié',{exact:true})).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await snap(page,'bis4-apercu-'+fixture.name);
    expect(revisions(await open())).toEqual(before);
    expect(browserErrors.filter(error => error.startsWith('pageerror:')), 'Aucune exception React après preview').toEqual([]);
    } finally {
      await test.info().attach('bis4-browser-errors', {
        body: JSON.stringify({ fixture: fixture.name, errors: browserErrors }, null, 2),
        contentType: 'application/json',
      });
    }
  });
}
