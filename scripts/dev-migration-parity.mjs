import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
export function compareVersions(files, rows) {
  const versions = files.filter(x => x.endsWith('.sql')).map(x => {
    const m = /^(\d{14})_.+\.sql$/.exec(x);
    if (!m) throw Error('Invalid migration filename');
    return m[1];
  });
  if (!versions.length || !rows.length || rows.some(x => !/^\d{14}$/.test(x))) throw Error('Empty or invalid migration ledger');
  if (new Set(versions).size !== versions.length || new Set(rows).size !== rows.length) throw Error('Duplicate migration version');
  return { expected: versions.length, applied: rows.length, missing: versions.filter(x => !rows.includes(x)).sort(), unexpected: rows.filter(x => !versions.includes(x)).sort() };
}
export function validateTarget(connection, api) {
  const db = new URL(connection), url = new URL(api);
  const ref = /^([a-z0-9]+)\.supabase\.co$/.exec(url.hostname)?.[1];
  if (!ref || url.protocol !== 'https:' || !['postgres:', 'postgresql:'].includes(db.protocol) ||
      db.pathname !== '/postgres' || db.searchParams.get('sslmode') !== 'verify-full' ||
      !(db.hostname === 'db.' + ref + '.supabase.co' ||
        (db.hostname.endsWith('.pooler.supabase.com') && decodeURIComponent(db.username).endsWith('.' + ref)))) throw Error('DEV database target or TLS configuration invalid');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const connection = process.env.DAO_DEV_PARITY_DATABASE_URL;
    validateTarget(connection, process.env.DAO_SUPABASE_URL);
    const result = spawnSync('psql', ['-X','-A','-t','-v','ON_ERROR_STOP=1','-c','BEGIN READ ONLY; SELECT version FROM supabase_migrations.schema_migrations ORDER BY version; COMMIT;'], {
      encoding:'utf8', timeout:30000, env:{...process.env, PGDATABASE:connection, PGCONNECT_TIMEOUT:'10', PGOPTIONS:'-c statement_timeout=15000'}, stdio:['ignore','pipe','pipe']
    });
    if (result.status !== 0 || result.error) throw Error('Read-only DEV migration ledger query failed');
    const rows = result.stdout.trim().split(/\r?\n/).filter(x => x !== 'BEGIN' && x !== 'COMMIT');
    const report = compareVersions(fs.readdirSync('dao-backend/supabase/migrations'), rows);
    const sha = process.env.DAO_PARITY_SHA;
    if (!/^[a-f0-9]{40}$/.test(sha || '')) throw Error('Missing exact Git SHA');
    const verdict = report.missing.length || report.unexpected.length ? 'FAIL' : 'PASS';
    console.log(JSON.stringify({sha, verdict, ...report}));
    if (verdict !== 'PASS') process.exitCode = 1;
  } catch { console.error('DEV migration parity UNTESTED: configuration, query or inventory invalid'); process.exitCode = 1; }
}
