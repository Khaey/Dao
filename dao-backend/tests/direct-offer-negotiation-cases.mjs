import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// All actors, invitations and offers exist only inside the disposable database.
export async function directOfferNegotiationCases(db) {
  const actors = {};
  for (const role of ['client','other','artisan','admin']) {
    const id=randomUUID(); actors[role]=id;
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,role+'-'+id+'@example.invalid']);
    await db.query('insert into public.user_roles(user_id,role) values($1,$2)',[id,role==='admin'?'dao_admin':role==='artisan'?'contractor':'client']);
    await db.query('insert into public.profiles(user_id,display_name,last_workspace) values($1,$2,$3)',[id,role,role==='artisan'?'contractor':'client']);
    if (role==='artisan') await db.query("insert into public.contractor_profiles(user_id,business_name,verification_status,allow_counter_offers) values($1,'Atelier test','verified',true)",[id]);
  }
  async function as(role,fn) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actors[role]]);
    await db.exec('set role authenticated');
    try { return await fn(); }
    finally { await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)"); }
  }
  const rpc=(role,name,args=[])=>as(role,async()=>(await db.query(
    'select to_jsonb(public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+')) as out',args)).rows[0].out);
  const deny=(role,name,args,code)=>assert.rejects(rpc(role,name,args),e=>e.code===code);
  const gov=(await db.query('select id from public.governorates limit 1')).rows[0].id;
  const trade=(await db.query('select id from public.trades where active limit 1')).rows[0].id;
  // The private notebook can be used without a publication, formal bid or award.
  // A scoped fixture enables only this synthetic actor in disposable PostgreSQL.
  await db.query("insert into dao_private.setting_overrides(key,scope_type,target_user,value,reason,created_by) values('client.existing_team_notebook','account',$1,'true','Fixture isolée',$1)",[actors.client]);
  const notebook=randomUUID(), artisanEntry=randomUUID();
  await rpc('client','create_existing_team_v2',[notebook,'Carnet privé',gov,null,null,
    JSON.stringify([{id:artisanEntry,name:'Atelier',lots:[{id:randomUUID(),title:'Maçonnerie',price_millimes:10000000}]}])]);
  const snapshot=await rpc('client','existing_team_v2_snapshot',[notebook]);
  const privateLot=snapshot.artisans[0].lots[0], note=privateLot.notes[0].id;
  const invitation=await rpc('client','invite_existing_team_v2',[artisanEntry,null]);
  await rpc('artisan','claim_direct_invitation_1114',[invitation.token]);
  await rpc('client','review_direct_invitation_claim_1114',[invitation.id,actors.artisan,true]);
  await rpc('artisan','respond_project_invitation',[invitation.token,true]);
  const review=await rpc('client','share_existing_team_v2_note',[note,null]);
  await rpc('artisan','answer_existing_team_v2_review',[review,'confirmed',10000000,null]);
  const privateCounts=(await db.query(`select
    (select count(*)::int from public.publications where project_id=$1) publications,
    (select count(*)::int from public.bids where project_id=$1) bids,
    (select count(*)::int from public.award_items where request_id=$2) awards`,[notebook,privateLot.id])).rows[0];
  assert.deepEqual(privateCounts,{publications:0,bids:0,awards:0});
  const mail=(await db.query('select email from auth.users where id=$1',[actors.artisan])).rows[0].email;
  const team=await rpc('client','create_client_existing_team_project',[
    'Circuit privé','',gov,null,null,'not_started','not_set',
    JSON.stringify([{recipient_name:'Atelier',recipient_email:mail,trade_id:trade,lot_title:'Maçonnerie',budget_millimes:10000000,can_view_private_details:false}]),randomUUID()
  ]);
  const project=team.id, lot=team.invitations[0].request_id;
  await rpc('artisan','respond_project_invitation',[team.invitations[0].token,true]);
  const submit=(price,days,scope)=>rpc('artisan','submit_direct_offer_v1',['direct-'+randomUUID(),lot,price,days,scope,null]);
  const view=role=>rpc(role,'direct_offer_negotiation_v1',[project]);
  const first=await submit(10000000,30,'Maçonnerie');
  let v=await view('client');
  assert.equal(v.offers[0].can_accept,true); assert.equal(v.offers[0].can_counter,true);
  await deny('other','direct_offer_negotiation_v1',[project],'42501');
  await deny('artisan','propose_direct_offer_counter_v1',[first.bid_item_id,9000000,25,'Maçonnerie et enduit',null,'Conditions',randomUUID()],'42501');
  const key=randomUUID(), args=[first.bid_item_id,9000000,25,'Maçonnerie et enduit','Peinture','Délai proposé',key];
  const counter=await rpc('client','propose_direct_offer_counter_v1',args);
  assert.equal((await rpc('client','propose_direct_offer_counter_v1',args)).id,counter.id);
  const staffView=await view('admin');
  assert.equal(staffView.viewer_role,'staff'); assert.deepEqual(staffView.history,[]);
  assert.equal('counters' in staffView.offers[0],false);
  await deny('client','propose_direct_offer_counter_v1',[...args.slice(0,3),'Autre périmètre',...args.slice(4)],'23505');
  v=await view('client'); assert.equal(v.offers[0].can_accept,false); assert.equal(v.offers[0].blocked,'pending');
  await deny('client','award_bid_item_atomic',['award-'+randomUUID(),first.bid_item_id],'23514');
  await as('artisan',async()=>assert.ok((await db.query('select public.my_notifications(50) as result')).rows[0].result.rows
    .some(n=>n.kind==='direct_offer_negotiation')));
  await deny('other','respond_bid_counter',[counter.id,true,randomUUID()],'42501');
  await rpc('artisan','respond_bid_counter',[counter.id,true,randomUUID()]);
  v=await view('client');
  assert.equal(v.offers[0].price_millimes,9000000); assert.equal(v.offers[0].duration_days,25);
  assert.equal(v.offers[0].inclusions,'Maçonnerie et enduit'); assert.equal(v.offers[0].exclusions,'Peinture');
  assert.equal(v.offers[0].can_accept,true); assert.equal(v.history.length,2);
  assert.equal(v.history[1].counters[0].status,'accepted'); assert.equal(v.history[1].counters[0].author_id,actors.client);
  await deny('client','award_bid_item_atomic',['award-'+randomUUID(),first.bid_item_id],'23514');
  const second=v.offers[0];
  const rejectedCounter=await rpc('client','propose_direct_offer_counter_v1',[
    second.bid_item_id,9100000,26,'Maçonnerie et enduit',null,null,randomUUID()]);
  await rpc('artisan','respond_bid_counter',[rejectedCounter.id,false,randomUUID()]);
  assert.equal((await view('client')).offers[0].can_accept,true);
  const feedback=await rpc('client','record_direct_offer_feedback_v1',[second.bid_item_id,'revision_requested','Ajouter la finition',randomUUID()]);
  assert.equal(feedback.status,'revision_requested');
  await deny('client','award_bid_item_atomic',['award-'+randomUUID(),second.bid_item_id],'23514');
  assert.equal((await view('artisan')).history[0].feedback[0].note,'Ajouter la finition');
  const third=await submit(9200000,28,'Maçonnerie complète');
  const decline=await rpc('client','record_direct_offer_feedback_v1',[third.bid_item_id,'declined','Hors budget',randomUUID()]);
  assert.equal(decline.status,'declined');
  await deny('client','award_bid_item_atomic',['award-'+randomUUID(),third.bid_item_id],'23514');
  const fourth=await submit(9300000,28,'Maçonnerie complète');
  await rpc('artisan','withdraw_bid_version',[fourth.bid_version_id]);
  v=await view('client'); assert.equal(v.offers.length,0); assert.equal(v.history[0].status,'withdrawn');
  assert.equal((await db.query('select status from public.project_requests where id=$1',[lot])).rows[0].status,'open');
  assert.ok((await view('artisan')).eligible_lots.some(l=>l.request_id===lot));
  await deny('client','award_bid_item_atomic',['award-'+randomUUID(),fourth.bid_item_id],'23514');
  const fifth=await submit(9500000,29,'Nouvelle proposition');
  v=await view('client'); assert.equal(v.offers[0].bid_item_id,fifth.bid_item_id);
  await rpc('client','award_bid_item_atomic',['award-'+randomUUID(),fifth.bid_item_id]);
  const counts=(await db.query(`select (select count(*)::int from public.publications where project_id=$1) pubs,
     (select count(*)::int from public.contracts where project_id=$1) contracts`,[project])).rows[0];
  assert.deepEqual(counts,{pubs:0,contracts:0});
  console.log('PASS direct offers: negotiation, versions, refusal, withdrawal, resubmission, isolation and award');
}
