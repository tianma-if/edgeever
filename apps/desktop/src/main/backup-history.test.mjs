import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OffsiteBackup } from "./backup-offsite.mjs";

const config = { enabled: true, url: "http://127.0.0.1", username: "test", folder: "/one" };
const target = JSON.stringify([config.url, config.username, config.folder]);
const first = { name: "a.zip", directory: "/local", size: 12, completedAt: "2026-12-01T00:00:00Z" };
const second = { ...first, name: "b.zip", completedAt: "2026-12-02T00:00:00Z" };
const legacy = { name: first.name, size: first.size, target, remotePath: "/one/set/a.zip", uploadedAt: "2026-12-01T00:01:00Z" };

const withState = async (record, run) => {
  const userData = await mkdtemp(join(tmpdir(), "edgeever-history-"));
  const backupSetId = randomUUID();
  const directory = join(userData, "scheduled-backups");
  try {
    await mkdir(directory);
    await writeFile(join(directory, "scope.offsite.json"), JSON.stringify(record));
    const offsite = new OffsiteBackup({ userData });
    await offsite.setScope("scope", backupSetId);
    await run(offsite, userData, backupSetId);
  } finally {
    await rm(userData, { recursive: true, force: true });
  }
};

test("legacy success requires matching size and time, unscoped errors never identify a file", async () => {
  await withState({ config, uploads: [legacy], error: { code: "offsite_unreachable" } }, async (offsite) => {
    const states = (entry) => offsite.status([entry, second]).archiveStates;
    expect(states(first)).toEqual({ "a.zip": "uploaded", "b.zip": "pending" });
    expect(states({ ...first, size: 14 })["a.zip"]).toBe("unrecorded");
    expect(states({ ...first, completedAt: second.completedAt })["a.zip"]).toBe("unrecorded");
    await offsite.save({ ...config, enabled: false });
    expect(offsite.status([first]).archiveStates).toBeUndefined();
  });
});

test("only the current WebDAV destination contributes success, failure and summary", async () => {
  for (const change of [{ folder: "/two" }, { username: "other" }, { url: "http://localhost" }]) {
    const error = { code: "offsite_upload_failed", archive: { ...second, target } };
    const warning = { code: "offsite_cleanup_failed" };
    await withState({ config: { ...config, ...change }, uploads: [legacy], error, warning }, (offsite) => {
      expect(offsite.status([first, second])).toMatchObject({
        lastUploaded: null, lastSuccessAt: null, error: null, warning: null,
        archiveStates: { "a.zip": "unrecorded", "b.zip": "pending" },
      });
    });
  }
});

test("a queued replacement is pending even when an older upload used its name", async () => {
  await withState({ config, uploads: [legacy] }, async (offsite, directory) => {
    const replacement = { ...first, directory, completedAt: second.completedAt };
    const running = offsite.uploadEntry({ ...second, directory }, 1);
    try {
      expect(offsite.status([replacement]).archiveStates["a.zip"]).toBe("unrecorded");
      offsite.enqueue(replacement, 1);
      expect(offsite.status([replacement]).archiveStates["a.zip"]).toBe("pending");
    } finally {
      offsite.cancel();
      await running;
    }
  });
});

test("a real source size failure stays with the attempted archive across restart and filename reuse", async () => {
  await withState({ config, uploads: [] }, async (offsite, directory, set) => {
    const entry = { ...first, directory };
    const replacement = { ...entry, completedAt: second.completedAt };
    await mkdir(join(directory, set));
    await writeFile(join(directory, set, entry.name), "short");
    const uploading = offsite.uploadEntry(entry, 1);
    expect(offsite.status([entry]).archiveStates["a.zip"]).toBe("uploading");
    expect(offsite.status([replacement]).archiveStates["a.zip"]).toBe("pending");
    await uploading;
    await offsite.setScope("scope", set);
    const result = offsite.status([entry, second]);
    expect(result.error.code).toBe("offsite_source_changed");
    expect(result.error).not.toHaveProperty("archive");
    expect(result.archiveStates).toEqual({ "a.zip": "failed", "b.zip": "pending" });
    expect(offsite.status([replacement]).archiveStates["a.zip"]).toBe("pending");
    expect(offsite.status([first]).archiveStates["a.zip"]).toBe("pending");
  });
});
