# Template origin for `note.created`

[Issue #1019 and maintainer decision](https://github.com/tianma-if/edgeever/issues/1019#issuecomment-7537180874)

Plugins currently receive a note without knowing which template created it. Add optional `origin: { kind: "template", templateId }` to the event so plugins can act on the selected template. The Web and desktop repository path, plugin `context.templates.use`, and standalone mobile Web editor API path will publish that ID on successful creation. Ordinary creation, duplication, merging and synchronization retain their existing event payloads. External MCP and API calls remain outside the client event contract. Naming and classification stay with plugins.

The change affects client event payloads and the plugin API declaration. A missing or incorrect ID could prevent a plugin from running its template-specific behavior or select the wrong rule. There are no data or migration changes. Reverting the event extension restores the previous contract. Native Android and iOS do not host this plugin event stream.

Validate the repository and plugin event flow, including legacy `{ note }` consumers, origin isolation from repository events, and the standalone mobile Web editor wiring. Rebuild the plugin API declarations, run lint, both type checks and the Web build, and follow the official PR checks. Installed desktop and mobile browser behavior is outside this unit and build verification.

The local checks passed for 180 tests covering repository events, plugin host and API, Web and desktop repositories, and mobile editor wiring. `bun run lint`, `bun run typecheck`, `bun run typecheck:mobile`, `bun run build:web`, and `bun run --cwd packages/plugin-api build` passed. The diff review checked the event producers, the host's copy of the origin, the generated declaration and both developer guides.
