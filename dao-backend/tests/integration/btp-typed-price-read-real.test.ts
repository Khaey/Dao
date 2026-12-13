import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// #629 T3a: immutable JSON read parity under REAL JWT roles on local, disposable Supabase.
// No price inserted or modified. Requires the published synthetic baseline seed.
test('#629 T3a JWT read: anon denied; Client/Artisan get verified only; Admin gets current and history', async () => {
  const url=process.env.DAO_SUPABASE_URL!,key=process.env.DAO_SUPABASE_PUBLISHABLE_KEY!,secret=process.env.DAO_SUPABASE_SECRET_KEY!;
  assert.equal(url,'http://127.0.0.1:54321','Never run JWT role fixtures against shared DEV or PROD');
  assert.ok(key);assert.ok(secret);
  const opts={auth:{persistSession:false,autoRefreshToken:false}};
  const root=createClient(url,secret,opts);const anon=createClient(url,key,opts);
  const password='T3a!'+randomUUID();
  const accounts:Record<string,{id:string,db:any}>={};
  for(const [name,role] of Object.entries({clientA:'client',clientB:'client',artisan:'contractor',staff:'dao_admin'})){
    const email='t3a-'+name+'-'+randomUUID()+'@example.invalid';
    const created=await root.auth.admin.createUser({email,password,email_confirm:true});assert.ifError(created.error);
    const id=created.data.user!.id;
    assert.ifError((await root.from('profiles').insert({user_id:id,display_name:'T3a synthetic '+name})).error);
    assert.ifError((await root.from('user_roles').insert({user_id:id,role})).error);
    const db=createClient(url,key,opts);
    assert.ifError((await db.auth.signInWithPassword({email,password})).error);
    accounts[name]={id,db};
  }
  const rejected=await anon.rpc('btp_price_list_v1',{p_project_id:null});
  assert.ok(rejected.error,'anon must not read the canonical authenticated registry');
  const read=async(name:string)=>{
    const r=await accounts[name].db.rpc('btp_price_list_v1',{p_project_id:null});
    assert.ifError(r.error);assert.ok(r.data && Array.isArray(r.data.items));return r.data;
  };
  const clients=await Promise.all(['clientA','clientB','artisan'].map(read));
  const admin=await read('staff');
  assert.equal(admin.canManage,true);assert.equal(admin.canVerify,true);
  for(const [index,view] of clients.entries()){
    assert.equal(view.canManage,false,'Client/Artisan cannot administer prices');
    assert.equal(view.canVerify,false);
    assert.ok(view.items.every((item:any)=>item.priceKind==='observed'&&item.verifiedRevision!==null));
    assert.ok(view.items.every((item:any)=>item.current===null && item.events===null),
      'No pending current value or audit actor list for a non-staff reader');
    const baseline=view.items.filter((item:any)=>item.tariffType==='work_unit');
    assert.ok(baseline.length>=1,'Work-unit history is preserved in the fresh seed');
    assert.ok(baseline.every((item:any)=>item.workId && item.workCode && item.unitCode));
    if(index) assert.deepEqual(view.items.map((item:any)=>item.id).sort(),clients[0].items.map((item:any)=>item.id).sort(),
      'Unscoped verified reference tariffs must match across Client/Artisan roles');
  }
  const ids=new Set(admin.items.map((item:any)=>item.id));
  for(const item of clients[0].items) assert.ok(ids.has(item.id),'Admin sees verified objects');
  assert.ok(admin.items.some((item:any)=>item.tariffType==='work_unit'&&item.current && Array.isArray(item.events)),
    'Staff retains work-unit current revision and append-only history');
  // Existing btp_price_items_read RLS intentionally exposes verified observed
  // rows to authenticated roles. Assert RLS filtering, not imaginary no-SELECT ACL.
  for(const name of ['clientA','clientB','artisan']){
    const direct=await accounts[name].db.from('btp_price_items')
      .select('id,price_kind,status,verified_revision,current_revision');
    assert.ifError(direct.error);
    assert.ok(direct.data!.every((item:any)=>item.price_kind==='observed' &&
      item.verified_revision!==null && item.status!=='retired'),
      'Authenticated direct SELECT is RLS-scoped to verified, non-retired observed references');
    assert.deepEqual(direct.data!.map((item:any)=>item.id).sort(),
      clients[0].items.map((item:any)=>item.id).sort(),
      'No pending, private or foreign canonical tariff identity may escape RLS');
    const write=await accounts[name].db.from('btp_price_items')
      .update({status:'retired'}).eq('id',direct.data![0]?.id ?? randomUUID()).select('id');
    assert.ok(write.error || !write.data?.length,'Authenticated non-staff cannot retire canonical items directly');
  }
  const anonymousTable=await anon.from('btp_price_items').select('id').limit(1);
  assert.ok(anonymousTable.error || !anonymousTable.data?.length,'Anon cannot read canonical tariff items');
});
