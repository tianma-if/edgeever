# Add opencode as a desktop local agent

[简体中文](2026-12-03-desktop-opencode-agent.zh-CN.md)

## Problem and outcome

opencode (anomalyco/opencode, formerly sst/opencode) ships a built-in stdio ACP entry (`opencode acp`) since v0.15.10, but EdgeEver's local agent list did not include it. Add **OpenCode** as a built-in local agent that runs the user's installed opencode binary over ACP, at parity with the existing built-in agents within EdgeEver's current local-agent feature set.

## Allowed changes and acceptance

1. Register `openCode` ("OpenCode") in the desktop adapter registry and the settings/sidebar surfaces. Launch `opencode acp` (stdio, ACP protocol version 1). No managed install: when the CLI is missing, the settings card asks the user to install opencode themselves (v0.15.10 or newer; EdgeEver uses the local `opencode` command, so no separate adapter download is needed).
2. Resolution reuses the shared POSIX CLI lookup (PATH, `~/.local/bin`, Homebrew directories, with the enriched PATH environment for shim-based installs). Windows needs a dedicated resolver because the npm package only places `.cmd`/`.ps1` shims on PATH, which cannot spawn without a shell; the resolver probes, in order: `opencode.exe` on PATH, `~/.opencode/bin/opencode.exe` (official installer), and `<directory>/node_modules/@opencode/cli/bin/opencode.exe` for each desktop tool directory and PATH directory (npm layout, including scoop's nodejs junction).
3. No `--version` probing, consistent with every existing agent; the minimum version (v0.15.10, the first ACP-capable release) is documented here instead.
4. opencode does not implement MCP over ACP, so it joins OpenClaw in the `wantsNotes` exclusion: no session-scoped MCP server is injected, `mcpAccess` is never opened for it, and the settings card shows a hint that chats are not given note content.
5. Sign-in stays out of the app: opencode's `opencode-login` method requires terminal-auth client capabilities EdgeEver does not advertise, so the generic login buttons and the "available auth methods" hint are suppressed for openCode; `needs_login` shows an OpenCode-specific status and a hint to run `opencode auth login` in a terminal.
6. Front end: adapter list and radios, AI sidebar logo (lobe-icons `opencode` mark, source recorded in `sources.json`), and strings in nine languages.

## Boundaries, risks and recovery

- The change is an additive registry branch plus UI/i18n surfaces. The shared spawn/handshake/warm-session/prompt paths are untouched; the only shared-path edit is the two-line `wantsNotes` exclusion shared with OpenClaw, covered by the existing OpenClaw session test plus a mirrored opencode session test.
- EdgeEver's accounts, storage and migrations are untouched. Revert the commit to roll back; opencode credentials live in the CLI's own configuration.
- Upstream issue anomalyco/opencode#64686 ("every session method hangs forever on Windows", reported through v1.19.6) did not reproduce on Windows with v2.4.4; older V1 installs may still be affected, so the documented baseline is v2.4.x-class installs with v0.15.10 as the hard ACP minimum.

## Implementation and acceptance

- Unit tests: POSIX resolution through PATH with a not-installed fallback; Windows resolution from the npm package layout, the installer layout, and neither; an opencode session test asserting no session MCP servers are sent and permission requests are auto-allowed; settings-card states (not-installed hint, needs-login status and hint, no in-app login button).
- Real Windows 11 verification, opencode v2.4.4 installed via npm `@opencode/cli`:
  - The repo resolver found the real executable through the npm layout (`...\node_modules\@opencode\cli\bin\opencode.exe`) even though PATH only carries `.cmd` shims.
  - The repo's own `probeAdapter` reported `available` in ~6.4 s with the `opencode-login` auth method and `image` + `embeddedContext` prompt capabilities.
  - A raw ACP handshake confirmed `initialize` (~4.4 s) and `session/new` (~6.4 s) complete with no #64686 hang.
- `bun run typecheck` passed. On Windows: i18n key-parity tests (`catalog.test.mjs`, `locales.test.mjs`), the settings-card and `desktop-acp` suites, and the AI-sidebar local-process suites passed. The full `bun run test:desktop` run was stopped after 4 h on this single-core-bound Windows machine; `acp-host.test.mjs` cannot load on Windows at all (its top-level `/bin/echo` probe predates this change), so the full suite including the ACP session tests must run in CI (Ubuntu).
