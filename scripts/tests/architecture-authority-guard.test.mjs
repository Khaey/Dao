import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {checkAuthorityMap, createdTables,scanNewMigrations,inspectArchitecture}
  from '../architecture-authority-guard.mjs';

const map=JSON.parse(fs.readFileSync('docs/architecture/authority-map.json','utf8'));
const baseline=JSON.parse(fs.readFileSync('docs/architecture/dev-migration-equivalences.json','utf8'));
const files=fs.readdirSync('dao-backend/supabase/migrations');
const read=f=>fs.readFileSync('dao-backend/supabase/migrations/'+f,'utf8');

test('core authority concepts have unique owner and canonical entities',()=>{
  assert.equal(checkAuthorityMap(map),true);
  assert.throws(()=>checkAuthorityMap({...map,decisions:[...map.decisions,map.decisions[0]]}));
  assert.throws(()=>checkAuthorityMap({...map,decisions:map.decisions.filter(d=>d.concept!=='pricing.reference')}));
  assert.throws(()=>checkAuthorityMap({...map,protectedNewTablePrefixes:['btp_sim']}));
});
test('existing migration history is treated as legacy, not rewritten',()=>{
  const report=inspectArchitecture(map,files,baseline,read);
  assert.deepEqual(report.newMigrations,[]);
  assert.deepEqual(report.violations,[]);
});
test('unapproved new table for tariff writer fails',()=>{
  const file='20261214010000_another_price_engine.sql';
  const sql='create table public.btp_price_parallel_engine(id uuid);';
  assert.deepEqual(scanNewMigrations([file],()=>sql,map),[
    {file,table:'btp_price_parallel_engine',reason:'unreviewed alternate canonical table'}]);
});
test('unapproved second takeoff engine or scope collection fails',()=>{
  const file='20261214020000_new_scope.sql';
  const result=scanNewMigrations([file],()=>`
    create table public.btp_takeoff_results(id uuid);
    create table public.project_work_item_mirror(id uuid);
  `,map);
  assert.deepEqual(result.map(x=>x.table),['btp_takeoff_results','project_work_item_mirror']);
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
  const exception={file,table:'btp_price_secondary_bridge',issue:631,reviewed:true};
  const sql='CREATE TABLE public.btp_price_secondary_bridge (id uuid);';
  assert.equal(scanNewMigrations([file],()=>sql,{...map,approvedExceptions:[exception]}).length,0);
  assert.equal(scanNewMigrations([file],()=>sql,{...map,approvedExceptions:[{...exception,reviewed:false}]}).length,1);
});
test('table extraction supports case and optional IF NOT EXISTS',()=>{
  assert.deepEqual(createdTables('CREATE TABLE IF NOT EXISTS public.btp_price_rogue (id uuid);'),['btp_price_rogue']);
});
