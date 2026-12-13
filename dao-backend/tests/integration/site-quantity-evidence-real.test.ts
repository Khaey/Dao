import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { SiteQuantityEvidenceService } from '../../src/services/SiteQuantityEvidenceService.js';
import { createSiteQuantityEvidenceHandler } from '../../src/server/siteQuantityEvidenceHandler.js';

/**
 * #634: test new provenance association using REAL JWT, Supabase RLS and RPC,
 * on disposable localhost only. Existing quantity engines are not duplicated:
 * fixtures are seeded with service_role just for cross-source authorization.
 */
test('#634 real Supabase JWT: attest execution evidence without payments or double count', async t => {
  const url=process.env.DAO_SUPABASE_URL!;
  assert.equal(url,'http://127.0.0.1:54321','Never use DEV or PROD in integration suite');
  const pub=process.env.DAO_SUPABASE_PUBLISHABLE_KEY!,secret=process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(pub&&secret);
  const opts={auth:{persistSession:false,autoRefreshToken:false}};
  const admin=createClient(url,secret,opts),anon=createClient(url,pub,opts);
  async function actor(label:string,role:string) {
    const email='qty634-'+label+'-'+randomUUID()+'@example.invalid',password='Qty!'+randomUUID();
    const u=await admin.auth.admin.createUser({email,password,email_confirm:true});assert.ifError(u.error);
    const db=createClient(url,pub,opts);
    const auth=await db.auth.signInWithPassword({email,password});assert.ifError(auth.error);
    const profile=await admin.from('profiles').insert({user_id:u.data.user!.id,display_name:label,last_workspace:role==='contractor'?'contractor':'client'});
    assert.ifError(profile.error);
    assert.ifError((await admin.from('user_roles').insert({user_id:u.data.user!.id,role})).error);
    return {id:u.data.user!.id,db,token:auth.data.session!.access_token};
  }
  async function insert(table:string,input:Record<string,unknown>) {
    const r=await admin.from(table).insert(input).select('*').single();assert.ifError(r.error);return r.data!;
  }
  const owner=await actor('owner','client'),other=await actor('other','client'),
    pro=await actor('artisan','contractor'),reviewer=await actor('manager','dao_reviewer');
  const profile=await insert('contractor_profiles',{user_id:pro.id,business_name:'Atelier artificiel #634',verification_status:'verified'});
  const p=await insert('projects',{client_id:owner.id});
  const project=p.id as string;
  await insert('review_assignments',{project_id:project,reviewer_id:reviewer.id,assigned_at:new Date().toISOString()});
  const gov=(await admin.from('governorates').select('id').eq('code','E2E_TEST').single());
  const trade=(await admin.from('trades').select('id').eq('code','plumbing').single());
  assert.ifError(gov.error);assert.ifError(trade.error);
  const catalog=(await admin.from('btp_catalog_versions').select('id')
    .eq('status','published').eq('country_code','TN').order('effective_from',{ascending:false}).limit(1).single());
  assert.ifError(catalog.error);
  const work=(await admin.from('btp_works').select('id,unit_code')
    .eq('catalog_version_id',catalog.data!.id).eq('code','btp_work_terrace').single());
  assert.ifError(work.error);assert.equal(work.data?.unit_code,'m2');
  const pv=await insert('project_versions',{project_id:project,version_no:1,title:'Quantity proof #634',
    description:'Disposable',governorate_id:gov.data!.id,status:'approved'});
  const req=await insert('project_requests',{project_id:project,status:'awarded'});
  const reqv=await insert('project_request_versions',{project_id:project,request_id:req.id,
    version_no:1,trade_id:trade.data!.id,title:'Lot terrasse',scope:'Travaux attribués'});
  const bid=await insert('bids',{project_id:project,contractor_id:profile.id});
  const bv=await insert('bid_versions',{bid_id:bid.id,project_id:project,
    contractor_id:profile.id,version_no:1,expires_at:'2099-01-01'});
  const bi=await insert('bid_items',{bid_version_id:bv.id,project_id:project,
    contractor_id:profile.id,request_id:req.id,request_version_id:reqv.id,
    price_millimes:100000,duration_days:3,inclusions:'Travaux de terrasse'});
  assert.ifError((await admin.from('bid_versions').update({
    status:'submitted',submitted_at:new Date().toISOString(),
  }).eq('id',bv.id)).error);
  const award=await insert('awards',{project_id:project,contractor_id:profile.id,status:'confirmed'});
  const awarded=await insert('award_items',{award_id:award.id,project_id:project,contractor_id:profile.id,
    request_id:req.id,bid_item_id:bi.id,agreed_millimes:100000,active:true});
  // The canonical occurrence is the identity; reusing the catalog work code
  // on another lot would require a DIFFERENT work_item UUID.
  const occurrence=await insert('project_work_items',{project_id:project,request_id:req.id,
    catalog_version_id:catalog.data!.id,work_id:work.data!.id,work_code:'btp_work_terrace',
    label:'Terrasse attribuée',unit_code:'m2',origin:'manual',created_by:owner.id});
  // Reuse the EXISTING #577 deterministic execution takeoff engine, with
  // real owner JWT and manager validation. Direct service_role table insertion
  // intentionally fails on the historical security trigger, and must NOT be
  // bypassed with a new grant or a handcrafted validated result.
  const inputs = {
    length_m: {value:'5',unit:'m',source:{kind:'manual',reference:'Mesure CI #634'},original:{value:'5',unit:'m'}},
    width_m: {value:'0.5',unit:'m',source:{kind:'survey',reference:'Relevé CI #634'},original:{value:'0.5',unit:'m'}},
  };
  const exec=async(who: typeof owner | typeof reviewer,action:string,inp:Record<string,unknown>)=>
    who.db.rpc('btp_execution_takeoff_command_v1',{
      p_action:action,p_input:inp,p_idempotency_key:'qty-takeoff-'+randomUUID(),
    });
  const calculated=await exec(owner,'calculate',{projectId:project,workId:work.data!.id,
    workItemId:occurrence.id,scopeKey:'terrasse-634',label:'Terrasse exécutée',
    canonicalInputs:inputs});
  assert.ifError(calculated.error);
  assert.equal(Number(calculated.data.current.justification.result.value),2.5);
  const takeoff={id:calculated.data.id};
  const rev=calculated.data.currentRevision as number;
  assert.ifError((await exec(owner,'submit',{takeoffId:takeoff.id,expectedRevision:rev,note:'Relevé réalisé'})).error);
  const validated=await exec(reviewer,'validate',{takeoffId:takeoff.id,expectedRevision:rev,note:'Vérification CI'});
  assert.ifError(validated.error);
  assert.equal(validated.data.validatedRevision,rev);
  const event=await insert('site_log_events',{project_id:project,award_item_id:awarded.id,
    request_id:req.id,actor_id:pro.id,event_kind:'intervention',work_date:'2026-11-12',
    note:'Intervention et quantité réelle vérifiées dans le test local',
    executed_quantity_milli:2500,quantity_unit:'m2',idempotency_key:'intervention-'+randomUUID(),command_payload:{}});
  const lineId=randomUUID();
  const line={lineId,awardItemId:awarded.id,requestId:req.id,quoteLineId:null,
    label:'Terrasse réalisée',quantityUnit:'m2',quantityReportedMilli:'2500',
    quantityValidatedMilli:null,sourceEventIds:[event.id],evidenceDocumentIds:[]};
  const situation=await insert('site_work_situations',{project_id:project,contractor_id:profile.id,
    created_by:pro.id,period_start:'2026-11-01',period_end:'2026-11-30',
    status:'submitted',revision:1,lines:[line],
    idempotency_key:'situation-'+randomUUID(),command_payload:{}});

  const get=(db:any)=>db.rpc('site_quantity_evidence_snapshot_v1',{
    p_project_id:project,p_situation_id:situation.id,
  });
  const input={projectId:project,situationId:situation.id,situationRevision:1,lineId,
    eventId:event.id,takeoffId:takeoff.id,takeoffRevision:rev,
    workItemId:occurrence.id,reason:'Rapprochement attesté sur relevé du chantier'};
  const command=(db:any,action:string,commandInput:Record<string,unknown>,key='evidence-'+randomUUID())=>
    db.rpc('site_quantity_evidence_command_v1',{p_action:action,p_input:commandInput,p_idempotency_key:key});

  await t.test('anon/foreign Client/Artisan cannot read or attest private takeoffs',async()=>{
    assert.ok((await get(anon)).error);
    assert.equal((await get(other.db)).error?.code,'42501');
    assert.equal((await get(pro.db)).error?.code,'42501');
    assert.equal((await command(owner.db,'link',input)).error?.code,'42501');
    assert.equal((await command(pro.db,'link',input)).error?.code,'42501');
    const direct=await pro.db.from('site_quantity_evidence_links').select('id').eq('situation_id',situation.id);
    assert.ifError(direct.error);assert.equal(direct.data?.length,0);
  });
  await t.test('unlinked is not a silently validated situation',async()=>{
    const r=await get(owner.db);assert.ifError(r.error);
    const svc=new SiteQuantityEvidenceService(owner.db);
    const snap=await svc.snapshot(project,situation.id);
    assert.equal(snap.lines.length,1);assert.equal(snap.lines[0].status,'unlinked');
    assert.equal(snap.lines[0].interventionStatus,'linked');
    assert.equal(snap.lines[0].takeoffStatus,'unlinked');
    assert.equal(snap.lines[0].validatedMilli,null);
    assert.equal(snap.canAttest,false);
    assert.deepEqual(snap.candidates,[],'the Client must never see unapproved measurement candidates');
    const managerView=await new SiteQuantityEvidenceService(reviewer.db).snapshot(project,situation.id);
    assert.equal(managerView.canAttest,true);
    assert.equal(managerView.candidates.length,1,'manager has one explicit compatible choice');
    assert.equal(managerView.candidates[0].eventId,event.id);
    assert.equal(managerView.candidates[0].workItemId,occurrence.id);
    assert.equal(managerView.candidates[0].takeoffId,takeoff.id);
  });
  await t.test('manager attests exact occurrence and revision, with idempotent replay',async()=>{
    const key='qty-proof-real-'+randomUUID();
    const linked=await command(reviewer.db,'link',input,key);assert.ifError(linked.error);
    assert.equal(linked.data.created,true);
    const replay=await command(reviewer.db,'link',input,key);assert.ifError(replay.error);
    assert.equal(replay.data.id,linked.data.id);assert.equal(replay.data.created,false);
    const audited=await new SiteQuantityEvidenceService(owner.db).snapshot(project,situation.id);
    assert.equal(audited.lines[0].status,'linked');
    assert.equal(audited.lines[0].quantityComparison,'equal');
    assert.deepEqual(audited.lines[0].workItemIds,[occurrence.id]);
    assert.deepEqual(audited.lines[0].takeoffIds,[takeoff.id]);
    assert.equal(audited.lines[0].validatedMilli,null);
    assert.equal((await command(reviewer.db,'link',input)).error?.code,'23514');
    const wrong=await command(reviewer.db,'link',{...input,takeoffRevision:100});
    assert.equal(wrong.error?.code,'23514');
    const different=await command(reviewer.db,'link',{...input,workItemId:randomUUID()});
    assert.equal(different.error?.code,'23514');
    const awardNow=await admin.from('award_items').select('agreed_millimes').eq('id',awarded.id).single();
    assert.ifError(awardNow.error);assert.equal(awardNow.data?.agreed_millimes,100000);
  });
  await t.test('same event/measurement reused across periods is flagged, never summed twice',async()=>{
    const secondLineId=randomUUID();
    const otherSituation=await insert('site_work_situations',{project_id:project,contractor_id:profile.id,
      created_by:pro.id,period_start:'2026-12-01',period_end:'2026-12-31',
      status:'submitted',revision:1,lines:[{...line,lineId:secondLineId}],
      idempotency_key:'situation-'+randomUUID(),command_payload:{}});
    assert.ok(otherSituation.id);
    const first=await new SiteQuantityEvidenceService(owner.db).snapshot(project,situation.id);
    assert.notEqual(first.lines[0].status,'linked');
    assert.ok(first.lines[0].reasons.includes('event_reused_across_periods'));
    assert.equal(first.lines[0].quantityComparison,'equal');
    // An event cited twice is ambiguous. A second takeoff association must
    // additionally flag cross-situation reuse of the very same measurement.
    assert.equal(first.lines[0].reasons.includes('measurement_reused_across_lines_or_periods'),false);
    const secondInput={...input,situationId:otherSituation.id,lineId:secondLineId,
      reason:'Deuxième référence qui doit être signalée comme dupliquée'};
    const attested=await command(reviewer.db,'link',secondInput);
    assert.ifError(attested.error);
    const repeated=await new SiteQuantityEvidenceService(owner.db).snapshot(project,situation.id);
    assert.equal(repeated.lines[0].takeoffStatus,'ambiguous');
    assert.equal(repeated.lines[0].quantityComparison,'not_comparable');
    assert.ok(repeated.lines[0].reasons.includes('measurement_reused_across_lines_or_periods'));
  });
  await t.test('unlink appends history, blocks direct deletion, and revocation prevents replay',async()=>{
    const unlink=await command(reviewer.db,'unlink',{...input,reason:'Justificatif remplacé après vérification'});
    assert.ifError(unlink.error);assert.equal(unlink.data.action,'unlink');
    const r=await new SiteQuantityEvidenceService(owner.db).snapshot(project,situation.id);
    assert.equal(r.lines[0].takeoffStatus,'unlinked');
    const history=await admin.from('site_quantity_evidence_links').select('action')
      .eq('situation_id',situation.id).order('created_at',{ascending:true});
    assert.ifError(history.error);assert.deepEqual(history.data?.map(x=>x.action),['link','unlink']);
    const deletion=await reviewer.db.from('site_quantity_evidence_links').delete().eq('situation_id',situation.id);
    assert.ok(deletion.error,'no direct update/delete grants');
    assert.ifError((await admin.from('review_assignments').delete().eq('project_id',project)).error);
    assert.equal((await command(reviewer.db,'link',input,'qty-proof-new-'+randomUUID())).error?.code,'42501');
  });
  await t.test('JWT handler access and error mapping is safe',async()=>{
    const service=new SiteQuantityEvidenceService(owner.db);
    const handler=createSiteQuantityEvidenceHandler(service,async bearer =>
      bearer === 'Bearer '+owner.token ? {id:owner.id} : null);
    const path='https://dao.test/api/projects/native-execution/quantity-evidence?project_id='+project+
      '&situation_id='+situation.id;
    assert.equal((await handler(new Request(path))).status,401);
    const okay=await handler(new Request(path,{headers:{authorization:'Bearer '+owner.token}}));
    assert.equal(okay.status,200);assert.equal(okay.headers.get('cache-control'),'private, no-store');
  });
});
