#!/usr/bin/env bash
# Première mise en service de dao.tn à côté de DEV (#848) : une commande, en root, sur le VPS. Rejouable.
#   git clone --depth 1 https://github.com/Khaey/Dao.git /root/dao-install && bash /root/dao-install/ops/prod/mise-en-service.sh
# Demande : jeton Supabase, clé Resend, e-mail et nom du premier Admin. Rien n'est affiché ni versionné.
# Prépare le serveur, le projet Supabase, la base et le premier Admin. Ne publie rien : le site reste sur « Bientôt en ligne ».
set -Eeuo pipefail
umask 077
[ "$(id -u)" = 0 ] || { echo 'À lancer en root (sudo -i)' >&2; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; BACKEND="$(cd "$HERE/../../dao-backend" && pwd)"
TARGET="${DAO_TARGET_FILE:-$HERE/target.json}"; ETC=/etc/dao-prod; DONE="$ETC/initialise"
step='démarrage'; WORK=''
trap 'echo "ARRET $step. Rien n’est publié ; la commande peut être relancée." >&2' ERR
trap '[ -z "$WORK" ] || rm -rf -- "$WORK"' EXIT
ask() { # variable question [secret]
  [ -n "${!1:-}" ] && return
  local value; if [ "${3:-}" = secret ]; then read -rsp "$2 : " value; echo; else read -rp "$2 : " value; fi
  [ -n "$value" ] || { echo 'Réponse vide' >&2; false; }
  printf -v "$1" %s "$value"
}

step='questions'
ask SUPABASE_ACCESS_TOKEN 'Jeton Supabase (sbp_…, invisible)' secret
ask RESEND_API_KEY 'Clé Resend (re_…, invisible)' secret
if [ ! -e "$DONE" ]; then ask DAO_ADMIN_EMAIL 'E-mail du premier Admin'; ask DAO_ADMIN_NAME 'Nom du premier Admin'; fi

step='installation du serveur'
WORK="$(mktemp -d /var/tmp/dao-service.XXXXXX)"; chmod 0755 "$WORK"
# Gardée jusqu'à son affichage final : un premier essai interrompu ne perd pas la clé.
KEY=/root/.dao-prod-deploy
if [ ! -s /home/dao-prod/.ssh/authorized_keys ]; then
  [ -s "$KEY" ] || ssh-keygen -q -t ed25519 -N '' -C dao-prod-github -f "$KEY"
  DAO_DEPLOY_PUBLIC_KEY="$(cut -d' ' -f1,2 "$KEY.pub")"; export DAO_DEPLOY_PUBLIC_KEY
fi
DAO_TARGET_FILE="$TARGET" bash "$HERE/bootstrap-prod.sh" --with-dev > "$WORK/bootstrap.log" 2>&1 || { tail -20 "$WORK/bootstrap.log" >&2; false; }
echo 'OK  serveur préparé, DEV conservé'

step='réglage du projet Supabase'
SUPABASE_ACCESS_TOKEN="$SUPABASE_ACCESS_TOKEN" RESEND_API_KEY="$RESEND_API_KEY" /usr/bin/node "$HERE/configure-supabase.mjs" "$TARGET" "$BACKEND" "$ETC"
unset SUPABASE_ACCESS_TOKEN RESEND_API_KEY
chown root:dao-prod "$ETC/dao-prod.env" "$ETC/backup.env"; chmod 0640 "$ETC/dao-prod.env" "$ETC/backup.env"
echo 'OK  Supabase réglé'

if [ ! -e "$DONE" ]; then
  step='création de la base'
  # Copie lisible par dao-prod, qui n'a pas accès au dossier de root.
  mkdir -p "$WORK/dao-backend"; cp -r "$BACKEND/supabase" "$WORK/dao-backend/"; cp -r "$HERE" "$WORK/prod"; chmod -R a+rX "$WORK/dao-backend" "$WORK/prod"
  DB="$(sed -n 's/^DAO_PROD_DB_URL=//p' "$ETC/backup.env")"
  sql() { psql "$DB" -XAqt -v ON_ERROR_STOP=1 "$@"; }
  # Un nouveau mot de passe met quelques secondes à être reconnu.
  for _ in $(seq 20); do sql -c 'select 1' >/dev/null 2>&1 && break; sleep 3; done; sql -c 'select 1' >/dev/null
  migrate() { sudo -u dao-prod -H env --chdir=/ DAO_PROD_DB_URL="$DB" bash "$WORK/prod/migrate.sh" "$ETC/target.json" "$WORK/dao-backend" "$@"; }
  plan="$(migrate)"
  if grep -q ' appliquees=0 ' <<<"$plan"; then migrate --apply | tail -1
  elif ! grep -q 'en_attente=0$' <<<"$plan"; then echo 'Base commencée puis complétée depuis : continuer par la promotion GitHub' >&2; false; fi
  echo 'OK  base créée'

  step='données de lancement'
  clean() { sql -v phase="$1" -f "$HERE/data/check-clean.sql" | tail -1 | /usr/bin/node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));if(!r.pass){console.error("Base inattendue :",JSON.stringify(r.problems));process.exit(1)}'; }
  sql -f "$HERE/data/territories.sql" >/dev/null
  if [ "$(sql -c 'select count(*) from auth.users')" = 0 ]; then clean schema; fi

  step='premier Admin'
  PASSWORD="Dao-$(openssl rand -hex 8)"
  # Le mot de passe provisoire et la clé ne passent jamais par la ligne de commande.
  DAO_ADMIN_EMAIL="$DAO_ADMIN_EMAIL" PASSWORD="$PASSWORD" /usr/bin/node --input-type=module - "$ETC/dao-prod.env" "$HERE/guard-target.mjs" <<'JS'
import { readFileSync } from 'node:fs';
const { parseEnv } = await import(process.argv[3]);
const env = parseEnv(readFileSync(process.argv[2], 'utf8')).values, key = env.DAO_SUPABASE_SECRET_KEY, email = process.env.DAO_ADMIN_EMAIL.trim().toLowerCase();
const call = async (method, path, body) => { const r = await fetch(env.NEXT_PUBLIC_SUPABASE_URL + '/auth/v1/admin/users' + path, { method, headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); if (!r.ok) throw Error(`Création du compte : HTTP ${r.status}`); return r.json(); };
const body = { email, password: process.env.PASSWORD, email_confirm: true };
const found = (await call('GET', '?per_page=1000')).users.find(u => u.email === email);
await call(found ? 'PUT' : 'POST', found ? '/' + found.id : '', body);
JS
  if [ "$(sql -c "select count(*) from public.user_roles where role='dao_admin'")" = 0 ]; then
    sql -v admin_email="$DAO_ADMIN_EMAIL" -v admin_name="$DAO_ADMIN_NAME" -f "$HERE/data/first-admin.sql" >/dev/null
  fi
  sql -v admin_email="$DAO_ADMIN_EMAIL" -f "$HERE/data/launch-reference.sql" >/dev/null
  clean launch
  touch "$DONE"
  echo 'OK  territoires, prix indicatifs et premier Admin'
fi

step='récapitulatif'
echo; echo '=== À NOTER MAINTENANT, dans votre gestionnaire de mots de passe ==='
[ -z "${PASSWORD:-}" ] || printf 'Admin : %s\nMot de passe provisoire : %s   (à changer à la première connexion)\n' "$DAO_ADMIN_EMAIL" "$PASSWORD"
printf 'Clé des sauvegardes : %s\n' "$(cat "$ETC/backup.passphrase")"
printf 'Lien d’essai privé : https://dao.tn/beta/%s\n' "$(sed -n 's/^DAO_BETA_CODE=//p' "$ETC/caddy.env")"
echo; echo '=== À COLLER DANS GITHUB, environnement « production » ==='
printf 'PROD_SSH_HOST_FINGERPRINT\n%s\n' "$(ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub | awk '{print $2}')"
if [ -s "$KEY" ]; then echo 'PROD_SSH_KEY'; cat "$KEY"; rm -f "$KEY" "$KEY.pub"; else echo 'PROD_SSH_KEY : déjà donnée lors du premier passage'; fi
echo; echo 'SERVICE_READY  Supprimer maintenant le jeton Supabase. Rien n’est encore public.'
