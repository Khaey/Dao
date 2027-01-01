import { createServerClient } from '@supabase/ssr';
import type { Page } from '@playwright/test';
import { expect, expectNoHorizontalOverflow, test } from './support';
import { syntheticLabel } from './transaction-fixtures';

const dev = 'https://nmbpjdltirotoifwuzat.supabase.co';
const site = 'https://dao-dev.logiclab.fr';
const capability = 'client.existing_team_notebook';
const spec = 'tests/dev-recette/existing-team-v2.spec.ts';
function read<T>(r: {data: T; error: {code?: string} | null}): NonNullable<T> {
  if (r.error || r.data == null) throw Error('RPC DEV indisponible : ' + (r.error?.code ?? 'no_data'));
  return r.data;
}
async function actor(page: Page, key: string, role: 'ADMIN'|'CLIENT_A'|'CLIENT_B') {
  const db = createServerClient(dev, key, {
    cookies: {getAll: () => page.context().cookies(site), setAll: () => { throw Error('Session DEV à renouveler'); }},
  });
  const result = await db.auth.getUser();
  const user = result.data.user;
  // Verify the exact configured synthetic identity, never print its address/token.
  if (result.error || !user || !process.env['DAO_RECETTE_'+role+'_EMAIL'] ||
      user.email?.toLowerCase() !== process.env['DAO_RECETTE_'+role+'_EMAIL']?.trim().toLowerCase())
    throw Error('Identité de recette DEV non confirmée');
  return {db, uid: user.id};
}

test('#1114 DEV : carnet mixte privé, trois lots et plomberie seule éligible', async ({as, snap}, info) => {
  test.skip(process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || process.env.GITHUB_REF !== 'refs/heads/main' ||
    process.env.INPUT_SPECS?.trim() !== spec, 'Exécution manuelle isolée, sur main uniquement');
  test.setTimeout(180_000);
  expect(info.project.use.baseURL).toBe(site);
  const page = await as('clientA'), adminPage = await as('admin'), outsiderPage = await as('clientB');
  const [request] = await Promise.all([
    page.waitForRequest(r => r.url().startsWith(dev+'/rest/v1/') && !!r.headers().apikey),
    page.goto('/app/projects/new'),
  ]);
  const key = request.headers().apikey;
  const client = await actor(page,key,'CLIENT_A'), admin = await actor(adminPage,key,'ADMIN');
  const outsider = await actor(outsiderPage,key,'CLIENT_B');
  expect(new Set([client.uid,admin.uid,outsider.uid]).size).toBe(3);
  const pre = read(await admin.db.rpc('admin_settings_overview'));
  expect(pre.definitions.find((d: {key:string})=>d.key===capability)?.default).toBe(false);
  // Never overwrite another owner’s exception or enable globally. Short expiry in case of interruption.
  const prior = pre.overrides.filter((o: {key:string;scope:string;user_id:string}) =>
    o.key===capability && (o.scope==='global'||o.scope==='role'||o.user_id===client.uid));
  expect(prior.length,'Aucune exception préexistante à remplacer').toBe(0);
  const title = syntheticLabel('Carnet privé V2',info.project.name);
  const reason = title;
  const input = {key:capability,scope:'account',user_id:client.uid,reason,valid_until:new Date(Date.now()+3600000).toISOString()};
  const enabled = read(await admin.db.rpc('admin_setting_command',{p_action:'set',p_input:{...input,value:true,expected_override_id:null}}));
  try {
    await page.reload();
    await page.getByRole('button',{name:'J’ai déjà mon artisan'}).click();
    await page.getByLabel('Quels travaux ?').fill(title);
    await page.getByRole('button',{name:'Choisir dans une liste'}).click();
    await page.getByLabel('Gouvernorat').selectOption({index:1});
    await page.getByLabel('Nom de votre artisan').fill('Artisan fictif RECETTE #1114');
    await page.getByLabel('Prix noté (TND)').fill('2000');
    await page.getByText('Ajouter des précisions').click();
    await page.getByLabel('Nom du lot').first().fill('Démolition');
    for (const [name,price] of [['Fondations','8000'],['Maçonnerie','15000']]) {
      await page.getByRole('button',{name:'Ajouter un lot à cet artisan'}).click();
      await page.getByLabel('Nom du lot').last().fill(name);
      await page.getByLabel('Prix noté (TND)').last().fill(price);
    }
    await page.getByRole('button',{name:'Commencer le suivi'}).click();
    await expect(page).toHaveURL(/\/app\/projects\/[0-9a-f-]{36}\/existing-team$/);
    const id = page.url().match(/\/app\/projects\/([0-9a-f-]{36})\/existing-team$/)![1];
    await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
    await expect(page.getByTestId('private-price-total')).toContainText(/25\s?000/);
    const snapshot = read(await client.db.rpc('existing_team_v2_snapshot',{p_project_id:id}));
    expect(snapshot.artisans.length).toBe(1);
    expect(snapshot.artisans[0].email).toBeNull();
    const lots = snapshot.artisans[0].lots;
    expect(lots.map((l: {title:string})=>l.title)).toEqual(['Démolition','Fondations','Maçonnerie']);
    expect(lots.map((l: {notes:{kind:string;amount_millimes:number}[]})=>l.notes.find(n=>n.kind==='price_noted')?.amount_millimes)).toEqual([2000000,8000000,15000000]);
    const args = {p_project_id:id};
    expect(read(await client.db.rpc('publication_eligible_request_ids_1114',args))).toEqual([]);
    await page.getByRole('button',{name:'Ajouter d’autres travaux'}).click();
    await page.getByLabel('Nom du lot',{exact:true}).fill('Plomberie');
    const plumbing = read(await client.db.from('trades').select('id').eq('code','plumbing').eq('active',true).single());
    await page.getByLabel('Métier',{exact:true}).selectOption(plumbing.id);
    await page.getByLabel('Travaux à consulter').fill('Réseau et évacuations fictifs — ne pas traiter');
    await page.getByRole('button',{name:'Choisir ce lot pour consultation'}).click();
    await expect(page.getByRole('heading',{name:'Plomberie',exact:true})).toBeVisible();
    const state = read(await client.db.rpc('existing_team_v2_consultation_state',args));
    expect(state.lots.length).toBe(1);
    expect(state.lots[0]).toMatchObject({title:'Plomberie',published:false});
    expect(read(await client.db.rpc('publication_eligible_request_ids_1114',args))).toEqual([state.lots[0].id]);
    expect(read(await client.db.from('publications').select('id').eq('project_id',id))).toHaveLength(0);
    expect(read(await client.db.from('project_invitations').select('id').eq('project_id',id))).toHaveLength(0);
    const denied = await outsider.db.rpc('existing_team_v2_snapshot',args);
    expect(denied.error?.code).toBe('42501');
    expect(denied.data).toBeNull();
    // No moderation request, actual publication, invitation token, signature or payment on shared DEV.
    const lot = page.getByRole('article',{name:'Démolition',exact:true});
    await lot.locator('summary').click();
    await expect(lot.getByRole('button',{name:'Modifier le prix noté'})).toBeVisible();
    await lot.locator('summary').click();
    await expectNoHorizontalOverflow(page);
    await snap(page,'1114-carnet-mixte');
    await page.getByRole('link',{name:'Ouvrages et quantités'}).click();
    await expect(page.getByRole('heading',{name:'Ouvrages et quantités'})).toBeVisible();
    await page.getByRole('link',{name:'Retour au carnet privé'}).click();
    await expect(page).toHaveURL(/\/existing-team$/);
  } finally {
    read(await admin.db.rpc('admin_setting_command',{p_action:'clear',p_input:{...input,expected_override_id:enabled.override_id}}));
  }
});
