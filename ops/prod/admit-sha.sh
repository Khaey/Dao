#!/usr/bin/env bash
# N'admet qu'un SHA de main dont la CI complète ET le déploiement DEV sont verts (#848 T5).
# Usage : admit-sha.sh <sha>   (GH_TOKEN, GITHUB_REPOSITORY ; dépôt cloné avec son historique)
set -Eeuo pipefail
sha="${1:-}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo 'ADMIT_REFUSED SHA complet attendu' >&2; exit 1; }
git merge-base --is-ancestor "$sha" origin/main 2>/dev/null || { echo 'ADMIT_REFUSED SHA absent de main' >&2; exit 1; }
run="$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?head_sha=$sha&event=push&branch=main&status=success&per_page=1" --jq '.workflow_runs[0].id // empty')"
[ -n "$run" ] || { echo 'ADMIT_REFUSED aucune CI complète verte pour ce SHA' >&2; exit 1; }
jobs="$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run/jobs?per_page=100" --jq '.jobs[] | select(.conclusion=="success") | .name')"
for job in backend-verify frontend-build 'Fresh schema, real Supabase integration, and FULL E2E' deploy-dev; do
  grep -Fxq "$job" <<<"$jobs" || { echo "ADMIT_REFUSED contrôle absent ou non vert : $job" >&2; exit 1; }
done
echo "ADMIT_PASS sha=$sha run=$run"
