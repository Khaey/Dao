#!/usr/bin/env bash
# Essai de restauration (#861) : recharge la dernière vraie sauvegarde PROD dans une base PostgreSQL jetable, sur ce serveur.
# Usage : sudo -u dao-prod bash /opt/dao-prod/current/ops/prod/essai-restauration.sh [<sauvegarde>]
# La PROD n'est que lue (structure, puis comparaison). La copie n'écoute qu'en local, elle est effacée à la fin.
# N'affiche que des compteurs : ni nom, ni adresse, ni contenu, ni clé.
set -Eeuo pipefail
umask 077
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ETC=/etc/dao-prod
[ "$(id -u)" != 0 ] || { echo 'À lancer avec le compte dao-prod : sudo -u dao-prod bash …' >&2; exit 2; }
cd /
SOURCE_DB="${DAO_PROD_DB_URL:-$(sed -n 's/^DAO_PROD_DB_URL=//p' "$ETC/backup.env")}"
export DAO_BACKUP_PASSPHRASE_FILE="${DAO_BACKUP_PASSPHRASE_FILE:-$ETC/backup.passphrase}"
BACKUP="${1:-$(find /var/lib/dao-prod/backups -mindepth 2 -maxdepth 2 -name VERIFIED -printf '%h\n' | sort | tail -1)}"
[ -n "$SOURCE_DB" ] && [ -e "$BACKUP/VERIFIED" ] || { echo 'ESSAI_KO connexion ou sauvegarde absente' >&2; exit 1; }
PATH="/usr/lib/postgresql/17/bin:$PATH"
WORK="$(mktemp -d /tmp/dao-essai.XXXXXX)"; LOG="$WORK/journal"; step='préparation'; storage=''
finish() {
  local code=$?; trap - EXIT; set +e
  # Le journal peut citer une ligne de données : seuls les motifs d'erreur sortent, sans valeur.
  if [ "$code" != 0 ]; then echo "ESSAI_KO étape : $step" >&2; grep -ahoE '(ERROR|FATAL|RESTORE_[A-Z]+|GUARD_REFUSED|E:).*' "$LOG" 2>/dev/null | sed -E "s/\"[^\"]*@[^\"]*\"|'[^']*'|\([^)]*\)/…/g" | tail -5 >&2; fi
  [ -z "$storage" ] || kill "$storage" 2>/dev/null
  [ ! -s "$WORK/data/postmaster.pid" ] || "$SERVER/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1
  rm -rf -- "$WORK"; exit "$code"
}
trap finish EXIT
say() { echo "OK  $step"; }

step='moteur PostgreSQL jetable, sans installation'
SERVER=/usr/lib/postgresql/17/bin
if [ ! -x "$SERVER/initdb" ]; then
  mkdir "$WORK/deb" "$WORK/pg"
  unpack() { rm -f "$WORK"/deb/*; (cd "$WORK/deb"; apt-get download "$@") >> "$LOG" 2>&1; for deb in "$WORK"/deb/*.deb; do dpkg-deb -x "$deb" "$WORK/pg"; done; }
  unpack postgresql-17
  SERVER="$WORK/pg/usr/lib/postgresql/17/bin"
  export LD_LIBRARY_PATH="$WORK/pg/usr/lib/x86_64-linux-gnu"
  # Bibliothèques absentes de ce serveur seulement.
  for need in libxml2.so.2:libxml2 libicuuc.so.74:libicu74 libxslt.so.1:libxslt1.1 libnuma.so.1:libnuma1 liburing.so.2:liburing2; do
    if ldd "$SERVER/postgres" 2>/dev/null | grep -q "^[[:space:]]*${need%%:*} => not found"; then unpack "${need##*:}"; fi
  done
fi
free_port() { node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
PORT="$(free_port)"; FILES="$(free_port)"; SECRET="$(openssl rand -hex 24)"
"$SERVER/initdb" -D "$WORK/data" -U postgres -E UTF8 --locale=C.UTF-8 -A scram-sha-256 --pwfile=<(echo "$SECRET") >> "$LOG" 2>&1
printf '%s\n' "port=$PORT" "listen_addresses='127.0.0.1'" "unix_socket_directories=''" 'shared_buffers=32MB' 'max_connections=20' 'jit=off' 'fsync=off' 'log_min_messages=fatal' >> "$WORK/data/postgresql.conf"
"$SERVER/pg_ctl" -D "$WORK/data" -l "$WORK/serveur" -w start >> "$LOG" 2>&1
COPY_DB="postgresql://postgres:$SECRET@127.0.0.1:$PORT/postgres?sslmode=disable"
prod() { PGOPTIONS='-c default_transaction_read_only=on' "$@"; }
source_sql() { prod psql "$SOURCE_DB" -XAqt -v ON_ERROR_STOP=1 -c "$1" 2>> "$LOG"; }
copy() { psql "$COPY_DB" -XAqt -v ON_ERROR_STOP=1 "$@" 2>> "$LOG"; }
say

step='même structure que la PROD, sans ses données'
{
  echo 'drop schema public cascade; create schema extensions; create extension pgcrypto schema extensions; create extension "uuid-ossp" schema extensions;'
  source_sql "select format('create role %I nologin;',rolname) from pg_roles where rolname not like 'pg\_%' and rolname<>'postgres'"
  prod pg_dump "$SOURCE_DB" --schema-only --no-owner --no-privileges --no-publications --no-subscriptions --no-security-labels --no-comments \
    -n public -n dao_private -n auth -n storage -n supabase_migrations 2>> "$LOG"
  # Repères de version et dossiers de fichiers : ils viennent des migrations, pas de la sauvegarde.
  prod pg_dump "$SOURCE_DB" --data-only --no-owner --no-privileges -t supabase_migrations.schema_migrations -t storage.buckets 2>> "$LOG"
} > "$WORK/structure.sql"
copy -f "$WORK/structure.sql" -o /dev/null
[ "$(copy -c 'select count(*) from auth.users')" = 0 ]
say

step='restauration de la vraie sauvegarde avec restore.sh'
# Mêmes garde-fous que la vraie restauration : restore.sh en mode répétition n'accepte qu'une cible locale.
mkdir -p "$WORK/serveur-essai/etc"
printf '{"name":"essai","rehearsal":true,"publicUrl":"http://127.0.0.1:3100","emailDomain":"dao.test","supabaseRef":null,"supabaseUrl":"http://127.0.0.1:%s","forbidden":["nmbpjdltirotoifwuzat","rdmlyminyyddaggzgbsf"]}\n' "$FILES" > "$WORK/serveur-essai/etc/target.json"
printf 'NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:%s\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=essai\nDAO_SUPABASE_SECRET_KEY=sb_secret_%s\nDAO_PUBLIC_URL=http://127.0.0.1:3100\nRESEND_API_KEY=essai-sans-envoi\nDAO_EMAIL_FROM=essai@dao.test\n' "$FILES" "$SECRET" > "$WORK/serveur-essai/etc/dao-prod.env"
# Remplaçant local de Storage : reçoit chaque fichier, le rend à la relecture et l'inscrit comme le ferait Supabase.
COPY_DB="$COPY_DB" DIR="$WORK/recus" PORT="$FILES" KEY="sb_secret_$SECRET" node -e '
  const fs=require("fs"),{execFileSync}=require("child_process"),{createHash}=require("crypto"),e=process.env;fs.mkdirSync(e.DIR);
  require("http").createServer((q,r)=>{
    if(q.headers.apikey!==e.KEY){r.writeHead(401).end();return}
    const [bucket,...rest]=q.url.replace("/storage/v1/object/","").split("/").map(decodeURIComponent),name=rest.join("/");
    const file=e.DIR+"/"+createHash("sha256").update(bucket+"/"+name).digest("hex");
    if(q.method==="GET"){fs.existsSync(file)?r.end(fs.readFileSync(file)):r.writeHead(404).end();return}
    const parts=[];q.on("data",p=>parts.push(p)).on("end",()=>{try{
      execFileSync("psql",[e.COPY_DB,"-Xq","-v","ON_ERROR_STOP=1","-v","b="+bucket,"-v","n="+name],{input:"insert into storage.objects(bucket_id,name) values(:\u0027b\u0027,:\u0027n\u0027);",stdio:["pipe","ignore","ignore"]});
      fs.writeFileSync(file,Buffer.concat(parts));r.end("{}")}catch{r.writeHead(500).end()}});
  }).listen(+e.PORT,"127.0.0.1")' >> "$LOG" 2>&1 & storage=$!
for _ in $(seq 50); do (exec 3<>"/dev/tcp/127.0.0.1/$FILES") 2>/dev/null && break; sleep .1; done
result="$(env -i PATH="$PATH" HOME="$WORK" DAO_REHEARSAL=1 DAO_REHEARSAL_ROOT="$WORK/serveur-essai" DAO_BACKUP_PASSPHRASE_FILE="$DAO_BACKUP_PASSPHRASE_FILE" DAO_PROD_DB_URL="$COPY_DB" \
  bash "$HERE/restore.sh" "$BACKUP" 2>> "$LOG" | tail -1)"
[[ "$result" == RESTORE_DONE* ]]
say

step='comparaison table par table avec la PROD'
prints="select format('select %L||count(*)||'' ''||md5(coalesce(string_agg(t::text,chr(10) order by t::text collate \"C\"),'''')) from %I.%I t;',schemaname||'.'||tablename||' ',schemaname,tablename) from pg_tables where schemaname in ('public','dao_private') order by schemaname,tablename"
source_sql "$prints" > "$WORK/requetes.sql"; copy -c "$prints" | cmp - "$WORK/requetes.sql"
PGTZ=UTC prod psql "$SOURCE_DB" -XAqt -v ON_ERROR_STOP=1 -f "$WORK/requetes.sql" > "$WORK/prod.txt" 2>> "$LOG"
PGTZ=UTC copy -f "$WORK/requetes.sql" > "$WORK/copie.txt"
total="$(wc -l < "$WORK/prod.txt")"; changed="$(diff "$WORK/copie.txt" "$WORK/prod.txt" | grep '^<' | cut -d' ' -f2 || true)"
rows="$(awk '{n+=$2} END{print n+0}' "$WORK/copie.txt")"
[ "$total" -gt 0 ] && [ "$rows" -gt 0 ]
say
[ -z "$changed" ] || { echo "Tables modifiées en PROD depuis la sauvegarde (à vérifier si elles surprennent) :"; sed 's/^/  - /' <<<"$changed"; }
echo "ESSAI_RESTAURATION_PASS sauvegarde=$(basename "$BACKUP") ${result#RESTORE_DONE } lignes=$rows tables=$total identiques=$((total - $(grep -c . <<<"$changed" || true)))"
