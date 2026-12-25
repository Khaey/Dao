#!/usr/bin/env node
// Règle le projet Supabase PROD par l'API officielle et écrit les fichiers d'accès du serveur (#848).
// Usage : SUPABASE_ACCESS_TOKEN=... RESEND_API_KEY=... configure-supabase.mjs <target.json> <dossier dao-backend> <dossier etc>
//   --emails en premier argument : n'applique que les modèles d'e-mail (seul SUPABASE_ACCESS_TOKEN est requis).
// Rejouable : une base déjà configurée garde son mot de passe. N'affiche jamais une valeur secrète.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkDb, checkEnv, loadTarget, parseEnv } from './guard-target.mjs';

export function emailTemplates(backend) {
  const toml = readFileSync(join(backend, 'supabase/config.toml'), 'utf8');
  const out = {};
  for (const [, name, subject, path] of toml.matchAll(/^\[auth\.email\.template\.(\w+)\]\nsubject = "([^"]+)"\ncontent_path = "\.\/([^"]+)"/gm)) {
    out[`mailer_subjects_${name}`] = subject;
    out[`mailer_templates_${name}_content`] = readFileSync(join(backend, path), 'utf8');
  }
  if (Object.keys(out).length !== 10) throw Error('modèles d’e-mail incomplets');
  return out;
}

export function authSettings(target, resendKey, backend) {
  return {
    site_url: target.publicUrl, uri_allow_list: `${target.publicUrl}/**`,
    external_email_enabled: true, external_anonymous_users_enabled: false, disable_signup: false,
    mailer_autoconfirm: false, password_min_length: 8,
    smtp_admin_email: `notifications@${target.emailDomain}`, smtp_sender_name: 'D.A.O',
    smtp_host: 'smtp.resend.com', smtp_port: '465', smtp_user: 'resend', smtp_pass: resendKey,
    rate_limit_email_sent: 30, ...emailTemplates(backend),
  };
}

async function main(args) {
  const emailsOnly = args[0] === '--emails', [targetPath, backend, etc] = emailsOnly ? args.slice(1) : args;
  const { target, problems, supabaseUrl } = loadTarget(readFileSync(targetPath, 'utf8'));
  const token = process.env.SUPABASE_ACCESS_TOKEN, resend = process.env.RESEND_API_KEY;
  if (problems.length) throw Error(problems.join(' ; '));
  if (!token || (!resend && !emailsOnly)) throw Error('jeton Supabase ou clé Resend absent');
  // L'adresse de l'API ne se change que pour une répétition, sur la machine locale.
  const base = target.rehearsal === true ? process.env.DAO_REHEARSAL_API : 'https://api.supabase.com';
  if (target.rehearsal === true && !/^http:\/\/127\.0\.0\.1:\d+$/.test(base ?? '')) throw Error('API de répétition hors machine locale');
  const ref = target.rehearsal === true ? 'repetition' : target.supabaseRef;
  const api = async (method, path, body) => {
    const r = await fetch(`${base}/v1/projects/${ref}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw Error(`API Supabase ${method} ${path || '/'} : HTTP ${r.status}${r.status === 401 ? ' (jeton refusé)' : ''}`);
    return r.status === 204 ? null : r.json();
  };

  const project = await api('GET', '');
  if (project.name !== 'DAO-PROD' || project.status !== 'ACTIVE_HEALTHY') throw Error(`projet inattendu ou indisponible : ${project.name}, ${project.status}`);

  const apply = async wanted => {
    await api('PATCH', '/config/auth', wanted);
    const actual = await api('GET', '/config/auth');
    // Le mot de passe SMTP n'est jamais relu en clair par l'API.
    const differing = Object.keys(wanted).filter(k => k !== 'smtp_pass' && String(actual[k]).trim() !== String(wanted[k]).trim());
    if (differing.length) throw Error('réglages de connexion non appliqués : ' + differing.join(', '));
  };
  if (emailsOnly) { await apply(emailTemplates(backend)); console.log('EMAILS_CONFIGURED modèles d’e-mail à jour'); return; }

  let keys = await api('GET', '/api-keys?reveal=true');
  if (!keys.some(k => k.type === 'secret' && k.api_key)) { await api('POST', '/api-keys', { type: 'secret', name: 'dao_prod' }); keys = await api('GET', '/api-keys?reveal=true'); }
  const secret = keys.find(k => k.type === 'secret' && k.api_key)?.api_key;
  if (!secret || !keys.some(k => k.type === 'publishable' && k.api_key === target.publishableKey)) throw Error('clés du projet différentes de celles déclarées dans target.json');

  await apply(authSettings(target, resend, backend));
  console.log('AUTH_CONFIGURED site, confirmation par e-mail, modèles et envoi');

  const env = [`NEXT_PUBLIC_SUPABASE_URL=${supabaseUrl}`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${target.publishableKey}`, `DAO_SUPABASE_SECRET_KEY=${secret}`,
    `DAO_PUBLIC_URL=${target.publicUrl}`, `RESEND_API_KEY=${resend}`, `DAO_EMAIL_FROM=D.A.O <notifications@${target.emailDomain}>`, 'NODE_ENV=production', 'NEXT_TELEMETRY_DISABLED=1', ''].join('\n');
  const refused = checkEnv(target, env);
  if (refused.length) throw Error(refused.join(' ; '));

  const dbFile = join(etc, 'backup.env');
  const current = existsSync(dbFile) ? parseEnv(readFileSync(dbFile, 'utf8')).values.DAO_PROD_DB_URL : '';
  if (current && !checkDb(target, current).length) console.log('DATABASE_KEPT accès déjà en place');
  else {
    const pool = (await api('GET', '/config/database/pooler')).find(p => p.database_type === 'PRIMARY');
    if (!pool) throw Error('adresse de connexion à la base introuvable');
    const password = randomBytes(24).toString('hex');
    const url = target.rehearsal === true
      ? `postgresql://postgres:${password}@${pool.db_host}:${pool.db_port}/postgres?sslmode=disable`
      : `postgresql://postgres.${ref}:${password}@${pool.db_host}:5432/postgres?sslmode=require`;
    const bad = checkDb(target, url);
    if (bad.length) throw Error(bad.join(' ; '));
    // Écrit avant le changement : une coupure ne laisse jamais un mot de passe inconnu.
    writeFileSync(dbFile, `DAO_PROD_DB_URL=${url}\n`);
    try { await api('PATCH', '/database/password', { password }); }
    catch (error) { writeFileSync(dbFile, 'DAO_PROD_DB_URL=\n'); throw error; }
    console.log('DATABASE_CONFIGURED nouveau mot de passe, connexion chiffrée');
  }
  writeFileSync(join(etc, 'dao-prod.env'), env);
  console.log('ENV_WRITTEN');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => { console.error('CONFIGURE_REFUSED ' + error.message); process.exit(1); });
}
