#!/usr/bin/env bash
# Deploy Pegang: two containers (pegang-agent writes the engine data, pegang-api serves pages and JSON) from one image.
#   deploy/deploy.sh             build HEAD from a clean `git archive`, run it, verify inside the container network
#   deploy/deploy.sh --rollback  run the previous image again (held by the stopped `pegang-undur` container)
#   deploy/deploy.sh --status    containers, tags, rollback image, internal health and (when public) public health
#
# The public route is installed only when PEGANG_PUBLIC=1 in deploy/hos.env (after the owner's release). Without it the
# site lives on the host's proxy network only. Host values live in deploy/hos.env (not tracked):
#   PEGANG_DATA (host folder for both SQLite files) PEGANG_NETWORK (shared proxy network) PEGANG_DOMAIN
#   PROXY_CONTAINER PROXY_DYNAMIC_DIR CERT_RESOLVER  optional: PEGANG_PUBLIC BUILD_CMD MIN_FREE_GB ALIAS_CHECK
#   PEGANG_SECRETS (0600 env file outside the repo; only PEGANG_LLM_BASE_URL and PEGANG_LLM_API_KEY are read from it and
#   passed to pegang-api at run time, never into the image or the log)
#   PEGANG_SEPOLIA_KEY_FILE (0600 file outside the repo holding the Base Sepolia attester key: passed to both containers
#   at run time as PEGANG_SEPOLIA_ATTESTER_KEY for the testnet relay and onchain notices; never printed or stored)
set -euo pipefail
cd "$(dirname "$0")"
[ -r hos.env ] || { echo "deploy/hos.env missing"; exit 1; }
# shellcheck disable=SC1091
. ./hos.env
: "${PEGANG_DATA:?}" "${PEGANG_NETWORK:?}" "${PEGANG_DOMAIN:?}" "${PROXY_CONTAINER:?}" "${PROXY_DYNAMIC_DIR:?}" "${CERT_RESOLVER:?}"
BUILD_CMD=${BUILD_CMD:-docker build}   # an image builder that accepts `docker build` arguments
MIN_FREE_GB=${MIN_FREE_GB:-8}
PUBLIC=${PEGANG_PUBLIC:-0}
export PEGANG_DATA PEGANG_NETWORK
export PEGANG_USAGE_EXCLUDE_IPS="${PEGANG_USAGE_EXCLUDE_IPS:-}"
DC="docker compose -f compose.yaml"
URL="https://$PEGANG_DOMAIN"
HOLDER=pegang-undur
ROUTE_FILE=pegang.yaml

inner_health() { docker exec pegang-api wget -qO- -T 10 http://127.0.0.1:8080/api/health 2>/dev/null | grep -q '"status":"ok"'; }
public_code() { curl -s -m 20 -o /dev/null -w '%{http_code}' "$URL/api/health" || true; }
# Certificates use the HTTP-01 challenge: a name that does not resolve fails it for every name on the router.
dns_ok() { getent ahosts "$PEGANG_DOMAIN" >/dev/null; }

hold_previous() {  # $1 = image ID the replaced containers ran: keep it by ID in a stopped container
  local prev id=${1:-}
  prev=$(cat PREVIOUS_TAG 2>/dev/null) || { echo "note: first deploy, no rollback image yet"; return 0; }
  [ -n "$id" ] || id=$(docker image inspect -f '{{.Id}}' "pegang:$prev" 2>/dev/null) || id=""
  [ -n "$id" ] || { echo "WARNING: rollback image pegang:$prev not found; --rollback will fail" >&2; return 1; }
  docker rm -f "$HOLDER" >/dev/null 2>&1 || true
  docker tag "$id" "pegang:$prev"
  docker create --name "$HOLDER" --network none --restart no --label "pegang.tag=$prev" "pegang:$prev" >/dev/null
  echo "rollback image held: pegang:$prev (${id:7:12})"
}

case "${1:-}" in
  --status)
    $DC ps
    echo "current $(cat CURRENT_TAG 2>/dev/null || echo -) · previous $(cat PREVIOUS_TAG 2>/dev/null || echo -)"
    docker inspect -f 'rollback holder: {{index .Config.Labels "pegang.tag"}}' "$HOLDER" 2>/dev/null || echo "rollback holder: none"
    if inner_health; then echo "internal /api/health ok"; else echo "internal /api/health FAILED"; fi
    if [ "$PUBLIC" = 1 ]; then echo "public /api/health $(public_code)"; else echo "public route: not installed (PEGANG_PUBLIC=0)"; fi
    exit 0 ;;
  --rollback)
    TAG=$(cat PREVIOUS_TAG 2>/dev/null) || { echo "no PREVIOUS_TAG"; exit 1; }
    if ! docker image inspect "pegang:$TAG" >/dev/null 2>&1; then
      id=$(docker inspect -f '{{.Image}}' "$HOLDER" 2>/dev/null) || { echo "image pegang:$TAG is gone"; exit 1; }
      docker tag "$id" "pegang:$TAG"
    fi
    [ -r CURRENT_TAG ] && cp CURRENT_TAG PREVIOUS_TAG ;;
  "")
    [ -z "$(git -C .. status --porcelain)" ] || { echo "working tree not clean: commit first (the image is built from HEAD)"; exit 1; }
    free=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
    [ "$free" -ge "$MIN_FREE_GB" ] || { echo "less than ${MIN_FREE_GB} GB free on /, stopping"; exit 1; }
    TAG=$(git -C .. rev-parse --short HEAD)-$(date -u +%Y%m%d%H%M)
    ctx=$(mktemp -d); trap 'rm -rf "$ctx"' EXIT
    git -C .. archive HEAD | tar -x -C "$ctx"   # clean tree: untracked and ignored files never reach the image
    $BUILD_CMD -t "pegang:$TAG" "$ctx"
    [ -r CURRENT_TAG ] && cp CURRENT_TAG PREVIOUS_TAG ;;
  *) echo "usage: deploy.sh [--rollback|--status]"; exit 2 ;;
esac

if [ -n "${ALIAS_CHECK:-}" ]; then $ALIAS_CHECK || { echo "network alias check failed, nothing was started"; exit 1; }; fi
old_id=$(docker inspect -f '{{.Image}}' pegang-api 2>/dev/null || true)
mkdir -p "$PEGANG_DATA" && chmod 700 "$PEGANG_DATA"

llm_env() {  # prints nothing; exports the two gateway variables for compose when the secrets file has them
  [ -n "${PEGANG_SECRETS:-}" ] && [ -r "$PEGANG_SECRETS" ] || { echo "note: PEGANG_SECRETS unset or unreadable, Tanya Pegang stays off"; return 0; }
  local k v
  while IFS='=' read -r k v; do
    case "$k" in PEGANG_LLM_BASE_URL|PEGANG_LLM_API_KEY) export "$k=$v" ;; esac
  done < "$PEGANG_SECRETS"
}
llm_env
sepolia_env() {  # exports the Base Sepolia attester key for compose; prints only whether it was found
  [ -n "${PEGANG_SEPOLIA_KEY_FILE:-}" ] && [ -r "$PEGANG_SEPOLIA_KEY_FILE" ] || { echo "note: PEGANG_SEPOLIA_KEY_FILE unset or unreadable, Base Sepolia relay and notices stay off"; return 0; }
  PEGANG_SEPOLIA_ATTESTER_KEY=$(tr -d ' \n\r' < "$PEGANG_SEPOLIA_KEY_FILE")
  export PEGANG_SEPOLIA_ATTESTER_KEY
}
sepolia_env
PEGANG_TAG=$TAG $DC up -d --force-recreate pegang-agent pegang-api
echo "$TAG" > CURRENT_TAG

if [ "$PUBLIC" = 1 ]; then
  dns_ok || { echo "$PEGANG_DOMAIN does not resolve: route not installed"; exit 1; }
  route=$(mktemp)
  sed -e "s|@DOMAIN@|$PEGANG_DOMAIN|g" -e "s|@CERT_RESOLVER@|$CERT_RESOLVER|g" traefik.yaml.tmpl > "$route"
  docker cp "$route" "$PROXY_CONTAINER:$PROXY_DYNAMIC_DIR/$ROUTE_FILE"; rm -f "$route"
fi

for _ in $(seq 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' pegang-api 2>/dev/null)" = healthy ] && break; sleep 3; done
no_rollback=0; hold_previous "$old_id" || no_rollback=1

# Keep only the current and previous images of this project; the host disk is shared with other projects.
docker images pegang --format '{{.Tag}}' | grep -vxF -e "$TAG" -e "$(cat PREVIOUS_TAG 2>/dev/null || echo -)" \
  | sed 's/^/pegang:/' | xargs -r docker rmi >/dev/null 2>&1 || true

ok=0
for _ in $(seq 6); do inner_health && { ok=1; break; }; sleep 10; done
[ "$ok" = 1 ] || { echo "tag $TAG · internal /api/health failed; undo with deploy/deploy.sh --rollback"; exit 1; }
if [ "$PUBLIC" = 1 ]; then
  # A new route or certificate can take a little while: wait and retry before calling it a failure.
  code=000
  for _ in $(seq 6); do code=$(public_code); [ "$code" = 200 ] && break; sleep 10; done
  echo "tag $TAG · public /api/health $code"
  [ "$code" = 200 ] || { echo "public health is not 200 yet: check the certificate and route; undo with deploy/deploy.sh --rollback"; exit 1; }
else
  echo "tag $TAG · internal /api/health ok · public route not installed"
fi
[ "$no_rollback" = 0 ] || { echo "live, but no rollback image is held (warning above)"; exit 1; }
