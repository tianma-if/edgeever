import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  AUTO_UPDATE_PREFERENCE_DEFAULT,
  createAutoUpdatePreferenceController,
  normalizeAutoUpdatePatch,
  normalizeAutoUpdatePreference,
} from "./auto-update-preference.mjs";

const tempPreference = async () => {
  const dir = await mkdtemp(join(tmpdir(), "edgeever-auto-update-"));
  return { dir, path: join(dir, "auto-update.json"), cleanup: () => rm(dir, { recursive: true, force: true }) };
};

describe("desktop auto-update preference", () => {
  test("defaults to off and normalizes stored values strictly", () => {
    expect(AUTO_UPDATE_PREFERENCE_DEFAULT).toEqual({ autoUpdateEnabled: false });
    expect(normalizeAutoUpdatePreference(null)).toEqual({ autoUpdateEnabled: false });
    expect(normalizeAutoUpdatePreference({ autoUpdateEnabled: "true" })).toEqual({ autoUpdateEnabled: false });
    expect(normalizeAutoUpdatePreference({ autoUpdateEnabled: true })).toEqual({ autoUpdateEnabled: true });
    expect(normalizeAutoUpdatePatch({})).toBeNull();
    expect(normalizeAutoUpdatePatch({ autoUpdateEnabled: "yes" })).toBeNull();
    expect(normalizeAutoUpdatePatch({ autoUpdateEnabled: true })).toEqual({ autoUpdateEnabled: true });
  });

  test("missing preference loads as disabled and updates persist across reloads", async () => {
    const { dir, path, cleanup } = await tempPreference();
    try {
      const changes = [];
      const controller = createAutoUpdatePreferenceController({
        preferencePath: path,
        readFile,
        writeFile,
        rename: (from, to) => import("node:fs/promises").then((fs) => fs.rename(from, to)),
        unlink: (target) => import("node:fs/promises").then((fs) => fs.unlink(target)),
        supported: true,
        onChange: (enabled) => changes.push(enabled),
      });
      expect(await controller.load()).toEqual({ supported: true, autoUpdateEnabled: false });
      expect(await controller.current()).toEqual({ supported: true, autoUpdateEnabled: false });
      expect(changes).toEqual([false]);

      const enabled = await controller.update({ autoUpdateEnabled: true });
      expect(enabled).toEqual({ supported: true, autoUpdateEnabled: true });
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ autoUpdateEnabled: true });
      expect((await controller.update({ autoUpdateEnabled: "yes" })).error).toBe("invalid");
      expect((await controller.update({ autoUpdateEnabled: false })).autoUpdateEnabled).toBe(false);
      expect(changes).toEqual([false, true, false]);

      const reloaded = createAutoUpdatePreferenceController({
        preferencePath: path,
        readFile,
        writeFile,
        rename: (from, to) => import("node:fs/promises").then((fs) => fs.rename(from, to)),
        unlink: (target) => import("node:fs/promises").then((fs) => fs.unlink(target)),
      });
      expect(await reloaded.load()).toEqual({ supported: true, autoUpdateEnabled: false });
    } finally {
      await cleanup();
    }
  });

  test("reads an enabled preference saved from an earlier run", async () => {
    const { dir, path, cleanup } = await tempPreference();
    try {
      await writeFile(path, JSON.stringify({ autoUpdateEnabled: true }));
      const controller = createAutoUpdatePreferenceController({
        preferencePath: path,
        readFile,
        writeFile,
        rename: (from, to) => import("node:fs/promises").then((fs) => fs.rename(from, to)),
        unlink: (target) => import("node:fs/promises").then((fs) => fs.unlink(target)),
      });
      expect(await controller.load()).toEqual({ supported: true, autoUpdateEnabled: true });
    } finally {
      await cleanup();
    }
  });
});
