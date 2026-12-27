#!/usr/bin/env bash
# Mise en ligne atomique d'un paquet PROD vérifié, avec retour arrière automatique (#848 T5/T6).
#   deploy-prod.sh <paquet.tar.gz> <sha256> <sha> <run-id>
#   deploy-prod.sh --rollback        revient à la version précédente
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=ops/prod/lib.sh
source "$HERE/lib.sh"
CURRENT="$APP_ROOT/current"; PREVIOUS="$APP_ROOT/previous"
mkdir -p "$APP_ROOT/releases"
exec 9>"$APP_ROOT/.deploy.lock"
flock -w 120 9 || { echo 'Une autre mise en ligne est en cours' >&2; exit 1; }
link() { ln -s "$1" "$2.new-$$"; mv -Tf "$2.new-$$" "$2"; }
release_of() { local p; p="$(readlink -f "$1" 2>/dev/null || true)"; case "$p" in "$APP_ROOT"/releases/*) [ -d "$p" ] && printf '%s' "$p" ;; esac; return 0; }
# Une page ouverte avant la mise en ligne demande encore les fichiers de l'ancienne version : sans eux, elle affiche une erreur.
# Leurs noms portent une empreinte, donc aucun conflit. Liens physiques, trois jours au plus.
keep_static() { # ancienne version, nouvelle version
  local from="$1/dao-frontend/.next/static" to="$2/dao-frontend/.next/static"
  [ -n "$1" ] && [ "$1" != "$2" ] && [ -d "$from" ] && [ -d "$to" ] || return 0
  (cd "$from" && find . -type f -mtime -3 -print0 | while IFS= read -r -d '' file; do [ -e "$to/$file" ] || cp -l --parents -- "$file" "$to" || exit 1; done) || echo 'DEPLOY_WARNING anciens fichiers statiques non conservés' >&2
}
activate() { # version : bascule, redémarre et prouve que cette version précise est servie
  keep_static "$(release_of "$CURRENT")" "$1"
  link "$1" "$CURRENT" && service restart && service is-active >/dev/null && bash "$HERE/smoke.sh" "$LOCAL_URL" "$(cat "$1/dao-frontend/.next/BUILD_ID")"
}
if [ "${1:-}" = --rollback ]; then
  from="$(release_of "$CURRENT")"; to="$(release_of "$PREVIOUS")"
  [ -n "$to" ] && [ "$to" != "$from" ] || { echo 'Aucune version précédente disponible' >&2; exit 1; }
  if ! activate "$to"; then
    echo 'ROLLBACK_FAILED la version précédente ne répond pas, version actuelle remise en service' >&2
    [ -z "$from" ] || activate "$from" || true
    exit 1
  fi
  [ -z "$from" ] || link "$from" "$PREVIOUS"
  write_status sha "$(basename "$to" | cut -d- -f1)"
  echo "ROLLBACK_RELEASE path=$to"
  exit 0
fi

PACKAGE="${1:?paquet}"; EXPECTED="${2:?sha256}"; SHA="${3:?sha}"; RUN="${4:?run-id}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ && "$EXPECTED" =~ ^[0-9a-f]{64}$ && "$RUN" =~ ^[0-9]+(-[0-9]+)?$ ]] || { echo 'Paramètres invalides' >&2; exit 2; }
printf '%s  %s\n' "$EXPECTED" "$PACKAGE" | sha256sum -c --quiet - || { echo 'Paquet altéré ou incomplet' >&2; exit 1; }
node "$HERE/guard-target.mjs" env "$TARGET_FILE" "$ENV_FILE"
RELEASE="$APP_ROOT/releases/$SHA-$RUN"; STAGING="$APP_ROOT/releases/.staging-$SHA-$RUN"
[ ! -e "$RELEASE" ] || { echo 'Version déjà présente' >&2; exit 1; }
rm -rf -- "$STAGING"; mkdir -p "$STAGING"
trap 'rm -rf -- "$STAGING"' EXIT
tar -xzf "$PACKAGE" -C "$STAGING" --no-same-owner
# Le build doit correspondre au SHA demandé ET aux variables publiques de ce serveur.
( set -a; # shellcheck disable=SC1090
  source <(grep -E '^NEXT_PUBLIC_[A-Z_]+=' "$ENV_FILE"); set +a
  node "$STAGING/ops/deploy-artifact-manifest.mjs" verify "$STAGING/.dao-deploy-manifest.json" "$SHA" "$STAGING/dao-frontend/package-lock.json" "$STAGING/dao-frontend/.next/BUILD_ID" >/dev/null
  node "$HERE/guard-target.mjs" build "$TARGET_FILE" "$STAGING/dao-frontend/.next" ) || { echo 'Paquet incompatible avec ce serveur' >&2; exit 1; }
mv "$STAGING" "$RELEASE"
old="$(release_of "$CURRENT")"
if ! activate "$RELEASE"; then
  echo "DEPLOY_FAILED sha=$SHA" >&2
  if [ -n "$old" ] && activate "$old"; then echo "DEPLOY_RECOVERY outcome=restored path=$old" >&2
  else
    [ -n "$old" ] || { rm -f -- "$CURRENT"; service stop || true; }
    echo "DEPLOY_RECOVERY outcome=$([ -n "$old" ] && echo incomplete || echo no_previous)" >&2
  fi
  rm -rf -- "$RELEASE"
  exit 1
fi
[ -z "$old" ] || link "$old" "$PREVIOUS"
write_status sha "$SHA"
echo "DEPLOY_RELEASE sha=$SHA path=$RELEASE"
# Conserve trois versions (environ 640 Mo chacune), toujours dont la courante et la précédente.
keep="$(release_of "$CURRENT") $(release_of "$PREVIOUS")"
ls -1dt "$APP_ROOT"/releases/*/ 2>/dev/null | sed 's#/$##' | tail -n +4 | while read -r dir; do case " $keep " in *" $dir "*) ;; *) rm -rf -- "$dir" ;; esac; done
