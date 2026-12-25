import { randomUUID } from 'node:crypto';
import { test, expect } from './support/fixtures';
import { createProjectWithMainLot, login, openProjectTab } from './support/flow';
import { actorCommand, adminRows, approveBadgePieces } from './support/collaboration';
import { recordE2EValue } from './support/state';

test('Back-office : prise en charge, nouvelle version et sous-lots visibles côté client',async({page,browser,e2eClient,e2eReviewer,e2eOtherReviewer,e2eAdmin},info)=>{
 expect(e2eClient).toBeTruthy();expect(e2eReviewer).toBeTruthy();expect(e2eOtherReviewer).toBeTruthy();expect(e2eAdmin).toBeTruthy();await login(page,e2eClient!);const project=await createProjectWithMainLot(page,info,'bo-review','Périmètre client original','Lot BO original');await page.goto(`/app/projects/${project.projectId}/review`);await page.getByRole('button',{name:'Soumettre pour revue DAO'}).click();
 const rc=await browser.newContext(),reviewer=await rc.newPage();await login(reviewer,e2eReviewer!);await reviewer.goto(`/app/dao/projects/${project.projectId}`);await reviewer.getByRole('button',{name:'Prendre en charge',exact:true}).click();await expect(reviewer.getByText('Revue prise en charge.',{exact:true})).toBeVisible();
 const oc=await browser.newContext(),other=await oc.newPage();await login(other,e2eOtherReviewer!);await other.goto(`/app/dao/projects/${project.projectId}`);await expect(other.getByText(/Lecture seule : ce dossier/)).toBeVisible();await expect(other.getByRole('button',{name:'Modifier le dossier'})).toHaveCount(0);const forged=await actorCommand(other,e2eOtherReviewer!,'/api/dao/backoffice',{action:'claim',input:{project_id:project.projectId},idempotency_key:randomUUID()});expect(forged.status()).toBe(403);
 await other.goto('/app/dao/review');
 await expect(other.getByRole('grid',{name:'Revues en attente'}).getByRole('row').filter({hasText:project.title})).toHaveCount(1);
 await other.getByRole('radio',{name:'Mes revues'}).check();
 await expect(other.getByRole('grid',{name:'Revues en attente'}).getByRole('row').filter({hasText:project.title})).toHaveCount(0);
 await expect(other.getByText('Aucune revue ne vous est attribuée.',{exact:true})).toBeVisible();
 await oc.close();
 const assignedName=(await adminRows('profiles',`user_id=eq.${e2eReviewer!.id}&select=display_name`))[0].display_name;
 await expect(reviewer.getByText(`Pris en charge par : ${assignedName}`,{exact:true})).toBeVisible();
 await reviewer.goto('/app/dao/review');
 await reviewer.getByRole('radio',{name:'Mes revues'}).check();
 await expect(reviewer.getByRole('grid',{name:'Revues en attente'}).getByRole('row').filter({hasText:project.title})).toHaveCount(1);
 await reviewer.goto(`/app/dao/projects/${project.projectId}`);
 const ac=await browser.newContext(),admin=await ac.newPage();
 await login(admin,e2eAdmin!);
 await admin.goto('/app/dao/review');
 await expect(admin.getByRole('grid',{name:'Revues en attente'}).getByRole('row').filter({hasText:project.title})).toHaveCount(1);
 await admin.getByRole('radio',{name:'Mes revues'}).check();
 await expect(admin.getByRole('grid',{name:'Revues en attente'}).getByRole('row').filter({hasText:project.title})).toHaveCount(0);
 await expect(admin.getByText('Aucune revue ne vous est attribuée.',{exact:true})).toBeVisible();
 await ac.close();
 await reviewer.getByRole('button',{name:'Modifier le dossier'}).click();
 await reviewer.getByLabel('Titre',{exact:true}).fill('Modification non enregistrée');
 await reviewer.getByRole('button',{name:'Ajouter un lot',exact:true}).click();
 await reviewer.getByRole('button',{name:'Supprimer ce nouveau lot',exact:true}).click();
 await expect(reviewer.getByLabel('Titre du lot',{exact:true})).toHaveCount(1);
 await reviewer.getByRole('button',{name:'Fermer l’éditeur',exact:true}).click();
 await reviewer.getByRole('button',{name:'Modifier le dossier'}).click();
 await expect(reviewer.getByLabel('Titre',{exact:true})).toHaveValue(project.title);
 await reviewer.getByLabel('Titre',{exact:true}).fill(project.title+' staff');await reviewer.getByLabel('Périmètre du lot',{exact:true}).fill('Périmètre staff corrigé');await reviewer.getByRole('button',{name:'Ajouter un sous-lot'}).click();await reviewer.getByLabel('Titre du sous-lot',{exact:true}).fill('Réseaux techniques');await reviewer.getByLabel('Périmètre du sous-lot',{exact:true}).fill('Passage et essais des réseaux');await reviewer.getByLabel('Budget du sous-lot (TND)').fill('100.001');await reviewer.getByRole('button',{name:'Enregistrer une nouvelle version'}).click();await expect(reviewer.getByRole('status')).toContainText('Nouvelle version créée');await reviewer.getByRole('button',{name:'Approuver',exact:true}).click();await expect(reviewer.getByRole('status')).toContainText('Dossier approuvé');
 await page.goto(`/app/projects/${project.projectId}`);await openProjectTab(page, 'Historique');await expect(page.getByRole('heading',{name:'Modifications et revues DAO'})).toBeVisible();const version=page.locator('details').filter({has:page.locator('summary').filter({hasText:'Version 2'})}).first();await version.locator('summary').click();await expect(version.getByText('Passage et essais des réseaux',{exact:true})).toBeVisible();await expect(version.getByText(/100,001\s*TND/)).toBeVisible();expect((await adminRows('project_versions',`project_id=eq.${project.projectId}&version_no=eq.1&select=title`))[0].title).toBe(project.title);
 await expect(reviewer.getByRole('button',{name:'Modifier le dossier'})).toHaveCount(0);
 await reviewer.goto(`/app/dao/history?project_id=${project.projectId}`);
 await reviewer.getByText('Filtres du dossier',{exact:true}).click();
 await expect(reviewer.getByLabel('Chantier',{exact:true})).toHaveValue(project.projectId);const historyGrid=reviewer.getByRole('grid',{name:'Historique'});await expect(historyGrid.getByRole('row').nth(1)).toBeVisible();await expect(historyGrid.locator('td').filter({hasText:/^[a-z]+(_[a-z]+)+$/})).toHaveCount(0);
 await expect(reviewer.getByLabel('Chantier',{exact:true}).locator('option:checked')).toHaveText(project.title+' staff');
 await reviewer.getByLabel('Action',{exact:true}).selectOption('sub_lot_versioned');
 await expect(reviewer.getByText('Réseaux techniques',{exact:true})).toBeVisible();
 await reviewer.goto('/app/dao');
 await reviewer.getByRole('link',{name:/^Prêts à publier/}).click();
 await expect(reviewer.getByLabel('État du chantier')).toHaveValue('approved');
 await expect(reviewer.getByLabel('Prêts à publier uniquement')).toBeChecked();
 await reviewer.getByLabel('Rechercher un chantier').fill(project.title+' staff');
 await reviewer.getByRole('grid',{name:'Chantiers'}).getByRole('link',{name:project.title+' staff',exact:true}).click();
 await reviewer.getByRole('link',{name:'Ouvrir le chantier complet',exact:true}).click();
 await expect(reviewer.getByRole('heading',{name:project.title+' staff',exact:true})).toBeVisible();
 await openProjectTab(reviewer,'Documents');
 await reviewer.goto(`/app/dao/publications/new?project_id=${project.projectId}`);await reviewer.getByRole('button',{name:'Publier le DAO'}).click();await expect(reviewer).toHaveURL(/\/app\/publications\//);recordE2EValue(info,'publications',reviewer.url().split('/').pop()!);await expect(reviewer.getByText('Passage et essais des réseaux',{exact:true})).toBeVisible();
 await expect(reviewer.getByText('Public',{exact:true})).toBeVisible();
 await expect(reviewer.getByText('Publié',{exact:true})).toBeVisible();
 await reviewer.goto('/app/dao/publications');
 await expect(reviewer.getByLabel('Filtrer les publications').locator('option[value="superseded"]')).toHaveText('Remplacée');
 await rc.close();
});

test('Back-office : attribution assistée et retrait motivé conservent offre et publication',async({page,browser,e2eClient,e2eReviewer,e2eArtisan},info)=>{
 // #568 ajoute la vérification du dossier et de la liste staff après attribution.
 test.setTimeout(180_000);
 expect(e2eClient).toBeTruthy();expect(e2eReviewer).toBeTruthy();expect(e2eArtisan).toBeTruthy();await login(page,e2eClient!);const project=await createProjectWithMainLot(page,info,'bo-withdraw','Travaux publiés','Lot BO retrait');await page.goto(`/app/projects/${project.projectId}/review`);await page.getByRole('button',{name:'Soumettre pour revue DAO'}).click();const rc=await browser.newContext(),staff=await rc.newPage();await login(staff,e2eReviewer!);await staff.goto(`/app/dao/projects/${project.projectId}`);await staff.getByRole('button',{name:'Prendre en charge',exact:true}).click();await expect(staff.getByRole('button',{name:'Approuver',exact:true})).toBeVisible();await staff.getByRole('button',{name:'Approuver',exact:true}).click();await expect(staff.getByRole('status')).toContainText('Dossier approuvé');await expect(staff.getByTestId('journey-next-step')).toContainText('Préparer la publication des lots approuvés.');await expect(staff.getByRole('link',{name:'Préparer une publication',exact:true})).toBeVisible();await staff.goto(`/app/dao/publications/new?project_id=${project.projectId}`);await staff.getByRole('button',{name:'Publier le DAO'}).click();await expect(staff).toHaveURL(/\/app\/publications\//);const pub=staff.url().split('/').pop()!;recordE2EValue(info,'publications',pub);
 const ac=await browser.newContext(),artisan=await ac.newPage();await login(artisan,e2eArtisan!);
 await artisan.goto('/app/artisan');
 const card=artisan.locator(`a[href="/app/artisan/publications/${pub}"]`);
 await expect(card.getByText('À répondre',{exact:true})).toBeVisible();
 // Simulate the authoritative RPC reporting no eligible lots while the publication header stays published.
 // The listing must not advertise an actionable DAO in this case.
 const availabilityEndpoint='**/rest/v1/rpc/publication_lot_availability';
 await artisan.route(availabilityEndpoint,async route=>{
   if(route.request().postDataJSON()?.p_publication_id===pub)await route.fulfill({status:200,contentType:'application/json',body:'[]'});
   else await route.continue();
 });
 await artisan.reload();
 // #356: a DAO with no lot still open to offers leaves « DAO disponibles » (offers stay in « Mes offres »).
 await expect(card).toHaveCount(0);
 await artisan.unroute(availabilityEndpoint);
 // Closed lot on a still published DAO: the authoritative RPC rejects new offers.
 await artisan.route(availabilityEndpoint,async route=>{
   if(route.request().postDataJSON()?.p_publication_id===pub)await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{accepts_offers:false,status:'closed'}])});
   else await route.continue();
 });
 await artisan.reload();
 // #356: a DAO with no lot still open to offers leaves « DAO disponibles » (offers stay in « Mes offres »).
 await expect(card).toHaveCount(0);
 await artisan.unroute(availabilityEndpoint);
 // Simulate an expired deadline without changing the stored fixture.
 const publicationEndpoint='**/rest/v1/publications*';
 await artisan.route(publicationEndpoint,async route=>{
   const response=await route.fetch();
   const body=await response.json();
   const expired=(row:any)=>row.id===pub?{...row,submission_deadline:new Date(Date.now()-86_400_000).toISOString()}:row;
   await route.fulfill({response,body:JSON.stringify(Array.isArray(body)?body.map(expired):expired(body))});
 });
 await artisan.reload();
 await expect(card).toHaveCount(0);
 await artisan.unroute(publicationEndpoint);
 // The badge is optional; only a suspended professional is limited to consulting.
 const profileEndpoint='**/rest/v1/contractor_profiles*';
 await artisan.route(profileEndpoint,async route=>{
   const response=await route.fetch();
   const body=await response.json();
   const pending=(row:any)=>({...row,verification_status:'suspended'});
   await route.fulfill({response,body:JSON.stringify(Array.isArray(body)?body.map(pending):pending(body))});
 });
 await artisan.reload();
 await expect(card.getByText('Consultation uniquement',{exact:true})).toBeVisible();
 await expect(card.getByText('À répondre',{exact:true})).toHaveCount(0);
 await artisan.unroute(profileEndpoint);
 await artisan.goto(`/app/artisan/publications/${pub}`);await artisan.getByLabel('Prix proposé (TND)').fill('1000.001');await artisan.getByLabel('Délai (jours)').fill('10');await artisan.getByLabel('Proposition technique / inclusions').fill('Offre BO immuable');await artisan.getByRole('button',{name:'Soumettre l’offre'}).click();await expect(artisan.getByRole('heading',{name:'Offre envoyée'})).toBeVisible();const before=await adminRows('bid_items',`project_id=eq.${project.projectId}&select=id,price_millimes,inclusions`);
 await staff.reload();await expect(staff.getByText(/Actions pour le compte du client/)).toBeVisible();await expect(staff.getByLabel('Motif d’intervention au nom du Client')).toHaveCount(0);await staff.getByRole('button',{name:'Attribuer cette offre'}).click();await expect(staff.getByRole('button',{name:'Confirmer l’attribution'})).toBeDisabled();await staff.getByLabel('Motif d’intervention au nom du Client').fill('Demande du client de comparer et attribuer cette offre');await expect(staff.getByText('Ce motif sera enregistré lors de la confirmation',{exact:false})).toBeVisible();await staff.getByRole('button',{name:'Confirmer l’attribution'}).click();await expect(staff.getByText('Lot attribué',{exact:true})).toBeVisible();
 // #568 : chantier publié et attribué → ni « Prêt à publier » ni « Préparer une publication » côté staff. Vérifié dans un
 // second onglet pour conserver l'état de la page de publication (motif d'intervention déjà saisi).
 const check=await rc.newPage();await check.goto(`/app/dao/projects/${project.projectId}`);await expect(check.getByTestId('journey-next-step')).toContainText('Tous les lots sont attribués');await expect(check.getByText('Artisan choisi',{exact:true}).first()).toBeVisible();await expect(check.getByRole('link',{name:'Préparer une publication',exact:true})).toHaveCount(0);
 await check.goto(`/app/dao/projects?q=${encodeURIComponent(project.title)}`);await expect(check.getByRole('grid',{name:'Chantiers'}).getByRole('row').filter({has:check.getByRole('link',{name:project.title,exact:true})}).getByText('Artisan choisi',{exact:true})).toBeVisible();await check.close();
 await staff.getByRole('button',{name:'Retirer de la publication'}).click();let withdrawal=staff.getByRole('dialog',{name:'Retirer un lot'});await withdrawal.getByLabel('Motif',{exact:true}).selectOption('correction');await withdrawal.getByRole('button',{name:'Confirmer le retrait'}).click();await expect(withdrawal.getByRole('alert')).toContainText('Annuler d’abord');await withdrawal.getByRole('button',{name:'Annuler',exact:true}).click();await staff.getByRole('button',{name:'Annuler l’attribution',exact:true}).click();const cancellation=staff.getByRole('group',{name:'Annulation de l’attribution'});await cancellation.getByLabel('Motif d’annulation').selectOption('award_error');await cancellation.getByRole('button',{name:'Confirmer l’annulation'}).click();await expect(staff.getByRole('button',{name:'Attribuer cette offre'})).toBeVisible();
 await staff.getByRole('button',{name:'Retirer de la publication'}).click();withdrawal=staff.getByRole('dialog',{name:'Retirer un lot'});await withdrawal.getByLabel('Motif',{exact:true}).selectOption('other');await expect(withdrawal.getByRole('button',{name:'Confirmer le retrait'})).toBeDisabled();await withdrawal.getByLabel('Commentaire obligatoire').fill('Corriger le périmètre');await withdrawal.getByRole('button',{name:'Confirmer le retrait'}).click();await expect(staff.getByText('Retiré de la publication',{exact:true})).toBeVisible();
 await staff.goto(`/app/dao/projects/${project.projectId}`);
 await staff.getByRole('button',{name:'Modifier le dossier',exact:true}).click();
 await expect(staff.getByRole('button',{name:'Retirer ce lot de la revue',exact:true})).toBeDisabled();
 await expect(staff.getByText('Lot déjà publié : utilisez le retrait motivé depuis sa publication. Son historique est conservé.',{exact:true})).toBeVisible();
 expect(await adminRows('bid_items',`project_id=eq.${project.projectId}&select=id,price_millimes,inclusions`)).toEqual(before);expect((await adminRows('publications',`id=eq.${pub}&select=status`))[0].status).toBe('closed');await artisan.reload();await expect(artisan.getByRole('heading',{name:'Offre envoyée'})).toBeVisible();await expect(artisan.getByText('Lot fermé aux nouvelles offres')).toBeVisible();await ac.close();await rc.close();
});

test('Admin : rôles cumulables, gestion professionnelle et contrôle des accès Gestionnaire',async({page,browser,e2eAdmin,e2eReviewer,e2eArtisan})=>{
 expect(e2eAdmin).toBeTruthy();expect(e2eReviewer).toBeTruthy();expect(e2eArtisan).toBeTruthy();await login(page,e2eAdmin!);if(test.info().project.name==='mobile')await page.getByRole('button',{name:'Ouvrir le menu'}).click();await expect(page.getByRole('link',{name:'Utilisateurs & rôles'})).toBeVisible();await page.goto('/app/dao/users');await page.getByLabel('Rechercher utilisateurs & rôles').fill(e2eArtisan!.email);await page.getByRole('button').filter({hasText:e2eArtisan!.email}).click();let dossier=page.getByRole('dialog',{name:'Dossier du compte'});await dossier.getByLabel('Client',{exact:true}).click();let confirmation=page.getByRole('dialog',{name:'Confirmer la modification'});await confirmation.getByRole('button',{name:'Confirmer',exact:true}).click();await expect(confirmation).toHaveCount(0);await page.getByRole('button').filter({hasText:e2eArtisan!.email}).click();dossier=page.getByRole('dialog',{name:'Dossier du compte'});await expect(dossier.getByLabel('Client',{exact:true})).toBeChecked();await expect(dossier.getByLabel('Artisan / Entreprise',{exact:true})).toBeChecked();await dossier.getByRole('button',{name:'Fermer',exact:true}).click();
 await page.goto('/app/dao/professionals');await page.getByLabel('Rechercher professionnels').fill(e2eArtisan!.email);await page.getByRole('button').filter({hasText:e2eArtisan!.email}).click();dossier=page.getByRole('dialog',{name:'Dossier du compte'});await dossier.getByRole('button',{name:'Suspendre',exact:true}).click();confirmation=page.getByRole('dialog',{name:'Confirmer la modification'});await confirmation.getByLabel('Motif obligatoire').fill('Revue du profil');await confirmation.getByRole('button',{name:'Confirmer',exact:true}).click();await expect(confirmation).toHaveCount(0);
 const rc=await browser.newContext(),reviewer=await rc.newPage();await login(reviewer,e2eReviewer!);if(test.info().project.name==='mobile')await reviewer.getByRole('button',{name:'Ouvrir le menu'}).click();await expect(reviewer.getByRole('link',{name:'Utilisateurs & rôles'})).toHaveCount(0);await reviewer.goto('/app/dao/users');await expect(reviewer.getByRole('alert').filter({hasText:'Administration réservée'})).toContainText('Administration réservée');await reviewer.goto('/app/dao/professionals');await reviewer.getByLabel('Rechercher professionnels').fill(e2eArtisan!.email);await reviewer.getByRole('button').filter({hasText:e2eArtisan!.email}).click();dossier=reviewer.getByRole('dialog',{name:'Dossier du compte'});await expect(dossier.getByRole('button',{name:'Vérifier',exact:true})).toBeDisabled();await expect(dossier.getByRole('button',{name:'Suspendre',exact:true})).toHaveCount(0);await rc.close();
 await page.getByRole('button').filter({hasText:e2eArtisan!.email}).click();dossier=page.getByRole('dialog',{name:'Dossier du compte'});await dossier.getByRole('button',{name:'Réactiver',exact:true}).click();await page.getByRole('dialog',{name:'Confirmer la modification'}).getByRole('button',{name:'Confirmer',exact:true}).click();await expect(page.getByRole('dialog',{name:'Confirmer la modification'})).toHaveCount(0);
 await approveBadgePieces((await adminRows('contractor_profiles',`user_id=eq.${e2eArtisan!.id}&select=id`))[0].id);
 await page.getByRole('button').filter({hasText:e2eArtisan!.email}).click();dossier=page.getByRole('dialog',{name:'Dossier du compte'});await dossier.getByRole('button',{name:'Vérifier',exact:true}).click();await page.getByRole('dialog',{name:'Confirmer la modification'}).getByRole('button',{name:'Confirmer',exact:true}).click();await expect(page.getByRole('dialog',{name:'Confirmer la modification'})).toHaveCount(0);
 await page.goto('/app/dao/users');await page.getByLabel('Rechercher utilisateurs & rôles').fill(e2eArtisan!.email);await page.getByRole('button').filter({hasText:e2eArtisan!.email}).click();await page.getByRole('dialog',{name:'Dossier du compte'}).getByLabel('Client',{exact:true}).click();await page.getByRole('dialog',{name:'Confirmer la modification'}).getByRole('button',{name:'Confirmer',exact:true}).click();await expect(page.getByRole('dialog',{name:'Confirmer la modification'})).toHaveCount(0);await page.getByRole('button').filter({hasText:e2eArtisan!.email}).click();dossier=page.getByRole('dialog',{name:'Dossier du compte'});await expect(dossier.getByLabel('Client',{exact:true})).not.toBeChecked();await expect(dossier.getByLabel('Artisan / Entreprise',{exact:true})).toBeChecked();
});

test('Admin : invitation Supabase standard puis activation et connexion du nouveau staff',async({page,browser,request,e2eAdmin},info)=>{
 expect(e2eAdmin).toBeTruthy();await login(page,e2eAdmin!);await page.goto('/app/dao/users');const email=`dao-e2e-invited-${randomUUID()}@example.invalid`;const form=page.getByRole('heading',{name:'Inviter un membre staff'}).locator('..').locator('form');await form.getByLabel('Nom',{exact:true}).fill('Gestionnaire invité E2E');await form.getByLabel('Email',{exact:true}).fill(email);await form.getByLabel('Rôle',{exact:true}).selectOption('dao_reviewer');await form.getByRole('button',{name:'Envoyer l’invitation'}).click();await expect(page.getByRole('status')).toContainText('Compte staff invité');const invitation=await adminRows('staff_invitation_requests',`email=eq.${email}&select=status,target_user_id`);expect(invitation).toHaveLength(1);expect(invitation[0].status).toBe('completed');recordE2EValue(info,'users',invitation[0].target_user_id);
 let messageId='';await expect.poll(async()=>{const r=await request.get('http://127.0.0.1:54324/api/v1/search',{params:{query:`to:${email}`}});expect(r.ok()).toBeTruthy();const inbox=await r.json();const messages=inbox.messages.filter((m:any)=>/invit/i.test(m.Subject));if(messages.length===1)messageId=messages[0].ID;return messages.length;}).toBe(1);const captured=await request.get(`http://127.0.0.1:54324/api/v1/message/${messageId}`);expect(captured.ok()).toBeTruthy();const mail=await captured.json();const links=Array.from(String(mail.HTML).matchAll(/href="([^"]+)"/g),m=>m[1].replaceAll('&amp;','&'));const inviteLink=links.find(link=>{const u=new URL(link);return u.origin==='http://127.0.0.1:3000'&&u.pathname==='/auth/confirm'&&u.searchParams.get('type')==='invite';});expect(inviteLink).toBeTruthy();const context=await browser.newContext(),staff=await context.newPage();await staff.goto(inviteLink!);await expect(staff).toHaveURL(/\/auth\/activate-staff/);const password='Invited!'+randomUUID();await staff.getByLabel('Nouveau mot de passe',{exact:true}).fill(password);await staff.getByLabel('Confirmer le mot de passe',{exact:true}).fill(password);await staff.getByRole('button',{name:'Activer mon accès'}).click();await expect(staff.getByRole('status')).toContainText('mot de passe est enregistré');await staff.getByRole('link',{name:'Ouvrir le back-office'}).click();await expect(staff.getByRole('heading',{name:'Pilotage D.A.O'})).toBeVisible();await context.close();
});
