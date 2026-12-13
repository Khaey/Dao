import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

test('engineering qualifications remain private and require an explicit admin review', async () => {
  const db = new PGlite();
  test.after(() => db.close());
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;
    create schema storage;create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;grant usage on schema storage to anon,authenticated;
    grant select,insert,update,delete on storage.objects to anon,authenticated;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);`);
  const directory = resolve('supabase/migrations');
  for (const file of readdirSync(directory).filter(x => x.endsWith('.sql')
    && !x.startsWith('20261028000000_provider_secret_vault_bridge')
    && !x.startsWith('20261028100000_provider_connection_secret_binding')).sort()) {
    await db.exec(readFileSync(resolve(directory,file),'utf8'));
  }
  const owner=randomUUID(), outsider=randomUUID(), admin=randomUUID();
  for (const id of [owner,outsider,admin]) {
    await db.query('insert into auth.users(id,email) values($1,$2)',[id,`${id}@example.invalid`]);
  }
  await db.query("insert into public.user_roles(user_id,role) values($1,'dao_admin')",[admin]);
  async function as<T>(id:string,fn:()=>Promise<T>) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
    await db.exec('set role authenticated');
    try { return await fn(); }
    finally { await db.exec("reset role;select set_config('request.jwt.claim.sub','',false)"); }
  }
  const declare = (user:string,label:string) => db.query<{engineering_qualification_command:string}>(
    "select public.engineering_qualification_command('declare',$1,'architecture',$2)",[user,label]);
  const id=(await as(owner,()=>declare(owner,'Architecte déclaré'))).rows[0].engineering_qualification_command;
  await as(outsider,async()=>{
    assert.equal((await db.query('select * from public.engineering_qualifications')).rows.length,0);
    await assert.rejects(declare(owner,'Intrusion'),{code:'42501'});
    await assert.rejects(db.query("select public.engineering_qualification_command('verify',$1,'architecture',p_review_note=>'fake')",[owner]),{code:'42501'});
  });
  await as(owner,async()=>{
    assert.equal((await db.query<{review_status:string}>('select review_status from public.engineering_qualifications where id=$1',[id])).rows[0].review_status,'declared');
    await assert.rejects(db.query("update public.engineering_qualifications set review_status='verified' where id=$1",[id]),{code:'42501'});
    await assert.rejects(db.query("select public.engineering_qualification_command('verify',$1,'architecture',p_review_note=>'fake')",[owner]),{code:'42501'});
  });
  await as(admin,async()=>{
    await assert.rejects(db.query("select public.engineering_qualification_command('verify',$1,'architecture')",[owner]),{code:'22023'});
    await db.query("select public.engineering_qualification_command('verify',$1,'architecture',p_review_note=>'Dossier contrôlé')",[owner]);
  });
  await as(owner,async()=>{
    assert.equal((await db.query<{review_status:string}>('select review_status from public.engineering_qualifications where id=$1',[id])).rows[0].review_status,'verified');
    await declare(owner,'Nouvelle déclaration');
    assert.equal((await db.query<{review_status:string}>('select review_status from public.engineering_qualifications where id=$1',[id])).rows[0].review_status,'declared');
    assert.deepEqual((await db.query('select action from public.engineering_qualification_events where qualification_id=$1 order by occurred_at,id',[id])).rows.map((r:any)=>r.action),['declared','verified','declared']);
  });
});
