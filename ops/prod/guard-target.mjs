#!/usr/bin/env node
// Garde-fou PROD (#848 T5) : refuse toute référence DEV, tout mauvais projet et tout secret exposé.
// N'affiche jamais une valeur, seulement le nom du champ ou le fichier fautif.
//   guard-target.mjs env   <target.json> <fichier.env>
//   guard-target.mjs db    <target.json>                 (URL dans DAO_PROD_DB_URL)
//   guard-target.mjs build <target.json> <dossier .next> (env publiques du build dans l'environnement)
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const LOOPBACK = ['127.0.0.1', 'localhost'];
const REQUIRED = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'DAO_SUPABASE_SECRET_KEY', 'DAO_PUBLIC_URL', 'RESEND_API_KEY', 'DAO_EMAIL_FROM'];
const OPTIONAL = ['NODE_ENV', 'NEXT_TELEMETRY_DISABLED'];

export function loadTarget(raw) {
  const t = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const problems = [];
  if (!Array.isArray(t.forbidden) || !t.forbidden.length) problems.push('cible : liste des références interdites absente');
  if (t.rehearsal === true) {
    // Une répétition ne peut viser que la machine locale : elle n'ouvre aucune porte vers un projet hébergé.
    for (const key of ['publicUrl', 'supabaseUrl']) {
      let host = ''; try { host = new URL(t[key]).hostname; } catch { /* signalé ci-dessous */ }
      if (!LOOPBACK.includes(host)) problems.push(`cible : ${key} de répétition hors machine locale`);
    }
  } else {
    if (t.publicUrl !== 'https://dao.tn') problems.push('cible : publicUrl doit être https://dao.tn');
    if (t.supabaseUrl) problems.push('cible : supabaseUrl est réservé aux répétitions');
    if (!/^[a-z]{20}$/.test(t.supabaseRef ?? '')) problems.push('cible : projet Supabase PROD non déclaré (supabaseRef)');
    else if (t.forbidden?.includes(t.supabaseRef)) problems.push('cible : supabaseRef désigne DEV');
  }
  return { target: t, problems, supabaseUrl: t.rehearsal === true ? t.supabaseUrl : `https://${t.supabaseRef}.supabase.co` };
}

export function parseEnv(text) {
  const values = {}, problems = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!m) { problems.push('env : ligne illisible'); continue; }
    if (m[1] in values) problems.push(`env : ${m[1]} en double`);
    values[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return { values, problems };
}

// Seule mention admise du domaine de DEV dans l'application : l'e-mail public de l'éditeur (mentions légales).
const withoutPublicContact = text => text.replace(/(?<![\w.+-])contact@logiclab\.fr(?![\w-]|\.\w)/g, '');
const hits = (text, forbidden) => forbidden.filter(word => text.toLowerCase().includes(word.toLowerCase()));
function jwtClaims(value) {
  const part = /^eyJ[\w-]+\.([\w-]+)\.[\w-]+$/.exec(value)?.[1];
  if (!part) return null;
  try { return JSON.parse(Buffer.from(part, 'base64url').toString()); } catch { return null; }
}

export function checkEnv(raw, text) {
  const { target, problems, supabaseUrl } = loadTarget(raw);
  const parsed = parseEnv(text); problems.push(...parsed.problems);
  const env = parsed.values;
  for (const key of REQUIRED) if (!env[key]) problems.push(`env : ${key} manquant`);
  for (const [key, value] of Object.entries(env)) {
    if (!REQUIRED.includes(key) && !OPTIONAL.includes(key)) problems.push(`env : ${key} inattendu`);
    if (hits(value, target.forbidden ?? []).length) problems.push(`env : ${key} référence DEV`);
    const claims = jwtClaims(value);
    if (claims?.ref && claims.ref !== target.supabaseRef) problems.push(`env : ${key} appartient à un autre projet Supabase`);
  }
  if (env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_URL !== supabaseUrl) problems.push('env : NEXT_PUBLIC_SUPABASE_URL ne vise pas le projet déclaré');
  if (env.DAO_PUBLIC_URL && env.DAO_PUBLIC_URL !== target.publicUrl) problems.push('env : DAO_PUBLIC_URL ne vise pas l’adresse déclarée');
  const pub = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '', secret = env.DAO_SUPABASE_SECRET_KEY ?? '';
  if (pub.startsWith('sb_secret_') || jwtClaims(pub)?.role === 'service_role' || (pub && pub === secret)) problems.push('env : la clé publique contient une clé secrète');
  if (secret && !secret.startsWith('sb_secret_') && jwtClaims(secret)?.role !== 'service_role') problems.push('env : DAO_SUPABASE_SECRET_KEY n’est pas une clé serveur');
  const domain = /@([^@<>\s]+)>?$/.exec(env.DAO_EMAIL_FROM ?? '')?.[1]?.toLowerCase();
  if (env.DAO_EMAIL_FROM && domain !== target.emailDomain && !domain?.endsWith('.' + target.emailDomain)) problems.push('env : expéditeur hors du domaine PROD');
  return problems;
}

export function checkDb(raw, connection) {
  const { target, problems } = loadTarget(raw);
  let db; try { db = new URL(connection ?? ''); } catch { return [...problems, 'base : URL absente ou illisible']; }
  if (hits(decodeURIComponent(connection), target.forbidden ?? []).length) problems.push('base : l’URL référence DEV');
  if (!['postgres:', 'postgresql:'].includes(db.protocol) || db.pathname !== '/postgres') problems.push('base : URL PostgreSQL attendue, base postgres');
  if (target.rehearsal === true) { if (!LOOPBACK.includes(db.hostname)) problems.push('base : répétition hors machine locale'); }
  else {
    const direct = db.hostname === `db.${target.supabaseRef}.supabase.co`;
    const pooled = db.hostname.endsWith('.pooler.supabase.com') && decodeURIComponent(db.username).endsWith('.' + target.supabaseRef);
    if (!direct && !pooled) problems.push('base : l’URL ne vise pas le projet déclaré');
    if (pooled && db.port === '6543') problems.push('base : utiliser la connexion session (5432), pas le mode transaction');
    if (!['require', 'verify-ca', 'verify-full'].includes(db.searchParams.get('sslmode') ?? '')) problems.push('base : connexion chiffrée exigée (sslmode)');
  }
  return problems;
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'cache') yield* walk(path); } else if (entry.isFile()) yield path;
  }
}
export function checkBuild(raw, dir, env = process.env) {
  const { target, problems, supabaseUrl } = loadTarget(raw);
  if (env.NEXT_PUBLIC_SUPABASE_URL !== supabaseUrl) problems.push('build : NEXT_PUBLIC_SUPABASE_URL ne vise pas le projet déclaré');
  let served = false, scanned = 0;
  for (const path of walk(dir)) {
    const text = readFileSync(path, 'latin1'), name = relative(dir, path); scanned++;
    for (const word of hits(withoutPublicContact(text), target.forbidden ?? [])) problems.push(`build : ${name} contient ${word}`);
    if (/sb_secret_[A-Za-z0-9_-]{12,}/.test(text)) problems.push(`build : ${name} contient une clé secrète`);
    for (const token of text.match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g) ?? []) if (jwtClaims(token)?.role === 'service_role') problems.push(`build : ${name} contient une clé service_role`);
    if (name.startsWith('static') && text.includes(supabaseUrl)) served = true;
  }
  if (!scanned) problems.push('build : dossier vide');
  if (!served) problems.push('build : le navigateur ne recevrait pas l’adresse du projet déclaré');
  return [...new Set(problems)];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, targetPath, path] = process.argv.slice(2);
  let problems;
  try {
    const raw = JSON.parse(readFileSync(targetPath, 'utf8'));
    if (mode === 'env') problems = checkEnv(raw, readFileSync(path, 'utf8'));
    else if (mode === 'db') problems = checkDb(raw, process.env.DAO_PROD_DB_URL);
    else if (mode === 'build') problems = checkBuild(raw, path);
    else throw Error('usage');
  } catch { problems = ['contrôle impossible : fichier absent, illisible ou mode inconnu']; }
  for (const p of problems) console.error('GUARD_REFUSED ' + p);
  if (problems.length) process.exit(1);
  console.log(`GUARD_PASS mode=${mode}`);
}
