import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

test('engineering qualifications remain private and require an explicit admin review', async () => {
  const db = new PGlite();
  test.after(() => db.close());
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;
    create schema storage;create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;grant usage on schema storage to anon,authenticated;
    grant select,insert,update,delete on storage.objects to anon,authenticated;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);`);
  const directory = resolve('supabase/migrations');
  for (const file of readdirSync(directory).filter(x => x.endsWith('.sql')
    && !x.startsWith('20261028000000_provider_secret_vault_bridge')
    && !x.startsWith('20261028100000_provider_connection_secret_binding')).sort()) {
    await db.exec(readFileSync(resolve(directory,file),'utf8'));
  }
  const owner=randomUUID(), outsider=randomUUID(), admin=randomUUID();
  for (const id of [owner,outsider,admin]) {
    await db.query('insert into auth.users(id,email) values($1,$2)',[id,`${id}@example.invalid`]);
  }
  await db.query("insert into public.user_roles(user_id,role) values($1,'contractor')",[owner]);
  await db.query("insert into public.profiles(user_id,display_name,last_workspace) values($1,'Ingénieure test','contractor')",[owner]);
  await db.query("insert into public.contractor_profiles(user_id,business_name,verification_status) values($1,'Bureau test','verified')",[owner]);
  await db.query("insert into public.user_roles(user_id,role) values($1,'dao_admin')",[admin]);
  async function as<T>(id:string,fn:()=>Promise<T>) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
    await db.exec('set role authenticated');
    try { return await fn(); }
    finally { await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)"); }
  }
  const notificationPage=async(actor:string)=>{
    const identity=(await db.query<{last_workspace:string;role:boolean}>(
      "select p.last_workspace,exists(select 1 from public.user_roles r where r.user_id=p.user_id and r.role=p.last_workspace) role from public.profiles p where p.user_id=$1",[actor])).rows[0];
    assert.ok(identity?.role,`Notification workspace fixture missing for ${actor}: ${JSON.stringify(identity)}`);
    try { return await as(actor,async()=>(await db.query<{page:{rows:{kind:string;target_id:string;source_id:string|null}[]}}>(
      'select public.my_notifications_s2(50,null,null,false,false) as page')).rows[0].page); }
    catch(error) { throw new Error(`Notification page failed for ${actor}`,{cause:error}); }
  };
  const declare = (user:string,label:string) => db.query<{engineering_qualification_command:string}>(
    "select public.engineering_qualification_command('declare',$1,'architecture',$2)",[user,label]);
  const id=(await as(owner,()=>declare(owner,'Architecte déclaré'))).rows[0].engineering_qualification_command;
  await as(outsider,async()=>{
    assert.equal((await db.query('select * from public.engineering_qualifications')).rows.length,0);
    await assert.rejects(declare(owner,'Intrusion'),{code:'42501'});
    await assert.rejects(db.query("select public.engineering_qualification_command('verify',$1,'architecture',p_review_note=>'fake')",[owner]),{code:'42501'});
  });
  await as(owner,async()=>{
    assert.equal((await db.query<{review_status:string}>('select review_status from public.engineering_qualifications where id=$1',[id])).rows[0].review_status,'declared');
    await assert.rejects(db.query("update public.engineering_qualifications set review_status='verified' where id=$1",[id]),{code:'42501'});
    await assert.rejects(db.query("select public.engineering_qualification_command('verify',$1,'architecture',p_review_note=>'fake')",[owner]),{code:'42501'});
  });
  await as(admin,async()=>{
    await assert.rejects(db.query("select public.engineering_qualification_command('verify',$1,'architecture')",[owner]),{code:'22023'});
    await db.query("select public.engineering_qualification_command('verify',$1,'architecture',p_review_note=>'Dossier contrôlé')",[owner]);
  });
  await as(owner,async()=>{
    assert.equal((await db.query<{review_status:string}>('select review_status from public.engineering_qualifications where id=$1',[id])).rows[0].review_status,'verified');
    await declare(owner,'Nouvelle déclaration');
    assert.equal((await db.query<{review_status:string}>('select review_status from public.engineering_qualifications where id=$1',[id])).rows[0].review_status,'declared');
    assert.deepEqual((await db.query('select action from public.engineering_qualification_events where qualification_id=$1 order by occurred_at,id',[id])).rows.map((r:any)=>r.action),['declared','verified','declared']);
  });
  const client=randomUUID();
  await db.query('insert into auth.users(id,email) values($1,$2)',[client,`${client}@example.invalid`]);
  await db.query("insert into public.user_roles(user_id,role) values($1,'client')",[client]);
  await db.query("insert into public.profiles(user_id,display_name,last_workspace) values($1,'Cliente test','client')",[client]);
  const project=(await db.query<{id:string}>('insert into public.projects(client_id) values($1) returning id',[client])).rows[0].id;
  const otherProject=(await db.query<{id:string}>('insert into public.projects(client_id) values($1) returning id',[client])).rows[0].id;
  await db.query('update auth.users set email_confirmed_at=now() where id=$1',[outsider]);
  const repEmail=`${outsider}@example.invalid`;
  const inviteRep=(actor:string,projectId:string,capabilities:string[])=>as(actor,()=>db.query<{engineering_invite_local_representative:string}>(
    'select public.engineering_invite_local_representative($1,$2,null,$3,null)',[projectId,repEmail,capabilities]));
  await assert.rejects(inviteRep(owner,project,['view_technical_scope']),{code:'42501'});
  await assert.rejects(inviteRep(client,project,['submit_study']),{code:'42501'});
  const representative=(await inviteRep(client,project,['view_technical_scope','submit_observation'])).rows[0].engineering_invite_local_representative;
  await as(outsider,async()=>{
    const row=(await db.query<{mandate_kind:string;status:string}>('select mandate_kind,status from public.engineering_mandates where id=$1',[representative])).rows[0];
    assert.deepEqual(row,{mandate_kind:'local_representative',status:'proposed'});
    await db.query("select public.engineering_mandate_command('accept',$1)",[representative]);
    const cap=(projectId:string,capability:string)=>db.query<{allowed:boolean}>(
      'select dao_private.has_engineering_capability($1,null,$2) as allowed',[projectId,capability]);
    assert.equal((await cap(project,'submit_observation')).rows[0].allowed,true);
    assert.equal((await cap(otherProject,'submit_observation')).rows[0].allowed,false);
    assert.equal((await cap(project,'submit_study')).rows[0].allowed,false);
  });
  await as(client,()=>db.query("select public.engineering_mandate_command('revoke',$1)",[representative]));
  await as(outsider,async()=>assert.equal((await db.query<{allowed:boolean}>(
    "select dao_private.has_engineering_capability($1,null,'submit_observation') as allowed",[project])).rows[0].allowed,false));
  const lot=(await db.query<{id:string}>('insert into public.project_requests(project_id) values($1) returning id',[project])).rows[0].id;
  const otherLot=(await db.query<{id:string}>('insert into public.project_requests(project_id) values($1) returning id',[project])).rows[0].id;
  const visit=(await inviteRep(client,project,['submit_observation'])).rows[0].engineering_invite_local_representative;
  await as(outsider,async()=>{
    await db.query("select public.engineering_mandate_command('accept',$1)",[visit]);
    const empty=(await db.query<{engineering_observation_scope:{lots:unknown[];observations:unknown[]}}>(
      'select public.engineering_observation_scope($1)',[visit])).rows[0].engineering_observation_scope;
    assert.deepEqual(empty,{lots:[],observations:[],photos:[]});
    await assert.rejects(db.query('select public.engineering_site_observation($1,$2,$3,$4,array[]::uuid[],$5)',
      [visit,randomUUID(),'Visite','Constat local','visit-wrong-lot-1']),{code:'42501'});
  });
  await as(client,()=>db.query("select public.engineering_mandate_command('revoke',$1)",[visit]));
  await as(outsider,async()=>assert.rejects(db.query('select public.engineering_observation_scope($1)',[visit]),{code:'42501'}));
  const coordinator=(await as(client,()=>db.query<{engineering_mandate_command:string}>(
    "select public.engineering_mandate_command('propose_coordinator',p_project_id=>$1,p_professional_id=>$2,p_responsibility=>'Coordination',p_request_id=>$3,p_capabilities=>array['propose_schedule'])",
    [project,owner,lot]))).rows[0].engineering_mandate_command;
  await as(owner,async()=>{
    await db.query("select public.engineering_mandate_command('accept',$1)",[coordinator]);
    const projection=(await db.query<{engineering_schedule_scope:{activities:unknown[]}}> (
      'select public.engineering_schedule_scope($1)',[coordinator])).rows[0].engineering_schedule_scope;
    assert.deepEqual(projection.activities,[]);
  });
  await as(outsider,async()=>assert.rejects(db.query('select public.engineering_schedule_scope($1)',[coordinator]),{code:'42501'}));
  await as(client,()=>db.query("select public.engineering_mandate_command('revoke',$1)",[coordinator]));
  await as(owner,async()=>assert.rejects(db.query('select public.engineering_schedule_scope($1)',[coordinator]),{code:'42501'}));
  const trade=(await db.query<{id:string}>('select id from public.trades limit 1')).rows[0].id;
  for (const [request,title] of [[lot,'Étude structure'],[otherLot,'Lot privé']] as const)
    await db.query('insert into public.project_request_versions(request_id,project_id,version_no,trade_id,title,scope,budget_millimes) values($1,$2,1,$3,$4,$5,12345)',[request,project,trade,title,`Périmètre ${title}`]);
  const contractor=randomUUID();
  await db.query('insert into auth.users(id,email) values($1,$2)',[contractor,`${contractor}@example.invalid`]);
  await db.query("insert into public.user_roles(user_id,role) values($1,'contractor')",[contractor]);
  await db.query("insert into public.profiles(user_id,display_name,last_workspace) values($1,'Artisan test','contractor')",[contractor]);
  const profile=(await db.query<{id:string}>(
    "insert into public.contractor_profiles(user_id,business_name,verification_status) values($1,'Entreprise test','verified') returning id",[contractor])).rows[0].id;
  const bid=(await db.query<{id:string}>('insert into public.bids(project_id,contractor_id) values($1,$2) returning id',[project,profile])).rows[0].id;
  const version=(await db.query<{id:string}>("insert into public.bid_versions(bid_id,project_id,contractor_id,version_no,expires_at) values($1,$2,$3,1,'2099-01-01') returning id",[bid,project,profile])).rows[0].id;
  const requestVersion=(await db.query<{id:string}>('select id from public.project_request_versions where request_id=$1',[lot])).rows[0].id;
  const bidItem=(await db.query<{id:string}>(
    "insert into public.bid_items(bid_version_id,project_id,request_version_id,request_id,contractor_id,price_millimes,duration_days,inclusions) values($1,$2,$3,$4,$5,1000,3,'Travaux') returning id",
    [version,project,requestVersion,lot,profile])).rows[0].id;
  await db.query("update public.bid_versions set status='submitted',submitted_at=now() where id=$1",[version]);
  const award=(await db.query<{id:string}>('insert into public.awards(project_id,contractor_id) values($1,$2) returning id',[project,profile])).rows[0].id;
  const awardItem=(await db.query<{id:string}>(
    'insert into public.award_items(award_id,project_id,request_id,bid_item_id,agreed_millimes,contractor_id) values($1,$2,$3,$4,1000,$5) returning id',
    [award,project,lot,bidItem,profile])).rows[0].id;
  const visitLot=(await as(client,()=>db.query<{engineering_invite_local_representative:string}>(
    'select public.engineering_invite_local_representative($1,$2,$3,$4,null)',
    [project,repEmail,lot,['submit_observation']]))).rows[0].engineering_invite_local_representative;
  await as(outsider,async()=>{
    await db.query("select public.engineering_mandate_command('accept',$1)",[visitLot]);
    const write=()=>db.query<{engineering_site_observation:string}>(
      'select public.engineering_site_observation($1,$2,$3,$4,array[]::uuid[],$5)',
      [visitLot,awardItem,'Visite lot','Présence observée sans validation','visit-lot-1']);
    const event=(await write()).rows[0].engineering_site_observation;
    assert.equal((await write()).rows[0].engineering_site_observation,event);
    assert.equal((await db.query<{engineering_observation_scope:{observations:{id:string}[]}}>(
      'select public.engineering_observation_scope($1)',[visitLot])).rows[0].engineering_observation_scope.observations[0].id,event);
    await assert.rejects(db.query('select public.engineering_site_observation($1,$2,$3,$4,array[]::uuid[],$5)',
      [visitLot,awardItem,'Visite lot','Contenu différent','visit-lot-1']),{code:'22023'});
  });
  await as(client,()=>db.query("select public.engineering_mandate_command('revoke',$1)",[visitLot]));
  await as(outsider,async()=>assert.rejects(db.query('select public.engineering_site_observation($1,$2,$3,$4,array[]::uuid[],$5)',
    [visitLot,awardItem,'Visite 2','Après révocation','visit-lot-2']),{code:'42501'}));
  const propose=(user:string,request:string)=>db.query<{engineering_mandate_command:string}>(
    "select public.engineering_mandate_command('propose',p_project_id=>$1,p_professional_id=>$2,p_responsibility=>'Études structure',p_request_id=>$3,p_capabilities=>array['view_technical_scope'])",
    [project,user,request]);
  await as(outsider,async()=>assert.rejects(propose(owner,lot),{code:'42501'}));
  const mandate=(await as(client,()=>propose(owner,lot))).rows[0].engineering_mandate_command;
  await as(owner,async()=>{
    assert.equal((await db.query('select * from public.engineering_mandates where id=$1',[mandate])).rows.length,1);
    assert.equal((await db.query<{allowed:boolean}>('select dao_private.has_engineering_capability($1,$2,$3) as allowed',[project,lot,'view_technical_scope'])).rows[0]?.allowed,false);
    await db.query("select public.engineering_mandate_command('accept',$1)",[mandate]);
    const allowed=(projectId:string,requestId:string,capability:string)=>db.query<{allowed:boolean}>(
      'select dao_private.has_engineering_capability($1,$2,$3) as allowed',[projectId,requestId,capability]);
    assert.equal((await allowed(project,lot,'view_technical_scope')).rows[0].allowed,true);
    const scope=(await db.query<{engineering_mandate_scope:{lots:{id:string;title:string;scope:string}[]}}>('select public.engineering_mandate_scope($1)',[mandate])).rows[0].engineering_mandate_scope;
    assert.deepEqual(scope.lots,[{id:lot,title:'Étude structure',scope:'Périmètre Étude structure'}]);
    assert.equal(JSON.stringify(scope).includes('12345'),false);
    assert.equal((await allowed(project,otherLot,'view_technical_scope')).rows[0].allowed,false);
    assert.equal((await allowed(otherProject,lot,'view_technical_scope')).rows[0].allowed,false);
    assert.equal((await allowed(project,lot,'prepare_client_decision')).rows[0].allowed,false);
    assert.equal((await db.query('select * from public.project_members where user_id=$1',[owner])).rows.length,0);
    await assert.rejects(db.query("select public.engineering_mandate_command('accept',$1)",[mandate]),{code:'42501'});
  });
  await as(outsider,async()=>{
    assert.equal((await db.query('select * from public.engineering_mandates where id=$1',[mandate])).rows.length,0);
    await assert.rejects(db.query('select public.engineering_mandate_scope($1)',[mandate]),{code:'42501'});
    await assert.rejects(db.query("select public.engineering_mandate_command('revoke',$1)",[mandate]),{code:'42501'});
  });
  await as(client,()=>db.query("select public.engineering_mandate_command('revoke',$1)",[mandate]));
  await as(owner,async()=>{
    assert.equal((await db.query<{allowed:boolean}>('select dao_private.has_engineering_capability($1,$2,$3) as allowed',[project,lot,'view_technical_scope'])).rows[0].allowed,false);
    await assert.rejects(db.query('select public.engineering_mandate_scope($1)',[mandate]),{code:'42501'});
    assert.deepEqual((await db.query<{action:string}>('select action from public.engineering_mandate_events where mandate_id=$1 order by occurred_at,id',[mandate])).rows.map(r=>r.action),['proposed','accepted','revoked']);
  });
  const second=(await as(client,()=>propose(owner,lot))).rows[0].engineering_mandate_command;
  await as(owner,()=>db.query("select public.engineering_mandate_command('accept',$1)",[second]));
  await db.query("insert into public.account_states(user_id,status) values($1,'suspended')",[owner]);
  await as(owner,async()=>assert.equal((await db.query<{allowed:boolean}>('select dao_private.has_engineering_capability($1,$2,$3) as allowed',[project,lot,'view_technical_scope'])).rows[0].allowed,false));
  await db.query("update public.account_states set status='active' where user_id=$1",[owner]);
  await db.query("update public.engineering_mandates set starts_at=now()-interval '2 days',ends_at=now()-interval '1 day' where id=$1",[second]);
  await as(owner,async()=>assert.equal((await db.query<{allowed:boolean}>('select dao_private.has_engineering_capability($1,$2,$3) as allowed',[project,lot,'view_technical_scope'])).rows[0].allowed,false));
  await db.query('update public.profiles set display_name=$2 where user_id=$1',[owner,'Ingénieure test']);
  await as(owner,()=>db.query('select public.engineering_set_directory_visibility(true)'));
  assert.deepEqual((await as(client,()=>db.query<{engineering_professional_directory:unknown[]}>('select public.engineering_professional_directory()'))).rows[0].engineering_professional_directory,[]);
  await as(admin,()=>db.query("select public.engineering_qualification_command('verify',$1,'architecture',p_review_note=>'Contrôle du dossier')",[owner]));
  const found=(await as(client,()=>db.query<{engineering_professional_directory:{user_id:string;specialties:string[]}[]}>('select public.engineering_professional_directory()'))).rows[0].engineering_professional_directory;
  assert.equal(found.length,1);assert.equal(found[0].user_id,owner);assert.deepEqual(found[0].specialties,['architecture']);
  await as(outsider,async()=>assert.rejects(db.query('select public.engineering_professional_directory()'),{code:'42501'}));
  await as(owner,()=>db.query('select public.engineering_set_directory_visibility(false)'));
  assert.deepEqual((await as(client,()=>db.query<{engineering_professional_directory:unknown[]}>('select public.engineering_professional_directory()'))).rows[0].engineering_professional_directory,[]);
  const studyMandate=(await as(client,()=>db.query<{engineering_mandate_command:string}>(
    "select public.engineering_mandate_command('propose',p_project_id=>$1,p_professional_id=>$2,p_responsibility=>'Étude structure',p_request_id=>$3,p_capabilities=>array['submit_study','answer_technical_question'])",
    [project,owner,lot]))).rows[0].engineering_mandate_command;
  let page=await notificationPage(owner);
  assert.ok(page.rows.some(row=>row.kind==='engineering_mandate_received'&&row.target_id===project&&row.source_id===studyMandate));
  await as(owner,()=>db.query("select public.engineering_mandate_command('accept',$1)",[studyMandate]));
  page=await notificationPage(client);
  assert.ok(page.rows.some(row=>row.kind==='engineering_mandate_accepted'&&row.target_id===project&&row.source_id===studyMandate));
  const input={mandate_id:studyMandate,request_id:lot,study_type:'structure',title:'Étude de structure',
    description:'Évaluer la structure de ce lot.',expected_deliverables:['Note technique']};
  const command=(actor:string,action:string,body:object,key:string)=>as(actor,()=>db.query<{engineering_study_command:string}>(
    'select public.engineering_study_command($1,$2,$3)',[action,JSON.stringify(body),key]));
  await assert.rejects(command(outsider,'create',input,'outsider-1'),{code:'42501'});
  await assert.rejects(command(client,'create',{...input,request_id:otherLot,mandate_id:studyMandate},'wrong-lot'),{code:'42501'});
  const study=(await command(client,'create',input,'create-study-1')).rows[0].engineering_study_command;
  assert.equal((await command(client,'create',input,'create-study-1')).rows[0].engineering_study_command,study);
  const projectFollowup=(actor:string)=>as(actor,()=>db.query<{engineering_followup_v1:{
    viewerRole:string;mandates:{id:string;status:string;professionalName?:string;events:{actorId:string;action:string}[]}[];
    studies:{id:string;events:{actorId:string;action:string}[];revisions:unknown[]}[];missions:unknown[];inspections:unknown[];decisions:unknown;
  }}>('select public.engineering_followup_v1($1,50)',[project]));
  const clientFollowup=(await projectFollowup(client)).rows[0].engineering_followup_v1;
  assert.equal(clientFollowup.viewerRole,'client');
  assert.equal(clientFollowup.mandates.find(row=>row.id===studyMandate)?.professionalName,'Ingénieure test');
  assert.ok(clientFollowup.mandates.some(row=>row.id===studyMandate&&row.status==='active'&&row.events.some(event=>event.action==='accepted')));
  assert.ok(clientFollowup.studies.some(row=>row.id===study&&row.events.some(event=>event.action==='created')));
  const professionalFollowup=(await projectFollowup(owner)).rows[0].engineering_followup_v1;
  assert.equal(professionalFollowup.viewerRole,'professional');
  assert.ok(professionalFollowup.studies.some(row=>row.id===study));
  const noProjectUser=randomUUID();
  await db.query('insert into auth.users(id,email) values($1,$2)',[noProjectUser,`${noProjectUser}@example.invalid`]);
  await assert.rejects(projectFollowup(noProjectUser),{code:'42501'});
  const questionCommand=(actor:string,action:string,questionId:string|null,body:string,key:string,studyId=study)=>
    as(actor,()=>db.query<{engineering_study_question_command:string}>(
      'select public.engineering_study_question_command($1,$2,$3,$4,$5)',
      [action,studyId,questionId,body,key]));
  await assert.rejects(questionCommand(outsider,'ask',null,'Plans ?','outsider-rfi'),{code:'42501'});
  const question=(await questionCommand(owner,'ask',null,'Quelle hypothèse de charge ?','study-rfi-1')).rows[0].engineering_study_question_command;
  page=await notificationPage(client);
  assert.ok(page.rows.some(row=>row.kind==='engineering_question_received'&&row.target_id===project&&row.source_id===question));
  assert.equal((await questionCommand(owner,'ask',null,'Quelle hypothèse de charge ?','study-rfi-1')).rows[0].engineering_study_question_command,question);
  await as(outsider,async()=>assert.equal((await db.query('select * from public.technical_questions where id=$1',[question])).rows.length,0));
  await assert.rejects(questionCommand(owner,'answer',question,'Réponse interdite','study-rfi-2'),{code:'42501'});
  await assert.rejects(questionCommand(client,'answer',question,'Mauvaise étude','study-rfi-3',randomUUID()),{code:'42501'});
  await questionCommand(client,'answer',question,'Hypothèse à préciser','study-rfi-4');
  page=await notificationPage(owner);
  assert.ok(page.rows.some(row=>row.kind==='engineering_question_answered'&&row.target_id===project&&row.source_id===question));
  const rfiDocument=(await as(owner,()=>db.query<{id:string}>(
    'select (public.create_rfi_document($1,null,$2,$3,$4,$5)).id as id',
    [question,`rfi/${question}/${randomUUID()}.pdf`,'hypothese.pdf','application/pdf',1024]))).rows[0].id;
  await as(outsider,async()=>assert.equal((await db.query('select * from public.technical_rfi_documents where id=$1',[rfiDocument])).rows.length,0));
  await as(owner,()=>db.query('select public.approve_rfi_document($1)',[rfiDocument]));
  await as(client,async()=>assert.equal((await db.query('select * from public.technical_rfi_documents where id=$1',[rfiDocument])).rows.length,1));
  await as(owner,async()=>{
    assert.equal((await db.query('select * from public.technical_clarifications where question_id=$1',[question])).rows.length,1);
    await assert.rejects(db.query('update public.technical_clarifications set body=$1 where question_id=$2',['Altéré',question]),{code:'42501'});
  });
  await as(outsider,async()=>assert.equal((await db.query('select * from public.engineering_studies')).rows.length,0));
  await assert.rejects(command(outsider,'start',{study_id:study},'outsider-2'),{code:'42501'});
  await command(owner,'start',{study_id:study},'study-start-1');
  await command(owner,'submit',{study_id:study},'study-submit-1');
  page=await notificationPage(client);
  assert.ok(page.rows.some(row=>row.kind==='engineering_study_submitted'&&row.target_id===project&&row.source_id===study));
  await assert.rejects(command(owner,'receive',{study_id:study},'bad-review-1'),{code:'42501'});
  await command(client,'request_changes',{study_id:study,note:'Revoir les hypothèses'},'study-change-1');
  page=await notificationPage(owner);
  assert.ok(page.rows.some(row=>row.kind==='engineering_study_correction_requested'&&row.target_id===project&&row.source_id===study));
  await command(owner,'restart',{study_id:study},'study-restart-1');
  await command(owner,'submit',{study_id:study},'study-submit-2');
  await assert.rejects(command(client,'receive',{study_id:study,note:'Reçu techniquement'},'study-receive-1'),{code:'22023'});
  assert.equal((await db.query<{status:string}>('select status from public.engineering_studies where id=$1',[study])).rows[0].status,'submitted');
  assert.deepEqual((await db.query<{action:string}>('select action from public.engineering_study_events where study_id=$1 order by occurred_at,id',[study])).rows.map(r=>r.action),
    ['created','started','submitted','changes_requested','restarted','submitted']);
  await command(client,'request_changes',{study_id:study,note:'Versionner le plan'},'study-change-2');
  await command(owner,'restart',{study_id:study},'study-restart-2');
  const documentCommand=(actor:string,family:string|null,expected:string|null,key:string)=>as(actor,()=>db.query<{
    engineering_study_document_create:{documentId:string;familyId:string;revisionId:string;replayed:boolean}}>(
    'select public.engineering_study_document_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [study,family,expected,`project/${project}/engineering/${study}/${key}.pdf`,
      'plan.pdf','application/pdf',1024,'Plan structure',null,key]));
  await assert.rejects(documentCommand(outsider,null,null,'outsider-file-1'),{code:'42501'});
  const first=(await documentCommand(owner,null,null,'study-file-1')).rows[0].engineering_study_document_create;
  assert.equal(first.replayed,false);
  assert.equal((await documentCommand(owner,null,null,'study-file-1')).rows[0].engineering_study_document_create.replayed,true);
  await as(outsider,async()=>assert.equal((await db.query('select * from public.document_families where id=$1',[first.familyId])).rows.length,0));
  await as(client,async()=>{
    assert.equal((await db.query('select * from public.document_families where id=$1',[first.familyId])).rows.length,1);
    assert.equal((await db.query('select * from public.documents where id=$1',[first.documentId])).rows.length,0);
  });
  await db.query("update public.documents set status='approved' where id=$1",[first.documentId]);
  await as(client,async()=>assert.equal((await db.query('select * from public.documents where id=$1',[first.documentId])).rows.length,1));
  await assert.rejects(documentCommand(owner,first.familyId,randomUUID(),'study-file-2'),{code:'40001'});
  const secondDocument=(await documentCommand(owner,first.familyId,first.revisionId,'study-file-2')).rows[0].engineering_study_document_create;
  assert.equal(secondDocument.familyId,first.familyId);
  assert.equal((await db.query<{revision_no:number}>('select revision_no from public.document_revisions where id=$1',[secondDocument.revisionId])).rows[0].revision_no,2);
  await as(client,async()=>assert.equal((await db.query('select * from public.documents where id=$1',[first.documentId])).rows.length,1));
  await db.query("update public.documents set status='approved' where id=$1",[secondDocument.documentId]);
  await command(owner,'submit',{study_id:study},'study-submit-3');
  await assert.rejects(command(client,'receive',{study_id:study},'study-receive-2'),{code:'22023'});
  await as(client,()=>db.query(`select public.document_dossier_command_v1(
    'reviewed',null,null,null,$1,null,null,null,null,null,null,null,'study-review-1')`,[secondDocument.revisionId]));
  await command(client,'receive',{study_id:study},'study-receive-2');
  assert.equal((await db.query<{status:string}>('select status from public.engineering_studies where id=$1',[study])).rows[0].status,'technically_received');
  const member=(await db.query<{id:string}>("insert into public.project_members(project_id,user_id,participation_role) values($1,$2,'contractor') returning id",[project,outsider])).rows[0].id;
  await db.query('update public.project_requests set contractor_member_id=$1 where id=$2',[member,lot]);
  await as(outsider,async()=>assert.equal((await db.query('select * from public.documents where id=$1',[secondDocument.documentId])).rows.length,0));
  await assert.rejects(as(outsider,()=>db.query('select public.engineering_study_transmit($1,$2,$3,$4)',
    [study,secondDocument.revisionId,outsider,'study-transmit-1'])),{code:'42501'});
  await as(client,()=>db.query('select public.engineering_study_transmit($1,$2,$3,$4)',
    [study,secondDocument.revisionId,outsider,'study-transmit-1']));
  await as(outsider,async()=>{
    assert.equal((await db.query('select * from public.documents where id=$1',[secondDocument.documentId])).rows.length,1);
    assert.equal((await db.query('select * from public.documents where id=$1',[first.documentId])).rows.length,0);
  });
  await as(client,()=>db.query("select public.engineering_mandate_command('revoke',$1)",[studyMandate]));
  await assert.rejects(documentCommand(owner,first.familyId,secondDocument.revisionId,'study-file-3'),{code:'42501'});

  const selfInspect=(await as(client,()=>db.query<{engineering_mandate_command:string}>(
    "select public.engineering_mandate_command('propose',p_project_id=>$1,p_professional_id=>$2,p_responsibility=>'Contrôle du lot',p_request_id=>$3,p_capabilities=>array['inspect'])",
    [project,owner,lot]))).rows[0].engineering_mandate_command;
  await as(owner,()=>db.query("select public.engineering_mandate_command('accept',$1)",[selfInspect]));
  const missionInput=(mandateId:string)=>({mandate_id:mandateId,request_id:lot,mission_type:'lot_inspection',
    title:'Contrôle du lot structure',scope:'Vérifier le lot ciblé',points_to_examine:['État des ouvrages'],
    evidence_required:['Photographies autorisées'],expected_result:'Rapport de visite'});
  const expertCommand=(actor:string,action:string,body:object,key:string)=>as(actor,()=>db.query<{
    engineering_expert_command:string}>('select public.engineering_expert_command($1,$2,$3)',[action,JSON.stringify(body),key]));
  // #1014 (Ahmed, 28/12/2026) : le même architecte peut faire les plans et le contrôle ; l'Artisan du chantier, jamais.
  const conflict=async()=>(await db.query('select dao_private.engineering_known_conflict($1,$2,$3) as found',[project,lot,owner])).rows[0];
  assert.deepEqual(await conflict(),{found:false});
  await db.exec('begin');
  await db.query("insert into public.review_assignments(project_id,reviewer_id) values($1,$2) on conflict(project_id) do update set reviewer_id=excluded.reviewer_id",[project,owner]);
  assert.deepEqual(await conflict(),{found:true});
  await db.exec('rollback');
  const expert=randomUUID();
  await db.query('insert into auth.users(id,email) values($1,$2)',[expert,`${expert}@example.invalid`]);
  await as(expert,()=>declare(expert,'Expert indépendant déclaré'));
  await as(admin,()=>db.query("select public.engineering_qualification_command('verify',$1,'architecture',p_review_note=>'Contrôle du dossier')",[expert]));
  const expertMandate=(await as(client,()=>db.query<{engineering_mandate_command:string}>(
    "select public.engineering_mandate_command('propose',p_project_id=>$1,p_professional_id=>$2,p_responsibility=>'Inspection du lot',p_request_id=>$3,p_capabilities=>array['inspect'])",
    [project,expert,lot]))).rows[0].engineering_mandate_command;
  await as(expert,()=>db.query("select public.engineering_mandate_command('accept',$1)",[expertMandate]));
  const expertMission=(await expertCommand(client,'create',missionInput(expertMandate),'expert-create-1')).rows[0].engineering_expert_command;
  await as(outsider,async()=>assert.equal((await db.query('select * from public.engineering_expert_missions where id=$1',[expertMission])).rows.length,0));
  await assert.rejects(expertCommand(outsider,'start',{mission_id:expertMission},'expert-start-bad'),{code:'42501'});
  await expertCommand(expert,'start',{mission_id:expertMission},'expert-start-1');
  await expertCommand(expert,'declare_conflict',{mission_id:expertMission,note:'Relation personnelle déclarée'},'expert-conflict-1');
  await assert.rejects(expertCommand(expert,'submit',{mission_id:expertMission},'expert-submit-bad'),{code:'22023'});
  await expertCommand(expert,'recuse',{mission_id:expertMission},'expert-recuse-1');
  assert.deepEqual((await db.query<{action:string}>('select action from public.engineering_expert_events where mission_id=$1 order by occurred_at,id',[expertMission])).rows.map(r=>r.action),
    ['created','started','conflict_declared','recused']);
  const systemChecklist=(await db.query<{id:string}>("select id from public.engineering_checklist_templates where project_id is null and family='plumbing'")).rows[0].id;
  const points=[{description:'Vérifier la zone visible',reference_source:'Plan fourni par le Client',
    observation_method:'Observation et note factuelle',expected_evidence:'Photo autorisée'}];
  const createChecklist=(actor:string,key:string)=>as(actor,()=>db.query<{engineering_checklist_create:string}>(
    'select public.engineering_checklist_create($1,$2,$3,$4,$5,$6)',
    [project,'plumbing','Liste de contrôle du projet',JSON.stringify(points),systemChecklist,key]));
  await assert.rejects(createChecklist(outsider,'checklist-bad-1'),{code:'42501'});
  const checklist=(await createChecklist(client,'checklist-create-1')).rows[0].engineering_checklist_create;
  assert.equal((await createChecklist(client,'checklist-create-1')).rows[0].engineering_checklist_create,checklist);
  await as(outsider,async()=>assert.equal((await db.query('select * from public.engineering_checklist_templates where id=$1',[checklist])).rows.length,0));
  await assert.rejects(db.query("update public.engineering_checklist_points set description='Écrasé' where template_id=$1",[checklist]),{code:'23514'});
  assert.equal((await db.query<{version:number}>('select version from public.engineering_checklist_templates where id=$1',[checklist])).rows[0].version,2);
  const secondMission=(await expertCommand(client,'create',missionInput(expertMandate),'expert-create-2')).rows[0].engineering_expert_command;
  await expertCommand(expert,'start',{mission_id:secondMission},'expert-start-2');
  const inspectionCommand=(actor:string,action:string,body:object,key:string)=>as(actor,()=>db.query<{
    engineering_inspection_command:string}>('select public.engineering_inspection_command($1,$2,$3)',[action,JSON.stringify(body),key]));
  await assert.rejects(inspectionCommand(outsider,'create',{mission_id:secondMission,template_id:checklist},'visit-bad-1'),{code:'42501'});
  const inspection=(await inspectionCommand(expert,'create',{mission_id:secondMission,template_id:checklist,visited_at:'2026-12-15T12:00:00Z'},'visit-create-1')).rows[0].engineering_inspection_command;
  page=await notificationPage(client);
  assert.ok(page.rows.some(row=>row.kind==='engineering_inspection_scheduled'&&row.target_id===project&&row.source_id===inspection));
  await as(outsider,async()=>assert.equal((await db.query('select * from public.engineering_inspections where id=$1',[inspection])).rows.length,0));
  await assert.rejects(inspectionCommand(expert,'submit',{inspection_id:inspection},'visit-submit-bad'),{code:'22023'});
  await inspectionCommand(expert,'record_point',{inspection_id:inspection,position:1,result:'adverse_observation',
    observation:'Écart visible à vérifier'},'visit-point-1');
  const finding=(await db.query<{id:string}>('select id from public.engineering_inspection_findings where inspection_id=$1',[inspection])).rows[0].id;
  const evidenceCommand=(actor:string,key:string)=>as(actor,()=>db.query<{
    engineering_inspection_evidence_create:{documentId:string;replayed:boolean}}>(
    'select public.engineering_inspection_evidence_create($1,$2,$3,$4,$5,$6)',
    [finding,`project/${project}/inspection/${inspection}/${key}.jpg`,'constat.jpg','image/jpeg',1024,key]));
  await assert.rejects(evidenceCommand(outsider,'evidence-bad-1'),{code:'42501'});
  const evidenceDocument=(await evidenceCommand(expert,'evidence-file-1')).rows[0].engineering_inspection_evidence_create.documentId;
  await as(client,async()=>assert.equal((await db.query('select * from public.documents where id=$1',[evidenceDocument])).rows.length,0));
  await db.query("update public.documents set status='approved' where id=$1",[evidenceDocument]);
  await as(client,async()=>assert.equal((await db.query('select * from public.documents where id=$1',[evidenceDocument])).rows.length,1));
  await inspectionCommand(expert,'submit',{inspection_id:inspection,limits:'Inspection visuelle uniquement'},'visit-submit-1');
  page=await notificationPage(client);
  assert.ok(page.rows.some(row=>row.kind==='engineering_report_available'&&row.target_id===project&&row.source_id===inspection));
  const scopeChange=(await as(client,()=>db.query<{lot_scope_change_command_v1:{changeId:string}}>(
    'select public.lot_scope_change_command_v1($1,$2,$3)',
    ['propose',JSON.stringify({awardItemId:awardItem,reason:'Ajouter une prestation au lot attribué',items:[{label:'Protection temporaire'}]}),'notice-scope-change-1']))).rows[0].lot_scope_change_command_v1.changeId;
  page=await notificationPage(contractor);
  assert.ok(page.rows.some(row=>row.kind==='decision_expected'&&row.target_id===project&&row.source_id===scopeChange));
  await assert.rejects(evidenceCommand(expert,'evidence-file-2'),{code:'42501'});
  await expertCommand(expert,'submit',{mission_id:secondMission},'expert-submit-2');
  await expertCommand(client,'complete',{mission_id:secondMission},'expert-complete-1');
  await assert.rejects(db.query("update public.engineering_inspection_findings set observation='Effacé' where inspection_id=$1",[inspection]),{code:'23514'});
  assert.deepEqual((await db.query<{action:string}>('select action from public.engineering_inspection_events where inspection_id=$1 order by occurred_at,id',[inspection])).rows.map(r=>r.action),
    ['created','point_recorded','submitted']);
  // T24 E: the same expert may serve two clients, but each owner sees only its own mission dossier.
  const secondClient=randomUUID();
  await db.query('insert into auth.users(id,email) values($1,$2)',[secondClient,`${secondClient}@example.invalid`]);
  await db.query("insert into public.user_roles(user_id,role) values($1,'client')",[secondClient]);
  const secondClientProject=(await db.query<{id:string}>(
    'insert into public.projects(client_id) values($1) returning id',[secondClient])).rows[0].id;
  const secondClientMandate=(await as(secondClient,()=>db.query<{engineering_mandate_command:string}>(
    "select public.engineering_mandate_command('propose',p_project_id=>$1,p_professional_id=>$2,p_responsibility=>'Expertise indépendante',p_capabilities=>array['inspect'])",
    [secondClientProject,expert]))).rows[0].engineering_mandate_command;
  await as(expert,()=>db.query("select public.engineering_mandate_command('accept',$1)",[secondClientMandate]));
  const secondClientMissionInput={mandate_id:secondClientMandate,request_id:null,mission_type:'technical_opinion',
    title:'Avis technique du second chantier',scope:'Périmètre du second Client',points_to_examine:['Question ciblée'],
    evidence_required:[],expected_result:'Avis documenté'};
  const secondClientMission=(await expertCommand(secondClient,'create',secondClientMissionInput,'expert-create-second-client')).rows[0].engineering_expert_command;
  await as(client,async()=>{
    assert.equal((await db.query('select * from public.engineering_expert_missions where id=$1',[secondClientMission])).rows.length,0);
    assert.equal((await db.query('select * from public.engineering_mandates where id=$1',[secondClientMandate])).rows.length,0);
  });
  await as(expert,async()=>{
    assert.equal((await db.query('select * from public.engineering_expert_missions where id=$1',[secondClientMission])).rows.length,1);
    assert.equal((await db.query('select * from public.engineering_expert_missions where id=$1',[expertMission])).rows.length,1);
  });
  await as(owner,async()=>{
    assert.equal((await db.query('select * from public.technical_questions where id=$1',[question])).rows.length,0);
    assert.equal((await db.query('select * from public.technical_rfi_documents where id=$1',[rfiDocument])).rows.length,0);
  });
  await assert.rejects(questionCommand(owner,'ask',null,'Mandat révoqué','study-rfi-revoked'),{code:'42501'});
  await as(client,async()=>assert.equal((await db.query('select * from public.technical_questions where id=$1',[question])).rows.length,1));

});
