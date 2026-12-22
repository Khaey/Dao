#!/usr/bin/env bash
# Restauration PROD (#848 T6) dans un projet dont le schéma est déjà au même niveau de migration.
# Usage : DAO_PROD_DB_URL=... DAO_BACKUP_PASSPHRASE_FILE=... restore.sh <sauvegarde> [--replace-existing-data]
# Par défaut la cible doit être vide de comptes. Avec l'option, ses données sont EFFACÉES : décision du propriétaire.
# Les utilisateurs gardent leur mot de passe mais doivent se reconnecter.
set -Eeuo pipefail
umask 077
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=ops/prod/lib.sh
source "$HERE/lib.sh"
SRC="$(readlink -f "${1:?sauvegarde}")"; REPLACE="${2:-}"
[ -z "$REPLACE" ] || [ "$REPLACE" = --replace-existing-data ] || { echo 'Option inconnue' >&2; exit 2; }
node "$HERE/guard-target.mjs" db "$TARGET_FILE"
node "$HERE/guard-target.mjs" env "$TARGET_FILE" "$ENV_FILE"
[ -e "$SRC/VERIFIED" ] || { echo 'Sauvegarde non vérifiée' >&2; exit 1; }
(cd "$SRC" && sha256sum -c --quiet SHA256SUMS)
value() { grep -E "^$1=" "$ENV_FILE" | cut -d= -f2- | sed -E "s/^['\"](.*)['\"]$/\1/"; }
meta() { grep "^$1=" "$SRC/META" | cut -d= -f2; }
sql() { psql "$DAO_PROD_DB_URL" -XAqt -v ON_ERROR_STOP=1 -c "$1"; }
[ "$(sql 'select max(version) from supabase_migrations.schema_migrations')" = "$(meta last_migration)" ] \
  && [ "$(sql 'select count(*) from supabase_migrations.schema_migrations')" = "$(meta migrations)" ] || { echo 'RESTORE_REFUSED niveau de migration différent de la sauvegarde' >&2; exit 1; }
if [ "$(sql 'select count(*) from auth.users')" != 0 ] && [ -z "$REPLACE" ]; then echo 'RESTORE_REFUSED la cible contient déjà des comptes' >&2; exit 1; fi
WORK="$(mktemp -d)"; trap 'rm -rf -- "$WORK"' EXIT
# Trousseau jetable : le service n'a pas accès au dossier personnel.
export GNUPGHOME="$WORK/gnupg"; mkdir -m 0700 "$GNUPGHOME"
gpg --batch --quiet --pinentry-mode loopback --decrypt --passphrase-file "${DAO_BACKUP_PASSPHRASE_FILE:?}" "$SRC/database.dump.gpg" > "$WORK/database.dump"
gpg --batch --quiet --pinentry-mode loopback --decrypt --passphrase-file "$DAO_BACKUP_PASSPHRASE_FILE" "$SRC/files.tar.gpg" | tar -xf - -C "$WORK" --no-same-owner
# Les métadonnées Storage sont recréées par l'API ; l’accès dépend des tables métier, pas de l’auteur du fichier.
pg_restore --list "$WORK/database.dump" | grep -v ' storage objects ' > "$WORK/main.list"
{
  echo 'begin;'
  # Les données ont déjà passé les contrôles métier à l'origine : ne pas rejouer triggers ni horodatages.
  echo 'set local session_replication_role=replica;'
  sql "select 'truncate '||string_agg(format('%I.%I',schemaname,tablename),',')||' cascade;' from pg_tables where schemaname in ('public','dao_private')"
  echo 'delete from auth.identities; delete from auth.sessions; delete from auth.refresh_tokens; delete from auth.one_time_tokens; delete from auth.users;'
  # Le script de pg_restore vide search_path et n'ouvre pas de transaction : il reste dans la nôtre.
  pg_restore --data-only --no-owner --no-privileges --use-list="$WORK/main.list" -f - "$WORK/database.dump"
  # Un lien de réinitialisation ou d'invitation ancien ne doit pas redevenir valable.
  echo "update auth.users set confirmation_token='',recovery_token='',email_change_token_new='',email_change_token_current='',reauthentication_token='';"
  echo 'commit;'
} | psql "$DAO_PROD_DB_URL" -Xq -v ON_ERROR_STOP=1 -o /dev/null
# Contrôle d'intégrité : le mode réplique saute les clés étrangères, on les revérifie toutes.
sql "do \$\$ declare r record; bad bigint; begin
  for r in select c.conrelid::regclass t,c.confrelid::regclass f,c.conname,
      (select string_agg(format('a.%I=b.%I',x.attname,y.attname),' and ') from unnest(c.conkey,c.confkey) k(i,j)
        join pg_attribute x on x.attrelid=c.conrelid and x.attnum=k.i join pg_attribute y on y.attrelid=c.confrelid and y.attnum=k.j) cond,
      (select string_agg(format('a.%I is not null',x.attname),' and ') from unnest(c.conkey) k(i) join pg_attribute x on x.attrelid=c.conrelid and x.attnum=k.i) filled
    from pg_constraint c join pg_namespace n on n.oid=c.connamespace where c.contype='f' and n.nspname in ('public','dao_private') loop
    execute format('select count(*) from %s a where %s and not exists(select 1 from %s b where %s)',r.t,r.filled,r.f,r.cond) into bad;
    if bad>0 then raise exception 'Clé étrangère % rompue : % lignes',r.conname,bad; end if;
  end loop; end \$\$"
SUPABASE_URL="$(value NEXT_PUBLIC_SUPABASE_URL)" SUPABASE_SERVICE_KEY="$(value DAO_SUPABASE_SECRET_KEY)" node "$HERE/storage-files.mjs" import "$WORK"
[ "$(sql 'select count(*) from auth.users')" = "$(meta users)" ] || { echo 'RESTORE_FAILED nombre de comptes différent' >&2; exit 1; }
[ "$(sql 'select count(*) from storage.objects')" = "$(meta files)" ] || { echo 'RESTORE_FAILED nombre de fichiers différent' >&2; exit 1; }
echo "RESTORE_DONE users=$(meta users) files=$(meta files)"
