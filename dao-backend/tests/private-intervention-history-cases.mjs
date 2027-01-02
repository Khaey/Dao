import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
const sql = async q => db.exec(q);
try {
  await sql(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema dao_private;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('test.actor',true),'')::uuid$$;
    create table public.projects(id uuid primary key, status text, project_stage text);
    create table public.trades(id uuid primary key, active boolean);
    create table public.project_requests(id uuid primary key default gen_random_uuid(),project_id uuid,consultation_intent text);
    create table public.project_request_versions(request_id uuid,project_id uuid,version_no int,trade_id uuid,title text,scope text,budget_millimes bigint);
    create table dao_private.existing_team_v2_artisans(id uuid primary key,project_id uuid,display_name text);
    create table dao_private.existing_team_v2_lots(request_id uuid,project_id uuid,artisan_id uuid,draft_key uuid,position int);
    create function dao_private.audit_business(uuid,text,text,uuid,jsonb) returns void language sql as $$select$$;
    insert into public.trades values ('60000000-0000-4000-8000-000000000001',true);
    create table public.award_items(id uuid primary key, project_id uuid, request_id uuid,
      active boolean, agreed_millimes bigint, created_at timestamptz default now());
    create table public.site_log_events(id uuid primary key, award_item_id uuid, event_kind text);
    create function dao_private.account_active(uuid) returns boolean language sql as $$select $1 is not null$$;
    create function dao_private.owner(uuid) returns boolean language sql as
      $$select auth.uid()='10000000-0000-4000-8000-000000000001'::uuid$$;
    create function dao_private.is_existing_team_v2(uuid) returns boolean language sql as $$select true$$;
    create function dao_private.lot_money_summary(uuid) returns jsonb language sql as
      $$select '{"confirmedMillimes":"13000000"}'::jsonb$$;
    insert into auth.users values ('10000000-0000-4000-8000-000000000001');
    insert into projects values ('20000000-0000-4000-8000-000000000001','open','in_progress');
    insert into award_items(id,project_id,request_id,active,agreed_millimes) values
      ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',
       '40000000-0000-4000-8000-000000000001',true,10000000);
  `);
  await sql(await readFile(new URL('../supabase/migrations/20270102170200_private_intervention_history_v1.sql', import.meta.url),'utf8'));
  const read = "select public.private_interventions_v1('20000000-0000-4000-8000-000000000001')";
  const write = "select public.interrupt_private_intervention_v1('30000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','Litige')";
  await assert.rejects(() => sql(read));
  await sql("set test.actor='10000000-0000-4000-8000-000000000001'");
  await sql("insert into public.site_log_events values ('a0000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','progress')");
  await sql(write); await sql(write);
  const add = "select public.add_private_active_lot_v1('20000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','Électricité','Tableau','Artisan C')";
  await sql(add); await sql(add);
  assert.equal((await db.query('select * from public.project_requests')).rows.length,1);
  assert.equal((await db.query('select * from public.project_requests')).rows[0].consultation_intent,'private');
  await assert.rejects(() => sql(add.replace('Tableau','Autre')));

  assert.equal((await db.query('select active from award_items')).rows[0].active,true);
  const prepareOverlap = "select public.prepare_private_replacement_v1('30000000-0000-4000-8000-000000000001','80000000-0000-4000-8000-000000000001','Initial',4500000,'Artisan B')";
  await sql(prepareOverlap); await sql(prepareOverlap);
  await sql(`insert into public.project_request_versions values
    ('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',1,
     '60000000-0000-4000-8000-000000000001','Maçonnerie','Initial',10000000);`);
  const overlapDraft = (await db.query(read)).rows[0].private_interventions_v1[0].proposal;
  const overlapRelease = "select public.release_private_replacement_v1('" + overlapDraft.id + "')";
  await assert.rejects(() => sql(overlapRelease));
  const prepare = "select public.prepare_private_replacement_v1('30000000-0000-4000-8000-000000000001','80000000-0000-4000-8000-000000000002','Travaux restants',4500000,'Artisan B')";
  await sql(prepare); await sql(prepare);
  const draft = (await db.query(read)).rows[0].private_interventions_v1[0].proposal;
  assert.equal(draft.artisanName,'Artisan B'); assert.equal(draft.proposedMillimes,'4500000');
  await assert.rejects(() => sql(prepare.replace('4500000','4600000')));
  const release = "select public.release_private_replacement_v1('" + draft.id + "')";
  await sql(release); await sql(release);
  const links = (await db.query('select * from dao_private.private_replacement_releases')).rows;
  assert.equal(links.length,1);
  assert.equal((await db.query('select * from public.project_requests')).rows.length,2);
  await assert.rejects(() => sql("insert into public.site_log_events values (gen_random_uuid(),'30000000-0000-4000-8000-000000000001','progress')"));
  await assert.rejects(() => sql(prepare.replace('80000000','90000000')));

  const rows = (await db.query('select * from dao_private.private_intervention_interruptions')).rows;
  assert.equal(rows.length,1);
  const item = (await db.query('select * from award_items')).rows[0];
  assert.equal(item.active,true); assert.equal(String(item.agreed_millimes),'10000000');
  const result = (await db.query(read)).rows[0].private_interventions_v1;
  assert.equal(result[0].interruption.reason,'Litige');
  await assert.rejects(() => sql(write.replace('Litige','Autre')));
  await sql("set test.actor='10000000-0000-4000-8000-000000000002'");
  await assert.rejects(() => sql(read)); await assert.rejects(() => sql(write)); await assert.rejects(() => sql(add)); await assert.rejects(() => sql(prepare)); await assert.rejects(() => sql(release));
  console.log('Interruption privée · lecture, refus tiers, idempotence et engagement préservé PASS');
} finally { await db.close(); }
