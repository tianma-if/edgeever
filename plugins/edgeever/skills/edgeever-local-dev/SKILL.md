---
name: edgeever-local-dev
description: Run and verify EdgeEver local development with Bun. Use when installing dependencies, starting Web+API, diagnosing local DEV, running typecheck/tests/lint/build, or preparing contribution branches from upstream/main.
---

# EdgeEver local development

All commands below are from the repository root unless noted. Package manager: Bun (see root `package.json` `packageManager`).

## Prerequisites

- Bun matching `packageManager` in root `package.json`
- For desktop sidecar work: Rust toolchain (see `crates/desktop-sidecar`)
- Android feature testing: USB device + `adb` only (no QEMU/AVD per `AGENTS.md`)

## Install and start

```sh
bun install
bun run dev          # starts local Web + API (scripts/local-dev.mjs start local)
bun run dev:doctor   # environment doctor
bun run dev:prepare  # prepare local D1 / profile without full start
```

`bun run dev` is the default. Use `bun run dev:web` only when the user explicitly wants frontend-only. Remote instance frontend pairing: `EDGE_EVER_INSTANCE=<name> bun run dev:remote`.

Local DEV auto-signs in. Fresh databases use `owner` / `edgeever-local-dev` (see `scripts/local-dev-auth.mjs` and README). Set `EDGE_EVER_LOCAL_AUTO_LOGIN=false` to disable browser auto-login.

After start, confirm:

- `/api/health` reports healthy (and expected migration version when migrations changed)
- Web can reach `/api/v1/auth/session`

## Verify changes

Core checks from `CONTRIBUTING.md` / `AGENTS.md`:

```sh
bun run test
bun run typecheck
bun run typecheck:mobile
bun run build:web
bun run lint
```

Narrower suites when relevant:

```sh
bun run test:local-dev
bun run test:mcp
bun run test:extension
bun run test:desktop
```

Do not claim a change is release-ready without the checks that match the touched surface. Formal release also requires the native asset and Actions gates in `AGENTS.md`.

## Useful scripts (verified in package.json)

| Script | Purpose |
| --- | --- |
| `bun run cli` | CLI (`scripts/edgeever.mjs`) |
| `bun run mcp:stdio` | Stdio bridge to Remote MCP (`scripts/edgeever-mcp-stdio.mjs`) |
| `bun run demo:sync` | Reset public Demo (`main` must be clean) |
| `bun run prepare:brand:icons` | Sync brand icons after logo changes |
| `bun run deploy:doctor` | Cloudflare deploy doctor |

## Migrations

Add only new incrementally numbered SQL under `migrations/`. Never edit already-applied migration files. When fast-forwarding local `main` and new migrations exist while local DEV is running, stop Web/API first, then sync and restart with `bun run dev` so startup applies D1 migrations.

## Contribution workflow

```sh
git fetch upstream
git switch -c feat/short-description upstream/main
# …edit, then:
bun run test
bun run typecheck
git push -u origin feat/short-description
```

Do not develop on a deployment Fork's `main`. Full rules: `CONTRIBUTING.md`, project-specific agent rules: `AGENTS.md`.

## UI notes

Prefer existing `shadcn/ui` patterns. Do not use native HTML `title` for hover hints — use Tooltip components so keyboard focus also shows the tip.
