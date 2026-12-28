#!/usr/bin/env bash
# Répétition complète de la mise en production sur des ressources jetables (#848 T2 à T6).
# Usage : rehearsal.sh system|process <dossier de travail>
#   system  : machine Ubuntu 24.04 neuve et jetable (GitHub Actions) : vrai systemd, vrai Caddy, vrai compte dao-prod.
#   process : poste de développement : mêmes scripts, service simulé, sans Caddy ni installation système.
# Deux piles Supabase indépendantes jouent la PROD (A) et le projet de secours (B). Aucun accès à DEV.
set -Eeuo pipefail
MODE="${1:?system|process}"; WORK="$(readlink -m "${2:?dossier}")"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
SHA="$(git -C "$ROOT" rev-parse HEAD)"; BASE=http://127.0.0.1:3100
mkdir -p "$WORK"; REPORT="$WORK/report.txt"; : > "$REPORT"
step="démarrage"
pass() { echo "PASS  $1" | tee -a "$REPORT"; }
trap 'echo "FAIL  $step (ligne $LINENO)" | tee -a "$REPORT" >&2' ERR
# refused <texte attendu> <commande...> : la commande doit échouer ET donner la bonne raison.
refused() { local want="$1" out; shift; if out="$("$@" 2>&1)"; then echo "accepté à tort : $want" >&2; return 1; fi; grep -q -- "$want" <<<"$out" || { echo "raison inattendue : $out" | tail -5 >&2; return 1; }; }
key() { sed -n "s/^$2=//p" "$WORK/$1/keys.env"; }
query() { psql "$(key "$1" DB)" -XAqt -v ON_ERROR_STOP=1 "${@:2}"; }
target() { printf '{"name":"repetition-%s","rehearsal":true,"publicUrl":"%s","emailDomain":"dao.test","supabaseRef":null,"supabaseUrl":"%s","forbidden":["nmbpjdltirotoifwuzat","logiclab.fr","logiclab.invalid","dao-dev"]}\n' "$1" "$BASE" "$(key "$1" API)" > "$WORK/target-$1.json"; }
envfile() { printf 'NEXT_PUBLIC_SUPABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\nDAO_SUPABASE_SECRET_KEY=%s\nDAO_PUBLIC_URL=%s\nRESEND_API_KEY=repetition-sans-envoi\nDAO_EMAIL_FROM=D.A.O <notifications@dao.test>\nNODE_ENV=production\nNEXT_TELEMETRY_DISABLED=1\n' "$(key "$1" API)" "$(key "$1" PUBLISHABLE)" "$(key "$1" SECRET)" "$BASE" > "$WORK/env-$1"; }

step='deux projets Supabase indépendants'
"$HERE/rehearsal-stack.sh" start "$WORK/a" dao-prod-a 55 & a=$!
"$HERE/rehearsal-stack.sh" start "$WORK/b" dao-prod-b 56 & b=$!
wait $a; wait $b
for s in a b; do target $s; envfile $s; done
pass "$step"

step='construction du paquet sans référence DEV'
( set -a; NEXT_PUBLIC_SUPABASE_URL="$(key a API)"; NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$(key a PUBLISHABLE)"; set +a
  bash "$HERE/package.sh" "$SHA" "$WORK/target-a.json" "$WORK/good.tar.gz" > "$WORK/package.log" 2>&1 ) || { tail -30 "$WORK/package.log" >&2; false; }
GOOD="$(sha256sum "$WORK/good.tar.gz" | cut -d' ' -f1)"
pass "$step"

step='installation du serveur'
if [ "$MODE" = system ]; then
  # Un faux DEV occupe déjà la machine, comme sur le VPS OVH actuel.
  sudo mkdir -p /opt/dao/www /etc/dao /etc/caddy; echo 'instance DEV' | sudo tee /opt/dao/www/index.html >/dev/null
  # Un agent des serveurs GitHub (outbound-proxy) occupe parfois 127.0.0.2:443 : Caddy écoute donc sur 127.0.0.1 seulement, ici.
  printf '{\n    default_bind 127.0.0.1\n}\ndao-dev.test {\n    tls internal\n    reverse_proxy 127.0.0.1:3000\n}\n' | sudo tee /etc/caddy/Caddyfile >/dev/null
  dev_config="$(sha256sum < /etc/caddy/Caddyfile)"
  sudo systemd-run -q --unit=faux-dev python3 -m http.server 3000 --bind 127.0.0.1 --directory /opt/dao/www
  refused 'héberge DEV' sudo env DAO_TARGET_FILE="$WORK/target-a.json" bash "$HERE/bootstrap-prod.sh"
  sudo env DAO_TARGET_FILE="$WORK/target-a.json" bash "$HERE/bootstrap-prod.sh" --with-dev > "$WORK/bootstrap.log" 2>&1 || { tail -30 "$WORK/bootstrap.log" >&2; false; }
  code_before="$(sudo sha256sum /etc/dao-prod/caddy.env /etc/dao-prod/backup.passphrase)"
  sudo env DAO_TARGET_FILE="$WORK/target-a.json" bash "$HERE/bootstrap-prod.sh" --with-dev > "$WORK/bootstrap-2.log" 2>&1
  [ "$code_before" = "$(sudo sha256sum /etc/dao-prod/caddy.env /etc/dao-prod/backup.passphrase)" ]
  ETC=/etc/dao-prod; STATE=/var/lib/dao-prod
  dev_ok() { curl -fsSk --resolve dao-dev.test:443:127.0.0.1 https://dao-dev.test/ | grep -q 'instance DEV'; }
  # Le premier certificat interne peut tarder sur un serveur jetable : une minute au plus, journal affiché en cas d'échec.
  for _ in $(seq 30); do dev_ok 2>/dev/null && break; sleep 2; done
  dev_ok || { sudo journalctl -u caddy.service --no-pager -n 40 >&2; false; }
  [ "$(grep -v '^import /etc/caddy/dao-prod.caddy$' /etc/caddy/Caddyfile | sha256sum)" = "$dev_config" ]
  sudo cp -r "$HERE" /var/lib/dao-prod/scripts; sudo cp "$WORK/good.tar.gz" /var/lib/dao-prod/incoming/good.tar.gz
  sudo chown -R dao-prod:dao-prod /var/lib/dao-prod/scripts /var/lib/dao-prod/incoming
  SCRIPTS=/var/lib/dao-prod/scripts; IN=/var/lib/dao-prod/incoming
  prod() { sudo -u dao-prod -H env DAO_BACKUP_PASSPHRASE_FILE="$ETC/backup.passphrase" DAO_PROD_DB_URL="$(key "$ACTIVE" DB)" PATH=/usr/local/bin:/usr/bin:/bin "$@"; }
  use() { ACTIVE="$1"; sudo cp "$WORK/env-$1" $ETC/dao-prod.env; sudo cp "$WORK/target-$1.json" $ETC/target.json; echo "DAO_PROD_DB_URL=$(key "$1" DB)" | sudo tee $ETC/backup.env >/dev/null; }
else
  export DAO_REHEARSAL=1 DAO_REHEARSAL_ROOT="$WORK/server" DAO_REHEARSAL_SERVICE="$WORK/service.sh"
  ETC="$WORK/server/etc"; STATE="$WORK/server/state"; SCRIPTS="$HERE"; IN="$WORK"
  mkdir -p "$ETC" "$STATE"; openssl rand -base64 48 > "$ETC/backup.passphrase"
  # Même commande que l'unité systemd, dans un environnement vide comme elle.
  cat > "$WORK/service.sh" <<EOF
#!/usr/bin/env bash
pid="$WORK/app.pid"
stop() { [ ! -s "\$pid" ] || { kill "\$(cat "\$pid")" 2>/dev/null; while kill -0 "\$(cat "\$pid")" 2>/dev/null; do sleep .1; done; rm -f "\$pid"; }; return 0; }
case "\$1" in
  stop) stop ;;
  restart) stop; cd "$WORK/server/opt/current/dao-frontend" || exit 1; mapfile -t vars < <(grep -E '^[A-Z]' "$ETC/dao-prod.env")
    env -i PATH=/usr/bin:/bin "\${vars[@]}" $(command -v node) $(sed -n 's#^ExecStart=/usr/bin/node ##p' "$HERE/dao-prod.service") > "$WORK/app.log" 2>&1 9>&- & echo \$! > "\$pid"; sleep .5 ;;
  is-active) kill -0 "\$(cat "\$pid" 2>/dev/null)" 2>/dev/null ;;
esac
EOF
  chmod +x "$WORK/service.sh"
  prod() { env DAO_BACKUP_PASSPHRASE_FILE="$ETC/backup.passphrase" DAO_PROD_DB_URL="$(key "$ACTIVE" DB)" "$@"; }
  use() { ACTIVE="$1"; cp "$WORK/env-$1" "$ETC/dao-prod.env"; cp "$WORK/target-$1.json" "$ETC/target.json"; echo "DAO_PROD_DB_URL=$(key "$1" DB)" > "$ETC/backup.env"; }
fi
# Copie lisible par le compte de service, qui n'a pas accès au dossier de la personne qui répète.
DEPOT="$(mktemp -d /tmp/dao-depot.XXXXXX)"; mkdir -p "$DEPOT/dao-backend/supabase"; cd /
cp -r "$ROOT"/dao-backend/supabase/{migrations,config.toml,templates} "$DEPOT/dao-backend/supabase/"; chmod -R a+rX "$DEPOT"
use a
pass "$step"

step='refus avant toute écriture : paquet altéré, projet DEV, base inconnue'
refused 'altéré' prod bash "$SCRIPTS/promote.sh" "$IN/good.tar.gz" "$(printf '0%.0s' {1..64})" "$SHA" 1
refused 'référence DEV' env DAO_PROD_DB_URL='postgresql://postgres.nmbpjdltirotoifwuzat:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require' node "$HERE/guard-target.mjs" db "$WORK/target-a.json"
refused 'ne vise pas le projet déclaré' node "$HERE/guard-target.mjs" env "$HERE/target.json" "$WORK/env-a"
sed 's#127.0.0.1:55321#nmbpjdltirotoifwuzat.supabase.co#' "$WORK/env-a" > "$WORK/env-dev"
refused 'NEXT_PUBLIC_SUPABASE_URL référence DEV' node "$HERE/guard-target.mjs" env "$WORK/target-a.json" "$WORK/env-dev"
[ "$(query a -c "select to_regclass('public.projects') is null")" = t ]
pass "$step"

step='promotion initiale : toutes les migrations depuis zéro'
prod bash "$SCRIPTS/migrate.sh" "$ETC/target.json" "$DEPOT/dao-backend" | grep -q ' appliquees=0 ' || { prod bash "$SCRIPTS/migrate.sh" "$ETC/target.json" "$DEPOT/dao-backend"; false; }
prod bash "$SCRIPTS/migrate.sh" "$ETC/target.json" "$DEPOT/dao-backend" --apply | tee "$WORK/migrate.log" | tail -1
grep -q "MIGRATE_DONE total=$(ls "$ROOT"/dao-backend/supabase/migrations/*.sql | wc -l)$" "$WORK/migrate.log"
pass "$step"

step='données de lancement et contrôle de base propre'
clean() { query a -v phase="$1" -f "$HERE/data/check-clean.sql" | tail -1 | node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));if(!r.pass){console.error("CLEAN_REFUSED",JSON.stringify(r.problems));process.exit(1)}'; }
refused CLEAN_REFUSED clean schema
query a -f "$HERE/data/territories.sql" >/dev/null; query a -f "$HERE/data/territories.sql" >/dev/null
clean schema
auth() { curl -fsS -H "apikey: $(key "$1" SECRET)" -H "Authorization: Bearer $(key "$1" SECRET)" -H 'content-type: application/json' "$(key "$1" API)$2" "${@:3}"; }
PASSWORD="Rep-$(openssl rand -hex 12)"
auth a /auth/v1/admin/users -d "{\"email\":\"admin@dao.test\",\"password\":\"$PASSWORD\",\"email_confirm\":true}" >/dev/null
query a -v admin_email=admin@dao.test -v admin_name='Admin répétition' -f "$HERE/data/first-admin.sql" >/dev/null
refused 'existe déjà' query a -v admin_email=admin@dao.test -v admin_name='Autre' -f "$HERE/data/first-admin.sql"
query a -v admin_email=admin@dao.test -f "$HERE/data/launch-reference.sql" >/dev/null
clean launch
pass "$step"

step='première mise en ligne'
prod bash "$SCRIPTS/promote.sh" "$IN/good.tar.gz" "$GOOD" "$SHA" 1 | tail -1
bash "$HERE/smoke.sh" "$BASE" >/dev/null
pass "$step"

step='parcours réel : compte, connexion, chantier et fichier'
login() { curl -fsS -H "apikey: $(key "$1" PUBLISHABLE)" -H 'content-type: application/json' "$(key "$1" API)/auth/v1/token?grant_type=password" -d "{\"email\":\"$2\",\"password\":\"$PASSWORD\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).access_token'; }
auth a /auth/v1/admin/users -d "{\"email\":\"client@dao.test\",\"password\":\"$PASSWORD\",\"email_confirm\":true}" >/dev/null
TOKEN="$(login a client@dao.test)"
app() { curl -fsS -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' "$BASE$1" -d "$2"; }
app /api/profile '{"display_name":"Client répétition","account_type":"client"}' >/dev/null
PLACE="$(query a -c "select format('{\"project_type\":\"renovation\",\"governorate_id\":\"%s\",\"delegation_id\":\"%s\",\"locality_id\":\"%s\"}',g.id,d.id,l.id) from public.governorates g join public.delegations d on d.governorate_id=g.id join public.localities l on l.delegation_id=d.id where g.code='INS-51' limit 1")"
app /api/projects "$PLACE" >/dev/null
head -c 700000 /dev/urandom > "$WORK/file.bin"
curl -fsS -X POST -H "apikey: $(key a SECRET)" -H "Authorization: Bearer $(key a SECRET)" -H 'content-type: application/pdf' --data-binary "@$WORK/file.bin" "$(key a API)/storage/v1/object/dao-private/repetition/doc-1.pdf" >/dev/null
[ "$(query a -c 'select count(*) from public.projects')" = 1 ]
pass "$step"

step='cloisonnement entre deux environnements'
status() { curl -sS -o /dev/null -w '%{http_code}' "$@"; }
[ "$(status -H "apikey: $(key b PUBLISHABLE)" -H "Authorization: Bearer $TOKEN" "$(key b API)/auth/v1/user")" != 200 ]
[ "$(status -H "apikey: $(key a SECRET)" -H "Authorization: Bearer $(key a SECRET)" "$(key b API)/auth/v1/admin/users")" = 401 ]
[ "$(status -H "apikey: $(key a PUBLISHABLE)" "$(key a API)/storage/v1/object/dao-private/repetition/doc-1.pdf")" != 200 ]
[ "$(status -H "apikey: $(key a PUBLISHABLE)" -H "Authorization: Bearer $TOKEN" "$(key a API)/storage/v1/object/dao-private/repetition/doc-1.pdf")" != 200 ]
pass "$step"

step='mise en ligne en échec : ancienne version remise automatiquement'
served() { readlink -f "$([ "$MODE" = system ] && echo /opt/dao-prod/current || echo "$WORK/server/opt/current")"; }
before="$(served)"
rm -rf "$WORK/broken"; mkdir "$WORK/broken"; tar -xzf "$WORK/good.tar.gz" -C "$WORK/broken"
rm -rf "$WORK/broken/dao-frontend/node_modules/next/dist/bin"
tar -cf - -C "$WORK/broken" . | gzip -1 > "$WORK/broken.tar.gz"
[ "$MODE" = process ] || { sudo cp "$WORK/broken.tar.gz" "$IN/"; sudo chown dao-prod:dao-prod "$IN/broken.tar.gz"; }
refused 'outcome=restored' prod env DAO_SMOKE_ATTEMPTS=10 bash "$SCRIPTS/deploy-prod.sh" "$IN/broken.tar.gz" "$(sha256sum "$WORK/broken.tar.gz" | cut -d' ' -f1)" "$SHA" 2
[ "$(served)" = "$before" ]; bash "$HERE/smoke.sh" "$BASE" >/dev/null
pass "$step"

step='page ouverte avant une mise en ligne : ses fichiers restent servis'
old_file="$before/dao-frontend/.next/static/chunks/repetition-ancien.js"
prod sh -c 'echo "// ancienne version" > "$1"; mkdir -p "$2"; echo "// trop ancien" > "$2/perime.js"; touch -d "5 days ago" "$2/perime.js"' sh "$old_file" "$before/dao-frontend/.next/static/chunks/repetition"
prod bash "$SCRIPTS/deploy-prod.sh" "$IN/good.tar.gz" "$GOOD" "$SHA" 21 | tail -1
[ "$(served)" != "$before" ]
curl -fsS "$BASE/_next/static/chunks/repetition-ancien.js" | grep -q 'ancienne version'
[ ! -e "$(served)/dao-frontend/.next/static/chunks/repetition/perime.js" ]
prod bash "$SCRIPTS/deploy-prod.sh" --rollback | tail -1
[ "$(served)" = "$before" ]
pass "$step"

step='retour arrière manuel'
prod bash "$SCRIPTS/deploy-prod.sh" "$IN/good.tar.gz" "$GOOD" "$SHA" 3 | tail -1
[ "$(served)" != "$before" ]
prod bash "$SCRIPTS/deploy-prod.sh" --rollback | tail -1
[ "$(served)" = "$before" ]
pass "$step"

if [ "${DAO_REHEARSAL_BROWSER:-1}" = 1 ]; then
  step='recette PC et mobile : inscription, connexion, mot de passe, simulateur, administration'
  ( cd "$ROOT/dao-frontend"; [ -d node_modules/@playwright/test ] || npm ci --no-audit --no-fund >/dev/null
    env DAO_MAIL_URL="$(key a MAIL)" DAO_SUPABASE_URL="$(key a API)" DAO_PUBLISHABLE_KEY="$(key a PUBLISHABLE)" DAO_SUPABASE_SECRET_KEY="$(key a SECRET)" \
      DAO_ADMIN_EMAIL=admin@dao.test DAO_ADMIN_PASSWORD="$PASSWORD" DAO_RECETTE_DIR="$WORK/captures" npx playwright test -c playwright.prod.config.ts ) > "$WORK/recette.log" 2>&1 || { tail -60 "$WORK/recette.log" >&2; false; }
  tail -3 "$WORK/recette.log"
  pass "$step"
fi

step='sauvegarde chiffrée vérifiée'
if [ "$MODE" = system ]; then
  # Connexion chiffrée comme chez Supabase : en clair, pg_dump ne cherche pas ~/.postgresql et le défaut reste invisible.
  openssl req -x509 -newkey rsa:2048 -nodes -subj /CN=repetition -days 2 -keyout "$WORK/tls.key" -out "$WORK/tls.crt" 2>/dev/null
  for f in key crt; do docker exec -i -u postgres supabase_db_dao-prod-a sh -c "umask 077; cat > /tmp/tls.$f" < "$WORK/tls.$f"; done
  docker exec supabase_db_dao-prod-a psql -U supabase_admin -d postgres -qv ON_ERROR_STOP=1 -c "alter system set ssl_cert_file='/tmp/tls.crt'" -c "alter system set ssl_key_file='/tmp/tls.key'" -c 'alter system set ssl=on' -c 'select pg_reload_conf()' >/dev/null
  sudo sed -i 's/sslmode=disable/sslmode=require/' $ETC/backup.env; sleep 2
  sudo systemctl start dao-prod-backup.service
  systemctl is-active -q dao-prod-backup.timer
  BACKUP="$(sudo find $STATE/backups -name VERIFIED -printf '%h\n' | sort | tail -1)"
else BACKUP="$(prod bash "$SCRIPTS/backup.sh" "$STATE/backups" | sed -n 's/^BACKUP_DONE path=//p')"; fi
[ -n "$BACKUP" ]
if prod grep -aq 'client@dao.test' "$BACKUP/database.dump.gpg"; then false; fi
grep -q backupAt "$STATE/public/status.json"
pass "$step"

step='essai de restauration de la sauvegarde sur une copie locale'
if [ "$MODE" = system ]; then
  sudo -u dao-prod -H bash "$SCRIPTS/essai-restauration.sh" | tee "$WORK/essai.txt"
  grep -Eq '^ESSAI_RESTAURATION_PASS .* files=1 .*' "$WORK/essai.txt"
  # Rien ne reste : ni copie, ni moteur.
  [ -z "$(sudo find /tmp -maxdepth 1 -name 'dao-essai.*')" ]
  pass "$step"
fi

step='migration suivante exigeant une sauvegarde récente'
cp -r "$DEPOT/dao-backend" "$DEPOT/next"
echo 'create table dao_private.rehearsal_marker(id int);' > "$DEPOT/next/supabase/migrations/29990101000000_rehearsal.sql"; chmod -R a+rX "$DEPOT"
refused 'sauvegarde vérifiée' prod bash "$SCRIPTS/migrate.sh" "$ETC/target.json" "$DEPOT/next" --apply
prod bash "$SCRIPTS/migrate.sh" "$ETC/target.json" "$DEPOT/next" --apply "$BACKUP" | tail -1
# Une migration en erreur ne laisse rien à moitié appliqué.
echo 'create table dao_private.rehearsal_half(id int); select 1/0;' > "$DEPOT/next/supabase/migrations/29990102000000_rehearsal_ko.sql"
refused '' prod bash "$SCRIPTS/migrate.sh" "$ETC/target.json" "$DEPOT/next" --apply "$BACKUP"
[ "$(query a -c "select to_regclass('dao_private.rehearsal_half') is null")" = t ]
refused 'inconnues du dépôt' prod bash "$SCRIPTS/migrate.sh" "$ETC/target.json" "$DEPOT/dao-backend"
query a -c "drop table dao_private.rehearsal_marker; delete from supabase_migrations.schema_migrations where version='29990101000000'"
pass "$step"

step='restauration dans un second projet : base, comptes et fichiers'
use b
prod bash "$SCRIPTS/migrate.sh" "$ETC/target.json" "$DEPOT/dao-backend" --apply | tail -1
prod bash "$SCRIPTS/restore.sh" "$BACKUP" | tail -1
fingerprint() { query "$1" -c "select format('select %L||count(*)||md5(coalesce(string_agg(t::text,chr(10) order by t::text),'''')) from %I.%I t;',schemaname||'.'||tablename||' ',schemaname,tablename) from pg_tables where schemaname in ('public','dao_private') order by 1" | psql "$(key "$1" DB)" -XAqt -v ON_ERROR_STOP=1; }
fingerprint a > "$WORK/data-a.txt"; fingerprint b > "$WORK/data-b.txt"
cmp "$WORK/data-a.txt" "$WORK/data-b.txt" || { diff "$WORK/data-a.txt" "$WORK/data-b.txt" | head >&2; false; }
curl -fsS -H "apikey: $(key b SECRET)" -H "Authorization: Bearer $(key b SECRET)" "$(key b API)/storage/v1/object/dao-private/repetition/doc-1.pdf" | cmp - "$WORK/file.bin"
login b client@dao.test >/dev/null
refused 'contient déjà des comptes' prod bash "$SCRIPTS/restore.sh" "$BACKUP"
prod bash "$SCRIPTS/restore.sh" "$BACKUP" --replace-existing-data | tail -1
use a
pass "$step"

if [ "$MODE" = system ]; then
  step='service cloisonné et relance automatique'
  [ "$(systemctl show -p User --value dao-prod.service)" = dao-prod ]
  sudo kill -9 "$(systemctl show -p MainPID --value dao-prod.service)"; sleep 7
  bash "$HERE/smoke.sh" "$BASE" >/dev/null
  # L'application n'est joignable que par Caddy.
  if curl -s --max-time 3 "http://$(hostname -I | cut -d' ' -f1):3100/" >/dev/null; then false; fi
  pass "$step"

  step='dao.tn : page d’attente, invitation bêta, ouverture, redirections et journaux'
  CODE="$(sudo sed -n 's/^DAO_BETA_CODE=//p' $ETC/caddy.env)"
  site=(curl -sSk --resolve dao.tn:443:127.0.0.1 --resolve www.dao.tn:443:127.0.0.1 --resolve dao.tn:80:127.0.0.1)
  code() { "${site[@]}" -o /dev/null -w '%{http_code}' "$@"; }
  [ "$(code https://dao.tn/)" = 503 ]; [ "$(code https://dao.tn/api/public/simulator)" = 503 ]; [ "$(code https://dao.tn/beta/mauvais)" = 404 ]
  [ "$(code -H 'Cookie: dao_beta=mauvais' https://dao.tn/)" = 503 ]; [ "$(code -H "Cookie: dao_beta=x$CODE" https://dao.tn/)" = 503 ]
  # Après l'arrêt forcé ci-dessus, Caddy ne renvoie vers l'application qu'à son contrôle suivant (toutes les 5 s).
  for _ in $(seq 15); do [ "$(code https://dao.tn/demo/runtime)" = 200 ] && break; sleep 1; done
  # Le cadre isolé de la démonstration n'envoie pas le cookie : ses fichiers passent, jamais les pages ni l'API.
  "${site[@]}" -D - -o /dev/null https://dao.tn/demo/runtime | grep -qi '^content-type:.*javascript'; [ "$(code https://dao.tn/simulateur/chantier.webp)" = 200 ]
  for path in /demo /demo/runtime/x /simulateur /simulateur/x /app /api/public/simulator; do [ "$(code "https://dao.tn$path")" = 503 ]; done
  "${site[@]}" https://dao.tn/nimporte/quoi | grep -q 'class="compte"'; [ "$(code https://dao.tn/attente/photo.webp)" = 200 ]
  "${site[@]}" -D "$WORK/join.txt" -o /dev/null "https://dao.tn/beta/$CODE"; grep -qi "^set-cookie: dao_beta=$CODE;.*Secure.*HttpOnly" "$WORK/join.txt"; rm -f "$WORK/join.txt"
  DAO_SMOKE_CURL_OPTS="-k --resolve dao.tn:443:127.0.0.1 -H Cookie:dao_beta=$CODE" bash "$HERE/smoke.sh" https://dao.tn >/dev/null
  "${site[@]}" -H "Cookie: dao_beta=$CODE" "https://dao.tn/invite/jeton-secret-1?token=jeton-secret-2" -H 'Referer: https://dao.tn/rapport/jeton-secret-3' -o /dev/null
  [ "$(code http://dao.tn/app)" = 308 ]
  [ "$("${site[@]}" -o /dev/null -w '%{http_code} %{redirect_url}' https://www.dao.tn/demo)" = '301 https://dao.tn/demo' ]
  "${site[@]}" -I -H "Cookie: dao_beta=$CODE" https://dao.tn/ | grep -qi '^strict-transport-security'
  "${site[@]}" https://dao.tn/.well-known/dao-status.json | grep -q "$SHA"
  # Ouverture limitée : lecture seule des pages prévues ; ni compte, ni envoi, ni application. L'invitation garde tout.
  sudo sed -i 's/^DAO_ACCESS=.*/DAO_ACCESS=vitrine/' $ETC/caddy.env; sudo systemctl restart caddy; sleep 3
  for path in / /simulateur /demo /demo/runtime /mentions-legales /conditions /confidentialite /api/public/simulator /accueil/suivi.webp; do [ "$(code "https://dao.tn$path")" = 200 ]; done
  "${site[@]}" -D - -o /dev/null https://dao.tn/ | grep -qi '^set-cookie: dao_vitrine=1'
  for path in /auth/register /auth/login /app /app/projects /invite/x /simulateur/reprendre; do "${site[@]}" "https://dao.tn$path" | grep -q 'inscriptions ouvrent bientôt'; done
  [ "$(code -X POST -H 'content-type: application/json' -d '{}' https://dao.tn/api/public/simulator)" = 403 ]; [ "$(code https://dao.tn/api/projects)" = 403 ]; [ "$(code -X POST https://dao.tn/)" = 403 ]
  if "${site[@]}" -H "Cookie: dao_beta=$CODE" https://dao.tn/auth/register | grep -q 'inscriptions ouvrent bientôt'; then false; fi; [ "$(code -H "Cookie: dao_beta=$CODE" https://dao.tn/api/public/simulator)" = 200 ]
  sudo sed -i 's/^DAO_ACCESS=.*/DAO_ACCESS=public/' $ETC/caddy.env; sudo systemctl restart caddy; sleep 3
  DAO_SMOKE_CURL_OPTS='-k --resolve dao.tn:443:127.0.0.1' bash "$HERE/smoke.sh" https://dao.tn >/dev/null
  sudo test -s /var/log/caddy/dao-prod.log
  if sudo grep -Eq "jeton-secret|$CODE" /var/log/caddy/dao-prod.log; then false; fi
  dev_ok
  pass "$step"

  step='supervision : saine, puis alerte quand l’application s’arrête'
  # Le certificat interne de Caddy dure 12 heures : seule cette limite est abaissée ici.
  health() { env DAO_HEALTH_CONNECT=127.0.0.1:443 DAO_HEALTH_CERT_DAYS="${1:-0}" DAO_HEALTH_CURL_OPTS='-k --resolve dao.tn:443:127.0.0.1 --resolve www.dao.tn:443:127.0.0.1' bash "$HERE/health.sh" https://dao.tn; }
  health
  refused 'certificat HTTPS' health 14
  sudo systemctl stop dao-prod.service
  refused 'application ou base indisponible' health
  sudo systemctl start dao-prod.service
  for _ in $(seq 15); do health >/dev/null 2>&1 && break; sleep 2; done; health
  pass "$step"

  step='renouvellement des clés : nouvelle sauvegarde, anciennes toujours lisibles'
  former="$(sudo find $STATE/backups -name VERIFIED -printf '%h\n' | sort | tail -1)"; sleep 1
  # Cette répétition installe sans clé de déploiement : en poser une ancienne, que le script doit remplacer.
  echo 'restrict ssh-ed25519 ancienne' | sudo install -o dao-prod -g dao-prod -m 0600 /dev/stdin /home/dao-prod/.ssh/authorized_keys
  sudo bash "$HERE/renouveler-cles.sh" > "$WORK/cles.txt"; grep -q 'sauvegarde refaite et relue' "$WORK/cles.txt"
  latest="$(sudo find $STATE/backups -name VERIFIED -printf '%h\n' | sort | tail -1)"; [ "$latest" != "$former" ]
  reads() { sudo sh -c 'export GNUPGHOME=$(mktemp -d); gpg --batch --quiet --pinentry-mode loopback --decrypt --passphrase-file "$1" "$2/database.dump.gpg" >/dev/null 2>&1' sh "$1" "$2"; }
  reads $ETC/backup.passphrase "$latest"; reads "$(sudo find $ETC -name 'backup.passphrase.2*' | sort | tail -1)" "$former"
  if reads $ETC/backup.passphrase "$former"; then false; fi
  refused 'ESSAI_KO étape : restauration' sudo -u dao-prod -H bash "$SCRIPTS/essai-restauration.sh" "$former"
  if sudo grep -q ancienne /home/dao-prod/.ssh/authorized_keys; then false; fi
  pass "$step"
fi
if [ "${DAO_REHEARSAL_KEEP:-0}" != 1 ]; then for s in a b; do "$HERE/rehearsal-stack.sh" stop "$WORK/$s"; done; fi
echo "REHEARSAL_PASS mode=$MODE sha=$SHA"
