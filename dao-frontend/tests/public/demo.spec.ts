import { test, expect, type Page, type TestInfo } from '@playwright/test';

test.setTimeout(100000);
test.use({actionTimeout:15000,screenshot:'off',trace:'off',video:'off'});
async function enter(page:Page, role:'Artisan'|'Client'|'Architecte') {
  await page.getByRole('button',{name:new RegExp(role)}).click();
  const app=page.frameLocator('iframe');
  await expect(app.locator('[data-app-content]')).toBeVisible({timeout:15000});
  return app;
}
function monitor(page:Page,info:TestInfo) {
  const effects:string[]=[];
  page.on('pageerror',e=>{ console.log('DEMO_EXCEPTION',e.message,e.stack?.slice(0,500)); effects.push(e.message); });
  page.on('console',m=>{ if(m.type()==='error')console.log('DEMO_CONSOLE',m.text().slice(0,300)); });
  page.on('request',req=>{
    const url=new URL(req.url());
    if(req.method()!=='GET'||url.pathname.startsWith('/api/')||url.pathname.startsWith('/app/')||url.hostname.endsWith('supabase.co'))effects.push(req.method()+' '+url.pathname);
  });
  return async (label:string)=>{
    const app=page.frameLocator('iframe');
    await expect(page.getByText(info.project.name==='mobile'?'Démo':'Mode démonstration',{exact:true})).toBeVisible();
    expect(await app.locator('html').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    if (!label.startsWith('budget')) await page.screenshot({path:info.outputPath(label+'.png')});
    expect(effects).toEqual([]);
  };
}

test('Artisan · même suivi et même carnet que le compte connecté',async({page},info)=>{
  const capture=monitor(page,info);
  await page.goto('/demo',{waitUntil:'networkidle'});
  await expect(page.getByText('Gestionnaire')).toHaveCount(0);
  const a=await enter(page,'Artisan');
  const awarded=a.getByRole('region',{name:'Mes chantiers attribués'});
  await expect(awarded).toContainText('Carrelage intérieur');
  await capture('artisan');
  await expect(awarded).toContainText('Résidence El Yasmine');
  await awarded.getByRole('link',{name:'Suivi du chantier'}).first().click();
  await expect(a.locator('#follow-up-title')).toContainText('Suivi du chantier');
  await expect(a.getByText('Carrelage intérieur',{exact:true}).first()).toBeVisible();
  const sections=a.getByRole('navigation',{name:'Sections du suivi'});
  await expect(sections.getByRole('button',{name:'Carnet de chantier'})).toBeVisible();
  await expect(sections.getByRole('button',{name:'Paiements'})).toBeVisible();
  if(info.project.name==='mobile') {
    expect(await sections.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
    const tabs=await sections.getByRole('button').evaluateAll(items=>items.map(el=>({top:el.getBoundingClientRect().top,height:el.getBoundingClientRect().height})));
    expect(new Set(tabs.map(tab=>tab.top)).size).toBe(1);
    expect(tabs.every(tab=>tab.height>=44)).toBe(true);
    const first=sections.getByRole('button',{name:'Lots et planning',exact:true});
    const journal=sections.getByRole('button',{name:'Carnet de chantier',exact:true});
    await sections.getByRole('button').last().focus();
    expect(await sections.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
    await first.focus();
    await first.press('Tab');
    await expect(journal).toBeFocused();
    await journal.press('Enter');
    await expect(journal).toHaveAttribute('aria-current','true');
    const payments=sections.getByRole('button',{name:'Paiements',exact:true});
    await payments.tap();
    await expect(payments).toHaveAttribute('aria-current','true');
    await first.click();
    await expect(first).toHaveAttribute('aria-current','true');
  }
  await capture('suivi-onglets');
  const action=a.getByRole('button',{name:'Déclarer l’avancement',exact:true});
  await expect(action).toHaveCSS('background-color','rgb(242, 107, 29)');
  await expect(action).toHaveCSS('color','rgb(16, 27, 26)');
  const contrast=await action.evaluate(el=>{
    const css=getComputedStyle(el);
    const luminance=(rgb:string)=>{
      const channels=(rgb.match(/\d+/g)??[]).slice(0,3).map(Number).map(n=>n/255).map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4);
      return 0.2126*channels[0]+0.7152*channels[1]+0.0722*channels[2];
    };
    const foreground=luminance(css.color),background=luminance(css.backgroundColor);
    return (Math.max(foreground,background)+0.05)/(Math.min(foreground,background)+0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await action.scrollIntoViewIfNeeded();
  await capture('suivi-action');
  await a.getByRole('button',{name:'Carnet de chantier'}).click();
  await expect(a.getByText("30 m² posés sur 150 m²",{exact:true})).toBeVisible();
  await a.getByText('Déclarer un avancement',{exact:true}).click();
  const form=a.locator('details[open]').filter({hasText:'Déclarer un avancement'}).last();
  await expect(form.getByLabel('Progression déclarée')).toHaveValue('60');
  await form.getByLabel('Progression déclarée').fill('80');
  await form.getByLabel('Justification').fill('120 m² posés sur 150 m²');
  await capture('declaration');
  await form.getByRole('button',{name:'Ajouter l’avancement'}).click();
  await expect(a.getByText(/Avancement du lot ajouté/)).toBeVisible();
  await capture('journal');
  await a.getByRole('button',{name:'Paiements',exact:true}).click();
  await expect(a.locator('main')).toContainText(/16\s*200\s*TND[\s\S]*8\s*100\s*TND[\s\S]*8\s*100\s*TND/);
  await expect(a.locator('main')).not.toContainText('Sahel Bâtiment');
  await capture('versements-artisan');
  await page.getByRole('button',{name:'Changer de rôle'}).click();
  const c=await enter(page,'Client');
  await c.locator('a[href^="/app/projects/"]').filter({hasText:'Villa Jasmin'}).first().click();
  await expect(c.getByTestId('today-synthesis')).toContainText('80 %');
  await capture('partage');
  if(info.project.name==='mobile')await c.getByRole('button',{name:'Plus',exact:true}).click();
  await c.getByRole('group',{name:'Ce chantier'}).getByRole('link',{name:'Historique'}).click();
  await expect(c.getByRole('heading',{name:'Modifications et revues DAO'})).toBeVisible();
  await capture('historique');
});

test('Client · synthèse, budget, planning et preuves du dossier',async({page},info)=>{
  await page.goto('/');
  await page.getByRole('link',{name:'Découvrir la démo'}).first().click();
  const capture=monitor(page,info);
  const app=await enter(page,'Client');
  await expect(app.getByTestId('dashboard-counters')).toBeVisible();
  await capture('client');
  await app.locator('a[href^="/app/projects/"]').filter({hasText:'Villa Jasmin'}).first().click();
  await expect(app.getByTestId('today-synthesis')).toBeVisible();
  await capture('synthese');
  const go=async(name:string)=>{
    if(info.project.name==='mobile')await app.getByRole('button',{name:'Plus',exact:true}).click();
    await app.getByRole('group',{name:'Ce chantier'}).getByRole('link',{name}).click();
  };
  await go('Budget');
  await expect(app.getByTestId('budget-payments').locator('dd')).toHaveText(['227 900 TND','103 600 TND']);
  await expect(app.locator('main')).toContainText('Études et implantation');
  const tiles=app.getByTestId('project-budget-tiles');
  await expect(tiles.locator(':scope > div')).toHaveCount(4);
  expect(await tiles.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(4);
  const changes=tiles.locator(':scope > div').nth(2);
  await expect(changes).toContainText('Aucune');
  await expect(changes).toContainText('modification acceptée');
  await expect(changes).not.toContainText('—');
  await tiles.scrollIntoViewIfNeeded();
  await capture('budget-indicateurs');
  await app.getByTestId('budget-payments').scrollIntoViewIfNeeded();
  const tile=app.getByRole('row').filter({hasText:'Carrelage intérieur'}).filter({hasText:/8\s*100/}).first();
  await expect(tile).toContainText(/16\s*200\s*TND[\s\S]*8\s*100\s*TND[\s\S]*8\s*100\s*TND/);
  await capture('budget');
  await go('Planning');
  await expect(app.getByTestId('planning-gantt')).toBeVisible();
  await capture('planning');
  await go('Preuves');
  await expect(app.locator('main')).toContainText('Preuves');
  await capture('preuves');
  await go('Documents');
  await expect(app.getByText('Plans de pose · Indice B').first()).toBeVisible();
  await expect(app.getByText('Terrain · implantation initiale').first()).toBeVisible();
  await capture('documents');
  await go('Décisions');
  await app.locator('a[href*="section=perimetre"]').first().click();
  await app.getByTestId('scope-pending').getByRole('button',{name:'Accepter',exact:true}).click();
  await expect(app.getByTestId('scope-message')).toContainText('Modification acceptée');
  await capture('decision');
  await page.getByRole('link',{name:'Créer mon vrai projet'}).click();
  await expect(page).toHaveURL(/\/auth\/register$/);
});

test('Artisan · formulaire de devis de la publication',async({page},info)=>{
  const capture=monitor(page,info);
  await page.goto('/demo',{waitUntil:'networkidle'});
  const app=await enter(page,'Artisan');
  if(info.project.name==='mobile')await app.getByRole('button',{name:'Plus',exact:true}).click();
  await app.locator('a[href="/app/artisan"]:visible').first().click();
  await app.locator('a[href^="/app/artisan/publications/"]').filter({hasText:'Terrasse'}).first().click();
  await app.getByLabel('Prix proposé (TND)').first().fill('1605');
  await app.getByLabel('Délai (jours)').first().fill('7');
  await app.getByLabel('Proposition technique / inclusions').first().fill('Pose antidérapante et joints sur 40 m²');
  await capture('offre');
  await app.getByRole('button',{name:'Envoyer le devis'}).click();
  await expect(app.getByRole('heading',{name:'Offre envoyée'})).toBeVisible();
  await capture('offre-soumise');
  // Le Client retrouve l'offre qui vient d'être envoyée et peut la retenir.
  await page.getByRole('button',{name:'Changer de rôle'}).click();
  const c=await enter(page,'Client');
  await c.locator('a[href^="/app/publications/"]:visible').filter({hasText:'Comparer les offres'}).nth(1).click();
  await expect(c.getByRole('heading',{name:'Terrasse · Villa Jasmin'})).toBeVisible();
  const mine=c.getByTestId('offer-card').filter({hasText:'1 605 TND'});
  await expect(mine).toContainText('Pose antidérapante et joints sur 40 m²');
  await expect(mine).toContainText('7 jours');
  await capture('offre-recue');
  await page.getByRole('button',{name:'Changer de rôle'}).click();
  const back=await enter(page,'Artisan');
  if(info.project.name==='mobile')await back.getByRole('button',{name:'Plus',exact:true}).click();
  await back.locator('a[href="/app/artisan"]:visible').first().click();
  await back.locator('a[href^="/app/artisan/publications/"]').filter({hasText:'Terrasse'}).first().click();
  await expect(back.getByText('Le contenu est désormais figé.',{exact:false})).toBeVisible();
  await expect(back.getByRole('button',{name:'Envoyer le devis'})).toHaveCount(0);
  await capture('offre-figee');
});

test('Aucun écran principal vide ou refusé',async({page},info)=>{
  const capture=monitor(page,info);
  await page.goto('/demo',{waitUntil:'networkidle'});
  const screens={
    Client:[['/app/projects','Local commercial · Sfax'],['/app/professionals','Carthage Carrelage'],['/app/messages','Aqua Maison'],['/app/notifications','Décision attendue'],['/app/contracts','114 000 TND'],['/app/reviews','Staff du Sahel'],['/app/invitations','Copropriété Les Pins']],
    Artisan:[['/app/projects','Maison Corail · Djerba'],['/app/artisan','Restaurant de plage · Mahdia'],['/app/artisan/offers','Clinique dentaire · Sfax'],['/app/artisan/counter-proposals','Carrelage séjour et cuisine'],['/app/artisan/reviews','Karim B.'],['/app/messages','Résidence El Yasmine'],['/app/contracts','22 800 TND'],['/app/invitations','Maison d’hôtes · Tozeur']],
  } as const;
  for(const role of ['Client','Artisan'] as const){
    const app=await enter(page,role);
    for(const [path,text] of screens[role]){
      await app.locator('body').evaluate((body,href)=>{const a=document.createElement('a');a.href=href;body.append(a);a.click();a.remove();},path);
      await expect(app.getByText(text).filter({visible:true}).first()).toBeVisible();
      await expect(app.getByText('indisponible en démonstration')).toHaveCount(0);
    }
    await capture('ecrans-'+role.toLowerCase());
    await page.getByRole('button',{name:'Changer de rôle'}).click();
  }
});

test('Message du titulaire partagé dans cet onglet seulement puis effacé',async({page,context},info)=>{
  const capture=monitor(page,info);
  const marker='Visite de contrôle du couloir à 10 h · 979';
  async function thread(tab:Page,role:'Client'|'Artisan'){
    const view=await enter(tab,role);
    if(info.project.name==='desktop')await view.getByRole('button',{name:'Menu du profil'}).click();
    await view.locator('a[href="/app/messages"]:visible').first().click();
    await view.locator('a[href^="/app/messages/"]').filter({hasText:'Villa Jasmin'}).filter({hasText:role==='Client'?'Atelier Mosaïque':'Inès'}).first().click();
    await expect(view.getByText(/Les carreaux de la terrasse/).first()).toBeVisible();
    return view;
  }
  await page.goto('/demo',{waitUntil:'networkidle'});
  const artisan=await thread(page,'Artisan');
  await artisan.getByLabel('Votre message').fill(marker);
  await artisan.getByRole('button',{name:'Envoyer le message'}).click();
  await expect(artisan.getByText(marker,{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Changer de rôle'}).click();
  const client=await thread(page,'Client');
  await expect(client.getByText(marker,{exact:true})).toBeVisible();
  await capture('message-recu');
  const other=await context.newPage();
  await other.goto('/demo',{waitUntil:'networkidle'});
  await expect((await thread(other,'Client')).getByText(marker)).toHaveCount(0);
  await other.close();
  await page.getByRole('button',{name:'Recommencer'}).click();
  await expect((await thread(page,'Client')).getByText(marker)).toHaveCount(0);
});

test('Isolation, redémarrage et expiration',async({page,browser,baseURL})=>{
  await page.clock.install();
  await page.goto('/demo',{waitUntil:'networkidle'});
  const other=await browser.newPage({baseURL});
  await other.goto('/demo',{waitUntil:'networkidle'});
  const a=await enter(page,'Artisan');
  const c=await enter(other,'Client');
  await expect(a.getByRole('region',{name:'Mes chantiers attribués'})).toBeVisible();
  await expect(c.getByTestId('dashboard-counters')).toBeVisible();
  await expect(page.locator('iframe')).toHaveAttribute('sandbox','allow-scripts allow-forms');
  await page.getByRole('button',{name:'Recommencer'}).click();
  await expect(page.locator('iframe')).toHaveCount(0);
  await enter(page,'Client');
  await page.clock.fastForward(901000);
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(c.getByTestId('dashboard-counters')).toBeVisible();
  await other.close();
});

for(const first of ['plinthes','carrelage'] as const){
  test('Décisions Client · traiter en premier : '+first,async({page},info)=>{
    const capture=monitor(page,info);
    await page.goto('/demo',{waitUntil:'networkidle'});
    for(const remaining of [2,1,0]){
      const client=await enter(page,'Client');
      const counters=client.getByTestId('dashboard-counters');
      await expect(counters).toContainText(new RegExp(remaining+'\\s*décisions? en attente','i'));
      await capture('decisions-'+first+'-'+remaining);
      if(!remaining) break;
      await client.locator('a[href^="/app/projects/"]').filter({hasText:'Villa Jasmin'}).first().click();
      await expect(client.getByTestId('today-synthesis')).toBeVisible();
      if(info.project.name==='mobile')await client.getByRole('button',{name:'Plus',exact:true}).click();
      await client.getByRole('group',{name:'Ce chantier'}).getByRole('link',{name:'Décisions'}).click();
      const scope=client.locator('a[href*="section=perimetre"]').first();
      const choice=client.getByRole('link',{name:'Choisir →'}).first();
      if(remaining===2){
        await expect(choice).toBeVisible();
        await expect(scope).toBeVisible();
      }
      if((remaining===2)===(first==='plinthes')){
        await scope.click();
        await client.getByTestId('scope-pending').getByRole('button',{name:'Accepter',exact:true}).click();
        await expect(client.getByTestId('scope-message')).toContainText('Modification acceptée');
      }else{
        await choice.click();
        await client.getByRole('button',{name:/Choisir Grès effet bois/}).click();
        await expect(client.getByText('Choix enregistré.',{exact:true})).toBeVisible();
      }
      await page.getByRole('button',{name:'Changer de rôle'}).click();
    }
  });
}


test('Une route absente en démo affiche une sortie et revient à l’accueil',async({page},info)=>{
  const capture=monitor(page,info);
  await page.goto('/demo',{waitUntil:'networkidle'});
  const app=await enter(page,'Client');
  await expect(app.getByTestId('dashboard-counters')).toBeVisible();
  await app.locator('body').evaluate(body=>{const a=document.createElement('a');a.href='/app/demo-route-inexistante';body.append(a);a.click();a.remove();});
  await expect(app.getByText('Cette page de démonstration est indisponible.',{exact:true})).toBeVisible();
  await capture('route-indisponible');
  await app.getByRole('button',{name:'Retour à l’accueil'}).click();
  await expect(app.getByTestId('dashboard-counters')).toBeVisible();
  await capture('retour-accueil');
});

test('Architecte · missions, étude, contrôle et honoraires fictifs',async({page},info)=>{
  const capture=monitor(page,info);
  await page.goto('/demo',{waitUntil:'networkidle'});
  const app=await enter(page,'Architecte');
  await expect(app.getByRole('heading',{name:'À faire',exact:true})).toBeVisible();
  await expect(app.locator('main')).toContainText('Étude de rénovation du séjour');
  await capture('architecte-dashboard');
  const route=async(href:string)=>app.locator('body').evaluate((body,href)=>{const a=document.createElement('a');a.href=href;body.append(a);a.click();a.remove();},href);
  await route('/app/engineering/mandates');
  await expect(app.locator('main')).toContainText('Villa Jasmin');
  await expect(app.locator('main')).toContainText('Appartement Les Berges');
  await capture('architecte-mandats');
  await route('/app/engineering/studies');
  await expect(app.getByText('Étude de rénovation du séjour',{exact:true})).toBeVisible();
  await app.getByRole('button',{name:'Démarrer',exact:true}).click();
  await expect(app.getByRole('button',{name:'Transmettre au Client',exact:true})).toBeVisible();
  await app.getByRole('button',{name:'Ajouter le plan fictif',exact:true}).click();
  await expect(app.getByText('Plan fictif ajouté. Aucun fichier réel n’a été envoyé.',{exact:true})).toBeVisible();
  await app.getByRole('button',{name:'Consulter',exact:true}).click();
  await expect(app.getByRole('img',{name:'Plan fictif de démonstration'})).toBeVisible();
  await capture('architecte-etudes');
  await app.getByRole('button',{name:'Fermer l’aperçu',exact:true}).click();
  await app.getByRole('button',{name:'Transmettre au Client',exact:true}).click();
  await expect(app.getByText('Transmise',{exact:true})).toBeVisible();
  await route('/app/engineering/controls?lot=00000000-0000-4000-8000-000000000701');
  await expect(app.locator('main')).toContainText('Carrelage intérieur');
  await capture('architecte-controles');
  await route('/app/engineering/offers?lot=00000000-0000-4000-8000-000000100700');
  await expect(app.locator('main')).toContainText('Carrelage séjour et cuisine');
  await expect(app.locator('main')).not.toContainText('Carthage Carrelage');
  await expect(app.locator('main')).not.toContainText(/9\s*400\s*TND/);
  await capture('architecte-offres');
  await route('/app/engineering/payments');
  await expect(app.getByRole('button',{name:'J’ai reçu',exact:true})).toBeVisible();
  await expect(app.locator('main')).toContainText(/1\s*200\s*TND/);
  await app.getByRole('button',{name:'J’ai reçu',exact:true}).click();
  await expect(app.getByText(/confirmé par l’architecte/)).toBeVisible();
  await capture('architecte-paiement-confirme');
  await route('/app/engineering/qualifications');
  await expect(app.locator('main')).toContainText('Architecture (fictif)');
  await capture('architecte-dossier');
  await route('/app/projects/00000000-0000-4000-8000-000000000001');
  await expect(app.getByText('Cette page de démonstration est indisponible.',{exact:true})).toBeVisible();
  await expect(app.getByRole('group',{name:'Ce chantier'})).toHaveCount(0);
  await capture('architecte-acces-refuse');
  await page.getByRole('button',{name:'Changer de rôle'}).click();
  await enter(page,'Client');
  await route('/app/projects/00000000-0000-4000-8000-000000100001?tab=equipe');
  await expect(app.getByText('Étude de rénovation du séjour',{exact:true})).toBeVisible();
  const review=app.getByRole('button',{name:'Revue technique terminée',exact:true});
  const receive=app.getByRole('button',{name:'Réception technique',exact:true});
  await expect(receive).toHaveCSS('background-color','rgb(242, 107, 29)');
  await expect(receive).toHaveCSS('color','rgb(16, 27, 26)');
  await expect(review).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(review).toHaveCSS('border-top-style','solid');
  await review.scrollIntoViewIfNeeded();
  await capture('client-revue-action');
  await review.click();
  await expect(app.getByText('Revue technique enregistrée.',{exact:true})).toBeVisible();
  await app.getByRole('button',{name:'Réception technique',exact:true}).click();
  await expect(app.getByText('Reçue techniquement',{exact:true})).toBeVisible();
  await capture('client-reception-etude');
  await page.getByRole('button',{name:'Changer de rôle'}).click();
  await enter(page,'Architecte');
  await route('/app/engineering/payments');
  await expect(app.getByText(/confirmé par l’architecte/)).toBeVisible();
  await page.getByRole('button',{name:'Recommencer'}).click();
  await enter(page,'Architecte');
  await route('/app/engineering/payments');
  await expect(app.getByRole('button',{name:'J’ai reçu',exact:true})).toBeVisible();
  await capture('architecte-reset');
});
