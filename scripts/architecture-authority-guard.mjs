#!/usr/bin/env node
// #631 ARCH-01/03/08 — static anti-duplication, no runtime credentials.
// Reject unreviewed new tables for existing DAO canonical concepts. New code
// must reuse existing entity or update this manifest via architectural review.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

export function checkAuthorityMap(map) {
  if (map?.schemaVersion!==1 || !Array.isArray(map.decisions) ||
      map.decisions.length<10 || !Array.isArray(map.protectedNewTablePrefixes) ||
      !Array.isArray(map.allowedCanonicalNewTables) ||
      !Array.isArray(map.protectedRuntimePrefixes) ||
      !Array.isArray(map.baselineRuntimeModules) ||
      !Array.isArray(map.approvedNewRuntimeModules))
    throw Error('Missing authority contract');
  const concepts=new Set();
  for(const d of map.decisions){
    if (!d.concept || concepts.has(d.concept) ||
        !Number.isSafeInteger(d.owner) || d.owner<1 ||
        !Array.isArray(d.canonical)||!d.canonical.length||!d.writer||!d.separation)
      throw Error('Invalid or duplicate authority');
    concepts.add(d.concept);
  }
  if (!concepts.has('pricing.reference')||!concepts.has('project.work_item')||
      !concepts.has('planning.native')||!concepts.has('takeoff.forecast')||
      !concepts.has('engineering.qualification'))
    throw Error('Missing core authority');
  if (new Set(map.allowedCanonicalNewTables).size!==map.allowedCanonicalNewTables.length)
    throw Error('Duplicate allowed tables');
  if (!map.protectedNewTablePrefixes.includes('btp_price') ||
      !map.protectedNewTablePrefixes.includes('btp_public_price'))
    throw Error('Canonical and public pricing tables are not guarded');
  return true;
}
// A reviewed exception applies only to the exact SQL blob inspected by the
// architectural owner. Git SHA-1 blob IDs are content fingerprints, not
// authentication or a substitute for the normal branch protections.
export function gitSqlBlobSha(sql){
  const payload=Buffer.from(sql,'utf8');
  return createHash('sha1').update('blob '+payload.length+'\0').update(payload).digest('hex');
}
export function createdTables(sql){
  // Ignore SQL comments so a migration description is not treated as a writer.
  const source=sql.replace(/\/\*[\s\S]*?\*\//g,' ').replace(/--[^\n]*/g,' ');
  const tables=[];
  const re=/\bcreate\s+(?:unlogged\s+|temporary\s+|temp\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:(?:public|dao_private)\.)?["']?([a-z][a-z0-9_]*)["']?/gi;
  for(let m;(m=re.exec(source))!==null;) tables.push(m[1].toLowerCase());
  return tables;
}
export function scanNewMigrations(newFiles,reader,map){
  checkAuthorityMap(map);
  const violations=[];
  for(const filename of newFiles){
    if(!/^\d{14}_[a-z0-9_]+\.sql$/.test(filename)){
      violations.push({file:filename,reason:'invalid migration name'});continue;
    }
    const sql=reader(filename);
    const sqlBlob=gitSqlBlobSha(sql);
    for(const table of createdTables(sql))
      // allowedCanonicalNewTables describes the historical baseline ONLY.
      // An exception is for one reviewed file *and its exact content*, not
      // a reusable filename that can silently become another pricing ledger.
      if(map.protectedNewTablePrefixes.some(prefix=>table.startsWith(prefix)) &&
          !(map.approvedExceptions||[]).some(e=>e.file===filename &&
            e.table===table && Number.isSafeInteger(e.issue) && e.issue>0 &&
            e.reviewed===true && e.gitBlob===sqlBlob))
        violations.push({file:filename,table,reason:'unreviewed canonical table creation'});
  }
  return violations;
}
export function scanNewRuntimeModules(paths,map){
  checkAuthorityMap(map);
  const known=new Set(map.baselineRuntimeModules);
  const violations=[];
  for(const path of paths){
    if (!map.protectedRuntimePrefixes.some(prefix=>path.startsWith(prefix)) ||
        !/\.(?:[cm]?js|tsx?)$/.test(path) || known.has(path)) continue;
    if ((map.approvedNewRuntimeModules||[]).some(e=>
      e.path===path && Number.isInteger(e.issue) && e.issue>0 && e.reviewed===true))
      continue;
    violations.push({file:path,reason:'unreviewed new business engine module'});
  }
  return violations;
}
export function inspectArchitecture(map,files,baseline,reader){
  checkAuthorityMap(map);
  const already=new Set(baseline.entries.map(e=>e.file));
  const sqlFiles=files.filter(f=>f.endsWith('.sql'));
  const newFiles=sqlFiles.filter(f=>!already.has(f));
  const violations=scanNewMigrations(newFiles,reader,map);
  // Detect cross-team migration collisions at PR/CI time, not after an
  // attempted Supabase deployment. The version is the ledger identity.
  const byVersion=new Map();
  for(const file of sqlFiles){
    const version=/^(\d{14})_[a-z0-9_]+\.sql$/.exec(file)?.[1];
    if(!version)continue; // Invalid new names are reported by scanNewMigrations.
    if(byVersion.has(version))
      violations.push({file,other:byVersion.get(version),reason:'duplicate Supabase migration version'});
    else byVersion.set(version,file);
  }
  return {newMigrations:newFiles,violations};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const map=JSON.parse(fs.readFileSync('docs/architecture/authority-map.json','utf8'));
    const baseline=JSON.parse(fs.readFileSync('docs/architecture/dev-migration-equivalences.json','utf8'));
    const root='dao-backend/supabase/migrations/';
    const outcome=inspectArchitecture(map,fs.readdirSync(root),baseline,
      f=>fs.readFileSync(root+f,'utf8'));
    const listing=spawnSync('git',['ls-files','--',...map.protectedRuntimePrefixes],
      {encoding:'utf8',timeout:10000});
    if(listing.status!==0) throw Error('Cannot inspect tracked runtime modules');
    const moduleViolations=scanNewRuntimeModules(listing.stdout.trim().split(/\r?\n/),map);
    const violations=[...outcome.violations,...moduleViolations];
    if(violations.length)throw Error('Unreviewed competing business source requires architectural review: '+
      JSON.stringify(violations));
    console.log('ARCH-01 PASS: '+map.decisions.length+' authorities; '+
      outcome.newMigrations.length+' new migrations scanned; no new competing canonical table or engine module.');
  }catch(error){console.error('ARCH-01 FAIL: '+String(error.message||error));process.exitCode=1;}
}
