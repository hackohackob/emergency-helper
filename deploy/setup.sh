#!/usr/bin/env bash
# Първо качване на сървъра. Добавя само нови неща и не пипа другите приложения.
#   ssh -t hackohackob.com 'curl -fsSL https://raw.githubusercontent.com/hackohackob/emergency-helper/main/deploy/setup.sh -o /tmp/eh-setup.sh && bash /tmp/eh-setup.sh'
set -euo pipefail
NAME=emergency-helper DOMAIN=${DOMAIN:-speshno.hackohackob.com} REPO=${REPO:-https://github.com/hackohackob/emergency-helper.git}
APP=${APP:-$HOME/emergency-helper} DATA=${DATA:-$HOME/emergency-helper-data} CONF=${NGINX:-/etc/nginx}/sites-available/$DOMAIN.conf LINK=${NGINX:-/etc/nginx}/sites-enabled/$DOMAIN.conf
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }; die() { printf '\n\033[31mСпрях: %s\033[0m\n' "$*" >&2; exit 1; }

say "1/6 Проверки"
[ "$(id -u)" -ne 0 ] || die "пусни го като hacko, не като root"
for x in git node pm2 nginx certbot curl; do command -v $x >/dev/null || PATH=$PATH:/usr/sbin command -v $x >/dev/null || die "липсва $x"; done
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' || die "трябва Node 22.13 или по-нов, а тук е $(node -v)"
if [ -e "$CONF" ] || [ -e "$LINK" ]; then die "$DOMAIN вече има настройка в nginx: $CONF. Не я променям."; fi
if pm2 describe $NAME >/dev/null 2>&1; then die "$NAME вече работи в PM2. За нова версия: bash $APP/deploy/update.sh"; fi
[ -e "$APP" ] && [ ! -d "$APP/.git" ] && die "папката $APP вече съществува и не е това приложение"
IP=$(curl -4fsS --max-time 10 https://api.ipify.org || true); DNS=$(getent ahostsv4 "$DOMAIN" | awk '{print $1; exit}' || true)
[ -n "$DNS" ] || die "$DOMAIN още не сочи наникъде. Добави DNS запис тип A: speshno -> ${IP:-адреса на сървъра}, изчакай няколко минути и пусни пак."
[ -z "$IP" ] || [ "$IP" = "$DNS" ] || echo "Внимание: $DOMAIN сочи към $DNS, а сървърът е $IP. При прокси като Cloudflare това е нормално."
if [ -f "$APP/.env" ]; then PORT=$(sed -n 's/^PORT=//p' "$APP/.env"); else
  PORT=; for p in $(seq 8898 8930); do if ! ss -tlnH | awk '{print $4}' | grep -qE "[:.]$p\$" && ! grep -rqsE "(:|localhost:)$p\b" "${NGINX:-/etc/nginx}/sites-available"; then PORT=$p; break; fi; done; [ -n "$PORT" ] || die "няма свободен порт"; fi
echo "Домейн $DOMAIN, вътрешен порт $PORT, папка $APP"

say "2/6 Код"
if [ -d "$APP/.git" ]; then git -C "$APP" pull --ff-only; else git clone --depth 20 "$REPO" "$APP"; fi

say "3/6 Настройки и база"
mkdir -p "$DATA"; chmod 700 "$DATA"
if [ ! -f "$APP/.env" ]; then
  read -rsp "Ключ за Claude API (не се вижда, Enter за по-късно): " KEY || KEY=; echo
  ( umask 077; { echo "PORT=$PORT"; echo "HOST=127.0.0.1"; echo "DB_FILE=$DATA/app.db"; echo "TRUST_PROXY=1"; echo "TZ=Europe/Sofia"; if [ -n "$KEY" ]; then echo "ANTHROPIC_API_KEY=$KEY"; else echo "# ANTHROPIC_API_KEY="; fi; } > "$APP/.env" ); unset KEY
fi
FIRST=; if [ ! -f "$DATA/app.db" ]; then
  read -rp "Име на първия редактор [Наско]: " WHO || WHO=; WHO=${WHO:-Наско}
  six() { node -p 'String(require("crypto").randomInt(0,1e6)).padStart(6,"0")'; }; CODE=$(six); PIN=$(six)
  ( cd "$APP"; DEPT_CODE=$CODE ADMIN_PIN=$PIN ADMIN_NAME=$WHO node --env-file=.env --disable-warning=ExperimentalWarning server.js --init >/dev/null ); FIRST=1
fi

say "4/6 PM2"
( cd "$APP"; pm2 start ecosystem.config.cjs >/dev/null )
UP=; for i in $(seq 15); do curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && UP=1 && break; sleep 1; done
if [ -z "$UP" ]; then pm2 logs $NAME --lines 20 --nostream || true; pm2 delete $NAME >/dev/null; die "приложението не тръгна (виж по-горе). Другите не са засегнати."; fi
[ -f "$HOME/.pm2/dump.pm2" ] && cp "$HOME/.pm2/dump.pm2" "$HOME/.pm2/dump.pm2.before-$NAME"; pm2 save >/dev/null; echo "Работи."

if [ -n "$FIRST" ]; then say "ЗАПИШИ СИ ТОВА, няма да се покаже пак"; echo "  Код на отделението (за всеки нов телефон): $CODE"; echo "  ПИН на $WHO: $PIN"; fi

say "5/6 nginx (sudo ще поиска паролата ти)"
TMP=$(mktemp); cat > "$TMP" <<N
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;
    client_max_body_size 5m;

    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
    }
}
N
undo() { sudo rm -f "$LINK" "$CONF"; }
sudo nginx -t 2>/dev/null || die "nginx има грешка още отпреди. Не го пипам. Виж: sudo nginx -t"
sudo install -m 644 "$TMP" "$CONF"; rm -f "$TMP"; sudo ln -s "$CONF" "$LINK"
if ! sudo nginx -t; then undo; die "новата настройка не мина и я махнах. nginx не е презареждан."; fi
sudo systemctl reload nginx

say "6/6 HTTPS"
if ! sudo certbot --nginx -d "$DOMAIN" --redirect --non-interactive --keep-until-expiring; then
  echo; echo "Сертификатът не стана. Приложението е пуснато, но без HTTPS. Пробвай пак: sudo certbot --nginx -d $DOMAIN --redirect"; exit 1; fi
say "Готово: https://$DOMAIN"
curl -fsS --max-time 15 "https://$DOMAIN/health" >/dev/null && echo "Отговаря." || echo "Още не отговаря отвън. Изчакай минута и отвори адреса."
