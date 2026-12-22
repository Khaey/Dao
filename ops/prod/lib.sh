# Réglages communs PROD (#848). Les surcharges n'existent que pour une répétition locale explicite.
APP_ROOT=/opt/dao-prod
ETC_ROOT=/etc/dao-prod
STATE_ROOT=/var/lib/dao-prod
LOCAL_URL=http://127.0.0.1:3100
if [ "${DAO_REHEARSAL:-0}" = 1 ]; then
  APP_ROOT="${DAO_REHEARSAL_ROOT:?}/opt"; ETC_ROOT="$DAO_REHEARSAL_ROOT/etc"; STATE_ROOT="$DAO_REHEARSAL_ROOT/state"
  LOCAL_URL="${DAO_REHEARSAL_URL:-$LOCAL_URL}"
  service() { "${DAO_REHEARSAL_SERVICE:?}" "$1"; }
else
  service() { sudo -n /usr/bin/systemctl "$1" dao-prod.service; }
fi
# Outils de la même version majeure que Supabase, même si le serveur en possède déjà une plus ancienne.
if [ -d /usr/lib/postgresql/17/bin ]; then PATH="/usr/lib/postgresql/17/bin:$PATH"; fi
ENV_FILE="$ETC_ROOT/dao-prod.env"
TARGET_FILE="$ETC_ROOT/target.json"
if [ "${DAO_REHEARSAL:-0}" = 1 ] && ! grep -Eq '"rehearsal": *true' "$TARGET_FILE"; then
  echo 'Répétition refusée : la cible n’est pas une cible de répétition' >&2; exit 2
fi
# État public minimal, lu par la supervision externe : version servie et date de la dernière sauvegarde.
write_status() { # clé valeur
  mkdir -p "$STATE_ROOT/public"
  node -e '
    const fs=require("fs"),[file,key,value]=process.argv.slice(1);let s={};
    try{s=JSON.parse(fs.readFileSync(file,"utf8"))}catch{}
    s[key]=value;fs.writeFileSync(file+".tmp",JSON.stringify(s)+"\n",{mode:0o644});fs.chmodSync(file+".tmp",0o644);fs.renameSync(file+".tmp",file);
  ' "$STATE_ROOT/public/status.json" "$1" "$2"
}
