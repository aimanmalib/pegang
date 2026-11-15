# 0007 Closed host deploy: two processes, two databases, no public route before release

Date: 2026-11-15 · Status: accepted

## Context
PRD 4.16 asks for two containers (`pegang-api`, `pegang-agent`) on the shared proxy network, SQLite on a host bind with one
writer for the engine data, and a public route only after the owner's release. It leaves open how the API reads engine
data, where the wallet archive cache lives, how the TypeScript runs in the image and how uptime is watched while the site
has no public address.

## Decision
- One image, two commands: `apps/api/dist/bin/agent.js` (engine loop, only writer of `pegang.db`) and
  `apps/api/dist/bin/api.js` (Fastify server). TypeScript is compiled with `tsc -p apps/api/tsconfig.build.json`; no
  bundler, no TypeScript at run time.
- The API opens `pegang.db` with `readonly: true` (writes throw) and waits up to `limits.json web.engine_wait_s` for the
  agent to create it. Archive balances for wallet lookups go to the API's own `api.db` (`walletPosition(..., cache)`), so
  each SQLite file has exactly one writer.
- `deploy/deploy.sh` builds from `git archive HEAD` with the host image builder, runs both containers, checks
  `/api/health` inside the container with `docker exec`, holds the previous image for `--rollback`, and installs the
  traefik route only when `PEGANG_PUBLIC=1` in the untracked `deploy/hos.env`.
- `deploy/uptime.sh` (cron label `PEGANG-UPTIME`, every 5 minutes) checks the containers and internal health, plus the
  public URL once it exists. Two failed runs in a row send one warn per UTC day; texts live in `config/i18n/*.json alerts`.
  It uses bash and python3 only, because cron runs an older Node.
- The agent logs one JSON line per cycle; big integers are written as decimal text.

## Consequences
- Turning on the public route later is one value in `hos.env` and a redeploy; no code change.
- Undo: `deploy/deploy.sh --rollback` runs the held previous image; deleting `~/.local/share/pegang/api.db` only drops a cache.
