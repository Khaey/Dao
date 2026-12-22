#!/usr/bin/env bash
# Promotion complète sur le serveur PROD (#848 T5) : contrôle, sauvegarde, migrations, mise en ligne.
# Usage : promote.sh <paquet.tar.gz> <sha256> <sha> <run-id> [--plan]
# S'exécute avec le compte dao-prod. L'accès à la base reste sur le serveur, jamais dans GitHub.
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=ops/prod/lib.sh
source "$HERE/lib.sh"
PACKAGE="$(readlink -f "${1:?paquet}")"; EXPECTED="${2:?sha256}"; SHA="${3:?sha}"; RUN="${4:?run-id}"; PLAN="${5:-}"
[ -z "$PLAN" ] || [ "$PLAN" = --plan ] || { echo 'Option inconnue' >&2; exit 2; }
printf '%s  %s\n' "$EXPECTED" "$PACKAGE" | sha256sum -c --quiet - || { echo 'Paquet altéré ou incomplet' >&2; exit 1; }
node "$HERE/guard-target.mjs" env "$TARGET_FILE" "$ENV_FILE"
DAO_PROD_DB_URL="$(sed -n 's/^DAO_PROD_DB_URL=//p' "$ETC_ROOT/backup.env")"; export DAO_PROD_DB_URL
export DAO_BACKUP_PASSPHRASE_FILE="$ETC_ROOT/backup.passphrase"
WORK="$(mktemp -d)"; trap 'rm -rf -- "$WORK"' EXIT
tar -xzf "$PACKAGE" -C "$WORK" --no-same-owner ./dao-backend/supabase
plan="$(bash "$HERE/migrate.sh" "$TARGET_FILE" "$WORK/dao-backend")"; echo "$plan"
[ -z "$PLAN" ] || exit 0
if ! grep -q 'en_attente=0$' <<<"$plan"; then
  backup=""
  # Une base vierge n'a rien à sauvegarder ; toute autre est sauvegardée et relue avant de changer.
  if ! grep -q ' appliquees=0 ' <<<"$plan"; then
    out="$(bash "$HERE/backup.sh" "$STATE_ROOT/backups")"; echo "$out"
    backup="$(sed -n 's/^BACKUP_DONE path=//p' <<<"$out")"
  fi
  bash "$HERE/migrate.sh" "$TARGET_FILE" "$WORK/dao-backend" --apply "$backup"
fi
bash "$HERE/deploy-prod.sh" "$PACKAGE" "$EXPECTED" "$SHA" "$RUN"
