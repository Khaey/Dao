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
  await db.query("insert into public.user_roles(user_id,role) values($1,'dao_admin')",[admin]);
  async function as<T>(id:string,fn:()=>Promise<T>) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
    await db.exec('set role authenticated');
    try { return await fn(); }
    finally { await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)"); }
  }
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
  const project=(await db.query<{id:string}>('insert into public.projects(client_id) values($1) returning id',[client])).rows[0].id;
  const otherProject=(await db.query<{id:string}>('insert into public.projects(client_id) values($1) returning id',[client])).rows[0].id;
  const lot=(await db.query<{id:string}>('insert into public.project_requests(project_id) values($1) returning id',[project])).rows[0].id;
  const otherLot=(await db.query<{id:string}>('insert into public.project_requests(project_id) values($1) returning id',[project])).rows[0].id;
  const trade=(await db.query<{id:string}>('select id from public.trades limit 1')).rows[0].id;
  for (const [request,title] of [[lot,'Étude structure'],[otherLot,'Lot privé']] as const)
    await db.query('insert into public.project_request_versions(request_id,project_id,version_no,trade_id,title,scope,budget_millimes) values($1,$2,1,$3,$4,$5,12345)',[request,project,trade,title,`Périmètre ${title}`]);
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
    assert.equal((await db.query('select * from public.engineering_mandates')).rows.length,0);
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
  await db.query('insert into public.profiles(user_id,display_name) values($1,$2)',[owner,'Ingénieure test']);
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
  await as(owner,()=>db.query("select public.engineering_mandate_command('accept',$1)",[studyMandate]));
  const input={mandate_id:studyMandate,request_id:lot,study_type:'structure',title:'Étude de structure',
    description:'Évaluer la structure de ce lot.',expected_deliverables:['Note technique']};
  const command=(actor:string,action:string,body:object,key:string)=>as(actor,()=>db.query<{engineering_study_command:string}>(
    'select public.engineering_study_command($1,$2,$3)',[action,JSON.stringify(body),key]));
  await assert.rejects(command(outsider,'create',input,'outsider-1'),{code:'42501'});
  await assert.rejects(command(client,'create',{...input,request_id:otherLot,mandate_id:studyMandate},'wrong-lot'),{code:'42501'});
  const study=(await command(client,'create',input,'create-study-1')).rows[0].engineering_study_command;
  assert.equal((await command(client,'create',input,'create-study-1')).rows[0].engineering_study_command,study);
  const questionCommand=(actor:string,action:string,questionId:string|null,body:string,key:string,studyId=study)=>
    as(actor,()=>db.query<{engineering_study_question_command:string}>(
      'select public.engineering_study_question_command($1,$2,$3,$4,$5)',
      [action,studyId,questionId,body,key]));
  await assert.rejects(questionCommand(outsider,'ask',null,'Plans ?','outsider-rfi'),{code:'42501'});
  const question=(await questionCommand(owner,'ask',null,'Quelle hypothèse de charge ?','study-rfi-1')).rows[0].engineering_study_question_command;
  assert.equal((await questionCommand(owner,'ask',null,'Quelle hypothèse de charge ?','study-rfi-1')).rows[0].engineering_study_question_command,question);
  await as(outsider,async()=>assert.equal((await db.query('select * from public.technical_questions where id=$1',[question])).rows.length,0));
  await assert.rejects(questionCommand(owner,'answer',question,'Réponse interdite','study-rfi-2'),{code:'42501'});
  await assert.rejects(questionCommand(client,'answer',question,'Mauvaise étude','study-rfi-3',randomUUID()),{code:'42501'});
  await questionCommand(client,'answer',question,'Hypothèse à préciser','study-rfi-4');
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
  await assert.rejects(command(owner,'receive',{study_id:study},'bad-review-1'),{code:'42501'});
  await command(client,'request_changes',{study_id:study,note:'Revoir les hypothèses'},'study-change-1');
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
  await as(owner,async()=>{
    assert.equal((await db.query('select * from public.technical_questions where id=$1',[question])).rows.length,0);
    assert.equal((await db.query('select * from public.technical_rfi_documents where id=$1',[rfiDocument])).rows.length,0);
  });
  await assert.rejects(questionCommand(owner,'ask',null,'Mandat révoqué','study-rfi-revoked'),{code:'42501'});
  await as(client,async()=>assert.equal((await db.query('select * from public.technical_questions where id=$1',[question])).rows.length,1));
});
