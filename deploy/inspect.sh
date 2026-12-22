#!/usr/bin/env bash
# Само чете: показва как са подредени другите приложения на сървъра. Нищо не променя и не показва пароли.
# Пуска се от твоя компютър:  ssh ТВОЯ-СЪРВЪР 'bash -s' < deploy/inspect.sh
h() { printf '\n## %s\n' "$1"; }
has() { command -v "$1" >/dev/null 2>&1; }
S=""; [ "$(id -u)" -ne 0 ] && sudo -n true 2>/dev/null && S="sudo -n"
h "Система"; . /etc/os-release 2>/dev/null; echo "$PRETTY_NAME, $(uname -m), потребител $(whoami), sudo без парола: $([ -n "$S" ] || [ "$(id -u)" -eq 0 ] && echo да || echo не)"; free -h | sed -n 2p; df -h / | tail -1
h "Node"; has node && node -v; ls "$HOME/.nvm/versions/node" 2>/dev/null; for x in pm2 docker nginx caddy apache2 traefik certbot; do has $x && echo "има $x"; done
h "PM2"; has pm2 && pm2 list --no-color 2>/dev/null; ls "$HOME"/ecosystem.config.* 2>/dev/null
h "Docker"; has docker && $S docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}\t{{.Status}}' 2>/dev/null; has docker && $S docker compose ls 2>/dev/null
h "Услуги, добавени от теб"; for f in /etc/systemd/system/*.service; do [ -f "$f" ] && [ ! -L "$f" ] && { echo "- $(basename "$f")"; grep -hE '^(User|WorkingDirectory)=' "$f"; }; done 2>/dev/null
h "Папки с приложения"; for d in /var/www /srv /opt "$HOME" "$HOME/apps" "$HOME/projects"; do [ -d "$d" ] && echo "$d:" && ls -1 "$d" 2>/dev/null | head -40 | sed 's/^/  /'; done
h "Заети портове"; $S ss -tlnp 2>/dev/null | awk 'NR>1{print $4, $6}' | sort -u
h "nginx: домейни и портове"; $S grep -rhE '^\s*(server_name|listen|proxy_pass|root|ssl_certificate|include)\s' /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | sed 's/^\s*//' | sort -u; ls -l /etc/nginx/sites-enabled 2>/dev/null
h "Caddy"; $S grep -vE '(password|secret|token|key|basicauth|basic_auth|\$2[aby]\$)' /etc/caddy/Caddyfile 2>/dev/null
h "Сертификати"; $S ls /etc/letsencrypt/live 2>/dev/null
