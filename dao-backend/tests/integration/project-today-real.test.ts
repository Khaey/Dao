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
  for (const [i,l] of lots.entries()) {
    const ai=await insert('award_items',{award_id:award.id,project_id:project,contractor_id:profile.id,request_id:l.req,bid_item_id:l.item,agreed_millimes:amounts[i],active:true});
    await insert('site_log_events',{project_id:project,award_item_id:ai.id,request_id:l.req,actor_id:pro.id,event_kind:'progress',
      declared_status:'in_progress',progress_percent:percents[i],note:'Avancement déclaré',idempotency_key:'today-'+randomUUID(),command_payload:{}});
  }
  for (const who of [owner,pro,reviewer]) {
    const r=await who.db.rpc('project_today_v1',{p_project_id:project});assert.ifError(r.error);
    assert.equal(r.data.global_percent,65);
    assert.equal(r.data.lots_total,2);assert.equal(r.data.lots_running,2);assert.equal(r.data.lots_done,0);
    assert.equal(r.data.weighted_by,'agreed_millimes');
    assert.equal(r.data.lots.length,2);
  }
  for (const who of [other,stranger]) {
    const r=await who.db.rpc('project_today_v1',{p_project_id:project});
    assert.ok(r.error,'accès refusé hors participants');
  }
  const denied=await anon.rpc('project_today_v1',{p_project_id:project});
  assert.ok(denied.error,'anon sans EXECUTE');
});
