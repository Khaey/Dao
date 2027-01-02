import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

/**
 * #619 « Aujourd'hui » : lecture réelle project_today_v1 avec vrais JWT et RLS, pile jetable uniquement.
 * Avancement global pondéré par les montants attribués ; refus Client B, anon et Artisan sans lot.
 */
test('#619 project_today_v1 : avancement pondéré, droits inchangés', async () => {
  const url=process.env.DAO_SUPABASE_URL!;
  assert.equal(url,'http://127.0.0.1:54321','Never use DEV or PROD in integration suite');
  const pub=process.env.DAO_SUPABASE_PUBLISHABLE_KEY!,secret=process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(pub&&secret);
  const opts={auth:{persistSession:false,autoRefreshToken:false}};
  const admin=createClient(url,secret,opts),anon=createClient(url,pub,opts);
  async function actor(label:string,role:string) {
    const email='today619-'+label+'-'+randomUUID()+'@example.invalid',password='Tdy!'+randomUUID();
    const u=await admin.auth.admin.createUser({email,password,email_confirm:true});assert.ifError(u.error);
    const db=createClient(url,pub,opts);
    assert.ifError((await db.auth.signInWithPassword({email,password})).error);
    assert.ifError((await admin.from('profiles').insert({user_id:u.data.user!.id,display_name:label,last_workspace:role==='contractor'?'contractor':'client'})).error);
    assert.ifError((await admin.from('user_roles').insert({user_id:u.data.user!.id,role})).error);
    return {id:u.data.user!.id,db};
  }
  async function insert(table:string,input:Record<string,unknown>) {
    const r=await admin.from(table).insert(input).select('*').single();assert.ifError(r.error);return r.data!;
  }
  const owner=await actor('owner','client'),other=await actor('other','client'),
    pro=await actor('pro','contractor'),stranger=await actor('stranger','contractor'),
    reviewer=await actor('manager','dao_reviewer');
  const profile=await insert('contractor_profiles',{user_id:pro.id,business_name:'Atelier artificiel #619',verification_status:'verified'});
  await insert('contractor_profiles',{user_id:stranger.id,business_name:'Autre atelier #619',verification_status:'verified'});
  const project=(await insert('projects',{client_id:owner.id})).id as string;
  await insert('review_assignments',{project_id:project,reviewer_id:reviewer.id,assigned_at:new Date().toISOString()});
  const gov=await admin.from('governorates').select('id').eq('code','E2E_TEST').single();assert.ifError(gov.error);
  const trade=await admin.from('trades').select('id').eq('code','plumbing').single();assert.ifError(trade.error);
  // Required single-lot business sequence: 0 / 0 / 0 / 0 / 50 official.
  const singleProject=(await insert('projects',{client_id:owner.id})).id as string;
  await insert('project_versions',{project_id:singleProject,version_no:1,title:'Single lot #1124',description:'Disposable',governorate_id:gov.data!.id,status:'approved'});
  const singleBid=await insert('bids',{project_id:singleProject,contractor_id:profile.id});
  const singleBv=await insert('bid_versions',{bid_id:singleBid.id,project_id:singleProject,contractor_id:profile.id,version_no:1,expires_at:'2099-01-01'});
  const singleReq=await insert('project_requests',{project_id:singleProject,status:'awarded'});
  const singleReqv=await insert('project_request_versions',{project_id:singleProject,request_id:singleReq.id,version_no:1,trade_id:trade.data!.id,title:'Lot unique',scope:'Travaux'});
  const singleBi=await insert('bid_items',{bid_version_id:singleBv.id,project_id:singleProject,contractor_id:profile.id,request_id:singleReq.id,request_version_id:singleReqv.id,price_millimes:10000000,duration_days:3,inclusions:'x'});
  assert.ifError((await admin.from('bid_versions').update({status:'submitted',submitted_at:new Date().toISOString()}).eq('id',singleBv.id)).error);
  const singleAward=await insert('awards',{project_id:singleProject,contractor_id:profile.id,status:'confirmed'});
  const singleItem=await insert('award_items',{award_id:singleAward.id,project_id:singleProject,contractor_id:profile.id,request_id:singleReq.id,bid_item_id:singleBi.id,agreed_millimes:10000000,active:true});
  const singleRead=async()=>{const r=await owner.db.rpc('project_today_v1',{p_project_id:singleProject});assert.ifError(r.error);return r.data.global_percent as number;};
  assert.equal(await singleRead(),0,'0 before any declaration');
  const single70=await insert('site_log_events',{project_id:singleProject,award_item_id:singleItem.id,request_id:singleReq.id,actor_id:pro.id,event_kind:'progress',declared_status:'in_progress',progress_percent:70,note:'70 déclaré',idempotency_key:'single-'+randomUUID(),command_payload:{}});
  assert.equal(await singleRead(),0,'70 pending remains unofficial');
  assert.ifError((await owner.db.rpc('record_site_observation',{p_event_id:single70.id,p_outcome:'disputed',p_reason:'Je demande une vérification',p_idempotency_key:'single-contest-'+randomUUID()})).error);
  assert.equal(await singleRead(),0,'70 contested retains 0');
  const single50=await insert('site_log_events',{project_id:singleProject,award_item_id:singleItem.id,request_id:singleReq.id,actor_id:pro.id,event_kind:'progress',declared_status:'in_progress',progress_percent:50,note:'50 corrigé',idempotency_key:'single-'+randomUUID(),command_payload:{}});
  assert.equal(await singleRead(),0,'50 corrected and pending retains 0');
  assert.ifError((await owner.db.rpc('record_site_observation',{p_event_id:single50.id,p_outcome:'progress_confirmed',p_reason:null,p_idempotency_key:'single-confirm-'+randomUUID()})).error);
  assert.equal(await singleRead(),50,'only confirmation of the current 50 version changes official progress');
  await insert('project_versions',{project_id:project,version_no:1,title:'Today #619',description:'Disposable',governorate_id:gov.data!.id,status:'approved'});
  const bid=await insert('bids',{project_id:project,contractor_id:profile.id});
  const bv=await insert('bid_versions',{bid_id:bid.id,project_id:project,contractor_id:profile.id,version_no:1,expires_at:'2099-01-01'});
  const lots:{req:string;item:string}[]=[];
  for (const n of [1,2]) {
    const req=await insert('project_requests',{project_id:project,status:'awarded'});
    const reqv=await insert('project_request_versions',{project_id:project,request_id:req.id,version_no:1,trade_id:trade.data!.id,title:'Lot '+n,scope:'Travaux'});
    const bi=await insert('bid_items',{bid_version_id:bv.id,project_id:project,contractor_id:profile.id,request_id:req.id,request_version_id:reqv.id,price_millimes:1000,duration_days:3,inclusions:'x'});
    lots.push({req:req.id,item:bi.id});
  }
  assert.ifError((await admin.from('bid_versions').update({status:'submitted',submitted_at:new Date().toISOString()}).eq('id',bv.id)).error);
  const award=await insert('awards',{project_id:project,contractor_id:profile.id,status:'confirmed'});
  const percents=[80,20],amounts=[300000,100000];
  const eventIds:string[]=[];
  for (const [i,l] of lots.entries()) {
    const ai=await insert('award_items',{award_id:award.id,project_id:project,contractor_id:profile.id,request_id:l.req,bid_item_id:l.item,agreed_millimes:amounts[i],active:true});
    const ev=await insert('site_log_events',{project_id:project,award_item_id:ai.id,request_id:l.req,actor_id:pro.id,event_kind:'progress',
      declared_status:'in_progress',progress_percent:percents[i],note:'Avancement déclaré',idempotency_key:'today-'+randomUUID(),command_payload:{}});
    eventIds.push(ev.id as string);
  }
  for (const who of [owner,pro,reviewer]) {
    const r=await who.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(r.error);
    assert.equal(r.data.global_percent,0,'déclaré ne vaut pas officiel');
    assert.deepEqual(r.data.lots.map((x:any)=>x.percent),[0,0]);
    assert.deepEqual(r.data.lots.map((x:any)=>x.declared_percent),[80,20]);
    assert.deepEqual(r.data.lots.map((x:any)=>x.agreement_status),['pending','pending']);
    assert.equal(r.data.lots_total,2);assert.equal(r.data.lots_running,0,'pending declared progress is not official running progress');assert.equal(r.data.lots_done,0);
    assert.deepEqual(r.data.lots.map((x:any)=>x.declared_status),['in_progress','in_progress']);
    assert.equal(r.data.weighted_by,'agreed_millimes');
    assert.equal(r.data.lots.length,2);
  }
  const confirmedFirst=await owner.db.rpc('record_site_observation',{p_event_id:eventIds[0],p_outcome:'progress_confirmed',p_reason:null,p_idempotency_key:'confirm-'+randomUUID()});assert.ifError(confirmedFirst.error);
  let afterFirst=await owner.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(afterFirst.error);assert.equal(afterFirst.data.global_percent,60);
  const challengeOfConfirmed=await owner.db.rpc('record_site_observation',{p_event_id:eventIds[0],p_outcome:'disputed',p_reason:'Je demande une vérification',p_idempotency_key:'recheck-'+randomUUID()});assert.ifError(challengeOfConfirmed.error);
  afterFirst=await owner.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(afterFirst.error);assert.equal(afterFirst.data.global_percent,60,'contester une version confirmée conserve le dernier officiel');
  // Old technical validation and consultation cannot confirm a progress event.
  const legacy=await owner.db.rpc('record_site_observation',{p_event_id:eventIds[1],p_outcome:'technical_validated',p_reason:'Contrôle technique isolé',p_idempotency_key:'technical-'+randomUUID()});assert.ifError(legacy.error);
  afterFirst=await owner.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(afterFirst.error);assert.equal(afterFirst.data.global_percent,60);
  const confirmedSecond=await owner.db.rpc('record_site_observation',{p_event_id:eventIds[1],p_outcome:'progress_confirmed',p_reason:null,p_idempotency_key:'confirm-'+randomUUID()});assert.ifError(confirmedSecond.error);
  let official=await owner.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(official.error);assert.equal(official.data.global_percent,65);
  // A new 50% declaration stays pending and retains the previously confirmed 80% official value.
  const newDeclaration=await insert('site_log_events',{project_id:project,award_item_id:official.data.lots.find((x:any)=>x.declared_percent===80).award_item_id,
    request_id:lots[0].req,actor_id:pro.id,event_kind:'progress',declared_status:'in_progress',progress_percent:50,note:'Version corrigée',idempotency_key:'today-'+randomUUID(),command_payload:{}});
  official=await owner.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(official.error);assert.equal(official.data.global_percent,65);
  assert.equal(official.data.lots.find((x:any)=>x.declared_percent===50).percent,80);
  // The superseded declaration cannot be confirmed after a newer version exists.
  const stale=await owner.db.rpc('record_site_observation',{p_event_id:eventIds[0],p_outcome:'progress_confirmed',p_reason:null,p_idempotency_key:'stale-'+randomUUID()});
  assert.ok(stale.error,'stale version rejected');
  const contested=await owner.db.rpc('record_site_observation',{p_event_id:newDeclaration.id,p_outcome:'disputed',p_reason:'Je conteste ce pourcentage',p_idempotency_key:'contest-'+randomUUID()});assert.ifError(contested.error);
  official=await owner.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(official.error);assert.equal(official.data.global_percent,65);
  assert.equal(official.data.lots.find((x:any)=>x.declared_percent===50).agreement_status,'contested');
  const corrected=await insert('site_log_events',{project_id:project,award_item_id:newDeclaration.award_item_id,request_id:lots[0].req,actor_id:pro.id,
    event_kind:'progress',declared_status:'in_progress',progress_percent:50,note:'Version corrigée après contestation',idempotency_key:'today-'+randomUUID(),command_payload:{}});
  official=await owner.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(official.error);assert.equal(official.data.global_percent,65);
  const confirmationKey='confirm-'+randomUUID();
  const confirmedCorrection=await owner.db.rpc('record_site_observation',{p_event_id:corrected.id,p_outcome:'progress_confirmed',p_reason:null,p_idempotency_key:confirmationKey});assert.ifError(confirmedCorrection.error);
  official=await owner.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(official.error);assert.equal(official.data.global_percent,43);
  assert.equal(official.data.lots.find((x:any)=>x.declared_percent===50).percent,50);
  const idempotent=await owner.db.rpc('record_site_observation',{p_event_id:corrected.id,p_outcome:'progress_confirmed',p_reason:null,p_idempotency_key:confirmationKey});assert.ifError(idempotent.error);
  assert.equal(idempotent.data.id,confirmedCorrection.data.id,'same command is idempotent');
  assert.equal((await owner.db.from('site_client_observations').select('id').eq('event_id',corrected.id).eq('outcome','progress_confirmed')).data?.length,1,'no duplicate confirmation');
  for (const who of [other,stranger,reviewer,pro]) {
    const r=await who.db.rpc('project_today_v1',{p_project_id:project});
    if (who===reviewer || who===pro) { assert.ifError(r.error); } else assert.ok(r.error,'accès refusé hors participants');
    const decision=await who.db.rpc('record_site_observation',{p_event_id:eventIds[0],p_outcome:'progress_confirmed',p_reason:null,p_idempotency_key:'wrong-role-'+randomUUID()});
    assert.ok(decision.error,'seul le Client du chantier peut confirmer');
  }
  const denied=await anon.rpc('project_today_v1',{p_project_id:project});
  assert.ok(denied.error,'anon sans EXECUTE');
});
