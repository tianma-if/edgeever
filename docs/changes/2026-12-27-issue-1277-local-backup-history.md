# Local backup history and WebDAV upload status (#1277)

At 1bfeb1dd1 desktop settings list local archives below WebDAV settings without per-file upload results. Use “Local backup history” in all UI languages. Only when WebDAV is enabled, explain in the expanded list that this device records uploads to the current destination without checking remote files.

The main process matches the server, account, remote folder and local archive. Show Uploading for an active task, Uploaded for a matching success and Upload failed for a matching last error. Only the newest eligible archive in the current directory can be Pending upload. Show No upload record for older unmatched entries, including those removed by retention. Scope the latest upload summary to the same destination. Reuse uploads, the task and the last error with archive identity in existing state to distinguish reused filenames. Check legacy successes by name, size and time. Never infer a failed file from an unscoped legacy error.

The main risk is falsely indicating a usable off-site copy. Revert the status and UI changes to roll back. Older builds can ignore extra fields. No additional manifest, remote lookup, retry or backfill. Archive format, upload, retention, restore and deletion stay unchanged. #1278 is out of scope.

Verify the toggle, five states, filename reuse, retry, target changes, retention, restart and legacy state through Electron settings with an isolated account and local WebDAV. Inspect screenshots and check existing Web backup access. Run focused tests, type checks and the Web build and record platform gaps.

In a narrow dark window the original filename blends into the background, obscuring which archive a status describes. Use the existing foreground color for the filename in this row and recheck both themes.

## Verification

Opened Backup & Import via the personal center on macOS arm64 with Electron 44.10.2 and local WsgiDAV. Legacy successes were readable and unscoped errors did not mark a file. Tested outages, retry, consecutive backups during a paused upload, folder changes mid-upload, disable and re-enable, and restart. With retention at five, disabled WebDAV and created a local backup, reduced retention to one, enabled WebDAV and uploaded immediately. Two old remote archives were removed. All three local entries survived and the old rows showed No upload record after restart. The existing upload flow clears the last error on a new attempt, so an earlier failure then shows No upload record.

Checked screenshots in all nine locales and filename and status legibility in both themes at narrow width. The Web preview retained ZIP import and export. Type checks, Web build and 80 focused tests passed. Filename reuse was covered in filesystem tests since settings generate names automatically. Windows, Linux, packaged builds and external providers remain untested.

## Review

Locking an old file at A caused cleanup to return 423. The warning remained visible after switching to B. Scope warnings to the destination that generated them, using the last successful upload that triggered cleanup for legacy records. Also check the newest archive queued during another upload when its filename was used previously. Reflect the actual queued archive. Verify local status and display with locked files, target changes, restart and queue regression tests.

Reproduced both the stale warning and the missing queued state before the fixes. A's warning disappeared at B, returned at A and cleared after unlocking and successful cleanup. Two consecutive archives uploaded in order and the results survived restart. All 81 focused tests passed. The original desktop main process also reproduced an intermittent SQLite table-exists error on workspace startup. The final build opened settings without a retry using identical files copied to a temporary directory.
