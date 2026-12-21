#!/usr/bin/env node
// #605 / #631 ARCH-07. Read-only, fail-closed proof of Git <-> DAO Supabase DEV.
// Historical ledger equivalences are EXPLICIT and Git blobs are pinned.
// Do not auto-apply migrations or infer historical equivalence from similar names.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MIGRATIONS = 'dao-backend/supabase/migrations';
const MANIFEST = 'docs/architecture/dev-migration-equivalences.json';
const REQUIRED = ['t1PublicCostsHidden', 't1PublicDurationsRetained',
  't1AnonCanExecute', 't1AnonCannotReadPriceTables',
  't2TariffType', 't2ParentGuard', 't2ParentUpdateGuard',
  't2IdentityCheck', 't2TypeForeignKey', 't2RevisionTypeForeignKey',
  'probeReadOnlyTransaction', 'probeLeastPrivilegeLogin'];
const FILENAME = /^(\d{14})_[a-zA-Z0-9_]+\.sql$/;

export function gitBlobHash(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return createHash('sha1').update(Buffer.from('blob ' + b.length + '\0'))
    .update(b).digest('hex');
}
function key(x) { return x.version + ':' + x.name; }
function row(x) {
  if (!x || typeof x.version !== 'string' || !/^\d{14}$/.test(x.version) ||
      typeof x.name !== 'string' || !/^[a-zA-Z0-9_]+$/.test(x.name))
    throw Error('Invalid DEV migration ledger entry');
  return x;
}

export function compareMigrationParity(files, ledger, manifest, readFile) {
  if (!manifest || manifest.schemaVersion !== 1 || !Array.isArray(manifest.entries) ||
      !Array.isArray(manifest.ledgerOnly) || manifest.entries.length !== manifest.expectedGitCount ||
      !Number.isSafeInteger(manifest.expectedDevCount) || !/^[0-9a-f]{40}$/.test(manifest.baselineCommit))
    throw Error('Invalid approved migration mapping');
  if (typeof readFile !== 'function') throw Error('File reader missing');
  const current = files.filter(f => f.endsWith('.sql')).sort();
  const actual = ledger.map(row);
  if (!current.length || !actual.length || new Set(actual.map(key)).size !== actual.length ||
      new Set(actual.map(x => x.version)).size !== actual.length)
    throw Error('Empty or duplicate DEV ledger');
  if (current.some(f => !FILENAME.test(f)) || new Set(current).size !== current.length)
    throw Error('Invalid Git migration filenames');
  // Supabase's migration ledger is keyed by the 14-digit version, not the
  // descriptive suffix. Two differently named files with the same version
  // cannot be applied in a deterministic order (e.g. #629 T5 vs #635 A1).
  const versions = current.map(f => FILENAME.exec(f)[1]);
  if (new Set(versions).size !== versions.length)
    throw Error('Duplicate Git migration version; coordinate with the other owner before merge');

  const expectedFiles = new Set(), expectedLedger = new Map(), changedGit = [];
  for (const e of manifest.entries) {
    if (!e || !FILENAME.test(e.file) || !/^[0-9a-f]{40}$/.test(e.gitBlob) ||
        !Array.isArray(e.dev) || e.dev.length < 1 || expectedFiles.has(e.file))
      throw Error('Invalid historical mapping or duplicate Git entry');
    expectedFiles.add(e.file);
    if (!current.includes(e.file)) changedGit.push(e.file + ':deleted');
    else if (gitBlobHash(readFile(e.file)) !== e.gitBlob) changedGit.push(e.file + ':modified');
    for (const x of e.dev) {
      row(x);
      if (expectedLedger.has(x.version)) throw Error('Duplicate mapped DEV version');
      expectedLedger.set(x.version, x.name);
    }
  }
  for (const extra of manifest.ledgerOnly) {
    row(extra);
    if (!extra.rationale || !extra.rationale.includes('#555') || expectedLedger.has(extra.version))
      throw Error('Unreviewed or duplicate DEV-only legacy mapping');
    expectedLedger.set(extra.version, extra.name);
  }
  if (expectedLedger.size !== manifest.expectedDevCount)
    throw Error('Approved baseline has incorrect entry count');
  // A new Git migration requires a reviewed manifest amendment. In particular,
  // no new version may be silently considered equivalent because its name matches.
  const unapprovedGit = current.filter(f => !expectedFiles.has(f));
  const liveByVersion = new Map(actual.map(x => [x.version, x.name]));
  const missing = [...expectedLedger.entries()]
    .filter(([version, name]) => liveByVersion.get(version) !== name)
    .map(([version, name]) => ({ version, name }));
  const unexpected = actual.filter(x => expectedLedger.get(x.version) !== x.name);
  return {
    baselineGitCount: manifest.expectedGitCount,
    gitCount: current.length,
    baselineDevCount: manifest.expectedDevCount,
    devCount: actual.length,
    missing,
    unexpected,
    unapprovedGit,
    changedGit,
    pass: !missing.length && !unexpected.length && !unapprovedGit.length && !changedGit.length,
  };
}

export function validateTarget(connection, api, expectedRef) {
  if (!connection || !api) throw Error('DEV-only database secret or Supabase URL not configured');
  const db = new URL(connection), url = new URL(api);
  const ref = /^([a-z0-9]+)\.supabase\.co$/.exec(url.hostname)?.[1];
  if (!ref || ref !== expectedRef || url.protocol !== 'https:' ||
      !['postgres:', 'postgresql:'].includes(db.protocol) ||
      db.pathname !== '/postgres' || db.searchParams.get('sslmode') !== 'verify-full' ||
      !db.username || !db.password || db.searchParams.has('options') ||
      !(db.hostname === 'db.' + ref + '.supabase.co' ||
       (db.hostname.endsWith('.pooler.supabase.com') &&
         decodeURIComponent(db.username).endsWith('.' + ref))))
    throw Error('DEV database target, least privilege or TLS binding invalid');
  return db;
}

// #631 ARCH-07: verify the actual anonymous HTTP consumer, not only the
// SQL SECURITY DEFINER function executed by the privileged parity login.
// The policy must be explicitly versioned/reviewed when #629 T5 is merged;
// a new qualified price must never silently disable the T1 containment guard.
export function checkPublicSimulatorCatalog(payload, policy) {
  if (policy !== 't1_duration_only') throw Error('Public price policy not independently approved');
  const data = payload?.data;
  if (!data || !Array.isArray(data.lots) || !Array.isArray(data.rates) ||
      !Array.isArray(data.sources) || !data.rates.length)
    throw Error('Public simulator response invalid or incomplete');
  // #826: the only public costs allowed are the labelled demo values of the
  // building/other kinds (no canonical benchmark exists for them); house and
  // renovation costs stay hidden until qualified (T1 containment unchanged).
  const isDemoCost = rate => rate?.measure === 'cost' &&
    ['building', 'other'].includes(rate?.projectKind) && rate?.sourceCode === 'valeur-factice-dao';
  if (data.rates.some(rate => rate?.measure !== 'duration' && !isDemoCost(rate)))
    throw Error('Public simulator exposed an unqualified cost');
  const referenced = new Set(data.rates.map(rate => rate?.sourceCode));
  const sources = new Set(data.sources.map(source => source?.code));
  if (referenced.has(undefined) || referenced.has(null) ||
      sources.has(undefined) || sources.has(null) ||
      [...referenced].some(code => !sources.has(code)) ||
      [...sources].some(code => !referenced.has(code)) ||
      sources.size !== data.sources.length)
    throw Error('Public simulator source provenance does not match duration-only rates');
  return { rateCount: data.rates.length, costCount: data.rates.filter(isDemoCost).length, sourceCount: data.sources.length };
}

export async function probePublicSimulator(fetchImpl = fetch, url = 'https://dao-dev.logiclab.fr/api/public/simulator',
  policy = 't1_duration_only') {
  // Avoid arbitrary redirects or URL override towards a different deployment.
  if (url !== 'https://dao-dev.logiclab.fr/api/public/simulator')
    throw Error('Untrusted public simulator endpoint');
  const response = await fetchImpl(url, {
    method: 'GET', cache: 'no-store', redirect: 'error',
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok || !(response.headers.get('content-type') || '').includes('application/json'))
    throw Error('DEV anonymous simulator HTTP response unavailable');
  const cacheControl = response.headers.get('cache-control') || '';
  if (!/(^|[, ]+)no-store\b/i.test(cacheControl))
    throw Error('Public simulator HTTP response is cacheable');
  return checkPublicSimulatorCatalog(await response.json(), policy);
}

export function checkSemanticContract(c) {
  if (!c || typeof c !== 'object' ||
      REQUIRED.some(k => c[k] !== true))
    return {pass:false, failed:REQUIRED.filter(k => c?.[k] !== true)};
  return {pass:true, failed:[]};
}

const PROBE_SQL = `select jsonb_build_object(
'ledger',coalesce((select jsonb_agg(jsonb_build_object('version',version,'name',name) order by version)
  from supabase_migrations.schema_migrations),'[]'::jsonb),
'contract',jsonb_build_object(
't1PublicCostsHidden',(select count(*)=0 from jsonb_array_elements(public.btp_sim_catalog_v1()->'rates') r where r->>'measure'='cost' and coalesce(r->>'projectKind','') not in ('building','other')),
't1PublicDurationsRetained',(select count(*)>0 from jsonb_array_elements(public.btp_sim_catalog_v1()->'rates') r where r->>'measure'='duration'),
't1AnonCanExecute',has_function_privilege('anon','public.btp_sim_catalog_v1()','EXECUTE'),
't1AnonCannotReadPriceTables',not has_table_privilege('anon','public.btp_sim_rates','SELECT') and not has_table_privilege('anon','public.btp_price_items','SELECT'),
't2TariffType',exists(select 1 from pg_attribute where attrelid='public.btp_price_items'::regclass and attname='tariff_type' and not attisdropped),
't2ParentGuard',exists(select 1 from pg_trigger where tgrelid='public.btp_price_items'::regclass and tgname='btp_price_parent_guard' and not tgisinternal and pg_get_triggerdef(oid) like '%status, variant%'),
't2ParentUpdateGuard',exists(select 1 from pg_trigger where tgrelid='public.btp_price_items'::regclass and tgname='btp_price_parent_update_guard' and not tgisinternal),
't2IdentityCheck',exists(select 1 from pg_constraint where conrelid='public.btp_price_items'::regclass and conname='btp_price_identity_by_type' and convalidated),
't2TypeForeignKey',exists(select 1 from pg_constraint where conrelid='public.btp_price_items'::regclass and conname='btp_price_parent_type_fk' and convalidated),
't2RevisionTypeForeignKey',exists(select 1 from pg_constraint where conrelid='public.btp_price_item_revisions'::regclass and conname='btp_price_revision_type_fk' and convalidated),
'probeReadOnlyTransaction',current_setting('transaction_read_only')='on',
'probeLeastPrivilegeLogin',
  coalesce((select not (r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls)
    from pg_roles r where r.rolname=current_user),false)
  and not has_table_privilege(current_user,'public.btp_price_items','INSERT,UPDATE,DELETE')
  and not has_table_privilege(current_user,'public.btp_sim_rates','INSERT,UPDATE,DELETE')
))::text as verdict`;

export function verifyReadOnlyEvidence(evidence, manifest, migrationFiles, readFile) {
  if (!evidence || !Array.isArray(evidence.ledger)) throw Error('Missing DB evidence');
  const ledger = compareMigrationParity(migrationFiles, evidence.ledger, manifest, readFile);
  const contract = checkSemanticContract(evidence.contract);
  // Distinguish an unapplied known migration from an unknown/modified history,
  // and a semantic SQL contract regression from both. Every non-PASS is fatal.
  const verdict = ledger.missing.length ? 'DEPLOY_INCOMPLETE'
    : ledger.unexpected.length || ledger.unapprovedGit.length || ledger.changedGit.length
      ? 'DRIFT_UNMAPPED'
    : !contract.pass ? 'CONTRACT_MISMATCH' : 'PASS_PARITY';
  return {verdict,ledger,contract};
}

/** Diagnostic categories only: never emit psql stderr, URL, host, user or certificate. */
export function classifyReadOnlyProbeFailure(stderr, host = '') {
  const value = typeof stderr === 'string' ? stderr : '';
  if (/network is unreachable|no route to host/i.test(value))
    return host.startsWith('db.') ? 'DIRECT_IPV6_UNREACHABLE' : 'NETWORK_UNREACHABLE';
  if (/could not translate host name|name or service not known|nodename nor servname/i.test(value))
    return 'DATABASE_DNS_UNAVAILABLE';
  if (/connection refused|timeout expired|connection timed out|could not connect to server/i.test(value))
    return 'DATABASE_NETWORK_UNAVAILABLE';
  if (/certificate verify failed|root certificate file|does not match host name|SSL error/i.test(value))
    return 'DATABASE_TLS_VERIFICATION_FAILED';
  if (/password authentication failed|no password supplied|SASL|authentication failed/i.test(value))
    return 'DATABASE_AUTH_FAILED';
  if (/permission denied|insufficient privilege/i.test(value))
    return 'DATABASE_READ_PERMISSION_DENIED';
  return 'DATABASE_PROBE_UNTESTED';
}

function probe(connection, query) {
  const db = new URL(connection);
  // Supabase's Postgres CA may not be in the hosted runner trust store.
  // Never downgrade verify-full; install the public CA in a temporary 0600 file.
  const ca = process.env.DAO_DEV_PARITY_CA_PEM;
  if (!ca || !ca.includes('-----BEGIN CERTIFICATE-----') ||
      !ca.includes('-----END CERTIFICATE-----'))
    throw Error('Missing trusted DEV PostgreSQL CA certificate');
  const caDir = fs.mkdtempSync(join(tmpdir(), 'dao-dev-parity-ca-'));
  const caPath = join(caDir, 'root.pem');
  fs.writeFileSync(caPath, ca, { mode: 0o600 });
  try {
  const env = {
    ...process.env, PGSSLROOTCERT:caPath, PGHOST:db.hostname, PGPORT:db.port || '5432',
    PGDATABASE:'postgres', PGUSER:decodeURIComponent(db.username),
    PGPASSWORD:decodeURIComponent(db.password), PGSSLMODE:'verify-full',
    PGCONNECT_TIMEOUT:'10',
    PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=15000',
  };
  // No credentials on argv, no SQL mutating instructions, no DB data in error logs.
  const processResult = spawnSync('psql',['-X','-A','-t','-v','ON_ERROR_STOP=1','-c',query],
    {env,encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024,stdio:['ignore','pipe','pipe']});
  if (processResult.error || processResult.status !== 0)
    throw Error(classifyReadOnlyProbeFailure(
      (processResult.stderr || '')+' '+(processResult.error?.message || ''), db.hostname));
  const data = processResult.stdout.trim();
  if (!data || data.includes('\n')) throw Error('Invalid single-row DEV SQL proof');
  return JSON.parse(data);
  } finally {
    fs.rmSync(caDir, { recursive: true, force: true });
  }
}

// The pre-activation proof checks the candidate's SQL/ledger only. The HTTP
// endpoint still serves the previous release, so it cannot attest the candidate.
// Never emit PASS_PARITY until the post-activation public HTTP check has passed.
export function parityPhase(args) {
  if (args.length === 0) return 'post-activation';
  if (args.length === 1 && args[0] === '--pre-activation') return 'pre-activation';
  throw Error('Invalid parity phase');
}

export async function finalizeParityReport(report, sha, phase, publicCostPolicy, httpProbe = probePublicSimulator) {
  if (!['pre-activation', 'post-activation'].includes(phase)) throw Error('Invalid parity phase');
  const result = {sha,phase,verdict:report.verdict,ledger:report.ledger,contract:report.contract};
  if (report.verdict !== 'PASS_PARITY') return result;
  if (phase === 'pre-activation') return {...result,verdict:'PASS_PRE_ACTIVATION',publicHttp:'not_checked_before_activation'};
  const publicHttp = await httpProbe(fetch,'https://dao-dev.logiclab.fr/api/public/simulator',publicCostPolicy);
  return {...result,publicHttp};
}

async function main() {
  const phase = parityPhase(process.argv.slice(2));
  const manifest = JSON.parse(fs.readFileSync(MANIFEST,'utf8'));
  const sha=process.env.DAO_PARITY_SHA;
  if (!/^[0-9a-f]{40}$/.test(sha||'')) throw Error('Missing exact expected Git SHA');
  const git=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8',timeout:10000});
  if (git.status !== 0 || git.stdout.trim() !== sha) throw Error('Checked-out commit differs from expected Git SHA');
  validateTarget(process.env.DAO_DEV_PARITY_DATABASE_URL,process.env.DAO_SUPABASE_URL,manifest.supabaseProjectRef);
  const evidence=probe(process.env.DAO_DEV_PARITY_DATABASE_URL,PROBE_SQL);
  const files=fs.readdirSync(MIGRATIONS);
  const report=verifyReadOnlyEvidence(evidence,manifest,files,
    file=>fs.readFileSync(MIGRATIONS+'/'+file));
  // Preserve actual drift categories and do not probe HTTP on SQL failure.
  const result = await finalizeParityReport(report,sha,phase,manifest.publicCostPolicy);
  console.log(JSON.stringify(result));
  if (result.verdict !== (phase === 'pre-activation' ? 'PASS_PRE_ACTIVATION' : 'PASS_PARITY'))
    process.exitCode=1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    // Only print an enumerated diagnostic; never the raw database stderr.
    const safeCodes = new Set([
      'DIRECT_IPV6_UNREACHABLE','NETWORK_UNREACHABLE',
      'DATABASE_DNS_UNAVAILABLE','DATABASE_NETWORK_UNAVAILABLE',
      'DATABASE_TLS_VERIFICATION_FAILED','DATABASE_AUTH_FAILED',
      'DATABASE_READ_PERMISSION_DENIED','DATABASE_PROBE_UNTESTED',
    ]);
    const code = safeCodes.has(error?.message) ? error.message : 'UNKNOWN';
    console.error('DEV migration parity UNTESTED: '+code);
    process.exitCode=1;
  });
}
