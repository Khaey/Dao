import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compareMigrationParity, validateTarget, checkSemanticContract,
  verifyReadOnlyEvidence, gitBlobHash,
  checkPublicSimulatorCatalog, probePublicSimulator,
  classifyReadOnlyProbeFailure, parityPhase, finalizeParityReport } from '../dev-migration-parity.mjs';

const root='dao-backend/supabase/migrations/';
const manifest=JSON.parse(fs.readFileSync('docs/architecture/dev-migration-equivalences.json','utf8'));
const files=manifest.entries.map(e=>e.file);
const db=[...manifest.entries.flatMap(e=>e.dev),...manifest.ledgerOnly];
const read=file=>fs.readFileSync(root+file);
const sampleContract={
  t1PublicCostsHidden:true,t1PublicDurationsRetained:true,t1AnonCanExecute:true,
  t1AnonCannotReadPriceTables:true,t2TariffType:true,t2ParentGuard:true,
  t2ParentUpdateGuard:true,t2IdentityCheck:true,t2TypeForeignKey:true,
  t2RevisionTypeForeignKey:true,
  probeReadOnlyTransaction:true,probeLeastPrivilegeLogin:true,
};

test('237 Git migrations map to audited 273 DEV rows; historical blobs pinned',()=>{
  const result=compareMigrationParity(files,db,manifest,read);
  assert.equal(result.pass,true,JSON.stringify(result));
  assert.equal(result.gitCount,237);
  assert.equal(result.devCount,273);
  assert.equal(manifest.ledgerOnly.length,3);
  assert.equal(manifest.entries.filter(e=>e.dev.length>1).length,18);
  const a=manifest.entries.find(e=>e.file.startsWith('20261213020000_'));
  const b=manifest.entries.find(e=>e.file.startsWith('20261213030000_'));
  assert.equal(a.dev[0].version,'20261213025923');
  assert.equal(b.dev[0].version,'20261213025959');
  const t3a=manifest.entries.find(e=>e.file==='20261213040000_btp_price_typed_reads_v1.sql');
  assert.equal(t3a.gitBlob,'19e3b18d21fef70fe47adb5bce8eddc07c2aafe6');
  assert.deepEqual(t3a.dev,[{version:'20261213064546',name:'btp_price_typed_reads_v1_20261213040000'}]);
  assert.equal(t3a.provenance,'named-replay:#629');
  const t3b=manifest.entries.find(e=>e.file==='20261213050000_btp_price_typed_command_v1.sql');
  assert.equal(t3b.gitBlob,'dc50b77ee766b58714f27d058519cf7904069f6f');
  assert.deepEqual(t3b.dev,[{version:'20261213074538',name:'btp_price_typed_command_v1_20261213050000'}]);
  assert.equal(t3b.provenance,'named-replay:#629');
  const mapped=[
    ['20261213081000_engineering_mandates_v1.sql','e1c2a1311d76c7894b31b708e6c8ac26dca44268','20261213153229','engineering_mandates_v1_20261213081000','named-replay:#664'],
    ['20261213082000_engineering_directory_v1.sql','d8d9c37ecac754c77a3c1df984cc947901f4b50d','20261213153235','engineering_directory_v1_20261213082000','named-replay:#664'],
    ['20261213083000_engineering_scope_read_v1.sql','21ea0641f736f7577a6223b15f51bb499f2f39e7','20261213153240','engineering_scope_read_v1_20261213083000','named-replay:#664'],
    ['20261213084000_engineering_studies_v1.sql','ba2f294322ec564da5e9bbf75adfea6de8f3e2a2','20261213193824','engineering_studies_v1_20261213084000','named-replay:#664'],
    ['20261213084500_engineering_study_documents_v1.sql','85cc86bba2559f8b54cb96a9ffeea9ff5c012864','20261214055559','engineering_study_documents_v1_20261213084500','named-replay:#664'],
    ['20261213085000_engineering_study_review_v1.sql','8eeca33d092e454399ecb59647c20c0847eea621','20261214061516','engineering_study_review_v1_20261213085000','named-replay:#664'],
    ['20261213091000_engineering_checklists_v1.sql','de779ac79c5a6de7a8dbaef397d1904f9a1d2def','20261214135856','engineering_checklists_v1_20261213091000','named-replay:#664'],
    ['20261213213000_engineering_inspections_v1.sql','e738238062342c352787597bd6b553913e55d1a1','20261214143906','engineering_inspections_v1_20261213213000','named-replay:#664'],
    ['20261213214000_engineering_inspection_reserve_links_v1.sql','fa8819dfdb1fc06845eace0fd53380edcbe0bf82','20261214165000','engineering_inspection_reserve_links_v1_20261213214000','named-replay:#664'],
    ['20261215120000_project_report_shares_v1.sql','f5bf89dca9ab3eef6f88c9220232b37796075d5a','20261215112848','project_report_shares_v1_20261215120000','named-replay:#619'],
    ['20261215180000_project_report_shares_recipients_v1.sql','342e2cc8e789eedb3abe1d3a20090492caf9e354','20261215121933','project_report_shares_recipients_v1_20261215180000','named-replay:#619'],
    ['20261213231000_engineering_coordination_mandates_v1.sql','7c2d8c040977ebc47c4d2218de6fd437e02688ce','20261214111810','engineering_coordination_mandates_v1_20261213231000','named-replay:#664'],
    ['20261213060000_simulator_claim_provenance_v1.sql','09f338c392210a60b98dadefd2473d86a1a1ed15','20261213081232','simulator_claim_provenance_v1_20261213060000','named-replay:#629'],
    ['20261213080000_engineering_professional_qualifications.sql','d7a54da5cbbcbe80d532b80e5569aaa5cca90c23','20261213080147','engineering_professional_qualifications_20261213080000','named-replay:#664'],
    ['20261213110000_legacy_ai_lot_scope_guard_v1.sql','d29114e09fdc9ef1007cc3302644e9e9bdf1fc13','20261213081814','legacy_ai_lot_scope_guard_v1_20261213110000','named-replay:#635'],
    ['20261213120000_site_quantity_evidence_links_v1.sql','7a3cdfd3e01c633d8f8173079e934963880a8059','20261213083213','site_quantity_evidence_links_v1_20261213120000','named-replay:#634'],
    ['20261213160000_project_work_items_bulk_v1.sql','85e39b9839818f670ecdfd12aca41162b453908f','20261213120331','project_work_items_bulk_v1_20261213160000','named-replay:#619'],
    ['20261213210000_btp_takeoff_direct_quantity_v1.sql','92f747a8a61468dcde8930e8e1a2c17c1b7126d3','20261213163901','btp_takeoff_direct_quantity_v1_20261213210000','named-replay:#619'],
    ['20261213161500_project_usage_scale_v1.sql','4f665091f82977cdfd0f9c5a004f596b6affa3a5','20261213093007','project_usage_scale_v1_20261213161500','named-replay:#619'],
    ['20261213170000_private_direct_offers_v1.sql','16c3cb93e450407ff4a27f9599c9e5eeb5e6631b','20261213113327','private_direct_offers_v1_20261213170000','named-replay:#619'],
    ['20261213055000_btp_public_canonical_projection_v1.sql','a3aa336b4542a44bc8ac03fa1a9b4bbc885be826','20261213135402','btp_public_canonical_projection_v1_20261213055000','named-replay:#629'],
    ['20261213056000_btp_public_price_review_v1.sql','b877c63624305305a2be60685a6d80b9cc289607','20261213135406','btp_public_price_review_v1_20261213056000','named-replay:#629'],
    ['20261213090000_btp_sim_legacy_cost_writer_guard.sql','6cd6d25ed97316c26cc12203cafb4f0fa04b860b','20261213142534','btp_sim_legacy_cost_writer_guard_20261213090000','named-replay:#629'],
    ['20261213150000_schedule_delay_causes_v1.sql','64f850c5cc84f27d77e82c02df44915003a623cb','20261213142857','schedule_delay_causes_v1_20261213150000','named-replay:#619'],
    ['20261213220000_project_decisions_prices_offers_v1.sql','2ee9d80dc5a48b0c59df356325f03ca50037bd1f','20261213155404','project_decisions_prices_offers_v1_20261213220000','named-replay:#619'],
    ['20261213200000_project_budget_v1.sql','f2fcaba120bbd808ee6390198c2599a1c675e9a7','20261213140401','project_budget_v1_20261213200000','named-replay:#619'],
    ['20261213202000_project_today_v1.sql','4f34c6e50c32f98ac8d5b0f092f4e4e2a130aa7d','20261213141319','project_today_v1_20261213202000','named-replay:#619'],
    ['20261213211000_project_location_links_v1.sql','72cc0591578d4b6010ee67a58d5a2f85205b0fa4','20261213141228','project_location_links_v1_20261213211000','named-replay:#619'],
    ['20261213140000_lot_scope_change_price_v1.sql','fa6afac787951710141e58d4b64c467ed5dbc708','20261213124626','lot_scope_change_price_v1_20261213140000','named-replay:#619'],
    ['20261213180000_project_decisions_v1.sql','2c6a0cefa550c0d25e2f71d6cdb41d67c4bc14b2','20261213124714','project_decisions_v1_20261213180000','named-replay:#619'],
    ['20261213090500_engineering_expert_missions_v1.sql','8287c6ee1c9504398cb0396f155d05f58076460f','20261214130847','engineering_expert_missions_v1_20261213090500','named-replay:#664'],
    ['20261213230000_engineering_study_rfi_v1.sql','f11f340a4e06c953da231725ce89480216b01ff8','20261215031608','engineering_study_rfi_v1','named-replay:#664'],
    ['20261215070000_engineering_notifications_t22.sql','432d51a9367b71566b4edc3866afb0238b026bcc','20261215031736','engineering_notifications_t22','named-replay:#664'],
    ['20261215080000_engineering_followup_t23.sql','41a98a9b736bee0079c744f21d7d26fbe8e0c7e3','20261215031741','engineering_followup_t23','named-replay:#664'],
    ['20261215090000_engineering_followup_context_t21.sql','2f08c2ee427003cb886a1bfd3a70001bd4c330f3','20261215061622','engineering_followup_context_t21','named-replay:#664'],
  ];
  const loc=manifest.entries.find(e=>e.file==='20261213201000_project_locations_v1.sql');
  assert.equal(loc.gitBlob,'f7114ea56703fb129ef7ca5c1175b05a2813836c');
  assert.deepEqual(loc.dev.map(d=>d.version),['20261213130536','20261213130602','20261213130612']);
  assert.equal(loc.provenance,'split-replay:#619');
  const sim=manifest.entries.find(e=>e.file==='20261221030000_btp_sim_building_other_v1.sql');
  assert.equal(sim.gitBlob,'61eeef067f3575cab66c030f9a45016ce056d32c');
  assert.deepEqual(sim.dev.map(d=>d.version),['20261221040449','20261221040526','20261221040528']);
  assert.equal(sim.provenance,'named-replay:#826');
  for (const [file,gitBlob,version,name,provenance] of mapped) {
    const entry=manifest.entries.find(e=>e.file===file);
    assert.ok(entry,file+' unmapped');
    assert.equal(entry.gitBlob,gitBlob);
    assert.deepEqual(entry.dev,[{version,name}]);
    assert.equal(entry.provenance,provenance);
  }
});
test('semantic T1/T2 contracts must be proved, not inferred from ledger',()=>{
  const yes=verifyReadOnlyEvidence({ledger:db,contract:sampleContract},manifest,files,read);
  assert.equal(yes.verdict,'PASS_PARITY');
  const no=verifyReadOnlyEvidence({ledger:db,contract:{...sampleContract,t1PublicCostsHidden:false}},manifest,files,read);
  assert.equal(no.verdict,'CONTRACT_MISMATCH');
  assert.deepEqual(no.contract.failed,['t1PublicCostsHidden']);
  const noTrigger=checkSemanticContract({...sampleContract,t2ParentGuard:false});
  assert.equal(noTrigger.pass,false);
  for(const key of ['probeReadOnlyTransaction','probeLeastPrivilegeLogin']){
    const check=checkSemanticContract({...sampleContract,[key]:false});
    assert.equal(check.pass,false);
    assert.deepEqual(check.failed,[key]);
  }
});
test('one truly missing mapped migration fails closed',()=>{
  const candidate=db.find(d=>d.name.includes('simulator_unqualified_cost_containment'));
  const result=compareMigrationParity(files,db.filter(d=>d.version!==candidate.version),manifest,read);
  assert.equal(result.pass,false);
  assert.equal(result.missing.some(x=>x.version===candidate.version),true);
});
test('unexpected row or name changed, even for historical remap, is forbidden',()=>{
  const extra={version:'20261214010000',name:'unapproved_new_migration'};
  const x=compareMigrationParity(files,[...db,extra],manifest,read);
  assert.equal(x.pass,false);
  assert.deepEqual(x.unexpected,[extra]);
  const mutated=db.map((d,i)=>i===0?{...d,name:d.name+'_spoofed'}:d);
  const y=compareMigrationParity(files,mutated,manifest,read);
  assert.equal(y.pass,false);
  assert.ok(y.missing.length && y.unexpected.length);
});
test('two distinct SQL filenames with the same Supabase version are rejected before deployment',()=>{
  const collision='20261213070000_other_workstream.sql';
  const original='20261213070000_existing_workstream.sql';
  // Use fresh filenames to exercise the parser before either is approved.
  assert.throws(()=>compareMigrationParity([...files,original,collision],db,manifest,read),
    /Duplicate Git migration version/);
  // This synthetic 'unique' version must stay disjoint from real migration 080000 (#665).
  const unique='20990101080000_other_workstream.sql';
  const verdict=compareMigrationParity([...files,original,unique],db,manifest,read);
  assert.deepEqual(verdict.unapprovedGit,[original,unique]);
  assert.equal(verdict.pass,false);
});
test('unknown Git file and historical Git SQL mutation fail closed',()=>{
  const x=compareMigrationParity([...files,'20261214000000_new_writer.sql'],db,manifest,read);
  assert.deepEqual(x.unapprovedGit,['20261214000000_new_writer.sql']);
  assert.equal(x.pass,false);
  const pinned=manifest.entries[0].file;
  const corrupted=compareMigrationParity(files,db,manifest,f=>
    f===pinned?Buffer.from('-- altered historical migration'):read(f));
  assert.deepEqual(corrupted.changedGit,[pinned+':modified']);
  assert.equal(corrupted.pass,false);
});
test('reject invalid, duplicated or unreviewed exceptions',()=>{
  assert.throws(()=>compareMigrationParity(files,[...db,db[0]],manifest,read),/duplicate/i);
  assert.throws(()=>compareMigrationParity(files,[...db,{version:'not-a-date',name:'oops'}],manifest,read));
  assert.throws(()=>compareMigrationParity(files,db,
    {...manifest,ledgerOnly:[...manifest.ledgerOnly,{version:'20261214000000',name:'extra',rationale:'unreviewed'}]},read));
  assert.throws(()=>compareMigrationParity(files,db,manifest,undefined));
});
test('runtime classifies genuinely missing, unexpected and structurally invalid migration proof',()=>{
  const candidate=db.find(d=>d.name.includes('simulator_unqualified_cost_containment'));
  const missing=verifyReadOnlyEvidence({ledger:db.filter(d=>d.version!==candidate.version),contract:sampleContract},manifest,files,read);
  assert.equal(missing.verdict,'DEPLOY_INCOMPLETE');
  const unknown=verifyReadOnlyEvidence({ledger:[...db,{version:'20261215000000',name:'unreviewed_writer'}],contract:sampleContract},manifest,files,read);
  assert.equal(unknown.verdict,'DRIFT_UNMAPPED');
  const tampered=verifyReadOnlyEvidence({ledger:db,contract:sampleContract},manifest,files,
    file=>file===files[0]?Buffer.from('-- altered historical migration'):read(file));
  assert.equal(tampered.verdict,'DRIFT_UNMAPPED');
});
test('Postgres failure diagnostic is deterministic and never echoes URL or stderr',()=>{
  assert.equal(classifyReadOnlyProbeFailure(
    'could not connect to server: Network is unreachable', 'db.project.supabase.co'),
    'DIRECT_IPV6_UNREACHABLE');
  assert.equal(classifyReadOnlyProbeFailure(
    'could not connect to server: Network is unreachable','aws-0-eu-west-1.pooler.supabase.com'),
    'NETWORK_UNREACHABLE');
  assert.equal(classifyReadOnlyProbeFailure(
    'password authentication failed for user confidential','host.invalid'),
    'DATABASE_AUTH_FAILED');
  assert.equal(classifyReadOnlyProbeFailure('root certificate file invalid','host.invalid'),
    'DATABASE_TLS_VERIFICATION_FAILED');
  assert.equal(classifyReadOnlyProbeFailure('permission denied for schema supabase_migrations','host.invalid'),
    'DATABASE_READ_PERMISSION_DENIED');
  assert.equal(classifyReadOnlyProbeFailure('opaque sensitive diagnostic','host.invalid'),
    'DATABASE_PROBE_UNTESTED');
});

test('target selection is restricted to DAO DEV, TLS verify-full, and trusted pooler',()=>{
  const ref='nmbpjdltirotoifwuzat',api='https://'+ref+'.supabase.co';
  const direct='postgresql://readonly:example@db.'+ref+'.supabase.co/postgres?sslmode=verify-full';
  const pool='postgresql://readonly.'+ref+':example@aws-0-eu-central-1.pooler.supabase.com/postgres?sslmode=verify-full';
  assert.equal(validateTarget(direct,api,ref).hostname,'db.'+ref+'.supabase.co');
  assert.equal(validateTarget(pool,api,ref).hostname,'aws-0-eu-central-1.pooler.supabase.com');
  for(const [db,url,expected] of [
    ['',api,ref],
    [direct,api,'otherproject'],
    [direct,api.replace(ref,'otherproject'),ref],
    [direct.replace('verify-full','require'),api,ref],
    [direct.replace('db.'+ref,'db.other'),api,ref],
    [direct.replace('readonly:example','readonly'),api,ref],
    [direct.replace('verify-full','verify-full&options=-c%20danger'),api,ref],
    [pool.replace('readonly.'+ref,'readonly.unknown'),api,ref],
  ]) assert.throws(()=>validateTarget(db,url,expected));
});
test('blob hashes use Git blob format, not a raw content SHA-1',()=>{
  const path=manifest.entries[2].file;
  assert.equal(gitBlobHash(read(path)),manifest.entries[2].gitBlob);
});


test('actual anonymous public HTTP contract rejects legacy cost data and accepts duration-only', async () => {
  const valid = { data: {
    lots: [{ code: 'structure' }],
    rates: [{ code:'duration.construction.structure', measure:'duration',
      sourceCode:'approved-duration' }],
    sources: [{ code:'approved-duration', name:'Duration provenance' }],
  }};
  assert.deepEqual(checkPublicSimulatorCatalog(valid,manifest.publicCostPolicy),
    { rateCount:1,costCount:0,sourceCount:1 });
  const result = await probePublicSimulator(async (url, opts) => {
    assert.equal(url,'https://dao-dev.logiclab.fr/api/public/simulator');
    assert.equal(opts.redirect,'error');
    return { ok:true, headers:{ get:key => key==='content-type'
      ?'application/json; charset=utf-8':'private, no-store' },
      json:async()=>valid };
  });
  assert.equal(result.costCount,0);
  // #826: labelled demo costs of the building/other kinds are the only public costs allowed
  const demo={ ...valid, data:{ ...valid.data,
    rates:[...valid.data.rates,{ measure:'cost',projectKind:'building',sourceCode:'valeur-factice-dao' }],
    sources:[...valid.data.sources,{ code:'valeur-factice-dao' }] } };
  assert.equal(checkPublicSimulatorCatalog(demo,manifest.publicCostPolicy).costCount,1);
  for (const bad of [{ measure:'cost',projectKind:'construction',sourceCode:'valeur-factice-dao' },
    { measure:'cost',projectKind:'building',sourceCode:'historical' }])
    assert.throws(()=>checkPublicSimulatorCatalog({ ...demo, data:{ ...demo.data,
      rates:[...valid.data.rates,bad] } },manifest.publicCostPolicy),/unqualified cost/);
  for (const payload of [
    { ...valid, data:{...valid.data,rates:[...valid.data.rates,
      { measure:'cost',sourceCode:'historical' }]} },
    { ...valid, data:{...valid.data,sources:[...valid.data.sources,
      {code:'unreferenced'}]} },
    { ...valid, data:{...valid.data,sources:[]} },
    { ...valid, data:{...valid.data,sources:[...valid.data.sources,
      {...valid.data.sources[0]}]} },
    {data:{lots:[],rates:[],sources:[]}},
    {data:{rates:[]}},
  ]) assert.throws(()=>checkPublicSimulatorCatalog(payload,'t1_duration_only'));
  assert.throws(()=>checkPublicSimulatorCatalog(valid,'t5_not_yet_reviewed'));
  await assert.rejects(probePublicSimulator(async()=>({
    ok:true, headers:{get:()=> 'application/json'},json:async()=>valid,
  })),/cacheable/);
  await assert.rejects(probePublicSimulator(async()=>({
    ok:false, headers:{get:()=> ''},
  })),/unavailable/);
  await assert.rejects(probePublicSimulator(async()=>({ok:true}),
    'https://other.invalid/api/public/simulator'),/Untrusted/);
});

test('deployment SHA and anonymous public response are checked before accepting recipe',()=>{
  const workflow=fs.readFileSync('.github/workflows/ci.yml','utf8');
  assert.match(workflow,/Verify selected DEV release SHA after deployment/);
  assert.match(workflow,/readlink -f -- \/opt\/dao\/current/);
  assert.ok(workflow.indexOf('Verify selected DEV release SHA after deployment')<
    workflow.indexOf('Verify DEV migration parity after deployment'));
  const cli=fs.readFileSync('scripts/dev-migration-parity.mjs','utf8');
  assert.match(cli,/await httpProbe\(fetch/);
  assert.match(cli,/PGSSLROOTCERT:caPath/);
  assert.match(cli,/DAO_DEV_PARITY_CA_PEM/);
  assert.match(cli,/fs\.rmSync\(caDir/);
  for(const workflowPath of ['.github/workflows/ci.yml','.github/workflows/dev-recette.yml']) {
    const w=fs.readFileSync(workflowPath,'utf8');
    const urlCount=(w.match(/secrets\.DAO_DEV_PARITY_DATABASE_URL/g)||[]).length;
    const caCount=(w.match(/secrets\.DAO_DEV_PARITY_CA_PEM/g)||[]).length;
    assert.equal(caCount,urlCount,'Every parity step must receive trusted CA: '+workflowPath);
  }
  assert.equal(manifest.publicCostPolicy,'t1_duration_only');
});

test('pre-activation is distinct from full release parity; failure never permits activation',async()=>{
  const sha='a'.repeat(40);
  const ok=verifyReadOnlyEvidence({ledger:db,contract:sampleContract},manifest,files,read);
  let httpCalls=0;
  const http=async()=>{httpCalls++;return {rateCount:2,costCount:0,sourceCount:1};};
  assert.equal(parityPhase([]),'post-activation');
  assert.equal(parityPhase(['--pre-activation']),'pre-activation');
  assert.throws(()=>parityPhase(['--typo']));
  assert.throws(()=>parityPhase(['--pre-activation','--pre-activation']));
  const before=await finalizeParityReport(ok,sha,'pre-activation',manifest.publicCostPolicy,http);
  assert.equal(before.verdict,'PASS_PRE_ACTIVATION');
  assert.equal(before.publicHttp,'not_checked_before_activation');
  assert.equal(httpCalls,0);
  for (const verdict of ['DRIFT_UNMAPPED','DEPLOY_INCOMPLETE','CONTRACT_MISMATCH']) {
    for (const phase of ['pre-activation','post-activation']) {
      const bad=await finalizeParityReport({...ok,verdict},sha,phase,manifest.publicCostPolicy,http);
      assert.equal(bad.verdict,verdict);
      assert.equal(bad.publicHttp,undefined);
    }
  }
  assert.equal(httpCalls,0);
  const after=await finalizeParityReport(ok,sha,'post-activation',manifest.publicCostPolicy,http);
  assert.equal(after.verdict,'PASS_PARITY');
  assert.equal(httpCalls,1);
  await assert.rejects(finalizeParityReport(ok,sha,'post-activation',manifest.publicCostPolicy,async()=>{throw Error('HTTP unavailable');}),/HTTP unavailable/);
});

test('candidate parity is fail-closed before any SSH activation or transfer; post proof remains required',()=>{
  const workflow=fs.readFileSync('.github/workflows/ci.yml','utf8');
  const deploy=workflow.split('\n  deploy-dev:\n')[1].split('\n  ci-timing-summary:\n')[0];
  const pre=deploy.indexOf('Verify DEV migration parity before release activation');
  const transfer=deploy.indexOf('Transfer verified package to DEV host');
  const activate=deploy.indexOf('Deploy verified revision over SSH');
  assert.ok(pre>=0 && pre<transfer && transfer<activate);
  const guard=deploy.slice(pre,deploy.indexOf('Verify DEV SSH identity',pre));
  assert.match(guard,/node scripts\/dev-migration-parity\.mjs --pre-activation/);
  assert.match(guard,/set -euo pipefail/);
  assert.doesNotMatch(guard,/continue-on-error|if: always\(\)/);
  assert.ok(deploy.indexOf('Verify DEV migration parity after deployment',activate)>activate);
  assert.match(deploy,/group: dao-dev-operations\n      cancel-in-progress: false/);
  const recette=fs.readFileSync('.github/workflows/dev-recette.yml','utf8');
  assert.match(recette,/Verify selected DEV release SHA after deployment/);
  assert.match(recette,/Verify DEV migration parity after deployment/);
});

test('#1114 V2: five reviewed Git blobs map to exact DEV ledger rows',()=>{
  const expected=[
    {
      "file": "20270102140100_existing_team_v2_foundation.sql",
      "gitBlob": "ad6efd1e2ace3d02dd9d8b939c0acb6035d19eae",
      "dev": [
        {
          "version": "20261231202501",
          "name": "existing_team_v2_foundation_20270102140100"
        }
      ],
      "provenance": "named-replay:#1114"
    },
    {
      "file": "20270102140200_existing_team_v2_identity.sql",
      "gitBlob": "0b7d749e6ee3d03809f6c4ab5d63117a7e5cae6c",
      "dev": [
        {
          "version": "20261231202519",
          "name": "existing_team_v2_identity_20270102140200"
        }
      ],
      "provenance": "named-replay:#1114"
    },
    {
      "file": "20270102140300_existing_team_v2_consultation.sql",
      "gitBlob": "47c7d9f622662816ee0ce8b2edfec87fddc5875e",
      "dev": [
        {
          "version": "20261231202522",
          "name": "existing_team_v2_consultation_20270102140300"
        }
      ],
      "provenance": "named-replay:#1114"
    },
    {
      "file": "20270102140400_existing_team_v2_reviews.sql",
      "gitBlob": "7c65ca07b25223cb147627e5e85876ddabde403a",
      "dev": [
        {
          "version": "20261231202525",
          "name": "existing_team_v2_reviews_20270102140400"
        }
      ],
      "provenance": "named-replay:#1114"
    },
    {
      "file": "20270102140500_existing_team_v2_scope.sql",
      "gitBlob": "9554611e754e5d1e0e9e65fdf3595ffeacd1145f",
      "dev": [
        {
          "version": "20261231202529",
          "name": "existing_team_v2_scope_20270102140500"
        }
      ],
      "provenance": "named-replay:#1114"
    }
  ];
  for(const entry of expected) assert.deepEqual(manifest.entries.find(e=>e.file===entry.file),entry);
});
