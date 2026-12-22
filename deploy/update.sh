#!/usr/bin/env bash
# Нова версия. Засяга само това приложение; ако новата не тръгне, връща старата.
#   ssh hackohackob.com 'bash ~/emergency-helper/deploy/update.sh'
set -euo pipefail
main() {
  cd "$(dirname "$0")/.."; local NAME=emergency-helper OLD PORT DB; OLD=$(git rev-parse HEAD); PORT=$(sed -n 's/^PORT=//p' .env); DB=$(sed -n 's/^DB_FILE=//p' .env)
  # три поредни отговора, за да не мине приложение, което тръгва и пада
  up() { local ok=0; sleep 2; for i in $(seq 20); do if curl -fsS --max-time 3 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then ok=$((ok+1)); [ $ok -ge 3 ] && return 0; else ok=0; fi; sleep 1; done; return 1; }
  git pull --ff-only; [ "$OLD" != "$(git rev-parse HEAD)" ] || { echo "Няма нищо ново."; return; }
  mkdir -p "$(dirname "$DB")/backups"; node --disable-warning=ExperimentalWarning -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1]);d.prepare("VACUUM INTO ?").run(process.argv[2])' "$DB" "$(dirname "$DB")/backups/before-$(date +%Y%m%d-%H%M%S).db"
  pm2 restart $NAME >/dev/null; if up; then echo "Готово: $(git log -1 --format=%s)"; else git reset -q --hard "$OLD"; pm2 restart $NAME >/dev/null; up && echo "Новата версия не тръгна. Върнах старата." || echo "Не тръгва. Виж: pm2 logs $NAME"; return 1; fi
}
main "$@"
