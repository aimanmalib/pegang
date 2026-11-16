#!/usr/bin/env bash
# Check the public site after the route is installed, with GET requests only (HEAD can differ from GET on the proxy).
#   scripts/check-public.sh [base-url] [evidence-file]
# Checks: DNS resolves; GET / is 200, compressed (gzip or br), carries Cache-Control no-transform and a
# Content-Security-Policy; a Safari user agent gets no injected analytics beacon script; plain http redirects to https;
# /v1/stats and /api/health answer 200. All checks run; exit 1 if any failed. With an evidence file, the results are
# written there as a small Markdown table (no secrets: only public headers and status codes).
# shellcheck disable=SC2015  # `row` always returns 0, so `test && row pass || row FAIL` is a safe if-else here
set -euo pipefail
BASE=${1:-https://pegang.sasateguh.com}
OUT=${2:-}
HOST=${BASE#https://}; HOST=${HOST%%/*}
SAFARI_UA='Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
rows=(); fail=0

row() { rows+=("| $1 | $2 | $3 |"); [ "$2" = pass ] || fail=1; return 0; }

if [ -n "$(dig +short "$HOST" 2>/dev/null || getent ahosts "$HOST" 2>/dev/null | head -1)" ]; then row "DNS $HOST" pass "resolves"
else row "DNS $HOST" FAIL "no address"; fi

hdr=$(curl -sS -o /dev/null -D - -m 25 -H 'Accept-Encoding: gzip, br' "$BASE/" 2>&1 || true)
code=$(grep -m1 -oE '^HTTP/[0-9.]+ [0-9]+' <<<"$hdr" | awk '{print $2}')
[ "$code" = 200 ] && row "GET /" pass 200 || row "GET /" FAIL "${code:-none}"
enc=$(grep -im1 '^content-encoding:' <<<"$hdr" | tr -d '\r' | cut -d' ' -f2- || true)
grep -qiE '^(gzip|br)$' <<<"$enc" && row "HTML compressed" pass "$enc" || row "HTML compressed" FAIL "${enc:-none}"
cc=$(grep -im1 '^cache-control:' <<<"$hdr" | tr -d '\r' | cut -d' ' -f2- || true)
grep -qi 'no-transform' <<<"$cc" && row "HTML Cache-Control" pass "$cc" || row "HTML Cache-Control" FAIL "${cc:-none}"
grep -qi '^content-security-policy:' <<<"$hdr" && row "Content-Security-Policy" pass present || row "Content-Security-Policy" FAIL missing

body=$(curl -sS --compressed -m 25 -A "$SAFARI_UA" "$BASE/" 2>/dev/null || true)
if grep -qiE 'cloudflareinsights|beacon\.min\.js' <<<"$body"; then row "Safari UA, no injected beacon" FAIL "beacon script found"
elif grep -qi '<html' <<<"$body"; then row "Safari UA, no injected beacon" pass "none"
else row "Safari UA, no injected beacon" FAIL "no HTML"; fi

loc=$(curl -sS -o /dev/null -m 25 -w '%{http_code} %{redirect_url}' "http://$HOST/" 2>/dev/null || true)
grep -qE '^30[1278] https://' <<<"$loc" && row "http to https" pass "${loc%% *}" || row "http to https" FAIL "${loc:-none}"

for p in /v1/stats /api/health; do
  c=$(curl -sS -o /dev/null -m 25 -w '%{http_code}' "$BASE$p" 2>/dev/null || true)
  [ "$c" = 200 ] && row "GET $p" pass 200 || row "GET $p" FAIL "${c:-none}"
done

table=$(printf '%s\n' "| Check | Result | Detail |" "|---|---|---|" "${rows[@]}")
echo "$table"
if [ -n "$OUT" ]; then
  mkdir -p "$(dirname "$OUT")"
  printf '# Public site check\n\n%s, %s, GET requests from the host.\n\n%s\n' "$BASE" "$(date -u +%Y-%m-%dT%H:%MZ)" "$table" > "$OUT"
fi
exit "$fail"
