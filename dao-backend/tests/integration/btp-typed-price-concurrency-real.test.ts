import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// Disposable local Supabase with real Auth JWT only; never run against shared DEV.
test('#629 T3b same actor+nonce concurrently creates exactly one canonical price', async () => {
  const url=process.env.DAO_SUPABASE_URL!;
  assert.equal(url,'http://127.0.0.1:54321','Synthetic concurrency fixture must stay local');
  const publicKey=process.env.DAO_SUPABASE_PUBLISHABLE_KEY!;
  const secret=process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.ok(publicKey && secret);
  const opts={auth:{persistSession:false,autoRefreshToken:false}};
  const root=createClient(url,secret,opts);
  const nonce=randomUUID().replace(/-/g,'');
  const email='synthetic-typed-race-'+nonce+'@example.invalid';
  const password='T3b!'+randomUUID();
  const created=await root.auth.admin.createUser({email,password,email_confirm:true});
  assert.ifError(created.error);
  const userId=created.data.user!.id;
  assert.ifError((await root.from('profiles').insert({
    user_id:userId,display_name:'Synthetic T3b concurrency',
  })).error);
  assert.ifError((await root.from('user_roles').insert({user_id:userId,role:'dao_admin'})).error);
  const sourceId=randomUUID();
  assert.ifError((await root.from('btp_price_sources').insert({
    id:sourceId,code:'synthetic_t3b_'+nonce.slice(0,16),
    name:'SYNTHETIC local-only source',publisher:'CI fixture',
    source_kind:'official_publication',data_nature:'fictitious_test',
    uri:'https://example.invalid/t3b-concurrency',
    license_note:'LOCAL FIXTURE ONLY; no market source or commercial licence',
    created_by:userId,
  })).error);
  const db=createClient(url,publicKey,opts);
  assert.ifError((await db.auth.signInWithPassword({email,password})).error);
  const today=new Date().toISOString().slice(0,10);
  const input={
    sourceId,countryCode:'TN',projectKind:'construction',
    buildingUsage:'house',tariffType:'project_benchmark',
    scopeCode:'test_idempotency_629',variant:'standard',basis:'m2',
    surfaceDefinition:'habitable',observedOn:today,validFrom:today,
    amountMinMinor:1250000,amountMaxMinor:1500000,currency:'TND',
    taxBasis:'TTC',sourceLocator:'SYNTHETIC local fixture, no real public rate',
  };
  const idempotencyKey='typed-t3b-race-'+nonce;
  const call=(value:typeof input)=>db.rpc('btp_price_typed_command_v1',{
    p_action:'record',p_input:value,p_idempotency_key:idempotencyKey,
  });
  const [first,second]=await Promise.all([call(input),call(input)]);
  assert.ifError(first.error);assert.ifError(second.error);
  assert.equal(first.data.item.id,second.data.item.id,'Concurrent retries must replay same item');
  assert.equal(first.data.item.currentRevision,1);
  assert.deepEqual(first.data,second.data,'Second call must replay the exact first receipt');
  const items=await root.from('btp_price_items').select('id')
    .eq('id',first.data.item.id);
  assert.ifError(items.error);
  assert.equal(items.data.length,1,'One canonical item, not two competing price engines');
  const mismatch=await call({...input,amountMinMinor:1250001});
  assert.ok(mismatch.error,'Reusing the nonce with altered amount must be refused');
  assert.equal(mismatch.error!.code,'22023');
});
