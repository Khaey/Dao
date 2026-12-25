#!/usr/bin/env bash
# Répète mise-en-service.sh et acces.sh sur une machine jetable (#848) : faux DEV, pile Supabase locale, API Supabase imitée.
# Usage : rehearsal-service.sh <dossier de travail>. Aucun accès hébergé, aucun secret réel.
set -Eeuo pipefail
WORK="$(readlink -m "${1:?dossier}")"; HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$WORK"; step='démarrage'
trap 'echo "FAIL  $step (ligne $LINENO)" >&2' ERR
pass() { echo "PASS  $step"; }
refused() { local want="$1" out; shift; if out="$("$@" 2>&1)"; then echo "accepté à tort : $want" >&2; return 1; fi; grep -q -- "$want" <<<"$out" || { tail -5 <<<"$out" >&2; return 1; }; }
key() { sed -n "s/^$1=//p" "$WORK/c/keys.env"; }

step='pile et API imitée'
"$HERE/rehearsal-stack.sh" start "$WORK/c" dao-prod-c 57
printf '{"name":"repetition","rehearsal":true,"publicUrl":"http://127.0.0.1:3100","emailDomain":"dao.test","supabaseRef":null,"publishableKey":"%s","supabaseUrl":"%s","forbidden":["nmbpjdltirotoifwuzat","logiclab.fr","dao-dev"]}\n' "$(key PUBLISHABLE)" "$(key API)" > "$WORK/target.json"
cat > "$WORK/api.mjs" <<'JS'
import http from 'node:http'; import { execFileSync } from 'node:child_process';
let auth = {}; const { DB, PUB, SEC } = process.env;
http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
  const send = (v, c = 200) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(v)); };
  if (q.headers.authorization !== 'Bearer sbp_repetition') return send({}, 401);
  const path = q.url.replace('/v1/projects/repetition', '').split('?')[0], body = b ? JSON.parse(b) : null;
  if (path === '') return send({ name: 'DAO-PROD', status: 'ACTIVE_HEALTHY' });
  if (path === '/api-keys') return send([{ type: 'publishable', api_key: PUB }, { type: 'secret', api_key: SEC }]);
  if (path === '/config/auth') { if (body) auth = { ...auth, ...body }; return send({ ...auth, smtp_pass: 'masqué' }); }
  if (path === '/config/database/pooler') return send([{ database_type: 'PRIMARY', db_host: '127.0.0.1', db_port: 57322 }]);
  if (path === '/database/password') { execFileSync('psql', [DB, '-Xqc', `alter user postgres password '${body.password}'`]); return send({}); }
  send({}, 404); }); }).listen(57399, '127.0.0.1');
JS
# Comme l'API réelle, seul l'administrateur de la plateforme change ce mot de passe.
DB="$(key DB | sed 's/postgres:postgres@/supabase_admin:postgres@/')" PUB="$(key PUBLISHABLE)" SEC="$(key SECRET)" node "$WORK/api.mjs" & api=$!
trap 'kill $api 2>/dev/null || true; "$HERE/rehearsal-stack.sh" stop "$WORK/c"' EXIT
pass

step='refus d’un mauvais jeton, sans rien laisser d’actif'
sudo mkdir -p /opt/dao/www /etc/dao /etc/caddy; echo 'instance DEV' | sudo tee /opt/dao/www/index.html >/dev/null
# Un agent des serveurs GitHub (outbound-proxy) occupe parfois 127.0.0.2:443 : Caddy écoute donc sur 127.0.0.1 seulement, ici.
printf '{\n    default_bind 127.0.0.1\n}\ndao-dev.test {\n    tls internal\n    reverse_proxy 127.0.0.1:3000\n}\n' | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemd-run -q --unit=faux-dev python3 -m http.server 3000 --bind 127.0.0.1 --directory /opt/dao/www
service() { sudo env PATH="$PATH" DAO_TARGET_FILE="$WORK/target.json" DAO_REHEARSAL_API=http://127.0.0.1:57399 SUPABASE_ACCESS_TOKEN="$1" RESEND_API_KEY=re_repetition DAO_ADMIN_EMAIL=Admin@dao.test DAO_ADMIN_NAME='Admin Répétition' bash "$HERE/mise-en-service.sh"; }
refused 'jeton refusé' service sbp_faux
pass

step='mise en service en une commande'
service sbp_repetition > "$WORK/sortie.txt" 2>&1 || { tail -30 "$WORK/sortie.txt" >&2; false; }
grep -q SERVICE_READY "$WORK/sortie.txt"; grep -q 'BEGIN OPENSSH PRIVATE KEY' "$WORK/sortie.txt"
if grep -qE "sbp_repetition|re_repetition|$(key SECRET)|postgresql://" "$WORK/sortie.txt"; then echo 'secret affiché' >&2; false; fi
# Comme dans rehearsal.sh : une minute au plus pour le premier certificat interne, journal de Caddy affiché en cas d'échec.
dev_ok() { curl -fsSk --resolve dao-dev.test:443:127.0.0.1 https://dao-dev.test/ | grep -q 'instance DEV'; }
for _ in $(seq 30); do dev_ok 2>/dev/null && break; sleep 2; done
dev_ok || { sudo systemctl status caddy.service --no-pager >&2 || true; sudo journalctl -u caddy.service --no-pager -n 40 >&2; sudo ss -tanp 'sport = :443' >&2; false; }
[ "$(curl -sk --resolve dao.tn:443:127.0.0.1 -o /dev/null -w '%{http_code}' https://dao.tn/)" = 503 ]
password="$(sed -n 's/^Mot de passe provisoire : \([^ ]*\).*/\1/p' "$WORK/sortie.txt")"
login() { curl -fsS -H "apikey: $(key PUBLISHABLE)" -H 'content-type: application/json' "$(key API)/auth/v1/token?grant_type=password" -d "{\"email\":\"admin@dao.test\",\"password\":\"$password\"}" >/dev/null; }
login
sudo -u dao-prod test -r /etc/dao-prod/backup.env
if sudo -u nobody test -r /etc/dao-prod/dao-prod.env; then false; fi
pass

step='seconde exécution sans effet sur la base ni le mot de passe'
before="$(sudo sha256sum /etc/dao-prod/backup.env /etc/dao-prod/backup.passphrase /etc/dao-prod/caddy.env)"
service sbp_repetition > "$WORK/sortie-2.txt" 2>&1 || { tail -30 "$WORK/sortie-2.txt" >&2; false; }
[ "$before" = "$(sudo sha256sum /etc/dao-prod/backup.env /etc/dao-prod/backup.passphrase /etc/dao-prod/caddy.env)" ]
grep -q 'déjà donnée' "$WORK/sortie-2.txt"; login
pass

step='renouvellement des clés'
old_auth="$(sudo cat /home/dao-prod/.ssh/authorized_keys)"; old_env="$(sudo cat /etc/dao-prod/caddy.env)"; old_pass="$(sudo sha256sum /etc/dao-prod/backup.passphrase)"
sudo bash "$HERE/renouveler-cles.sh" > "$WORK/cles.txt"; grep -q CLES_RENOUVELEES "$WORK/cles.txt"
[ "$old_auth" != "$(sudo cat /home/dao-prod/.ssh/authorized_keys)" ]; [ "$old_env" != "$(sudo cat /etc/dao-prod/caddy.env)" ]; [ "$old_pass" != "$(sudo sha256sum /etc/dao-prod/backup.passphrase)" ]
sudo -u dao-prod test -r /etc/dao-prod/backup.passphrase
sed -n '/BEGIN OPENSSH/,/END OPENSSH/p' "$WORK/cles.txt" > "$WORK/deploy"; chmod 0600 "$WORK/deploy"
sudo grep -Fqx "restrict $(ssh-keygen -yf "$WORK/deploy" | cut -d' ' -f1,2)" /home/dao-prod/.ssh/authorized_keys
new_code="$(sudo sed -n 's/^DAO_BETA_CODE=//p' /etc/dao-prod/caddy.env)"; old_code="$(sed -n 's/^DAO_BETA_CODE=//p' <<<"$old_env")"
join() { curl -sk --resolve dao.tn:443:127.0.0.1 -o /dev/null -w '%{http_code}' "https://dao.tn/beta/$1"; }
[ "$(join "$new_code")" = 302 ]; [ "$(join "$old_code")" = 404 ]
pass

step='modèles d’e-mail seuls'
emails() { sudo env DAO_TARGET_FILE="$WORK/target.json" DAO_REHEARSAL_API=http://127.0.0.1:57399 DAO_UPSTREAM_URL="$1" SUPABASE_ACCESS_TOKEN="$2" bash "$HERE/appliquer-emails.sh"; }
refused 'ne connaît pas encore' emails http://127.0.0.1:3100 sbp_repetition
node -e "require('http').createServer((q, s) => { s.writeHead(302, { location: '/auth/login' }); s.end(); }).listen(57398, '127.0.0.1')" & app=$!; sleep 1
refused 'jeton refusé' emails http://127.0.0.1:57398 sbp_faux
emails http://127.0.0.1:57398 sbp_repetition > "$WORK/emails.txt"; grep -q EMAILS_CONFIGURED "$WORK/emails.txt"; kill $app
pass

step='ouverture refusée sans pages légales ni DNS'
refused 'pages légales incomplètes' sudo bash "$HERE/acces.sh" public
refused 'pas ce serveur\|ne répond pas' sudo bash "$HERE/acces.sh" certificat
refused 'mentions légales incomplètes' sudo bash "$HERE/acces.sh" vitrine
sudo mkdir -p /opt/dao-prod/current/dao-frontend/.next/server/app
echo '<main data-legal="complet">' | sudo tee /opt/dao-prod/current/dao-frontend/.next/server/app/mentions-legales.html >/dev/null
sudo bash "$HERE/acces.sh" page
sudo bash "$HERE/acces.sh" vitrine; sudo grep -qx 'DAO_ACCESS=vitrine' /etc/dao-prod/caddy.env
sudo bash "$HERE/acces.sh" public; sudo grep -qx 'DAO_ACCESS=public' /etc/dao-prod/caddy.env
sudo bash "$HERE/acces.sh" beta; sleep 2
[ "$(curl -sk --resolve dao.tn:443:127.0.0.1 -o /dev/null -w '%{http_code}' https://dao.tn/)" = 503 ]
pass
echo 'SERVICE_REHEARSAL_PASS'
