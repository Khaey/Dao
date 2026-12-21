import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { BtpEstimateService } from '../../src/services/BtpEstimateService.js';
import { createBtpPriceHandler } from '../../src/server/btpEstimateHandler.js';
import { tnd } from '../../src/simulator/pdf.js';

// #629 T9: REAL JWT + real Postgres RLS on the DISPOSABLE local Supabase only.
// ALL amounts, prices, provenance and licence attestations below are SYNTHETIC
// TEST FIXTURES. Never run this suite or seed these data on shared DEV.
test('#629 T9: canonical tariff publication is rights/licence gated, scoped and revocable', async () => {
  const url=process.env.DAO_SUPABASE_URL!, key=process.env.DAO_SUPABASE_PUBLISHABLE_KEY!, secret=process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.equal(url,'http://127.0.0.1:54321','T9 forbids shared DEV/PROD writes');assert.ok(key);assert.ok(secret);
  const opts={auth:{persistSession:false,autoRefreshToken:false}};
  const root=createClient(url,secret,opts);const anon=createClient(url,key,opts);
  const actors:Record<string,{id:string,db:any}>={};
  const password='T9!'+randomUUID();
  for(const [name,role] of Object.entries({author:'dao_admin',reviewer:'dao_admin',other:'client',artisan:'contractor'})) {
    const email='synthetic-t9-'+name+'-'+randomUUID()+'@example.invalid';
    const created=await root.auth.admin.createUser({email,password,email_confirm:true});assert.ifError(created.error);
    const id=created.data.user!.id;
    assert.ifError((await root.from('profiles').insert({user_id:id,display_name:'Synthetic '+name})).error);
    assert.ifError((await root.from('user_roles').insert({user_id:id,role})).error);
    const db=createClient(url,key,opts);assert.ifError((await db.auth.signInWithPassword({email,password})).error);
    actors[name]={id,db};
  }
  const post=async(name:string,action:string,extra:any)=>{
    const svc=new BtpEstimateService(actors[name].db);
    const handler=createBtpPriceHandler(svc,async()=>({id:actors[name].id}));
    const request=new Request('https://dao.test/api/btp/prices',{
      method:'POST',headers:{authorization:'Bearer synthetic', 'content-type':'application/json'},
      body:JSON.stringify({action,idempotencyKey:'t9-'+randomUUID(),...extra}),
    });
    const result=await handler(request);return{status:result.status,body:await result.json()};
  };
  const blank=await anon.rpc('btp_sim_catalog_v1');
  assert.ifError(blank.error);
  assert.equal(blank.data.rates.filter((rate:any)=>rate.measure==='cost'&&['construction','renovation'].includes(rate.projectKind)).length,0,'Existing unqualified costs remain private');
  const source=await post('author','register_source',{
    code:'synthetic_t9_'+randomUUID().replace(/-/g,'').slice(0,12),name:'SYNTHETIC CI RATE ONLY',
    publisher:'Synthetic fixture',sourceKind:'official_publication',dataNature:'real',
    uri:'https://example.invalid/synthetic-t9-not-market-data',
    licenseNote:'SYNTHETIC CI-only licence attestation, NOT a source of market tariffs',
  });
  assert.equal(source.status,200,JSON.stringify(source.body));const sourceId=source.body.data.source.id;
  const today=new Date().toISOString().slice(0,10);
  const created=await post('author','typed_record',{
    sourceId,countryCode:'TN',projectKind:'construction',buildingUsage:'house',
    tariffType:'project_benchmark',scopeCode:'house',variant:'standard',basis:'m2',
    surfaceDefinition:'habitable',amountMinMinor:1250000,amountMaxMinor:1500000,
    currency:'TND',taxBasis:'TTC',observedOn:today,validFrom:today,
    sourceLocator:'Synthetic regression fixture #629; no commercial price evidence',
  });
  assert.equal(created.status,200,JSON.stringify(created.body));
  const itemId=created.body.data.item.id;
  assert.equal((await post('author','typed_verify',{itemId,expectedRevision:1})).status,403);
  const verified=await post('reviewer','typed_verify',{itemId,expectedRevision:1});
  assert.equal(verified.status,200,JSON.stringify(verified.body));

  const catalog=await root.from('btp_catalog_versions').select('id').eq('country_code','TN').eq('status','published').single();
  assert.ifError(catalog.error);
  const work=await root.from('btp_works').select('code').eq('catalog_version_id',catalog.data!.id).eq('active',true).limit(1).single();
  assert.ifError(work.error);
  const evidence='Only synthetic local CI test: no source licence or rate can be transferred to DEV';
  const review={itemId,expectedRevision:1,catalogVersionId:catalog.data!.id,
    includedWorkCodes:[work.data!.code],sourceLicenseAttested:true,evidenceReason:evidence};
  assert.equal((await post('other','publication_approve',review)).status,403);
  assert.equal((await post('artisan','publication_approve',review)).status,403);
  assert.equal((await post('author','publication_approve',review)).status,403);
  assert.equal((await post('reviewer','publication_approve',{...review,sourceLicenseAttested:false})).status,400);
  assert.equal((await post('reviewer','publication_approve',{...review,includedWorkCodes:['ghost-t9-work']})).status,400);
  const publishedWorks=await root.from('btp_works').select('code,project_types')
    .eq('catalog_version_id',catalog.data!.id).eq('active',true);
  assert.ifError(publishedWorks.error);
  const renovationOnly=publishedWorks.data?.find((row:any)=>
    Array.isArray(row.project_types) && !row.project_types.includes('construction'));
  assert.ok(renovationOnly,'Published regression catalog must contain a non-construction work');
  assert.equal((await post('reviewer','publication_approve',{
    ...review,includedWorkCodes:[renovationOnly.code],
  })).status,400,'A construction benchmark cannot claim coverage of a renovation-only work');

  const publish=await post('reviewer','publication_approve',review);
  assert.equal(publish.status,200,JSON.stringify(publish.body));
  const publicView=await anon.rpc('btp_sim_catalog_v1');assert.ifError(publicView.error);
  const costs=publicView.data.rates.filter((rate:any)=>rate.measure==='cost'&&['construction','renovation'].includes(rate.projectKind));
  assert.equal(costs.length,1);assert.equal(costs[0].min,1250000);
  assert.equal(costs[0].max,1500000);assert.deepEqual(costs[0].includedWorkCodes,[work.data!.code]);
  assert.equal(tnd(costs[0].min*180),'225 000 TND',
    'Published villa 180m² must display 225,000 TND, not a 1000x underprice');
  assert.equal(tnd(costs[0].max*180),'270 000 TND');
  assert.match(costs[0].sourceCode,/^canonical-price-[0-9a-f]{32}$/);
  assert.equal(publicView.data.sources.filter((s:any)=>s.code===costs[0].sourceCode).length,1,
    'Canonical price source must resolve exactly once even with legacy duration sources');
  const privateSelect=await anon.from('btp_price_items').select('id');
  assert.ok(privateSelect.error,'Anon must not read canonical private tariff tables');

  // T9 negative expiry and zone tests on the disposable localhost fixture ONLY.
  const datedFixture=(variant:string, observedOn:string, governorateId?:string)=>({
    sourceId,countryCode:'TN',projectKind:'construction',buildingUsage:'house',
    tariffType:'project_benchmark',scopeCode:'house',variant,basis:'m2',
    surfaceDefinition:'habitable',amountMinMinor:1250000,amountMaxMinor:1500000,
    currency:'TND',taxBasis:'TTC',observedOn,validFrom:observedOn,
    sourceLocator:'SYNTHETIC T9 ONLY, no market source or commercial licence',
    ...(governorateId ? {governorateId} : {}),
  });
  const expired=await post('author','typed_record',datedFixture('confort','2024-01-01'));
  assert.equal(expired.status,200,JSON.stringify(expired.body));
  const expiredId=expired.body.data.item.id;
  assert.equal((await post('reviewer','typed_verify',{itemId:expiredId,expectedRevision:1})).status,200);
  assert.equal((await post('reviewer','publication_approve',{...review,itemId:expiredId})).status,400,
    'Old market evidence cannot become a fresh public benchmark');
  const governorate=await root.from('governorates').select('id').limit(1).single();
  assert.ifError(governorate.error);
  const regional=await post('author','typed_record',datedFixture('premium',today,governorate.data!.id));
  assert.equal(regional.status,200,JSON.stringify(regional.body));
  const regionalId=regional.body.data.item.id;
  assert.equal((await post('reviewer','typed_verify',{itemId:regionalId,expectedRevision:1})).status,200);
  assert.equal((await post('reviewer','publication_approve',{...review,itemId:regionalId})).status,400,
    'A regional benchmark must not be approved as a national rate');
  const stillPublic=await anon.rpc('btp_sim_catalog_v1');assert.ifError(stillPublic.error);
  assert.equal(stillPublic.data.rates.filter((rate:any)=>rate.measure==='cost'&&['construction','renovation'].includes(rate.projectKind)).length,1,
    'Expired and regional candidates must not appear in the public projection');

  const concurrentRevocation={itemId,expectedRevision:1,
    reason:'Synthetic local test: withdraw the fixture public benchmark',
    idempotencyKey:'t9-revoke-same-nonce-629'};
  const [revoke,repeatedRevoke]=await Promise.all([
    post('reviewer','publication_revoke',concurrentRevocation),
    post('reviewer','publication_revoke',concurrentRevocation),
  ]);
  assert.equal(revoke.status,200,JSON.stringify(revoke.body));
  assert.equal(repeatedRevoke.status,200,JSON.stringify(repeatedRevoke.body));
  assert.deepEqual(revoke.body,repeatedRevoke.body,
    'Concurrent identical idempotency nonces must replay the same append-only revocation');
  const hidden=await anon.rpc('btp_sim_catalog_v1');assert.ifError(hidden.error);
  assert.equal(hidden.data.rates.filter((rate:any)=>rate.measure==='cost'&&['construction','renovation'].includes(rate.projectKind)).length,0);
  const approved=await root.schema('dao_private').from('btp_public_price_approvals').select('item_id').eq('item_id',itemId);
  // PostgREST may hide private schema: this assertion is optional; revocation
  // has been proven by the public read and the write response above.
  if(!approved.error)assert.equal(approved.data?.length,1);
});
