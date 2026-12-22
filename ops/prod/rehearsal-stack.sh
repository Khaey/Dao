#!/usr/bin/env bash
# Pile Supabase jetable aux réglages de la PROD (#848 T3/T4/T6). Aucun seed, aucune donnée de DEV.
# Usage : rehearsal-stack.sh start <dossier> <nom> <préfixe de port, ex. 55> | stop <dossier>
# start écrit <dossier>/keys.env : API, DB, PUBLISHABLE, SECRET, MAIL. Clés tirées au hasard ; une pile relancée garde sa clé publique.
set -Eeuo pipefail
MODE="${1:?mode}"; DIR="${2:?dossier}"
if [ "$MODE" = stop ]; then supabase stop --no-backup --workdir "$DIR" >/dev/null 2>&1 || true; exit 0; fi
NAME="${3:?nom}"; P="${4:?préfixe de port}"
BACKEND="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../dao-backend" && pwd)"
mkdir -p "$DIR/supabase"
cp -r "$BACKEND/supabase/templates" "$DIR/supabase/"
export JWT PUB SEC
JWT="$(openssl rand -hex 32)"; PUB="$(sed -n 's/^PUBLISHABLE=//p' "$DIR/keys.env" 2>/dev/null || true)"; PUB="${PUB:-sb_publishable_$(openssl rand -hex 16)}"; SEC="sb_secret_$(openssl rand -hex 16)"
python3 - "$BACKEND/supabase/config.toml" "$DIR/supabase/config.toml" "$NAME" "$P" <<'PY'
import os, re, sys
source, target, name, prefix = sys.argv[1:]
text = open(source).read()
def once(pattern, value):
    global text
    text, count = re.subn(pattern, lambda _: value, text, count=1, flags=re.M)
    if count != 1: sys.exit(f'config.toml : {pattern} introuvable')
once(r'^project_id = .*$', f'project_id = "{name}"')
text = re.sub(r'(?m)^((?:shadow_)?port = )54(\d{3})$', rf'\g<1>{prefix}\2', text)
once(r'(?s)(?<=\[db\.seed\]\n)(.*?)enabled = true', text.split('[db.seed]\n')[1].split('enabled = true')[0] + 'enabled = false')
site = 'http://127.0.0.1:3100'
once(r'^site_url = .*$', f'site_url = "{site}"')
once(r'^additional_redirect_urls = .*$', 'additional_redirect_urls = ' + str([site + p for p in ('/auth/login', '/auth/reset-password', '/auth/activate-staff')]).replace("'", '"'))
once(r'^minimum_password_length = .*$', 'minimum_password_length = 8')
once(r'(?s)(?<=\[auth\.email\]\n)(.*?)enable_confirmations = false', text.split('[auth.email]\n')[1].split('enable_confirmations = false')[0] + 'enable_confirmations = true')
once(r'^email_sent = .*$', 'email_sent = 100')
once(r'^\[auth\]$', '[auth]\njwt_secret = "%s"\npublishable_key = "%s"\nsecret_key = "%s"' % (os.environ['JWT'], os.environ['PUB'], os.environ['SEC']))
text = re.sub(r'(?ms)^(\[edge_runtime\]\n.*?)enabled = true', r'\1enabled = false', text, count=1)
open(target, 'w').write(text)
PY
supabase start --workdir "$DIR" -x realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor > "$DIR/start.log" 2>&1 || { sed -E 's/(sb_[a-z]+_|eyJ)[^ "]*/\1…/g' "$DIR/start.log" | tail -30 >&2; exit 1; }
printf 'API=http://127.0.0.1:%s321\nDB=postgresql://postgres:postgres@127.0.0.1:%s322/postgres?sslmode=disable\nMAIL=http://127.0.0.1:%s324\nPUBLISHABLE=%s\nSECRET=%s\n' "$P" "$P" "$P" "$PUB" "$SEC" > "$DIR/keys.env"
curl -fsS -H "apikey: $SEC" -H "Authorization: Bearer $SEC" "http://127.0.0.1:${P}321/auth/v1/admin/users" >/dev/null || { echo 'La clé serveur de la répétition est refusée' >&2; exit 1; }
echo "STACK_READY name=$NAME"
