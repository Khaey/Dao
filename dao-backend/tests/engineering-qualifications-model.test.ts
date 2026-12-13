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
    "select public.engineering_mandate_command('propose',p_project_id=>$1,p_professional_id=>$2,p_responsibility=>'Étude structure',p_request_id=>$3,p_capabilities=>array['submit_study'])",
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
  const selfInspect=(await as(client,()=>db.query<{engineering_mandate_command:string}>(
    "select public.engineering_mandate_command('propose',p_project_id=>$1,p_professional_id=>$2,p_responsibility=>'Contrôle du lot',p_request_id=>$3,p_capabilities=>array['inspect'])",
    [project,owner,lot]))).rows[0].engineering_mandate_command;
  await as(owner,()=>db.query("select public.engineering_mandate_command('accept',$1)",[selfInspect]));
  const missionInput=(mandateId:string)=>({mandate_id:mandateId,request_id:lot,mission_type:'lot_inspection',
    title:'Contrôle du lot structure',scope:'Vérifier le lot ciblé',points_to_examine:['État des ouvrages'],
    evidence_required:['Photographies autorisées'],expected_result:'Rapport de visite'});
  const expertCommand=(actor:string,action:string,body:object,key:string)=>as(actor,()=>db.query<{
    engineering_expert_command:string}>('select public.engineering_expert_command($1,$2,$3)',[action,JSON.stringify(body),key]));
  await assert.rejects(expertCommand(client,'create',missionInput(selfInspect),'expert-self-1'),{code:'42501'});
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
  const inspection=(await inspectionCommand(expert,'create',{mission_id:secondMission,template_id:checklist},'visit-create-1')).rows[0].engineering_inspection_command;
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
  await assert.rejects(evidenceCommand(expert,'evidence-file-2'),{code:'42501'});
  await expertCommand(expert,'submit',{mission_id:secondMission},'expert-submit-2');
  await expertCommand(client,'complete',{mission_id:secondMission},'expert-complete-1');
  await assert.rejects(db.query("update public.engineering_inspection_findings set observation='Effacé' where inspection_id=$1",[inspection]),{code:'23514'});
  assert.deepEqual((await db.query<{action:string}>('select action from public.engineering_inspection_events where inspection_id=$1 order by occurred_at,id',[inspection])).rows.map(r=>r.action),
    ['created','point_recorded','submitted']);
});
