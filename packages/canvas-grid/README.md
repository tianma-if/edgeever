# @edgeever/canvas-grid

Internal workspace package for the grid used by the web table editor. Import from
`@edgeever/canvas-grid` only. The host supplies React, icons, translations and
Tailwind. The UI bridge in `shims/teable-ui-lib.ts` resolves the web app's `@/`
alias to its shadcn components. This package is private and depends on that host.

## Source and maintenance

`vendor/` contains the grid subset of [@teable/sdk 1.10.0](https://www.npmjs.com/package/@teable/sdk/v/1.10.0)
and its [MIT notice](vendor/LICENSE). That release exports the root and
`./ui.config` only. Importing the grid subpath fails with
`ERR_PACKAGE_PATH_NOT_EXPORTED`. The full SDK declares React 18 as a peer.
EdgeEver uses React 19. Keep the grid runtime dependencies in this workspace.

For an upgrade, check whether upstream now exports a compatible grid entry.
Otherwise compare the old and new SDK tarballs against the checked-in JS and
declarations. Reapply the local changes to imports, translations, interaction
and rendering, and check the license. Keep the vendor diff separate from
changes to the host adapter. Review the public exports in `index.ts`, peer
versions and Docker workspace manifests, then update `bun.lock`.

## Verification

From the repository root run `bun install --frozen-lockfile`, `bun run typecheck`,
`bun run lint`, `bun run build:web` and `bun run test:e2e:canvas`. Install
Chromium first with `bunx playwright install chromium`. The browser driver
reads cell coordinates in the dev server and performs actual pointer and
keyboard operations. Shared-table offline replay needs an isolated instance
with shared table storage enabled and `EDGE_EVER_E2E_SHARED_TABLES=1`.

Ordinary tables use Canvas by default. For local comparison only, start the
web client with `VITE_TABLE_RENDERER=html bun run dev` and reload the table.
Unset the variable and restart to restore Canvas. The HTML view is a debugging
aid with different editing controls. Errors never change the renderer.
