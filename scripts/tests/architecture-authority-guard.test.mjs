import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {checkAuthorityMap, createdTables,scanNewMigrations,inspectArchitecture,scanNewRuntimeModules,gitSqlBlobSha}
  from '../architecture-authority-guard.mjs';

const map=JSON.parse(fs.readFileSync('docs/architecture/authority-map.json','utf8'));
const baseline=JSON.parse(fs.readFileSync('docs/architecture/dev-migration-equivalences.json','utf8'));
const files=fs.readdirSync('dao-backend/supabase/migrations');
const read=f=>fs.readFileSync('dao-backend/supabase/migrations/'+f,'utf8');

test('core authority concepts have unique owner and canonical entities',()=>{
  assert.equal(checkAuthorityMap(map),true);
  assert.throws(()=>checkAuthorityMap({...map,decisions:[...map.decisions,map.decisions[0]]}));
  assert.throws(()=>checkAuthorityMap({...map,decisions:map.decisions.filter(d=>d.concept!=='pricing.reference')}));
  assert.throws(()=>checkAuthorityMap({...map,decisions:map.decisions.filter(d=>d.concept!=='engineering.qualification')}));
  assert.throws(()=>checkAuthorityMap({...map,protectedNewTablePrefixes:['btp_sim']}));
});
test('engineer qualifications remain separate from project membership and commercial rights',()=>{
  const qualification=map.decisions.find(d=>d.concept==='engineering.qualification');
  const authorization=map.decisions.find(d=>d.concept==='privacy.authorization');
  assert.equal(qualification.owner,664);
  assert.deepEqual(qualification.canonical,[
    'public.engineering_professionals',
    'public.engineering_qualifications',
    'public.engineering_qualification_events'
  ]);
  assert.equal(qualification.writer.includes('engineering_qualification_command'),true);
  assert.equal(qualification.canonical.some(n=>authorization.canonical.includes(n)),false);
  assert.match(qualification.separation,/not a project membership/i);
  assert.match(qualification.separation,/technical mandate/i);
  assert.match(qualification.separation,/commercial data/i);
});

test('existing migration history is treated as legacy, not rewritten',()=>{
  const report=inspectArchitecture(map,files,baseline,read);
  assert.deepEqual(report.violations,[]);
});
test('ARCH-01 blocks identical Supabase migration versions across different workstreams',()=>{
  const a='20261213070000_t5_public_projection.sql';
  const b='20261213070000_legacy_ai_guard.sql';
  const report=inspectArchitecture(map,[...files,a,b],baseline,()=>'' );
  assert.ok(report.violations.some(v=>v.reason==='duplicate Supabase migration version'
    && v.file===b && v.other===a));
  // Keep the synthetic repaired version disjoint from all real migrations, including #635.
  const repaired=inspectArchitecture(map,[...files,a,'20990101070001_legacy_ai_guard.sql'],baseline,()=>'' );
  assert.equal(repaired.violations.some(v=>v.reason==='duplicate Supabase migration version'),false);
});
test('unapproved new table for tariff writer fails',()=>{
  const file='20261214010000_another_price_engine.sql';
  const sql='create table public.btp_price_parallel_engine(id uuid);';
  assert.deepEqual(scanNewMigrations([file],()=>sql,map),[
    {file,table:'btp_price_parallel_engine',reason:'unreviewed canonical table creation'}]);
});
test('public price approval/revocation metadata require exact #629 architecture review',()=>{
  const file='20261213055000_btp_public_canonical_projection_v1.sql';
  const sql=`CREATE TABLE dao_private.btp_public_price_approvals(id uuid);
    CREATE TABLE IF NOT EXISTS dao_private.btp_public_price_revocations(id uuid);`;
  const blocked=scanNewMigrations([file],()=>sql,map);
  assert.deepEqual(blocked.map(v=>v.table),
    ['btp_public_price_approvals','btp_public_price_revocations']);
  assert.ok(blocked.every(v=>v.reason==='unreviewed canonical table creation'));
  // An unrelated #631 review cannot exempt both tables or any other migration.
  const gitBlob=gitSqlBlobSha(sql);
  const allowed={...map,approvedExceptions:[
    {file,table:'btp_public_price_approvals',issue:629,reviewed:true,gitBlob},
  ]};
  assert.deepEqual(scanNewMigrations([file],()=>sql,allowed).map(v=>v.table),
    ['btp_public_price_revocations']);
  assert.deepEqual(scanNewMigrations([file],()=>sql,{...map,approvedExceptions:[
    {file,table:'btp_public_price_approvals',issue:629,reviewed:true,gitBlob},
    {file,table:'btp_public_price_revocations',issue:629,reviewed:true,gitBlob},
  ]}),[]);
});
test('unapproved second takeoff engine or scope collection fails',()=>{
  const file='20261214020000_new_scope.sql';
  const result=scanNewMigrations([file],()=>`
    create table public.btp_takeoff_results(id uuid);
    create table public.project_work_item_mirror(id uuid);
  `,map);
  assert.deepEqual(result.map(x=>x.table),['btp_takeoff_results','project_work_item_mirror']);
});
test('a new migration cannot DROP/CREATE an already canonical price table unnoticed',()=>{
  const file='20261214033333_bad_recreate.sql';
  const sql='DROP TABLE public.btp_price_items; CREATE TABLE IF NOT EXISTS public.btp_price_items (id uuid);';
  assert.deepEqual(scanNewMigrations([file],()=>sql,map),[
    {file,table:'btp_price_items',reason:'unreviewed canonical table creation'}
  ]);
  assert.equal(scanNewMigrations([file],()=>sql,{
    ...map,approvedExceptions:[{file,table:'btp_price_items',issue:629,reviewed:false}]
  }).length,1);
});

test('legitimate new columns, indexes and unrelated tables are permitted',()=>{
  const file='20261214030000_extend_contract.sql';
  assert.deepEqual(scanNewMigrations([file],()=>`
    -- create table public.btp_price_duplicate(id uuid);
    /* CREATE TABLE public.btp_sim_bad (id uuid); */
    alter table public.btp_price_items add column if not exists note text;
    create index if not exists ix_price_active on public.btp_price_items(status);
    create table public.support_sync_state(id uuid);
  `,map),[]);
});
test('reviewed exception needs exact file, table, owner issue and reviewed marker',()=>{
  const file='20261214050000_explicit_review.sql';
  const exception={file,table:'btp_price_secondary_bridge',issue:631,reviewed:true,
    gitBlob:gitSqlBlobSha('CREATE TABLE public.btp_price_secondary_bridge (id uuid);')};
  const sql='CREATE TABLE public.btp_price_secondary_bridge (id uuid);';
  assert.equal(scanNewMigrations([file],()=>sql,{...map,approvedExceptions:[exception]}).length,0);
  assert.equal(scanNewMigrations([file],()=>sql,{...map,approvedExceptions:[{...exception,reviewed:false}]}).length,1);
});
test('reviewed SQL exceptions are pinned to the exact Git blob, not only the filename',()=>{
  const file='20261214050000_explicit_review.sql';
  const sql='create table dao_private.btp_public_price_approvals (id uuid);';
  const e={file,table:'btp_public_price_approvals',issue:629,reviewed:true,
    gitBlob:gitSqlBlobSha(sql)};
  assert.deepEqual(scanNewMigrations([file],()=>sql,{...map,approvedExceptions:[e]}),[]);
  assert.equal(scanNewMigrations([file],()=>sql+' -- later unreviewed content',
    {...map,approvedExceptions:[e]}).length,1);
  assert.equal(scanNewMigrations([file],()=>sql,{...map,approvedExceptions:[
    {...e,gitBlob:'0'.repeat(40)}]}).length,1);
  assert.equal(scanNewMigrations([file],()=>sql,{...map,approvedExceptions:[
    {...e,reviewed:false}]}).length,1);
});

test('table extraction supports case and optional IF NOT EXISTS',()=>{
  assert.deepEqual(createdTables('CREATE TABLE IF NOT EXISTS public.btp_price_rogue (id uuid);'),['btp_price_rogue']);
});

test('unreviewed new business engine module is rejected even with no new SQL table',()=>{
  const existing=map.baselineRuntimeModules[0];
  const newPath='dao-backend/src/simulator/new-independent-cost-engine.ts';
  assert.deepEqual(scanNewRuntimeModules([existing,newPath,'dao-frontend/components/Foo.tsx'],map),
    [{file:newPath,reason:'unreviewed new business engine module'}]);
});
test('new business module requires a narrowly reviewed architecture exception',()=>{
  const newPath='dao-backend/src/btp-estimate/legitimate-helper.ts';
  const base=scanNewRuntimeModules([newPath],map);
  assert.equal(base.length,1);
  const allow={...map,approvedNewRuntimeModules:[{path:newPath,issue:629,reviewed:true}]};
  assert.deepEqual(scanNewRuntimeModules([newPath],allow),[]);
  assert.equal(scanNewRuntimeModules([newPath],{
    ...map,approvedNewRuntimeModules:[{path:newPath,issue:629,reviewed:false}]
  }).length,1);
});
