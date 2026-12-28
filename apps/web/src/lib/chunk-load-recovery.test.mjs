import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  CHUNK_LOAD_RECOVERY_STORAGE_KEY,
  extractFailedChunkUrl,
  installChunkLoadRecovery,
} from "./chunk-load-recovery";

const createStorage = (initial = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, String(value));
    },
  };
};

const createTarget = () => {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) listeners.delete(type);
    },
    dispatch(type, payload) {
      const event = new Event(type, { cancelable: true });
      event.payload = payload;
      listeners.get(type)?.(event);
      return event;
    },
  };
};

const chunkError = (name) =>
  new Error(`Failed to fetch dynamically imported module: https://note.example/assets/${name}.js`);

describe("chunk load recovery", () => {
  test("reloads once when a page asks for a stale lazy chunk", () => {
    const storage = createStorage();
    const target = createTarget();
    let reloads = 0;

    installChunkLoadRecovery({
      target,
      storage,
      reload: () => {
        reloads += 1;
      },
      isOnline: () => true,
    });

    const event = target.dispatch("vite:preloadError", chunkError("SettingsPane-stale"));

    expect(event.defaultPrevented).toBe(true);
    expect(reloads).toBe(1);
    expect(storage.values.has(CHUNK_LOAD_RECOVERY_STORAGE_KEY)).toBe(true);
  });

  test("does not reload the same stale chunk again, but recovers from a new one", () => {
    const storage = createStorage();
    const target = createTarget();
    let reloads = 0;
    const reload = () => {
      reloads += 1;
    };
    const options = {
      target,
      storage,
      reload,
      isOnline: () => true,
    };

    installChunkLoadRecovery(options);
    target.dispatch("vite:preloadError", chunkError("SettingsPane-stale"));

    const repeated = target.dispatch("vite:preloadError", chunkError("SettingsPane-stale"));
    expect(repeated.defaultPrevented).toBe(false);
    expect(reloads).toBe(1);

    const newer = target.dispatch("vite:preloadError", chunkError("SettingsPane-newer"));
    expect(newer.defaultPrevented).toBe(true);
    expect(reloads).toBe(2);
  });

  test("falls back to the error boundary when session storage is unavailable", () => {
    const target = createTarget();
    let reloads = 0;

    installChunkLoadRecovery({
      target,
      storage: {
        getItem: () => {
          throw new Error("storage blocked");
        },
        setItem: () => {
          throw new Error("storage blocked");
        },
      },
      reload: () => {
        reloads += 1;
      },
      isOnline: () => true,
    });

    const event = target.dispatch("vite:preloadError", chunkError("SettingsPane-stale"));

    expect(event.defaultPrevented).toBe(false);
    expect(reloads).toBe(0);
  });

  test("does not reload while offline or in the packaged desktop app", () => {
    const onlineTarget = createTarget();
    const desktopTarget = createTarget();
    let reloads = 0;

    installChunkLoadRecovery({
      target: onlineTarget,
      storage: createStorage(),
      reload: () => {
        reloads += 1;
      },
      isOnline: () => false,
    });
    installChunkLoadRecovery({
      target: desktopTarget,
      storage: createStorage(),
      reload: () => {
        reloads += 1;
      },
      desktop: true,
      isOnline: () => true,
    });

    onlineTarget.dispatch("vite:preloadError", chunkError("SettingsPane-stale"));
    desktopTarget.dispatch("vite:preloadError", chunkError("SettingsPane-stale"));

    expect(reloads).toBe(0);
  });

  test("extracts stale chunk URLs from browser module errors", () => {
    expect(extractFailedChunkUrl(chunkError("SettingsPane-stale"))).toBe(
      "https://note.example/assets/SettingsPane-stale.js",
    );
    expect(extractFailedChunkUrl(new Error("Importing a module script failed."))).toBeNull();
  });

  test("the web entry installs recovery before bootstrapping", () => {
    const source = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");
    const installIndex = source.indexOf("installChunkLoadRecovery(");
    const bootstrapIndex = source.indexOf("void bootstrap()");

    expect(installIndex).toBeGreaterThanOrEqual(0);
    expect(bootstrapIndex).toBeGreaterThan(installIndex);
  });
});
