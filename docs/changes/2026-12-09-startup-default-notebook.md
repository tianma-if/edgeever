# Startup default notebook (#986)

General settings on Web, Electron desktop, and Android let users start with All notes (the default), the last opened notebook, or a specific notebook. Store preferences locally per account and instance. The history covers ordinary notebook browsing and explicit All notes selections. Trash, tags, and shared views do not replace it.

Resolve a saved target against the available notebook catalog after startup loading. Fall back to All notes when the target is unavailable and show the status of a missing fixed target in settings. Keep any higher-priority desktop session restore or note navigation. A settings change takes effect at the next cold start. The existing demo default is preserved when the default mode is selected.

The change is limited to local preferences, workspace startup selection and General settings. A bad resolution can open the wrong notebook view and can be recovered by switching to All notes. Reverting the patch leaves local preference keys unused. No data format, API, sync, release or iOS changes are required.

Verify the three modes, delayed catalog readiness, deleted targets, virtual views, account isolation, desktop refresh and deep-link precedence, and per-notebook sort. Run the focused tests, i18n checks, Web and Android typechecks, lint and Web build. Capture settings and exercise the launch flow with synthetic data in a local browser. Android interaction requires a USB device.

The sidebar uses the workspace notebook query directly. On an in-app remount, this keeps the sidebar from starting a second observer that could select the ordinary fetch before the startup lookup is registered. A startup fetch returns its reconciled catalog from the same transaction so a concurrent bootstrap cannot substitute an older notebook snapshot. Offline notebook creation and deletion tests read the workspace query configuration.

## Verification

- 105 focused tests passed, including all nine catalogs, persisted scopes, and notebook catalog reconciliation. All 10 Chromium startup and per-notebook sort E2E tests passed. Web and mobile typechecks, lint, and the Web build passed.
- The local Web UI restored each mode, preserved the most recent notebook after visiting Trash, and showed the missing-target message after deleting the fixed selection. [Mode options](evidence/2026-12-09-startup-default-notebook/startup-modes.png) and [a selected nested notebook](evidence/2026-12-09-startup-default-notebook/specific-notebook.png) use synthetic data.
- Windows Electron restart and Android USB-device interaction were not run. Desktop session snapshot isolation was checked in unit tests.

## CI follow-up

Keep the sidebar count badge on the existing theme tokens. In the editor sync tests, position edits at the end of the paragraph regardless of viewport wrapping and use the built Web assets when CI requests them. Preserve the caret, draft, rebase, and readback assertions and exercise them against the local API. No API, database, or editor behavior changes. The sort suite also uses the built assets after a CI run exhausted the same 45-second budget in its two-notebook reload case. The infographic sync suite uses the same setup for its reloads and intercepted writes. Reverting the follow-up restores the earlier badge style and test setup.

The baseline caret test reproduced twice with a 56/68 offset, and the CI trace exhausted its 45-second test budget after reaching the final mind-map workflow. After the change, the dark theme contract passed all 10 checks, and all eight Chromium editor sync tests passed with the CI bundle setting.

The two-notebook sort trace reached its first list assertion after 42.6 seconds. With the shared built-asset setup its complete local scenario passed in 6.1 seconds.
