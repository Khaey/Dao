#!/usr/bin/env bash
# Sauvegarde PROD chiffrée : base, comptes et fichiers (#848 T6). Lecture seule sur la source.
# Usage : DAO_PROD_DB_URL=... DAO_BACKUP_PASSPHRASE_FILE=... backup.sh <dossier parent>
# Produit <parent>/<horodatage>/{database.dump.gpg,files.tar.gpg,META,SHA256SUMS,VERIFIED}
# Exclus volontairement : sessions, jetons, secrets Vault (chiffrés par le projet ; à ressaisir dans l'Admin).
set -Eeuo pipefail
umask 077
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=ops/prod/lib.sh
source "$HERE/lib.sh"
PARENT="${1:?dossier}"
node "$HERE/guard-target.mjs" db "$TARGET_FILE"
node "$HERE/guard-target.mjs" env "$TARGET_FILE" "$ENV_FILE"
[ -s "${DAO_BACKUP_PASSPHRASE_FILE:?}" ] || { echo 'Phrase de chiffrement absente' >&2; exit 2; }
value() { grep -E "^$1=" "$ENV_FILE" | cut -d= -f2- | sed -E "s/^['\"](.*)['\"]$/\1/"; }
export PGOPTIONS='-c default_transaction_read_only=on'
sql() { psql "$DAO_PROD_DB_URL" -XAqt -v ON_ERROR_STOP=1 -c "$1"; }
seal() { gpg --batch --quiet --yes --pinentry-mode loopback --symmetric --cipher-algo AES256 --passphrase-file "$DAO_BACKUP_PASSPHRASE_FILE" -o "$1"; }
open() { gpg --batch --quiet --pinentry-mode loopback --decrypt --passphrase-file "$DAO_BACKUP_PASSPHRASE_FILE" "$1"; }
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"; DEST="$PARENT/$STAMP"
WORK="$(mktemp -d)"; done=0
trap 'rm -rf -- "$WORK"; [ "$done" = 1 ] || rm -rf -- "$DEST"' EXIT
# Le service n'a pas accès au dossier personnel : trousseau jetable, et dossier vide pour pg_dump,
# qui échoue en TLS dès qu'il ne peut pas lire ~/.postgresql.
export HOME="$WORK" GNUPGHOME="$WORK/gnupg"; mkdir -m 0700 "$GNUPGHOME"
mkdir -p "$PARENT"; mkdir "$DEST"
pg_dump "$DAO_PROD_DB_URL" -Fc --data-only --no-owner --no-privileges \
  -t 'public.*' -t 'dao_private.*' -t auth.users -t auth.identities -t storage.objects > "$WORK/database.dump" 2> "$WORK/dump.log" || { cat "$WORK/dump.log" >&2; exit 1; }
sql "select coalesce(json_agg(json_build_object('id',id,'bucket_id',bucket_id,'name',name,'size',metadata->>'size','type',metadata->>'mimetype') order by id),'[]') from storage.objects" > "$WORK/objects.json"
SUPABASE_URL="$(value NEXT_PUBLIC_SUPABASE_URL)" SUPABASE_SERVICE_KEY="$(value DAO_SUPABASE_SECRET_KEY)" node "$HERE/storage-files.mjs" export "$WORK"
{ echo "created_at=$STAMP"
  echo "migrations=$(sql 'select count(*) from supabase_migrations.schema_migrations')"
  echo "last_migration=$(sql 'select max(version) from supabase_migrations.schema_migrations')"
  echo "users=$(sql 'select count(*) from auth.users')"
  echo "files=$(sql 'select count(*) from storage.objects')"; } > "$DEST/META"
seal "$DEST/database.dump.gpg" < "$WORK/database.dump"
tar -cf - -C "$WORK" manifest.json files | seal "$DEST/files.tar.gpg"
(cd "$DEST" && sha256sum database.dump.gpg files.tar.gpg META > SHA256SUMS)
# Une sauvegarde n'est déclarée valide qu'après déchiffrement et relecture complète.
open "$DEST/database.dump.gpg" | cmp - "$WORK/database.dump"
open "$DEST/database.dump.gpg" > "$WORK/check.dump"; pg_restore --list "$WORK/check.dump" >/dev/null
open "$DEST/files.tar.gpg" | tar -tf - >/dev/null
touch "$DEST/VERIFIED"; done=1
write_status backupAt "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
# Conservation : 14 jours, et toujours au moins les trois dernières sauvegardes vérifiées.
find "$PARENT" -mindepth 2 -maxdepth 2 -name VERIFIED -printf '%h\n' | sort -r | tail -n +4 | while read -r dir; do
  if [ -n "$(find "$dir/VERIFIED" -mtime +14)" ]; then rm -rf -- "$dir"; fi
done
echo "BACKUP_DONE path=$DEST"
