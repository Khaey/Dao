import { randomUUID } from 'node:crypto';
import { test,expect } from './support/fixtures';
import { login } from './support/flow';
import { adminPatch,adminRows,actorCommand,approveBadgePieces } from './support/collaboration';

test('PRO : six sections, dossier privé, réalisation modérée, consultation client puis retrait',async({page,browser,e2eArtisan,e2eClient,e2eAdmin,e2eSecondArtisan},info)=>{
  expect(e2eArtisan).toBeTruthy();expect(e2eClient).toBeTruthy();expect(e2eAdmin).toBeTruthy();expect(e2eSecondArtisan).toBeTruthy();
  const cp=(await adminRows('contractor_profiles',`user_id=eq.${e2eArtisan!.id}&select=id`))[0];
  const title=`Réalisation PRO ${info.project.name} ${randomUUID()}`;
  await login(page,e2eArtisan!);await page.goto('/app/artisan/profile');
  await expect(page.getByRole('heading',{name:'Mon dossier professionnel'})).toBeVisible();
  for(const name of ['Présentation','Coordonnées & zones','Informations légales','Réalisations','Vérification','Aperçu client'])await expect(page.getByRole('button',{name,exact:true})).toBeVisible();
  const openProjects = page.getByRole('link',{name:'Voir les chantiers ouverts'});
  await expect(openProjects).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  if (info.project.name === 'mobile') {
    const readiness = (await page.getByTestId('bid-readiness').boundingBox())!;
    const action = (await openProjects.boundingBox())!;
    expect(action.y).toBeGreaterThanOrEqual(readiness.y + readiness.height - 1);
    expect(action.width).toBeGreaterThanOrEqual(readiness.width - 1);
  }
  await page.screenshot({path:info.outputPath('professional-editor.png'),fullPage:true});
  const foundedYear = page.getByLabel('Année de création', {exact:true});
  const initialYear = await foundedYear.inputValue();
  await foundedYear.fill('1200');
  const saveSpecialties = page.getByRole('button',{name:'Enregistrer les spécialités'});
  await expect(saveSpecialties).toHaveCSS('background-color', 'rgb(242, 107, 29)');
  if (info.project.name === 'desktop') {
    await saveSpecialties.hover();
    await expect(saveSpecialties).toHaveCSS('background-color', 'rgb(242, 107, 29)');
  }
  await saveSpecialties.click();
  await expect(saveSpecialties).toHaveCSS('background-color', 'rgb(242, 107, 29)');
  await expect(page.getByRole('alert').filter({hasText:'Année de création : saisissez une année entière entre 1900 et 2200'})).toBeVisible();
  await expect(foundedYear).toHaveValue('1200');
  await page.screenshot({path:info.outputPath('1098-annee-invalide.png'),fullPage:true});
  await foundedYear.fill(initialYear);
  await page.getByLabel('Logo de l’activité').setInputFiles({name:'logo.txt',mimeType:'text/plain',buffer:Buffer.from('test')});
  await page.getByLabel('J’autorise la publication de ce média et confirme disposer des droits nécessaires.').check();
  const sendLogo = page.getByRole('button',{name:'Envoyer le fichier',exact:true});
  await expect(sendLogo).toBeEnabled();
  await expect(sendLogo).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(saveSpecialties).toHaveCSS('background-color', 'rgb(242, 107, 29)');
  if (info.project.name === 'desktop') {
    await sendLogo.hover();
    await expect(sendLogo).not.toHaveCSS('background-color', 'rgb(242, 107, 29)');
  }
  await sendLogo.click();
  await expect(page.getByRole('alert').filter({hasText:'Pour le logo, choisissez une image JPEG, PNG ou WebP'})).toBeVisible();
  await expect(saveSpecialties).toHaveCSS('background-color', 'rgb(242, 107, 29)');
  await expect(sendLogo).not.toHaveCSS('background-color', 'rgb(242, 107, 29)');
  await page.screenshot({path:info.outputPath('1098-logo-refuse.png'),fullPage:true});

  await page.getByRole('button',{name:'Coordonnées & zones',exact:true}).click();await page.getByLabel('Site officiel HTTPS',{exact:true}).fill('https://example.com');await page.getByLabel('Téléphone professionnel',{exact:true}).fill('0033 612345678');await page.getByRole('button',{name:'Enregistrer les coordonnées'}).click();await expect(page.getByRole('alert').filter({hasText:/indicatif pays|numéro international/i})).toBeVisible();
  await page.getByLabel('Téléphone professionnel',{exact:true}).fill('+216 20 000 005');await page.getByLabel('WhatsApp professionnel',{exact:true}).fill('+33 (6) 12-34-56-78');await page.getByLabel('Afficher téléphone professionnel aux clients autorisés').check();await page.getByRole('button',{name:'Enregistrer les coordonnées'}).click();await expect(page.getByRole('status')).toContainText('Enregistré.');await expect(page.getByLabel('Téléphone professionnel',{exact:true})).toHaveValue('+21620000005');await expect(page.getByLabel('WhatsApp professionnel',{exact:true})).toHaveValue('+33612345678');
  await page.getByRole('button',{name:'Coordonnées & zones',exact:true}).click();await page.getByLabel('Ville',{exact:true}).fill('Tunis');await page.getByLabel('Adresse exacte du bureau — privée').fill('PRIVATE UI ADDRESS');await page.getByRole('button',{name:'Enregistrer les zones'}).click();await expect(page.getByRole('status')).toContainText('Enregistré.');
  await page.getByRole('button',{name:'Informations légales',exact:true}).click();await page.getByLabel('Dénomination légale',{exact:true}).fill('PRIVATE UI LEGAL');await page.getByLabel('Identifiant fiscal',{exact:true}).fill('PRIVATE UI TAX');await expect(page.getByLabel('Immatriculation / RNE — si applicable')).toHaveValue('');await page.getByRole('button',{name:'Enregistrer les informations légales'}).click();await expect(page.getByRole('status')).toContainText('vérification DAO est relancée');
  await page.getByRole('button',{name:'Réalisations',exact:true}).click();await page.getByLabel('Titre de la réalisation').fill(title);await page.getByLabel('Description de la réalisation').fill('Travaux déclarés, lieu approximatif uniquement.');await page.getByLabel('Métier de la réalisation').selectOption({index:1});await page.getByLabel('Année des travaux').fill('2024');await page.getByRole('textbox',{name:'Lieu approximatif',exact:true}).fill('Tunis');await page.getByLabel('J’autorise la publication de cette réalisation').check();await page.getByRole('button',{name:'Enregistrer la réalisation',exact:true}).click();await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
  await page.getByLabel(`Média pour ${title}`).setInputFiles({name:'travaux.txt',mimeType:'text/plain',buffer:Buffer.from('test')});
  await page.getByLabel('J’autorise la publication de ce média et confirme disposer des droits nécessaires.').check();
  await page.getByRole('button',{name:'Envoyer le fichier',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Format de fichier refusé. Choisissez un PDF, JPEG, PNG ou WebP'})).toBeVisible();
  await page.screenshot({path:info.outputPath('1098-format-refuse.png'),fullPage:true});
  await page.getByLabel(`Média pour ${title}`).setInputFiles({name:'avant-pro.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});await page.getByLabel('Type de média').selectOption('before');await page.getByLabel('J’autorise la publication de ce média et confirme disposer des droits nécessaires.').check();await page.getByRole('button',{name:'Envoyer le fichier',exact:true}).click();await expect(page.getByText('À contrôler',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:`Soumettre ${title}`,exact:true}).click();await expect(page.getByText('En revue',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Vérification',exact:true}).click();await page.getByRole('button',{name:'Soumettre la fiche à DAO'}).click();await expect(page.getByRole('status')).toContainText('Enregistré.');
  await page.getByRole('button',{name:'Aperçu client',exact:true}).click();await expect(page.getByText(/Prévisualisation propriétaire \/ staff/)).toBeVisible();await expect(page.getByText('APERÇU PRIVÉ — NON PUBLIÉ',{exact:true})).toBeVisible();await expect(page.getByText('PRIVATE UI TAX',{exact:true})).toHaveCount(0);
  // Le même artisan peut avoir reçu des pièces dans un autre scénario du même worker.
  await adminPatch('contractor_files',`contractor_id=eq.${cp.id}&purpose=neq.logo`,{status:'withdrawn'});
  const ac=await browser.newContext(),staff=await ac.newPage();await login(staff,e2eAdmin!);await staff.goto(`/app/dao/professionals/${cp.id}/dossier`);
  await expect(staff.getByText('PRIVATE UI TAX',{exact:true})).toBeVisible();
  // #395 : pas de badge sans pièce d'identité et preuve d'activité approuvées.
  const verify=staff.getByRole('button',{name:'Vérifier le professionnel',exact:true});await expect(verify).toBeDisabled();
  await approveBadgePieces(cp.id);
  await staff.reload();await verify.click();await expect(staff.getByRole('status')).toContainText('Décision enregistrée.');await staff.getByRole('button',{name:'Publier la fiche client',exact:true}).click();await expect(staff.locator('#controle-fiche').getByText('Approuvé',{exact:true})).toBeVisible();await expect(staff.getByText(/Visibilité Client :/)).toBeVisible();await staff.getByRole('button',{name:'Approuver avant-pro.png',exact:true}).click();await expect(staff.getByRole('status')).toContainText('Décision enregistrée.');await staff.getByRole('button',{name:`Publier ${title}`,exact:true}).click();await expect(staff.getByText('Publié',{exact:true})).toBeVisible();
  const cc=await browser.newContext(),client=await cc.newPage();await login(client,e2eClient!);await client.goto(`/app/professionals/${cp.id}`);await expect(client.getByRole('heading',{name:title,exact:true})).toBeVisible();await expect(client.getByText('+21620000005',{exact:true})).toBeVisible();await expect(client.getByText('PRIVATE UI TAX',{exact:true})).toHaveCount(0);await expect(client.getByText('PRIVATE UI ADDRESS',{exact:true})).toHaveCount(0);await expect(client.getByText('Avant',{exact:true})).toBeVisible();await expect(client.getByRole('img',{name:'avant-pro.png',exact:true})).toBeVisible();
  const forbidden=await actorCommand(client,e2eClient!,'/api/professionals',{action:'details',input:{tax_identifier:'forged'}});expect(forbidden.status()).toBe(403);
  await client.screenshot({path:info.outputPath('professional-client.png'),fullPage:true});
  const foreign=await actorCommand(client,e2eSecondArtisan!,'/api/professionals',{action:'file_withdraw',input:{kind:'portfolio',id:(await adminRows('portfolio_assets',`contractor_id=eq.${cp.id}&original_name=eq.avant-pro.png&select=id`))[0].id}});expect(foreign.status()).toBe(403);
  await page.getByRole('button',{name:'Réalisations',exact:true}).click();await page.getByRole('button',{name:'Retirer avant-pro.png',exact:true}).click();await expect(page.getByText('Retiré',{exact:true})).toBeVisible();await client.reload();await expect(client.getByRole('img',{name:'avant-pro.png',exact:true})).toHaveCount(0);await expect(client.getByRole('heading',{name:title,exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await ac.close();await cc.close();
});

test('PRO : un brouillon ne devient pas public par une prévisualisation forgée',async({page,browser,e2eSecondArtisan,e2eClient,e2eAdmin,e2eReviewer})=>{
  expect(e2eSecondArtisan).toBeTruthy();expect(e2eClient).toBeTruthy();expect(e2eAdmin).toBeTruthy();expect(e2eReviewer).toBeTruthy();const cp=(await adminRows('contractor_profiles',`user_id=eq.${e2eSecondArtisan!.id}&select=id`))[0];
  const ac=await browser.newContext(),staff=await ac.newPage();await login(staff,e2eAdmin!);
  await staff.goto('/app/dao/professionals');
  await staff.getByLabel('Rechercher professionnels').fill(e2eSecondArtisan!.email);
  await staff.getByRole('button').filter({hasText:e2eSecondArtisan!.email}).click();
  const summary=staff.getByRole('dialog',{name:'Dossier du compte'});
  await expect(summary.getByText(/Identité publique : Approuvée/)).toBeVisible();
  await expect(summary.getByText(/^Fiche client : (Non soumis|Brouillon)$/)).toBeVisible();
  await expect(summary.getByText(/Visibilité Client : Non publiée — dossier non soumis/)).toBeVisible();
  await expect(summary.getByText(/L’approbation de l’identité publique ne publie pas la fiche client/)).toBeVisible();
  await expect(summary.getByRole('link',{name:/Consulter le dossier détaillé et son état/})).toHaveAttribute('href',`/app/dao/professionals/${cp.id}/dossier`);
  await staff.goto(`/app/dao/professionals/${cp.id}/dossier`);
  await expect(staff.getByText(/Visibilité Client : Non publiée — dossier non soumis/)).toBeVisible();
  const rc=await browser.newContext(),reviewer=await rc.newPage();await login(reviewer,e2eReviewer!);
  await reviewer.goto(`/app/dao/professionals/${cp.id}/dossier`);
  await expect(reviewer.getByText(/Visibilité Client : Non publiée — dossier non soumis/)).toBeVisible();
  await expect(reviewer.getByRole('button',{name:'Publier la fiche client',exact:true})).toHaveCount(0);
  await rc.close();await ac.close();
  await login(page,e2eClient!);await page.goto(`/app/professionals/${cp.id}?preview=true`);await expect(page.getByRole('alert').filter({hasText:'Fiche non publiée ou non autorisée'})).toContainText('Fiche non publiée ou non autorisée');await expect(page.getByRole('link',{name:'Retour aux professionnels'})).toBeVisible();
});
