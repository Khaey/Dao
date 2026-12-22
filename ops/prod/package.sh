#!/usr/bin/env bash
# Construit le paquet PROD complet d'un SHA (#848 T5). Le serveur n'installe et ne compile rien.
# Usage : package.sh <sha> <target.json> <sortie.tar.gz>   (NEXT_PUBLIC_* dans l'environnement)
set -Eeuo pipefail
SHA="${1:?sha}"; TARGET="$(readlink -f "${2:?target.json}")"; OUT="$(readlink -m "${3:?sortie}")"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo 'SHA complet attendu' >&2; exit 2; }
: "${NEXT_PUBLIC_SUPABASE_URL:?}" "${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:?}"
ROOT="$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"; trap 'rm -rf -- "$WORK"' EXIT
APP="$WORK/app"; mkdir -p "$APP"
# Le contenu vient du commit, jamais du dossier de travail. Les tests et outils DEV restent dehors.
git -C "$ROOT" archive "$SHA" dao-backend dao-frontend ops/prod ops/deploy-artifact-manifest.mjs | tar -x -C "$APP"
rm -rf "$APP/dao-frontend/tests" "$APP/dao-backend/tests"
(cd "$APP/dao-backend" && npm ci --omit=dev --no-audit --no-fund)
(cd "$APP/dao-frontend" && npm ci --no-audit --no-fund && npm run build)
rm -rf "$APP/dao-frontend/.next/cache"
node "$APP/ops/prod/guard-target.mjs" build "$TARGET" "$APP/dao-frontend/.next"
node "$APP/ops/deploy-artifact-manifest.mjs" create "$APP/.dao-deploy-manifest.json" "$SHA" "$APP/dao-frontend/package-lock.json" "$APP/dao-frontend/.next/BUILD_ID"
# « next start » compilerait next.config.ts avec TypeScript, absent du paquet : on livre sa version JavaScript.
(cd "$APP/dao-frontend" && node -e '
  const fs=require("fs"),ts=require("typescript"),{outputText}=ts.transpileModule(fs.readFileSync("next.config.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}});
  fs.writeFileSync("next.config.js",outputText+"\nmodule.exports = exports.default;\n");fs.rmSync("next.config.ts");')
(cd "$APP/dao-frontend" && npm prune --omit=dev --no-audit --no-fund)
tar -czf "$OUT" -C "$APP" .
echo "PACKAGE sha=$SHA sha256=$(sha256sum "$OUT" | cut -d' ' -f1) bytes=$(stat -c %s "$OUT")"
