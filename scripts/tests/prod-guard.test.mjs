import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authSettings } from '../../ops/prod/configure-supabase.mjs';
import { checkBuild, checkDb, checkEnv, loadTarget } from '../../ops/prod/guard-target.mjs';

const REF = 'abcdefghijklmnopqrst', DEV = 'nmbpjdltirotoifwuzat';
const committed = JSON.parse(readFileSync(new URL('../../ops/prod/target.json', import.meta.url), 'utf8'));
const target = { ...committed, supabaseRef: REF };
const jwt = claims => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'x'].join('.');
const env = changes => Object.entries({
  NEXT_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co`, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  DAO_SUPABASE_SECRET_KEY: 'sb_secret_test', DAO_PUBLIC_URL: 'https://dao.tn', RESEND_API_KEY: 'test',
  DAO_EMAIL_FROM: 'D.A.O <notifications@dao.tn>', ...changes,
}).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${v}`).join('\n');
const db = (host, user = 'postgres', rest = ':5432/postgres?sslmode=require') => `postgresql://${user}:x@${host}${rest}`;
const has = (problems, text) => assert.ok(problems.some(p => p.includes(text)), `${text} attendu dans ${JSON.stringify(problems)}`);

test('la cible versionnée interdit DEV et refuse tout tant que le projet PROD n’est pas déclaré', () => {
  for (const word of [DEV, 'logiclab.fr', 'dao-dev']) assert.ok(committed.forbidden.includes(word));
  assert.deepEqual(loadTarget(committed).problems, []);
  assert.match(committed.publishableKey, /^sb_publishable_/);
  has(loadTarget({ ...target, supabaseRef: null }).problems, 'non déclaré');
  has(loadTarget({ ...target, supabaseRef: DEV }).problems, 'désigne DEV');
  has(loadTarget({ ...target, publicUrl: 'https://dao-dev.logiclab.fr' }).problems, 'https://dao.tn');
  has(loadTarget({ ...target, forbidden: [] }).problems, 'interdites absente');
  assert.deepEqual(loadTarget(target).problems, []);
});
test('une répétition ne peut jamais viser un projet hébergé', () => {
  has(loadTarget({ ...target, rehearsal: true, publicUrl: 'http://127.0.0.1:3100', supabaseUrl: `https://${DEV}.supabase.co` }).problems, 'hors machine locale');
});
test('environnement : complet, PROD et sans confusion de clés', () => {
  assert.deepEqual(checkEnv(target, env()), []);
  has(checkEnv(target, env({ RESEND_API_KEY: undefined })), 'RESEND_API_KEY manquant');
  has(checkEnv(target, env({ NEXT_PUBLIC_SUPABASE_URL: `https://${DEV}.supabase.co` })), 'référence DEV');
  has(checkEnv(target, env({ DAO_PUBLIC_URL: 'https://dao-dev.logiclab.fr' })), 'référence DEV');
  has(checkEnv(target, env({ DAO_SUPABASE_SECRET_KEY: jwt({ role: 'service_role', ref: DEV }) })), 'autre projet');
  has(checkEnv(target, env({ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt({ role: 'service_role', ref: REF }) })), 'contient une clé secrète');
  has(checkEnv(target, env({ DAO_SUPABASE_SECRET_KEY: 'sb_publishable_x' })), 'clé serveur');
  has(checkEnv(target, env({ DAO_EMAIL_FROM: 'D.A.O <x@exemple.com>' })), 'expéditeur');
  has(checkEnv(target, env({ DAO_OCE_ENABLED: '1' })), 'inattendu');
  // Aucune valeur n'apparaît dans les messages.
  assert.ok(!checkEnv(target, env({ DAO_SUPABASE_SECRET_KEY: 'valeur-a-ne-pas-montrer' })).join().includes('valeur-a-ne-pas-montrer'));
});
test('base : seul le projet déclaré, chiffré, en mode session', () => {
  assert.deepEqual(checkDb(target, db(`db.${REF}.supabase.co`)), []);
  assert.deepEqual(checkDb(target, db('aws-0-eu-west-1.pooler.supabase.com', `postgres.${REF}`)), []);
  has(checkDb(target, db(`db.${DEV}.supabase.co`)), 'référence DEV');
  has(checkDb(target, db('aws-0-eu-west-1.pooler.supabase.com', `postgres.${DEV}`)), 'référence DEV');
  has(checkDb(target, db('db.autre.supabase.co')), 'projet déclaré');
  has(checkDb(target, db(`db.${REF}.supabase.co`, 'postgres', ':5432/postgres')), 'chiffrée');
  has(checkDb(target, db('aws-0-eu-west-1.pooler.supabase.com', `postgres.${REF}`, ':6543/postgres?sslmode=require')), 'session');
  has(checkDb(target, undefined), 'absente');
});
test('build : refuse DEV et les clés secrètes dans les fichiers produits', () => {
  const url = `https://${REF}.supabase.co`, environment = { NEXT_PUBLIC_SUPABASE_URL: url };
  const make = text => { const dir = mkdtempSync(join(tmpdir(), 'dao-guard-')); mkdirSync(join(dir, 'static')); writeFileSync(join(dir, 'static/a.js'), text); return dir; };
  assert.deepEqual(checkBuild(target, make(`"${url}"`), environment), []);
  has(checkBuild(target, make(`"${url}" "https://dao-dev.logiclab.fr"`), environment), 'contient');
  has(checkBuild(target, make(`"${url}" "sb_secret_abcdefghijklmnop"`), environment), 'clé secrète');
  has(checkBuild(target, make(`"${url}" "${jwt({ role: 'service_role' })}"`), environment), 'service_role');
  has(checkBuild(target, make('rien'), environment), 'ne recevrait pas');
});
test('Supabase PROD : confirmation d’e-mail, retours limités à dao.tn et cinq modèles français', () => {
  const s = authSettings(committed, 're_x', new URL('../../dao-backend', import.meta.url).pathname);
  assert.equal(s.mailer_autoconfirm, false);
  assert.equal(s.external_anonymous_users_enabled, false);
  assert.equal(s.uri_allow_list, 'https://dao.tn/**');
  for (const name of ['invite', 'recovery', 'confirmation', 'email_change', 'magic_link']) assert.ok(s[`mailer_templates_${name}_content`].includes('{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}'), name);
});
