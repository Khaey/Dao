#!/usr/bin/env bash
# Only for the disposable GitHub-hosted CI project. Never run on DEV.
set -euo pipefail

retryable_registry_log() {
  local log="$1"
  # A mixed error is not transient: never retry a port, migration, SQL or
  # container-health failure merely because a registry warning also occurred.
  if grep -Eiq 'address already in use|failed to bind|port.*(occupied|allocated)|SQLSTATE|ERROR:|migration.*(failed|error)|failed.*migration|unhealthy|permission denied|unauthorized|authentication required|denied:|failed to execute' "$log"; then
    return 1
  fi
  grep -Eiq 'error from registry: Rate exceeded|toomanyrequests|rate limit exceeded|net/http: TLS handshake timeout|i/o timeout|connection reset by peer|temporary failure in name resolution' "$log"
}

if [[ "${1:-}" == "--classify" && "$#" -eq 2 ]]; then
  retryable_registry_log "$2"
  exit $?
fi
[[ "$#" -eq 0 && "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
[[ -f supabase/config.toml ]]
grep -Eq '^project_id = "dao-backend"$' supabase/config.toml
# The fixed local API/DB ports are part of the E2E target guard. Isolate by
# ephemeral hosted VM, not by sharing databases or changing public URLs.
clean_project() {
  supabase stop --no-backup
  local name running
  running="$(docker ps --format '{{.Names}}')"
  for name in supabase_db_dao-backend supabase_inbucket_dao-backend; do
    if grep -Fxq "$name" <<< "$running"; then
      echo "Stopping only stale disposable DAO container: $name"
      docker stop "$name"
    fi
  done
  local listeners
  listeners="$(ss -H -ltn '( sport = :54322 or sport = :54324 )')"
  # Docker NAT can publish a port without a userspace listener in ss.
  local published
  published="$(docker ps --format '{{.Ports}}')"
  if [[ -n "$listeners" ]] || grep -Eq '(^|[ ,])[^ ,]*:5432[24]->' <<< "$published"; then
    echo "::error::Local DB/SMTP port 54322 or 54324 still occupied; refusing unrelated cleanup."
    docker ps --format '{{.Names}} {{.Ports}}'
    exit 1
  fi
}
umask 077
log="$(mktemp)"
trap 'rm -f -- "$log"' EXIT
# No unbounded retries, no global docker prune and no persistent database cache.
for attempt in 1 2; do
  clean_project
  set +e
  supabase start --exclude studio,edge-runtime,logflare,vector,supavisor,realtime,imgproxy,postgres-meta 2>&1 | tee "$log"
  status=${PIPESTATUS[0]}
  set -e
  if [[ "$status" -eq 0 ]]; then exit 0; fi
  if [[ "$attempt" -eq 2 ]] || ! retryable_registry_log "$log"; then
    exit "$status"
  fi
  echo "Transient registry/network failure; one bounded retry after 15s."
  sleep 15
done
