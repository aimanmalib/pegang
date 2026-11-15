#!/usr/bin/env bash
# Uptime watch for Pegang (cron label PEGANG-UPTIME, every 5 minutes; cron PATH is /usr/bin:/bin, so no node here).
# Checks both containers are running and pegang-api answers /api/health inside its own network; when the public route is
# installed (PEGANG_PUBLIC=1) it also checks GET / and /api/health through the public URL. Two failed runs in a row =
# one warn (text: config/i18n/<UPTIME_LANG>.json alerts.unhealthy); recovery = one info. Each text at most once per UTC day.
# Host values come from deploy/hos.env. State: deploy/.uptime-state (not tracked).
# Test overrides: UPTIME_STATE, UPTIME_NOTIFY, UPTIME_NOW (epoch seconds), UPTIME_PROBE (command that exits 0 when healthy).
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
# shellcheck disable=SC1091
[ -r "$ROOT/deploy/hos.env" ] && . "$ROOT/deploy/hos.env"
STATE=${UPTIME_STATE:-$ROOT/deploy/.uptime-state}
NOTIFY=${UPTIME_NOTIFY:-${NOTIFY_CMD:-$HOME/bin/notify.sh}}
NOW=${UPTIME_NOW:-$(date +%s)}
LANG_FILE="$ROOT/config/i18n/${UPTIME_LANG:-ms}.json"
DAY=$(date -u -d "@$NOW" +%F)

text_of() {  # $1 = key under "alerts"
  python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["alerts"][sys.argv[2]])' "$LANG_FILE" "$1" 2>/dev/null
}

probe() {  # prints what failed; empty = healthy
  local bad="" s c p
  for c in pegang-agent pegang-api; do
    s=$(docker inspect -f '{{.State.Status}}' "$c" 2>/dev/null) || s=missing
    [ "$s" = running ] || bad="$bad $c=$s"
  done
  docker exec pegang-api wget -qO- -T 10 http://127.0.0.1:8080/api/health 2>/dev/null | grep -q '"status":"ok"' || bad="$bad health=fail"
  if [ "${PEGANG_PUBLIC:-0}" = 1 ]; then
    for p in / /api/health; do
      c=$(curl -s -o /dev/null -w '%{http_code}' -m 25 "https://${PEGANG_DOMAIN:-}$p" || true)
      [ "${c:-000}" = 200 ] || bad="$bad public$p=${c:-000}"
    done
  fi
  printf '%s' "$bad"
}

prev=up; fails=0
if [ -f "$STATE" ]; then read -r prev fails < <(head -1 "$STATE"); fi
[[ "${fails:-}" =~ ^[0-9]+$ ]] || fails=0
sent=$(grep "^sent $DAY " "$STATE" 2>/dev/null || true)

send() {  # $1 text, $2 level; once per text per UTC day
  local h; h=$(printf '%s' "$1" | md5sum | cut -c1-16)
  grep -q " $h\$" <<< "$sent" && return 0
  sent=$(printf '%s\nsent %s %s' "$sent" "$DAY" "$h")
  NOTIFY_KOD_KELUAR=1 "$NOTIFY" "$1" "$2" >/dev/null 2>&1
  return 0
}

if [ -n "${UPTIME_PROBE:-}" ]; then
  if $UPTIME_PROBE; then bad=""; else bad=" probe=fail"; fi
else
  bad=$(probe)
fi

if [ -z "$bad" ]; then
  [ "$prev" = down ] && send "$(text_of recovered)" info
  prev=up; fails=0
else
  fails=$((fails + 1))
  if [ "$fails" -ge 2 ] && [ "$prev" = up ]; then
    send "$(text_of unhealthy) ($bad )" warn
    prev=down
  fi
fi

{ echo "$prev $fails"; grep . <<< "$sent" || true; } > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
exit 0
