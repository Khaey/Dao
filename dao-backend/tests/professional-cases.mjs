import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Independent fixtures: existing professional/award tests retain their own state.
export async function professionalCases(db, check) {
  const users = {};
  for (const [name,role] of Object.entries({pro:'contractor',other:'contractor',client:'client',reviewer:'dao_reviewer',admin:'dao_admin'})) {
    users[name]=randomUUID();
    await db.query('insert into auth.users(id,email) values($1,$2)',[users[name],`${name}-${users[name]}@example.invalid`]);
    await db.query('insert into public.profiles(user_id,display_name) values($1,$2)',[users[name],name]);
    await db.query('insert into public.user_roles(user_id,role) values($1,$2)',[users[name],role]);
  }
  const cp=(await db.query("insert into public.contractor_profiles(user_id,business_name,public_trade_name,public_presentation,contractor_type,verification_status) values($1,'Atelier','Atelier public','Travaux déclarés','artisan','verified') returning id",[users.pro])).rows[0].id;
  const trade=(await db.query('select id from public.trades where active limit 1')).rows[0].id;
  await db.query('insert into public.contractor_trades(contractor_id,trade_id) values($1,$2)',[cp,trade]);
  async function as(name,fn) { await db.query("select set_config('request.jwt.claim.sub',$1,false)",[users[name]||'']); await db.exec(`set role ${name==='service'?'service_role':'authenticated'}`); try { return await fn(); } finally { await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)"); } }
  const rpc=(name,fn,args)=>as(name,async()=>(await db.query(`select public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) as value`,args)).rows[0].value);
  const cmd=(name,action,input)=>rpc(name,'professional_command',[action,input]);
  const deny=(fn,code)=>assert.rejects(fn,e=>e.code===code);
  const dossier=()=>rpc('pro','professional_dossier',[cp]);
  const publicProfile=()=>rpc('client','professional_public_profile',[cp,false]);
  const submit=()=>cmd('pro','profile_submit',{});
  const approveProfile=async()=>cmd('admin','review_profile',{id:cp,approve:true,revision:(await dossier()).details.revision});
  let project,photo,legal,brochure;
  await check('PRO private dossier: RNE optional, unknown fields/direct writes/cross-owner/anonymous denied',async()=>{
    await cmd('pro','details',{city:'Tunis',legal_name:'Identité privée',professional_phone:'+21620000001',office_address:'Adresse privée',show_phone:false});
    assert.equal((await dossier()).details.registration_identifier,'');
    assert.equal((await dossier()).profile.verification_status,'pending');
    await deny(()=>cmd('pro','details',{verification_status:'verified'}),'22023');
    await deny(()=>rpc('other','professional_dossier',[cp]),'42501');
    await as('client',async()=>assert.equal((await db.query('select * from public.contractor_profile_details where contractor_id=$1',[cp])).rows.length,0));
    await as('pro',()=>deny(()=>db.query("update public.contractor_profile_details set review_status='approved' where contractor_id=$1",[cp]),'42501'));
    await as('anon',()=>deny(()=>db.query('select public.professional_dossier($1)',[cp]),'42501'));
    await deny(()=>publicProfile(),'42501');
  });
  await check('PRO rejects non-HTTPS/contact injection and legal media public consent',async()=>{
    for(const website_url of ['javascript:alert(1)','http://example.com','https://example.com/<script>']) await deny(()=>cmd('pro','details',{website_url}),'23514');
    await deny(()=>cmd('pro','details',{social_links:['javascript:alert(1)']}),'22023');
    await deny(()=>cmd('pro','details',{professional_phone:'<script>'}),'22023');
    await deny(()=>cmd('pro','file_create',{kind:'professional',purpose:'tax',public_consent:true,object_path:`professional/${cp}/tax.pdf`,original_name:'tax.pdf',mime_type:'application/pdf',size_bytes:100}),'23514');
  });
  await check('PRO reviewer cannot publish identity, stale review rejected, public projection excludes legal fields',async()=>{
    await db.query("update public.contractor_profiles set verification_status='verified' where id=$1",[cp]);
    await submit(); const revision=(await dossier()).details.revision;
    await deny(()=>cmd('reviewer','review_profile',{id:cp,approve:true,revision}),'42501');
    await deny(()=>cmd('admin','review_profile',{id:cp,approve:true,revision:revision-1}),'23514');
    await approveProfile(); const view=await publicProfile();
    assert.equal(view.professional_phone,null); assert.equal(view.office_address,null);
    for(const field of ['legal_name','tax_identifier','registration_identifier','representative_name','files','object_path','user_id']) assert.equal(field in view,false);
    assert.equal(JSON.stringify(view).includes('Identité privée'),false);
    await deny(()=>rpc('other','professional_public_profile',[cp,true]),'42501');
  });
  await check('PRO published editorial edits stay visible; sensitive changes still revoke visibility',async()=>{
    const before=await dossier(); assert.equal(before.profile.public_identity_status,'approved');
    await rpc('pro','update_my_contractor_profile',['Atelier','artisan','Atelier public','Présentation actualisée',6,'available',null,[trade]]);
    const after=await dossier();
    assert.equal(after.profile.verification_status,'verified');
    assert.equal(after.profile.public_identity_status,'approved');
    assert.equal(after.details.review_status,'approved');
    assert.equal((await publicProfile()).presentation,'Présentation actualisée');
    assert.equal((await rpc('client','professional_directory',[false])).some(p=>p.id===cp),true);
    const res=await submit(); assert.equal(res.already_published,true);
    assert.equal((await dossier()).details.review_status,'approved');
    await deny(()=>rpc('other','professional_public_profile',[cp,true]),'42501');
  });
  await check('PRO edits to consented contacts preserve publication without resubmission',async()=>{
    await cmd('pro','details',{show_phone:true,website_url:'https://example.com',show_website:true});
    assert.equal((await dossier()).profile.verification_status,'verified');
    assert.equal((await dossier()).details.review_status,'approved');
    assert.equal((await publicProfile()).professional_phone,'+21620000001');
  });
  await check('PRO edited identity still requires DAO verification and reapproval',async()=>{
    await rpc('pro','update_my_contractor_profile',['Atelier révisé','artisan','Atelier public','Présentation actualisée',6,'available',null,[trade]]);
    assert.equal((await dossier()).profile.verification_status,'pending');
    await deny(()=>publicProfile(),'42501');
    await db.query("update public.contractor_profiles set verification_status='verified' where id=$1",[cp]);
    await submit(); await approveProfile();
    assert.equal((await publicProfile()).presentation,'Présentation actualisée');
  });
  await check('PRO unpublished portfolio invisible; public media require consent and server inspection',async()=>{
    project=await cmd('pro','portfolio_save',{title:'Rénovation',description:'Réalisation déclarée',trade_id:trade,completed_year:2024,approximate_location:'Tunis',publication_consent:true});
    photo=await cmd('pro','file_create',{kind:'portfolio',portfolio_project_id:project.id,object_path:`portfolio/${project.id}/before.png`,original_name:'before.png',mime_type:'image/png',size_bytes:100,asset_kind:'before',public_consent:false});
    assert.equal((await publicProfile()).portfolio.length,0);
    await deny(()=>cmd('admin','review_file',{kind:'portfolio',id:photo.id,approve:true,revision:photo.revision}),'23514');
    await deny(()=>rpc('pro','professional_confirm_upload',['portfolio',photo.id,users.pro,'a'.repeat(64)]),'42501');
    await rpc('service','professional_confirm_upload',['portfolio',photo.id,users.pro,'a'.repeat(64)]);
    await deny(()=>cmd('admin','review_file',{kind:'portfolio',id:photo.id,approve:true,revision:2}),'23514');
    await cmd('pro','file_update',{kind:'portfolio',id:photo.id,public_consent:true,caption:'Avec accord'});
    await cmd('reviewer','review_file',{kind:'portfolio',id:photo.id,approve:true,revision:3});
    await cmd('pro','portfolio_submit',{id:project.id});
    await cmd('reviewer','review_portfolio',{id:project.id,approve:true,revision:2});
    assert.equal((await publicProfile()).portfolio[0].assets[0].id,photo.id);
  });
  await check('PRO file access rechecks withdrawal; another pro cannot download; no raw path in public projection',async()=>{
    assert.equal((await rpc('client','professional_file_access',['portfolio',photo.id,false])).id,photo.id);
    assert.equal('object_path' in await rpc('client','professional_file_access',['portfolio',photo.id,false]),false);
    await as('client',async()=>assert.equal((await db.query('select * from public.portfolio_assets where id=$1',[photo.id])).rows.length,0));
    await deny(()=>rpc('other','professional_file_access',['portfolio',photo.id,false]),'42501');
    assert.equal(JSON.stringify(await publicProfile()).includes('object_path'),false);
    await cmd('pro','file_withdraw',{kind:'portfolio',id:photo.id});
    await deny(()=>rpc('client','professional_file_access',['portfolio',photo.id,false]),'42501');
    assert.equal((await publicProfile()).portfolio[0].assets.length,0);
  });
  await check('PRO brochure PDF distinct from private tax PDF; approved administrative file never public',async()=>{
    legal=await cmd('pro','file_create',{kind:'professional',purpose:'tax',object_path:`professional/${cp}/private.pdf`,original_name:'fiscal.pdf',mime_type:'application/pdf',size_bytes:100});
    await rpc('service','professional_confirm_upload',['professional',legal.id,users.pro,'c'.repeat(64)]);
    await cmd('reviewer','review_file',{kind:'professional',id:legal.id,approve:true,revision:2});
    assert.equal((await dossier()).profile.verification_status,'pending');
    await deny(()=>rpc('client','professional_file_access',['professional',legal.id,false]),'42501');
    await deny(()=>cmd('pro','file_update',{kind:'professional',id:legal.id,public_consent:true}),'22023');
    brochure=await cmd('pro','file_create',{kind:'portfolio',portfolio_project_id:project.id,object_path:`portfolio/${project.id}/brochure.pdf`,original_name:'brochure.pdf',mime_type:'application/pdf',size_bytes:100,asset_kind:'brochure',public_consent:true});
    await rpc('service','professional_confirm_upload',['portfolio',brochure.id,users.pro,'d'.repeat(64)]);
    await cmd('reviewer','review_file',{kind:'portfolio',id:brochure.id,approve:true,revision:2});
    await db.query("update public.contractor_profiles set verification_status='verified' where id=$1",[cp]);
    assert.equal((await publicProfile()).portfolio[0].assets[0].asset_kind,'brochure');
    await deny(()=>rpc('client','professional_file_access',['professional',legal.id,false]),'42501');
  });
  await check('PRO badge requires approved identity and activity proof; insurance never blocks; losing a piece restarts verification',async()=>{
    const verify=who=>rpc(who,'backoffice_command',['professional',{contractor_id:cp,decision:'verify'},randomUUID()]);
    const status=async()=>(await dossier()).profile.verification_status;
    const piece=async(purpose,approve=true)=>{
      const f=await cmd('pro','file_create',{kind:'professional',purpose,object_path:`professional/${cp}/${purpose}-${randomUUID()}.pdf`,original_name:purpose+'.pdf',mime_type:'application/pdf',size_bytes:100});
      await rpc('service','professional_confirm_upload',['professional',f.id,users.pro,'f'.repeat(64)]);
      if(approve)await cmd('reviewer','review_file',{kind:'professional',id:f.id,approve:true,revision:2});
      return f;
    };
    // Seule la patente est approuvée ici : ni l'assurance, ni une identité non contrôlée ne suffisent, même pour l'Admin.
    await piece('insurance'); const identity=await piece('identity',false);
    for(const who of ['reviewer','admin'])await deny(()=>verify(who),'23514');
    assert.equal(await status(),'pending');
    await cmd('reviewer','review_file',{kind:'professional',id:identity.id,approve:true,revision:2});
    await deny(()=>verify('pro'),'42501');
    await verify('reviewer'); assert.equal(await status(),'verified');
    // Une seconde preuve d'activité couvre la perte de la première ; la perte de l'identité relance la vérification.
    const rne=await piece('registration'); await verify('reviewer');
    await cmd('reviewer','review_file',{kind:'professional',id:rne.id,approve:false,reason:'Illisible',revision:3});
    assert.equal(await status(),'verified');
    await cmd('reviewer','review_file',{kind:'professional',id:identity.id,approve:false,reason:'Pièce expirée',revision:3});
    assert.equal(await status(),'pending'); await deny(()=>verify('admin'),'23514');
    // L'Admin règle les pièces exigées ; jamais aucune, jamais par un autre rôle.
    const pieces=(who,value)=>rpc(who,'admin_setting_command',['set',JSON.stringify({key:'moderation.badge_pieces',scope:'global',value,reason:'Règle de vérification',expected_override_id:current})]);
    let current=null;
    await deny(()=>pieces('reviewer',['activity']),'42501'); await deny(()=>pieces('admin',[]),'22023');
    await pieces('admin',['activity']); assert.deepEqual((await dossier()).badge_required,['activity']);
    await verify('reviewer'); assert.equal(await status(),'verified');
    current=(await db.query("select id from dao_private.setting_overrides where key='moderation.badge_pieces' and superseded_at is null")).rows[0].id;
    await pieces('admin',['activity','insurance']); assert.equal(await status(),'verified');
    const paper=(await dossier()).files.find(f=>f.purpose==='insurance');
    await cmd('reviewer','review_file',{kind:'professional',id:paper.id,approve:false,reason:'Expirée',revision:3});
    assert.equal(await status(),'pending');
    await assert.rejects(()=>verify('admin'),e=>e.code==='23514'&&/assurance/.test(e.message)&&!/identité/.test(e.message));
    await db.query("update dao_private.setting_overrides set superseded_at=now() where key='moderation.badge_pieces'");
  });
  await check('PRO web page: explicit consent only, no contact/legal data, withdrawal immediate; insurance end date and single reminder',async()=>{
    const web=()=>as('anon',async()=>(await db.query('select public.web_professional($1) as value',[cp])).rows[0].value);
    const list=()=>as('anon',async()=>(await db.query('select public.web_professionals() as value')).rows[0].value.filter(x=>x.id===cp));
    const show=(who,v)=>rpc(who,'set_my_web_visibility',[v]);
    await db.query("update public.contractor_profiles set verification_status='verified',public_identity_status='approved' where id=$1",[cp]);
    await db.query("update public.contractor_profile_details set review_status='approved' where contractor_id=$1",[cp]);
    assert.equal(await web(),null); assert.equal((await list()).length,0);
    await deny(()=>show('client',true),'42501'); await deny(()=>show('pro',null),'22023');
    await as('anon',()=>deny(()=>db.query('select public.set_my_web_visibility(true)'),'42501'));
    assert.deepEqual(await show('pro',true),{visible:true,online:true});
    const page=await web(),raw=JSON.stringify(page);
    assert.equal((await list()).length,1); assert.equal(page.name,'Atelier public');
    for(const hidden of ['Identité privée','+21620000001','Adresse privée','object_path','legal_name','user_id','@'])assert.equal(raw.includes(hidden),false,hidden);
    for(const who of ['anon','pro','client'])await as(who,()=>deny(()=>db.query('select public.web_professional_photo($1)',[cp]),'42501'));
    // Un contact glissé dans le nom ou la ville n'est jamais publié.
    await db.query("update public.contractor_profile_details set city='Tunis 20 123 456' where contractor_id=$1",[cp]); assert.equal((await web()).city,null);
    await db.query("update public.contractor_profile_details set city='Tunis' where contractor_id=$1",[cp]);
    // Photo : seulement approuvée, consentie, d'une réalisation publiée.
    const work=(await db.query("insert into public.portfolio_projects(contractor_id,title,description,status,publication_consent) values($1,'Villa','x','published',true) returning id",[cp])).rows[0].id;
    const photoId=(await db.query("insert into public.portfolio_assets(portfolio_project_id,contractor_id,object_path,original_name,mime_type,size_bytes,public_consent,status,content_sha256) values($1,$2,$3,'a.jpg','image/jpeg',10,true,'approved',$4) returning id",[work,cp,`portfolio/${work}/${randomUUID()}`,'a'.repeat(64)])).rows[0].id;
    const file=()=>rpc('service','web_professional_photo',[photoId]);
    assert.equal((await file()).mime_type,'image/jpeg'); assert.deepEqual((await web()).portfolio.find(p=>p.title==='Villa').photos,[photoId]);
    await db.query('update public.portfolio_assets set public_consent=false where id=$1',[photoId]); assert.equal(await file(),null);
    await db.query('update public.portfolio_assets set public_consent=true where id=$1',[photoId]);
    await db.query("update public.contractor_profiles set verification_status='pending' where id=$1",[cp]); assert.equal(await web(),null); assert.equal(await file(),null);
    await db.query("update public.contractor_profiles set verification_status='verified' where id=$1",[cp]);
    assert.notEqual(await web(),null); await show('pro',false); assert.equal(await web(),null); assert.equal(await file(),null); assert.equal((await list()).length,0);

    // Assurance : renouveler ne retire pas le badge ; date déclarée avant approbation, corrigée ensuite par D.A.O. seule.
    const day=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
    const paper=async until=>{const f=await cmd('pro','file_create',{kind:'professional',purpose:'insurance',object_path:`professional/${cp}/ins-${randomUUID()}.pdf`,original_name:'assurance.pdf',mime_type:'application/pdf',size_bytes:100});
      await rpc('service','professional_confirm_upload',['professional',f.id,users.pro,'e'.repeat(64)]); await rpc('pro','set_insurance_expiry',[f.id,until]);
      await cmd('reviewer','review_file',{kind:'professional',id:f.id,approve:true,revision:2}); return f.id;};
    const alerts=()=>as('pro',async()=>(await db.query("select id from public.notifications where kind='insurance_expiring'")).rows.length);
    const remind=()=>rpc('service','send_insurance_reminders',[]);
    const first=await paper(day(60)); assert.equal((await dossier()).profile.verification_status,'verified');
    await deny(()=>rpc('pro','set_insurance_expiry',[first,day(400)]),'23514'); await deny(()=>rpc('other','set_insurance_expiry',[first,day(400)]),'42501');
    await deny(()=>rpc('pro','insurance_overview',[]),'42501'); await as('pro',()=>deny(()=>db.query('select public.send_insurance_reminders()'),'42501'));
    await remind(); assert.equal(await alerts(),0);
    await rpc('reviewer','set_insurance_expiry',[first,day(10)]);
    assert.equal(await remind(),1); assert.equal(await remind(),0); assert.equal(await alerts(),1);
    const inbox=(await rpc('pro','my_notifications_s2',[])).rows.find(n=>n.kind==='insurance_expiring'); assert.equal(inbox.target_id,first);
    assert.equal((await rpc('admin','insurance_overview',[])).rows.find(r=>r.contractor_id===cp).valid_until,day(10));
    await paper(day(300)); assert.equal(await alerts(),0,'renewed'); assert.equal(await remind(),0);
    // Exigée par l'Admin : une assurance terminée ne suffit pas pour accorder le badge.
    await db.query("update public.contractor_files set valid_until=current_date-5 where contractor_id=$1 and purpose='insurance' and status='approved'",[cp]);
    const missing=async()=>(await db.query('select dao_private.badge_pieces_missing($1) v',[cp])).rows[0].v;
    await rpc('admin','admin_setting_command',['set',JSON.stringify({key:'moderation.badge_pieces',scope:'global',value:['insurance'],reason:'Essai',expected_override_id:null})]);
    assert.deepEqual(await missing(),['insurance']);
    await db.query("update public.contractor_files set valid_until=null where contractor_id=$1 and purpose='insurance'",[cp]); assert.deepEqual(await missing(),[]);
    await db.query("update dao_private.setting_overrides set superseded_at=now() where key='moderation.badge_pieces' and superseded_at is null");
    await db.query("delete from public.portfolio_assets where id=$1",[photoId]); await db.query('delete from public.portfolio_projects where id=$1',[work]);
  });
  await check('PRO suspension survives legal edits and blocks publication; audit contains field names only',async()=>{
    await db.query("update public.contractor_profiles set verification_status='suspended' where id=$1",[cp]);
    await cmd('pro','details',{tax_identifier:'SECRET-TAX'}); assert.equal((await dossier()).profile.verification_status,'suspended');
    await submit(); await deny(()=>approveProfile(),'23514'); await deny(()=>publicProfile(),'42501');
    const events=(await db.query("select metadata from public.audit_events where entity_id=$1 and action like 'professional_%'",[cp])).rows;
    assert.equal(JSON.stringify(events).includes('SECRET-TAX'),false);
  });
}
