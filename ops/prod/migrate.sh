#!/usr/bin/env bash
# Migrations PROD (#848 T3/T5) : applique les fichiers du dépôt, jamais seed.sql, jamais la base DEV.
# Usage : DAO_PROD_DB_URL=... migrate.sh <target.json> <dossier dao-backend> [--apply <dossier de sauvegarde récent>]
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET="${1:?target.json}"; BACKEND="${2:?dao-backend}"; MODE="${3:-}"; BACKUP="${4:-}"
node "$HERE/guard-target.mjs" db "$TARGET"
sql() { psql "$DAO_PROD_DB_URL" -XAqt -v ON_ERROR_STOP=1 -c "$1"; }
ledger() { if [ "$(sql "select to_regclass('supabase_migrations.schema_migrations') is not null")" = t ]; then sql 'select version from supabase_migrations.schema_migrations order by 1'; fi; }
files="$(cd "$BACKEND/supabase/migrations" && ls -1 ./*.sql | sed -E 's#^\./([0-9]{14})_.*#\1#' | sort)"
[ -z "$(uniq -d <<<"$files")" ] || { echo 'Deux migrations portent la même version' >&2; exit 1; }
applied="$(ledger)"
unknown="$(comm -13 <(printf '%s\n' "$files") <(printf '%s\n' "$applied" | sed '/^$/d'))"
[ -z "$unknown" ] || { echo "MIGRATE_REFUSED migrations inconnues du dépôt : $(tr '\n' ' ' <<<"$unknown")" >&2; exit 1; }
pending="$(comm -23 <(printf '%s\n' "$files") <(printf '%s\n' "$applied" | sed '/^$/d'))"
echo "MIGRATE_PLAN appliquees=$(sed '/^$/d' <<<"$applied" | wc -l) en_attente=$(sed '/^$/d' <<<"$pending" | wc -l)"
[ "$MODE" = --apply ] || exit 0
[ -n "$pending" ] || { echo 'MIGRATE_DONE rien à appliquer'; exit 0; }
if [ -n "$applied" ]; then
  # Une base déjà en service exige une sauvegarde vérifiée de moins d'une heure.
  [ -n "$BACKUP" ] && [ -n "$(find "$BACKUP/VERIFIED" -mmin -60 2>/dev/null)" ] || { echo 'MIGRATE_REFUSED sauvegarde vérifiée de moins d’une heure requise' >&2; exit 1; }
fi
out="$(supabase db push --workdir "$BACKEND" --db-url "$DAO_PROD_DB_URL" --include-all --yes 2>&1)" || {
  sed -E 's#postgres(ql)?://[^ "]*#<url>#g' <<<"$out" | tail -8 >&2; echo 'MIGRATE_FAILED migration refusée par la base, rien de partiel conservé pour ce fichier' >&2; exit 1; }
[ "$(ledger)" = "$files" ] || { echo 'MIGRATE_FAILED le registre ne correspond pas au dépôt' >&2; exit 1; }
echo "MIGRATE_DONE total=$(wc -l <<<"$files")"
