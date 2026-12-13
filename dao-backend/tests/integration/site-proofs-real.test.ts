import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

import { SiteProofsService } from '../../src/services/SiteProofsService.js';
import { createSiteProofsHandler } from '../../src/server/siteProofsHandler.js';

/** #619 C4/S3 : galerie des preuves, niveaux calculés à la lecture, droits réels (JWT + RLS + RPC), pile jetable. */
test('#619 C4 real Supabase JWT: proof gallery levels and visibility', async t => {
  const url=process.env.DAO_SUPABASE_URL!;
  assert.equal(url,'http://127.0.0.1:54321','Never use DEV or PROD in integration suite');
  const pub=process.env.DAO_SUPABASE_PUBLISHABLE_KEY!,secret=process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(pub&&secret);
  const opts={auth:{persistSession:false,autoRefreshToken:false}};
  const admin=createClient(url,secret,opts),anon=createClient(url,pub,opts);
  async function actor(label:string,role:string) {
    const email='proof619-'+label+'-'+randomUUID()+'@example.invalid',password='Qty!'+randomUUID();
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
  const profile=await insert('contractor_profiles',{user_id:pro.id,business_name:'Atelier artificiel #619',verification_status:'verified'});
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
  const pv=await insert('project_versions',{project_id:project,version_no:1,title:'Proof gallery #619',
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
  const doc=async(name:string,owner_id:string,scope='project_members')=>insert('documents',{
    project_id:project,owner_id,object_path:`project/${project}/${randomUUID()}.jpg`,
    original_name:name,mime_type:'image/jpeg',size_bytes:10,status:'approved',share_scope:scope});
  const event=async(note:string)=>insert('site_log_events',{project_id:project,award_item_id:awarded.id,
    request_id:req.id,actor_id:pro.id,event_kind:'intervention',work_date:'2026-11-12',note,
    idempotency_key:'proof-'+randomUUID(),command_payload:{}});
  const attach=async(e:any,d:any)=>insert('site_log_evidence',{event_id:e.id,project_id:project,document_id:d.id,actor_id:pro.id});
  const bare=await event('Intervention déclarée sans justificatif');
  const photo=await event('Intervention photographiée sans validation');
  const seen=await event('Intervention photographiée et reconnue par le Client');
  const contested=await event('Intervention photographiée puis contestée');
  const dPhoto=await doc('photo.jpg',pro.id),dSeen=await doc('reconnue.jpg',pro.id),dContested=await doc('contestee.jpg',pro.id);
  const dPrivate=await doc('prive.jpg',pro.id,'owner_only');
  await attach(photo,dPhoto);await attach(seen,dSeen);await attach(contested,dContested);await attach(photo,dPrivate);
  const observe=(e:any,outcome:string,reason:string|null)=>insert('site_client_observations',{event_id:e.id,
    project_id:project,award_item_id:awarded.id,actor_id:owner.id,outcome,reason,
    idempotency_key:'obs-'+randomUUID(),command_payload:{}});
  await observe(seen,'acknowledged',null);
  await observe(contested,'disputed','Finition à reprendre');

  const api=(user:{token:string,db:any})=>createSiteProofsHandler(new SiteProofsService(user.db),
    async()=>({id:'x'}));
  const ask=async(user:any,qs:string)=>api(user)(new Request('http://x/proofs?project_id='+project+qs,
    {headers:{authorization:'Bearer '+user.token}}));

  const res=await ask(owner,'');assert.equal(res.status,200);
  const body=(await res.json()).data;
  const byName=Object.fromEntries(body.items.map((i:any)=>[i.name,i]));
  assert.equal(body.items.length,3,'seuls les justificatifs approuvés et partagés sont listés');
  assert.equal(byName['photo.jpg'].level,'photographed');
  assert.equal(byName['reconnue.jpg'].level,'observed');
  assert.equal(byName['contestee.jpg'].level,'photographed');
  assert.equal(byName['contestee.jpg'].contested,true);
  assert.equal(byName['photo.jpg'].lot_title,'Lot terrasse');
  assert.deepEqual(body.summary,{declared:1,photographed:2,observed:1,accepted:0,contested:1});
  assert.ok(bare.id);

  // Un contrôle technique terminé après l'entrée reconnue promeut « constaté » en « accepté ».
  const insp=await insert('site_technical_inspections',{project_id:project,award_item_id:awarded.id,
    request_id:req.id,requested_by:owner.id,status:'technical_check_complete',
    idempotency_key:'insp-'+randomUUID(),command_payload:{}});
  await insert('site_technical_inspection_events',{inspection_id:insp.id,project_id:project,
    award_item_id:awarded.id,actor_id:pro.id,actor_role:'contractor',revision:1,
    event_kind:'technical_check_complete',status_after:'technical_check_complete',
    idempotency_key:'inspev-'+randomUUID(),command_payload:{}});
  const after=(await (await ask(owner,'&level=accepted')).json()).data;
  assert.deepEqual(after.items.map((i:any)=>i.name),['reconnue.jpg']);
  const observed=(await (await ask(owner,'&level=observed')).json()).data;
  assert.deepEqual(observed.items.map((i:any)=>i.name).sort(),['contestee.jpg','photo.jpg'],'un contrôle terminé après l\'entrée la fait passer à constaté');
  assert.equal(observed.items.find((i:any)=>i.name==='contestee.jpg').contested,true);

  // Pagination par curseur, filtre de lot, rôles.
  const page=(await (await ask(owner,'&limit=1')).json()).data;
  assert.equal(page.items.length,1);
  const last=page.items[0];
  const next=(await (await ask(owner,`&limit=5&before_created_at=${encodeURIComponent(last.created_at)}&before_id=${last.id}`)).json()).data;
  assert.equal(next.items.length,2);assert.equal(next.summary,null);
  assert.equal((await (await ask(owner,'&lot_id='+awarded.id)).json()).data.items.length,3);
  assert.equal((await ask(pro,'')).status,200);
  // Le Gestionnaire affecté lit le carnet, mais les justificatifs restent réservés aux membres du chantier (règle existante).
  const managerView=(await (await ask(reviewer,'')).json()).data;
  assert.equal(managerView.items.length,0);
  assert.equal((await ask(other,'')).status,403);
  assert.equal((await ask(owner,'&lot_id='+randomUUID())).status,400);
});
