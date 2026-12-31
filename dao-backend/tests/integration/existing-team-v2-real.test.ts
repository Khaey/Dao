import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

test('#1114 V2 foundation: JWT ownership, account opt-in, concurrent create and private notes',async()=>{
  const url=process.env.DAO_SUPABASE_URL!;
  assert.equal(url,'http://127.0.0.1:54321','Disposable local stack only');
  const key=process.env.DAO_SUPABASE_PUBLISHABLE_KEY!,secret=process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(key);assert.ok(secret);
  const opts={auth:{persistSession:false,autoRefreshToken:false}};
  const admin=createClient(url,secret,opts),anon=createClient(url,key,opts);
  async function actor(role:'client'|'contractor'|'dao_admin'|'dao_reviewer'){
    const email=`team-v2-${randomUUID()}@example.invalid`,password='D!ao-'+randomUUID();
    const u=await admin.auth.admin.createUser({email,password,email_confirm:true});assert.ifError(u.error);
    const id=u.data.user!.id;
    const profile=await admin.from('profiles').insert({user_id:id,display_name:'Fixture V2'});assert.ifError(profile.error);
    const membership=await admin.from('user_roles').insert({user_id:id,role});assert.ifError(membership.error);
    if(role==='contractor'){const cp=await admin.from('contractor_profiles').insert({user_id:id,business_name:'Artisan fixture',verification_status:'pending'});assert.ifError(cp.error);}
    const login=createClient(url,key,opts);const session=await login.auth.signInWithPassword({email,password});assert.ifError(session.error);
    return {id,db:createClient(url,key,{...opts,global:{headers:{Authorization:'Bearer '+session.data.session!.access_token}}})};
  }
  const client=await actor('client'),other=await actor('client'),contractor=await actor('contractor'),otherArtisan=await actor('contractor'),operator=await actor('dao_admin');
  const gov=await admin.from('governorates').select('id').eq('code','E2E_TEST').single();assert.ifError(gov.error);
  const trade=await admin.from('trades').select('id').eq('code','plumbing').single();assert.ifError(trade.error);
  const pid=randomUUID(),team=[{id:randomUUID(),name:'Fixture privée',lots:[
    {id:randomUUID(),title:'Démolition',trade_id:trade.data!.id,price_millimes:2000000},
    {id:randomUUID(),title:'Fondations',trade_id:trade.data!.id,price_millimes:8000000},
    {id:randomUUID(),title:'Maçonnerie',price_millimes:15000000},
  ]}];
  const args={p_project_id:pid,p_title:'Fixture V2',p_governorate_id:gov.data!.id,p_delegation_id:null,p_locality_id:null,p_team:team};
  assert.ok((await client.db.rpc('create_existing_team_v2',args)).error);
  assert.ok((await anon.rpc('create_existing_team_v2',args)).error);
  const setting={key:'client.existing_team_notebook',scope:'account',user_id:client.id,reason:'Synthetic V2 disposable fixture',valid_until:'2099-01-01T00:00:00Z'};
  const enable=await operator.db.rpc('admin_setting_command',{p_action:'set',p_input:{...setting,value:true,expected_override_id:null}});
  assert.ifError(enable.error);
  try {
    const results=await Promise.all([1,2,3].map(()=>client.db.rpc('create_existing_team_v2',args)));
    results.forEach(r=>{assert.ifError(r.error);assert.equal(r.data.id,pid);});
    assert.equal(results.filter(r=>r.data.created).length,1);
    const snapshot=await client.db.rpc('existing_team_v2_snapshot',{p_project_id:pid});assert.ifError(snapshot.error);
    const v=snapshot.data; assert.equal(v.artisans.length,1);assert.equal(v.artisans[0].lots.length,3);
    assert.equal(v.artisans[0].lots.reduce((total:number,l:any)=>total+l.notes[0].amount_millimes,0),25000000);
    for(const db of [other.db,contractor.db,operator.db,anon]){
      assert.ok((await db.rpc('existing_team_v2_snapshot',{p_project_id:pid})).error);
      assert.ok((await db.schema('dao_private').from('existing_team_v2_notes').select('*')).error);
    }
    const canonical=await admin.from('project_request_versions').select('id,budget_millimes').eq('project_id',pid);
    assert.ifError(canonical.error);assert.equal(canonical.data!.length,3);assert.ok(canonical.data!.every(row=>row.budget_millimes===null));
    const invite=await admin.from('project_invitations').select('id').eq('project_id',pid);assert.ifError(invite.error);assert.equal(invite.data!.length,0);
    const req=v.artisans[0].lots[0].id, operation=randomUUID();
    const noteArgs={p_request_id:req,p_operation_id:operation,p_kind:'payment_noted',p_amount_millimes:500000,p_note:'Avance',p_noted_on:'2026-01-01'};
    const notes=await Promise.all([client.db.rpc('note_existing_team_v2',noteArgs),client.db.rpc('note_existing_team_v2',noteArgs)]);
    notes.forEach(r=>assert.ifError(r.error));assert.equal(notes[0].data,notes[1].data);
    assert.ok((await other.db.rpc('note_existing_team_v2',noteArgs)).error);
    assert.ok((await client.db.rpc('note_existing_team_v2',{...noteArgs,p_amount_millimes:550000})).error);
    const updated=await client.db.rpc('existing_team_v2_snapshot',{p_project_id:pid});assert.ifError(updated.error);
    assert.equal(updated.data.artisans[0].lots[0].notes.filter((n:any)=>n.kind==='payment_noted').length,1);
    const group=await client.db.rpc('invite_existing_team_v2',{p_artisan_id:v.artisans[0].id,p_email:null});assert.ifError(group.error);
    const token=group.data.token, invitationId=group.data.id;
    const preview=await anon.rpc('preview_project_invitation',{p_token:token});assert.ifError(preview.error);assert.equal(preview.data.project_id,null);assert.deepEqual(preview.data.lots,[]);
    const argsClaim={p_token:token},argsRespond={p_token:token,p_accept:true};
    assert.ok((await contractor.db.rpc('respond_project_invitation',argsRespond)).error);
    const both=await Promise.all([contractor.db.rpc('claim_direct_invitation_1114',argsClaim),otherArtisan.db.rpc('claim_direct_invitation_1114',argsClaim)]);
    assert.equal(both.filter(x=>!x.error).length,1);
    const winner=both[0].error?otherArtisan:contractor,loser=both[0].error?contractor:otherArtisan;
    const review={p_invitation_id:invitationId,p_claimant_id:winner.id,p_confirm:true};
    assert.ok((await other.db.rpc('review_direct_invitation_claim_1114',review)).error);
    assert.ok((await winner.db.rpc('respond_project_invitation',argsRespond)).error);
    const confirmed=await client.db.rpc('review_direct_invitation_claim_1114',review);assert.ifError(confirmed.error);
    const joined=await winner.db.rpc('respond_project_invitation',argsRespond);assert.ifError(joined.error);assert.equal(joined.data,pid);
    assert.ok((await loser.db.rpc('respond_project_invitation',argsRespond)).error);
    const scoped=await winner.db.from('project_requests').select('id').eq('project_id',pid);assert.ifError(scoped.error);assert.equal(scoped.data.length,3);
    const invisible=await loser.db.from('project_requests').select('id').eq('project_id',pid);assert.ifError(invisible.error);assert.equal(invisible.data.length,0);
    // A02/A08: all four profiles, one exact mixed project on real disposable Supabase.
    const before=await client.db.rpc('project_budget_v1',{p_project_id:pid});assert.ifError(before.error);
    assert.equal(before.data.awarded.count,0);
    const eligible=await winner.db.rpc('direct_offers_v1',{p_project_id:pid});assert.ifError(eligible.error);
    const privateIds=v.artisans[0].lots.map((l:any)=>l.id);
    assert.deepEqual(new Set(eligible.data.eligible_lots.map((l:any)=>l.request_id)),new Set(privateIds));
    const argsConsult={p_project_id:pid,p_operation_id:randomUUID(),p_trade_id:trade.data!.id,p_title:'Plomberie',p_scope:'Périmètre de consultation fictif',p_budget_millimes:null};
    const consultation=await client.db.rpc('add_existing_team_v2_consultation',argsConsult);assert.ifError(consultation.error);
    const staff=await actor('dao_reviewer');
    const request=await client.db.rpc('submit_project_for_review',{p_project_id:pid});assert.ifError(request.error);
    const claim=await staff.db.rpc('backoffice_command',{p_action:'claim',p_input:{project_id:pid},p_key:randomUUID()});assert.ifError(claim.error);
    const approved=await staff.db.rpc('review_project',{p_project_id:pid,p_approve:true,p_comment:null});assert.ifError(approved.error);
    const selectable=await staff.db.rpc('publication_eligible_request_ids_1114',{p_project_id:pid});assert.ifError(selectable.error);assert.deepEqual(selectable.data,[consultation.data]);
    const publish=(ids:string[])=>staff.db.rpc('publish_project',{p_project_id:pid,p_visibility:'public',p_request_ids:ids});
    assert.ok((await publish([...privateIds,consultation.data])).error);
    const none=await admin.from('publications').select('id',{count:'exact',head:true}).eq('project_id',pid);assert.ifError(none.error);assert.equal(none.count,0);
    const published=await publish([consultation.data]);assert.ifError(published.error);
    const visible=await loser.db.from('publication_requests').select('safe_title').eq('publication_id',published.data.id);assert.ifError(visible.error);assert.deepEqual(visible.data,[{safe_title:'Plomberie'}]);
    const onlyPrivate=await winner.db.from('project_requests').select('id').eq('project_id',pid);assert.ifError(onlyPrivate.error);assert.deepEqual(new Set(onlyPrivate.data.map(r=>r.id)),new Set(privateIds));
    const latest=await client.db.rpc('existing_team_v2_snapshot',{p_project_id:pid});assert.ifError(latest.error);
    assert.equal(latest.data.artisans[0].lots.reduce((sum:number,l:any)=>sum+l.notes.find((n:any)=>n.kind==='price_noted').amount_millimes,0),25000000);
    const header=await loser.db.from('publications').select('safe_title,safe_description,indicative_budget_millimes').eq('id',published.data.id).single();assert.ifError(header.error);assert.deepEqual(header.data,{safe_title:'Consultation de travaux',safe_description:'Consultation des lots sélectionnés',indicative_budget_millimes:null});
    for(const lot of v.artisans[0].lots){
      const amount=lot.notes.find((n:any)=>n.kind==='price_noted').amount_millimes;
      const offer=await winner.db.rpc('submit_direct_offer_v1',{p_idempotency_key:randomUUID(),p_request_id:lot.id,p_price_millimes:amount,p_duration_days:10,p_inclusions:'Travaux fictifs',p_exclusions:null});assert.ifError(offer.error);
      const award=await client.db.rpc('award_bid_item_atomic',{p_idempotency_key:randomUUID(),p_bid_item_id:offer.data.bid_item_id});assert.ifError(award.error);
    }
    const awarded=await client.db.rpc('project_budget_v1',{p_project_id:pid});assert.ifError(awarded.error);
    assert.equal(awarded.data.awarded.count,3);assert.equal(Number(awarded.data.awarded.amountMillimes),25000000);
    assert.equal(awarded.data.lots.find((l:any)=>l.requestId===consultation.data).awarded,null);
    const contracts=await admin.from('contracts').select('id',{count:'exact',head:true}).eq('project_id',pid);assert.ifError(contracts.error);assert.equal(contracts.count,0);


  } finally {
    const clear=await operator.db.rpc('admin_setting_command',{p_action:'clear',p_input:{...setting,expected_override_id:enable.data.override_id}});
    assert.ifError(clear.error);
  }
  const replay=await client.db.rpc('create_existing_team_v2',args);assert.ifError(replay.error);assert.equal(replay.data.created,false);
  assert.ok((await client.db.rpc('create_existing_team_v2',{...args,p_project_id:randomUUID()})).error);
});
