#!/usr/bin/env bash
set -Eeuo pipefail

REVISION="${1:?revision required}"
RUN_ID="${2:?GitHub run ID required}"
RUN_ATTEMPT="${3:?GitHub run attempt required}"
ARTIFACT_DIR="${4:-}"
ENV_PAYLOAD="${5:-}"
REPO_READ_TOKEN_FILE="${6:-}"
[[ "$REVISION" =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full commit SHA" >&2; exit 2; }
[[ "$RUN_ID" =~ ^[0-9]+$ && "$RUN_ATTEMPT" =~ ^[0-9]+$ ]] || { echo "Invalid GitHub run identifier" >&2; exit 2; }

APP_ROOT=/opt/dao
ENV_FILE=/etc/dao/dao-dev.env
CURRENT="$APP_ROOT/current"
if [ -n "$ENV_PAYLOAD" ]; then
  case "$ENV_PAYLOAD" in
    "$APP_ROOT/ops-incoming/"*) ;;
    *) echo "Environment payload must stay under the private DEV operations directory" >&2; exit 2 ;;
  esac
  [ -f "$ENV_PAYLOAD" ] || { echo "Missing private environment payload" >&2; exit 2; }
  [ ! -L "$ENV_PAYLOAD" ] || { echo "Private environment payload cannot be a symlink" >&2; exit 2; }
  test -x /usr/local/sbin/dao-dev-admin || { echo "DEV environment helper is not installed" >&2; exit 2; }
  [ "$REPO_READ_TOKEN_FILE" = "${ENV_PAYLOAD%/*}/github-read-token" ] || { echo "Protected GitHub read token path required for private deploy" >&2; exit 2; }
fi
if [ -n "$REPO_READ_TOKEN_FILE" ]; then
  [ -n "$ENV_PAYLOAD" ] || { echo "GitHub read token requires a private DEV payload" >&2; exit 2; }
  [ -f "$REPO_READ_TOKEN_FILE" ] && [ -s "$REPO_READ_TOKEN_FILE" ] && [ -r "$REPO_READ_TOKEN_FILE" ] && [ ! -L "$REPO_READ_TOKEN_FILE" ] || { echo "Protected GitHub read token must be a readable regular file" >&2; exit 2; }
fi
# Serialize direct SSH and Actions deployments on the host as well.
exec 9>"$APP_ROOT/.deploy.lock"
flock -w 120 9 || { echo "Another D.A.O deployment holds the lock" >&2; exit 1; }
RELEASE_ID="${REVISION}-${RUN_ID}-${RUN_ATTEMPT}"
STAGING="$APP_ROOT/releases/.staging-${RELEASE_ID}"
RELEASE="$APP_ROOT/releases/${RELEASE_ID}"
DEPENDENCIES_ROOT="$APP_ROOT/dependencies"
GIT_PATH="$(command -v git)"
NPM_PATH="$(command -v npm)"
NODE_PATH="$(command -v node)"
for tool in "$GIT_PATH" "$NPM_PATH" "$NODE_PATH"; do [ -x "$tool" ] || { echo "Missing executable: $tool" >&2; exit 1; }; done

[ -r "$ENV_FILE" ] || { echo "Missing readable environment file: $ENV_FILE" >&2; exit 1; }
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
: "${NEXT_PUBLIC_SUPABASE_URL:?NEXT_PUBLIC_SUPABASE_URL is required}"
: "${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:?NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required}"
: "${DAO_SUPABASE_SECRET_KEY:?DAO_SUPABASE_SECRET_KEY is required}"

mkdir -p "$APP_ROOT/releases" "$DEPENDENCIES_ROOT"
if [ -e "$RELEASE" ] || [ -L "$RELEASE" ] || [ -e "$STAGING" ] || [ -L "$STAGING" ]; then
  echo "Release path already exists: $RELEASE_ID" >&2
  exit 1
fi

measure() {
  local stage="$1"
  shift
  local started_ms finished_ms duration status
  started_ms="$(date +%s%3N)"
  set +e
  "$@"
  status=$?
  set -e
  finished_ms="$(date +%s%3N)"
  duration="$(awk -v start="$started_ms" -v end="$finished_ms" 'BEGIN { printf "%.2f", (end - start) / 1000 }')"
  printf 'DEPLOY_TIMING stage=%s duration_s=%s status=%s\n' "$stage" "$duration" "$status"
  return "$status"
}

run_npm_ci() {
  local install_dir="$1"
  (cd "$install_dir" && "$NPM_PATH" ci --no-audit --no-fund)
}

cache_dependencies() {
  local label="$1"
  local package_dir="$2"
  local key_material="$3"
  local cache_key cache_path build_path started_ms finished_ms duration
  started_ms="$(date +%s%3N)"
  cache_key="$(printf '%s' "$key_material" | sha256sum | awk '{ print $1 }')"
  cache_path="$DEPENDENCIES_ROOT/${label}-${cache_key}"

  if [ -d "$cache_path/node_modules" ] \
    && [ -r "$cache_path/.dao-dependency-cache-key" ] \
    && [ "$(cat "$cache_path/.dao-dependency-cache-key")" = "$cache_key" ]; then
    ln -s "$cache_path/node_modules" "$package_dir/node_modules"
    finished_ms="$(date +%s%3N)"
    duration="$(awk -v start="$started_ms" -v end="$finished_ms" 'BEGIN { printf "%.2f", (end - start) / 1000 }')"
    printf 'DEPLOY_TIMING stage=npm_ci_%s duration_s=%s status=0 outcome=cache_hit\n' "$label" "$duration"
    printf 'DEPLOY_CACHE package=%s result=hit\n' "$label"
    return 0
  fi

  build_path="$DEPENDENCIES_ROOT/.${label}-${cache_key}-${RUN_ID}-${RUN_ATTEMPT}"
  rm -rf "$build_path"
  mkdir -p "$build_path"
  cp "$package_dir/package.json" "$package_dir/package-lock.json" "$build_path/"
  measure "npm_ci_${label}" run_npm_ci "$build_path"
  printf '%s\n' "$cache_key" > "$build_path/.dao-dependency-cache-key"

  if [ -e "$cache_path" ]; then
    if [ -d "$cache_path/node_modules" ] \
      && [ -r "$cache_path/.dao-dependency-cache-key" ] \
      && [ "$(cat "$cache_path/.dao-dependency-cache-key")" = "$cache_key" ]; then
      rm -rf "$build_path"
    else
      cache_path="${cache_path}-${RUN_ID}-${RUN_ATTEMPT}"
      if [ -e "$cache_path" ]; then
        echo "Dependency cache recovery path already exists: $cache_path" >&2
        return 1
      fi
      mv "$build_path" "$cache_path"
    fi
  else
    mv "$build_path" "$cache_path"
  fi

  ln -s "$cache_path/node_modules" "$package_dir/node_modules"
  printf 'DEPLOY_CACHE package=%s result=installed\n' "$label"
}

PREVIOUS_RELEASE=""
if [ -L "$CURRENT" ]; then
  PREVIOUS_RELEASE="$(readlink -f "$CURRENT" || true)"
  case "$PREVIOUS_RELEASE" in
    "$APP_ROOT"/releases/*) [ -d "$PREVIOUS_RELEASE" ] || PREVIOUS_RELEASE="" ;;
    *) PREVIOUS_RELEASE="" ;;
  esac
fi
CURRENT_SWITCHED=0
RELEASE_PREPARED=0
ENV_SYNC_CHANGED=0
ENV_SYNC_UNVERIFIED=0
GIT_ASKPASS_SCRIPT=""
handle_error() {
  local status=${1:-$?}
  trap - ERR HUP INT TERM
  if [ -n "$GIT_ASKPASS_SCRIPT" ]; then rm -f -- "$GIT_ASKPASS_SCRIPT" >/dev/null 2>&1 || :; fi
  if [ -n "$REPO_READ_TOKEN_FILE" ]; then rm -f -- "$REPO_READ_TOKEN_FILE" >/dev/null 2>&1 || :; fi
  local rollback_release=0
  local release_state=unchanged env_state=unchanged restart_state=not_needed
  local readiness_state=not_checked cleanup_state=complete outcome=not_needed
  if [ "$ENV_SYNC_UNVERIFIED" -eq 1 ]; then env_state=unverified; fi
  if [ "$CURRENT_SWITCHED" -eq 1 ]; then
    if [ -n "$PREVIOUS_RELEASE" ]; then
      local rollback_link="$APP_ROOT/.current-rollback-${RUN_ID}-${RUN_ATTEMPT}"
      release_state=failed
      if ln -s "$PREVIOUS_RELEASE" "$rollback_link" >/dev/null 2>&1; then
        if mv -Tf "$rollback_link" "$CURRENT" >/dev/null 2>&1; then
          rollback_release=1
          release_state=restored
        elif ! rm -f -- "$rollback_link" >/dev/null 2>&1; then
          cleanup_state=failed
        fi
      fi
    else
      release_state=failed
      if rm -f -- "$CURRENT" >/dev/null 2>&1; then
        release_state=no_previous
      fi
    fi
  fi
  if [ "$ENV_SYNC_CHANGED" -eq 1 ]; then
    env_state=failed
    if sudo -n /usr/local/sbin/dao-dev-admin env-restore >/dev/null 2>&1; then
      env_state=restored
    fi
  fi
  if [ "$ENV_SYNC_CHANGED" -eq 1 ] || [ "$rollback_release" -eq 1 ]; then
    restart_state=failed
    if sudo -n /usr/bin/systemctl restart dao-dev.service >/dev/null 2>&1; then
      restart_state=complete
    fi
  fi
  # A successful restart is not readiness evidence. Verify only when the
  # selected release/env were restored. Use the reviewed candidate verifier,
  # since an older restored release need not support its one-pass option.
  if [ "$restart_state" = complete ] \
    && { [ "$env_state" = restored ] || [ "$env_state" = unchanged ]; } \
    && { [ "$release_state" = restored ] || [ "$release_state" = unchanged ]; } \
    && [ -f "$RELEASE/scripts/validate-dev.sh" ]; then
    readiness_state=failed
    if bash "$RELEASE/scripts/validate-dev.sh" http://127.0.0.1:3000 --once >/dev/null 2>&1; then
      readiness_state=passed
    fi
  fi
  if [ "$CURRENT_SWITCHED" -eq 0 ] && [ "$RELEASE_PREPARED" -eq 1 ] && [ -d "$RELEASE" ]; then
    if ! rm -rf -- "$RELEASE" >/dev/null 2>&1; then cleanup_state=failed; fi
  fi
  if [ -d "$STAGING" ]; then
    if ! rm -rf -- "$STAGING" >/dev/null 2>&1; then cleanup_state=failed; fi
  fi
  if [ "$CURRENT_SWITCHED" -eq 1 ] || [ "$ENV_SYNC_CHANGED" -eq 1 ] || [ "$ENV_SYNC_UNVERIFIED" -eq 1 ]; then
    outcome=incomplete
    if { [ "$release_state" = restored ] || [ "$release_state" = unchanged ]; } \
      && { [ "$env_state" = restored ] || [ "$env_state" = unchanged ]; } \
      && [ "$restart_state" = complete ] \
      && [ "$readiness_state" = passed ] && [ "$cleanup_state" = complete ]; then
      outcome=complete
    fi
  elif [ "$cleanup_state" = failed ]; then
    outcome=incomplete
  fi
  printf '{"deploy_recovery":"%s","original_status":%s,"release":"%s","environment":"%s","restart":"%s","readiness":"%s","cleanup":"%s"}\n' \
    "$outcome" "$status" "$release_state" "$env_state" "$restart_state" "$readiness_state" "$cleanup_state"
  echo "Deployment failed with status $status" >&2
  exit "$status"
}
trap handle_error ERR
trap 'handle_error 129' HUP
trap 'handle_error 130' INT
trap 'handle_error 143' TERM

if [ -n "$REPO_READ_TOKEN_FILE" ]; then
  GIT_ASKPASS_SCRIPT="${REPO_READ_TOKEN_FILE%/*}/dao-git-askpass.sh"
  ( umask 077; cat > "$GIT_ASKPASS_SCRIPT" <<'DAO_GIT_ASKPASS'
#!/bin/sh
case "$1" in
  *Username*) printf '%s\n' 'x-access-token' ;;
  *Password*) cat -- "$DAO_GIT_READ_TOKEN_FILE" ;;
  *) exit 1 ;;
esac
DAO_GIT_ASKPASS
  )
  chmod 0700 "$GIT_ASKPASS_SCRIPT"
  export GIT_ASKPASS="$GIT_ASKPASS_SCRIPT" DAO_GIT_READ_TOKEN_FILE="$REPO_READ_TOKEN_FILE" GIT_TERMINAL_PROMPT=0
fi
measure git_init "$GIT_PATH" init "$STAGING"
measure git_remote_add "$GIT_PATH" -C "$STAGING" remote add origin https://github.com/Khaey/Dao.git
measure git_fetch "$GIT_PATH" -c credential.helper= -C "$STAGING" fetch origin main
measure git_checkout "$GIT_PATH" -C "$STAGING" checkout --detach "$REVISION"
test "$("$GIT_PATH" -C "$STAGING" rev-parse HEAD)" = "$REVISION"

FRONTEND_NODE_VERSION="$("$NODE_PATH" --version)"
NPM_VERSION="$("$NPM_PATH" --version)"
FRONTEND_PLATFORM="$("$NODE_PATH" -p '`${process.platform}-${process.arch}`')"
BACKEND_LOCK_SHA="$(sha256sum "$STAGING/dao-backend/package-lock.json" | awk '{ print $1 }')"
BACKEND_PACKAGE_SHA="$(sha256sum "$STAGING/dao-backend/package.json" | awk '{ print $1 }')"
FRONTEND_LOCK_SHA="$(sha256sum "$STAGING/dao-frontend/package-lock.json" | awk '{ print $1 }')"
FRONTEND_PACKAGE_SHA="$(sha256sum "$STAGING/dao-frontend/package.json" | awk '{ print $1 }')"
cache_dependencies backend "$STAGING/dao-backend" "${BACKEND_LOCK_SHA}|${BACKEND_PACKAGE_SHA}|${FRONTEND_NODE_VERSION}|${NPM_VERSION}|${FRONTEND_PLATFORM}"
cache_dependencies frontend "$STAGING/dao-frontend" "${FRONTEND_LOCK_SHA}|${FRONTEND_PACKAGE_SHA}|${FRONTEND_NODE_VERSION}|${NPM_VERSION}|${FRONTEND_PLATFORM}"

ARTIFACT_ACCEPTED=0
if [ -n "$ARTIFACT_DIR" ] \
  && [ -f "$ARTIFACT_DIR/.dao-deploy-manifest.json" ] \
  && [ -d "$ARTIFACT_DIR/.next" ] \
  && [ -s "$ARTIFACT_DIR/.next/BUILD_ID" ]; then
  if measure artifact_verification "$NODE_PATH" "$STAGING/ops/deploy-artifact-manifest.mjs" verify \
    "$ARTIFACT_DIR/.dao-deploy-manifest.json" \
    "$REVISION" \
    "$STAGING/dao-frontend/package-lock.json" \
    "$ARTIFACT_DIR/.next/BUILD_ID"; then
    measure artifact_stage cp -a "$ARTIFACT_DIR/.next" "$STAGING/dao-frontend/.next"
    ARTIFACT_ACCEPTED=1
  fi
else
  echo "DEPLOY_ARTIFACT result=missing_or_incomplete"
fi

if [ "$ARTIFACT_ACCEPTED" -eq 1 ]; then
  echo "DEPLOY_BUILD source=verified_ci_artifact"
else
  echo "DEPLOY_BUILD source=vps_fallback"
  measure frontend_build bash -c 'cd "$1" && "$2" run build' _ "$STAGING/dao-frontend" "$NPM_PATH"
fi

# Never activate a queued old revision over a newer main.
latest_main="$("$GIT_PATH" -c credential.helper= ls-remote https://github.com/Khaey/Dao.git refs/heads/main | awk '{print $1}')"
if [ -n "$GIT_ASKPASS_SCRIPT" ]; then
  rm -f -- "$GIT_ASKPASS_SCRIPT" "$REPO_READ_TOKEN_FILE"
  unset GIT_ASKPASS DAO_GIT_READ_TOKEN_FILE
  GIT_ASKPASS_SCRIPT=""
fi
[[ "$latest_main" =~ ^[0-9a-f]{40}$ ]] || { echo "Unable to verify current main" >&2; false; }
if [ "$latest_main" != "$REVISION" ]; then
  echo "DEPLOY_SKIPPED reason=main_advanced sha=$REVISION"
  rm -rf "$STAGING"
  exit 0
fi
measure release_prepare mv "$STAGING" "$RELEASE"
RELEASE_PREPARED=1

sync_environment() {
  local result
  chmod 0600 "$ENV_PAYLOAD"
  ENV_SYNC_UNVERIFIED=1
  result="$(sudo -n /usr/local/sbin/dao-dev-admin env-sync < "$ENV_PAYLOAD")"
  case "$result" in
    'ENV_SYNC unchanged')
      ENV_SYNC_UNVERIFIED=0
      echo "DEPLOY_ENV_SYNC result=unchanged"
      ;;
    'ENV_SYNC updated keys='*)
      ENV_SYNC_UNVERIFIED=0
      ENV_SYNC_CHANGED=1
      echo "DEPLOY_ENV_SYNC result=updated keys=${result#ENV_SYNC updated keys=}"
      ;;
    *)
      echo "Unexpected environment sync result" >&2
      return 1
      ;;
  esac
}

if [ -n "$ENV_PAYLOAD" ]; then
  measure env_sync sync_environment
fi

# Pages encore ouvertes sur la version précédente : garder trois jours ses fichiers à empreinte (même règle que deploy-prod.sh).
keep_static() {
  local from="$CURRENT/dao-frontend/.next/static" to="$RELEASE/dao-frontend/.next/static"
  [ -d "$from" ] && [ -d "$to" ] || return 0
  (cd "$from" && find . -type f -mtime -3 -print0 | while IFS= read -r -d '' file; do [ -e "$to/$file" ] || cp -l --parents -- "$file" "$to" || exit 1; done) || echo "DEPLOY_WARNING reason=static_not_kept" >&2
}
measure static_keep keep_static

switch_release() {
  local next_link="$APP_ROOT/.current-${RUN_ID}-${RUN_ATTEMPT}"
  ln -s "$RELEASE" "$next_link"
  mv -Tf "$next_link" "$CURRENT"
  CURRENT_SWITCHED=1
}
measure release_symlink switch_release
measure service_restart sudo -n /usr/bin/systemctl restart dao-dev.service
measure health_check sudo -n /usr/bin/systemctl is-active dao-dev.service
measure http_smoke bash "$RELEASE/scripts/validate-dev.sh" http://127.0.0.1:3000
bash "$RELEASE/scripts/dev-status.sh"

# Do not roll back a healthy activation because retention cleanup failed.
CURRENT_SWITCHED=0
trap - ERR HUP INT TERM

# VPS checks are GitHub-transported only. Once the root helper has received its
# one-time bounded sudo grant, every successful main deployment also executes
# the read-only OCE gateway host plan. Before that bootstrap, report the exact
# prerequisite without asking the deployment runner for broader privileges.
if sudo -n -l /usr/local/sbin/dao-dev-admin oce-gateway-plan >/dev/null 2>&1; then
  if ! sudo -n /usr/local/sbin/dao-dev-admin oce-gateway-plan; then
    # Monitoring must not mark an already-healthy deployed release as failed.
    printf '%s\n' '{"oce_gateway_plan":"check_failed","non_blocking":true}'
  fi
else
  printf '%s\n' '{"oce_gateway_plan":"bootstrap_required"}'
fi

echo "DEPLOY_RELEASE sha=$REVISION path=$RELEASE"
ls -1dt "$APP_ROOT"/releases/* 2>/dev/null | tail -n +6 | xargs -r rm -rf
