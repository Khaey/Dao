#!/usr/bin/env node
// #631 ARCH-01/03/08 — static anti-duplication, no runtime credentials.
// Reject unreviewed new tables for existing DAO canonical concepts. New code
// must reuse existing entity or update this manifest via architectural review.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compareMigrationParity } from './dev-migration-parity.mjs';

export function checkAuthorityMap(map) {
  if (map?.schemaVersion!==1 || !Array.isArray(map.decisions) ||
      map.decisions.length<10 || !Array.isArray(map.protectedNewTablePrefixes) ||
      !Array.isArray(map.allowedCanonicalNewTables))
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
      !concepts.has('planning.native')||!concepts.has('takeoff.forecast'))
    throw Error('Missing core authority');
  if (new Set(map.allowedCanonicalNewTables).size!==map.allowedCanonicalNewTables.length)
    throw Error('Duplicate allowed tables');
  if (!map.protectedNewTablePrefixes.includes('btp_price'))
    throw Error('Pricing is not guarded');
  return true;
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
    for(const table of createdTables(sql))
      if(map.protectedNewTablePrefixes.some(prefix=>table.startsWith(prefix)) &&
          !map.allowedCanonicalNewTables.includes(table) &&
          !(map.approvedExceptions||[]).some(e=>e.file===filename && e.table===table && e.issue && e.reviewed))
        violations.push({file:filename,table,reason:'unreviewed alternate canonical table'});
  }
  return violations;
}
export function inspectArchitecture(map,files,baseline,reader){
  checkAuthorityMap(map);
  const already=new Set(baseline.entries.map(e=>e.file));
  const newFiles=files.filter(f=>f.endsWith('.sql')&&!already.has(f));
  return {newMigrations:newFiles,violations:scanNewMigrations(newFiles,reader,map)};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const map=JSON.parse(fs.readFileSync('docs/architecture/authority-map.json','utf8'));
    const baseline=JSON.parse(fs.readFileSync('docs/architecture/dev-migration-equivalences.json','utf8'));
    const root='dao-backend/supabase/migrations/';
    const outcome=inspectArchitecture(map,fs.readdirSync(root),baseline,
      f=>fs.readFileSync(root+f,'utf8'));
    if(outcome.violations.length)throw Error('New alternative table(s) require architectural review: '+
      JSON.stringify(outcome.violations));
    console.log('ARCH-01 PASS: '+map.decisions.length+' authorities; '+
      outcome.newMigrations.length+' new migrations scanned; no new competing canonical table.');
  }catch(error){console.error('ARCH-01 FAIL: '+String(error.message||error));process.exitCode=1;}
}
