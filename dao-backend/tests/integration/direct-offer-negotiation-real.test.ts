import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

test('direct offer negotiation on disposable Supabase: exact terms, history and version guard', async () => {
  const url=process.env.DAO_SUPABASE_URL, key=process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret=process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.equal(url,'http://127.0.0.1:54321','requires disposable local Supabase');
  assert.ok(key); assert.ok(secret);
  const options={auth:{persistSession:false,autoRefreshToken:false}};
  const admin=createClient(url!,secret,options), suffix=randomUUID(), password='D!ao-'+randomUUID();
  async function rpc(db:any,name:string,args:Record<string,unknown>) {
    const {data,error}=await db.rpc(name,args);
    if(error)throw new Error(name+': '+error.code+' '+error.message);
    return data;
  }
  async function actor(role:'client'|'contractor') {
    const email=role+'-'+suffix+'@example.invalid';
    const created=await admin.auth.admin.createUser({email,password,email_confirm:true}); assert.ifError(created.error);
    const session=createClient(url!,key,options), signed=await session.auth.signInWithPassword({email,password}); assert.ifError(signed.error);
    const db=createClient(url!,key,{...options,global:{headers:{Authorization:'Bearer '+signed.data.session!.access_token}}});
    await rpc(db,'initialize_my_account',{p_display_name:role,p_phone_e164:null,p_account_type:role,p_business_name:role==='contractor'?'Atelier test':null});
    return {db,email,id:created.data.user!.id};
  }
  const client=await actor('client'), artisan=await actor('contractor');
  const gov=await admin.from('governorates').select('id').eq('code','E2E_TEST').single(); assert.ifError(gov.error);
  const trade=await admin.from('trades').select('id').eq('code','plumbing').single(); assert.ifError(trade.error);
  // The disposable fixture verifies only the newly created professional.
  const artisanId=artisan.id;
  const verified=await admin.from('contractor_profiles').update({verification_status:'verified',allow_counter_offers:true}).eq('user_id',artisanId); assert.ifError(verified.error);
  const team=await rpc(client.db,'create_client_existing_team_project',{p_title:'Négociation privée',p_description:'Essai isolé',
    p_governorate_id:gov.data!.id,p_delegation_id:null,p_locality_id:null,p_stage:'not_started',p_payment_status:'not_set',
    p_team:[{recipient_name:'Atelier',recipient_email:artisan.email,trade_id:trade.data!.id,lot_title:'Plomberie',budget_millimes:10000000,can_view_private_details:false}],p_project_id:randomUUID()});
  const project=team.id, lot=team.invitations[0].request_id;
  await rpc(artisan.db,'respond_project_invitation',{p_token:team.invitations[0].token,p_accept:true});
  const submit=(price:number)=>rpc(artisan.db,'submit_direct_offer_v1',{p_idempotency_key:'direct-'+randomUUID(),p_request_id:lot,
    p_price_millimes:price,p_duration_days:30,p_inclusions:'Fourniture et pose',p_exclusions:null});
  const first=await submit(10000000);
  const keyCounter=randomUUID(), args={p_item:first.bid_item_id,p_price:9000000,p_days:25,p_inclusions:'Pose complète',p_exclusions:'Peinture',p_message:'Conditions',p_key:keyCounter};
  const proposed=await rpc(client.db,'propose_direct_offer_counter_v1',args);
  assert.equal((await rpc(client.db,'propose_direct_offer_counter_v1',args)).id,proposed.id);
  const blocked=await client.db.rpc('award_bid_item_atomic',{p_idempotency_key:'award-'+randomUUID(),p_bid_item_id:first.bid_item_id});
  assert.equal(blocked.error?.code,'23514');
  const notices=await rpc(artisan.db,'my_notifications',{p_limit:50});
  assert.ok(notices.rows.some((row:any)=>row.kind==='direct_offer_negotiation'));
  await rpc(artisan.db,'respond_bid_counter',{p_id:proposed.id,p_accept:true,p_key:randomUUID()});
  const view=await rpc(client.db,'direct_offer_negotiation_v1',{p_project:project});
  assert.equal(view.offers[0].price_millimes,9000000); assert.equal(view.offers[0].duration_days,25);
  assert.equal(view.history.length,2); assert.equal(view.history[1].counters[0].status,'accepted');
  const stale=await client.db.rpc('award_bid_item_atomic',{p_idempotency_key:'award-'+randomUUID(),p_bid_item_id:first.bid_item_id});
  assert.equal(stale.error?.code,'23514');
  const latest=view.offers[0];
  await rpc(client.db,'record_direct_offer_feedback_v1',{p_item:latest.bid_item_id,p_kind:'revision_requested',p_note:'Préciser la finition',p_key:randomUUID()});
  const next=await submit(9200000);
  await rpc(artisan.db,'withdraw_bid_version',{p_version_id:next.bid_version_id});
  const withdrawn=await rpc(client.db,'direct_offer_negotiation_v1',{p_project:project});
  assert.equal(withdrawn.offers.length,0); assert.equal(withdrawn.history[0].status,'withdrawn');
  const last=await submit(9300000); assert.notEqual(last.bid_version_id,next.bid_version_id);
  const publication=await admin.from('publications').select('id',{count:'exact',head:true}).eq('project_id',project);
  assert.equal(publication.count,0);
});
