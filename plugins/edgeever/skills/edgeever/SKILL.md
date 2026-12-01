---
name: edgeever
description: Orient agents to EdgeEver, the AI-native open-source notes app (Cloudflare/Docker, MCP, multi-client). Use when working in this monorepo, explaining EdgeEver architecture, choosing the right skill for local development or MCP, or answering product/contribution questions about EdgeEver.
---

# EdgeEver

EdgeEver is an AI-native notes and knowledge-base workspace: three-pane productivity UI, instant multi-device sync, rich notes (tables, diagrams, posters), web clipper, Companion AI, Remote MCP, and free self-hosting on Cloudflare Workers or Docker. Homepage: https://edgeever.org · Source: https://github.com/tianma-if/edgeever · License: AGPL-3.0.

## When to use which skill

| Need | Skill |
| --- | --- |
| Run, test, or change this repository | `edgeever-local-dev` |
| Connect an agent to a live EdgeEver instance via MCP | `edgeever-mcp` |
| Product orientation / pick a path (this skill) | `edgeever` |

Read `AGENTS.md` and `CONTRIBUTING.md` before changing product code. Prefer `README.md` for stack and feature context.

## Monorepo map (verified)

```text
apps/web          Vite + React workspace (offline drafts, sync queue)
apps/api          Hono API + Remote MCP (`/mcp`) on Cloudflare Worker / Docker
apps/desktop      Electron shell + Rust sidecar
apps/mobile       Expo / React Native Android client
apps/ios          Native SwiftUI iOS client
apps/extension    Manifest V3 web clipper
apps/site         Astro marketing site (https://edgeever.org)
packages/*        Shared client, types, plugin-api, wrangler helpers
migrations/       Append-only D1/SQLite SQL (never edit applied files)
scripts/          Local DEV, CLI, MCP stdio bridge, release helpers
docs/             Deploy, MCP, plugin, and agent guides
```

Package manager is Bun (`packageManager` in root `package.json`). Do not invent npm/yarn workflows.

## Contribution branches (Fork deployments)

If a GitHub Fork also deploys EdgeEver, its `main` is deployment-only. Create contribution branches from official `upstream/main`, not from the Fork's customized `main`:

```sh
git remote add upstream https://github.com/tianma-if/edgeever.git   # once
git fetch upstream
git switch -c feat/short-description upstream/main
git push -u origin feat/short-description
```

Open the PR against `tianma-if/edgeever:main`. Details: `CONTRIBUTING.md`.

## High-risk areas

Treat installer, auto-update, auth, storage, and migrations as high risk. New DB/seed changes need a new numbered file under `migrations/` — never rewrite an applied migration. Cloudflare deploy steps live in `docs/agent-deploy-cloudflare.md`.

## Agent skills marketplace in this repo

Primary marketplace entry: `.agents/plugins/marketplace.json` (plugin `edgeever` at `./plugins/edgeever`). Claude Code / Codex manifests are compatibility layers only; do not add a `.cursor-plugin`.

## Related docs

- MCP clients: `docs/mcp-guide.md`
- Cloudflare agent deploy: `docs/agent-deploy-cloudflare.md`
- Docker: `docs/deploy-docker.md`
- EdgeEver client plugins (product UI extensions, not this agent marketplace): `docs/plugin-development.md`
