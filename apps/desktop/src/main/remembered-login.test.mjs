import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readFileSync } from "node:fs";
import {
  decodeRememberedLogin,
  encodeRememberedLogin,
  readRememberedLogin,
  writeRememberedLogin,
} from "./remembered-login.mjs";

const secureStorage = {
  available: true,
  isEncryptionAvailable() { return this.available; },
  encryptString(value) { return Buffer.from(value, "utf8").toString("base64"); },
  decryptString(value) { return Buffer.from(value.toString("utf8"), "base64").toString("utf8"); },
};

const createFile = async () => {
  const dir = await mkdtemp(join(tmpdir(), "edgeever-remembered-login-"));
  return { path: join(dir, "remembered-login"), cleanup: () => rm(dir, { recursive: true, force: true }) };
};

describe("desktop remembered login", () => {
  test("encodes and decodes only valid credentials for the expected instance", () => {
    const encoded = encodeRememberedLogin({
      instanceUrl: "https://notes.example/",
      username: " alice ",
      password: "secret-pass",
    });
    expect(JSON.parse(encoded)).toEqual({
      version: 1,
      instanceUrl: "https://notes.example",
      username: " alice ",
      password: "secret-pass",
    });
    expect(decodeRememberedLogin(encoded, "https://notes.example/")).toEqual({
      instanceUrl: "https://notes.example",
      username: "alice",
      password: "secret-pass",
    });
    expect(decodeRememberedLogin(encoded, "https://other.example")).toBeNull();
    expect(decodeRememberedLogin("not json", "https://notes.example")).toBeNull();
    expect(decodeRememberedLogin(JSON.stringify({ version: 2, instanceUrl: "https://notes.example", username: "a", password: "b" }), "https://notes.example")).toBeNull();
    expect(decodeRememberedLogin(JSON.stringify({ version: 1, instanceUrl: "https://notes.example", username: "a", password: "" }), "https://notes.example")).toBeNull();
  });

  test("writes an encrypted private file, reads it back and clears it on request", async () => {
    const { path, cleanup } = await createFile();
    try {
      const saved = await writeRememberedLogin({
        path,
        credential: { instanceUrl: "https://notes.example", username: "alice", password: "secret-pass" },
        secureStorage,
        writeFile,
        rename: (from, to) => import("node:fs/promises").then((fs) => fs.rename(from, to)),
        rm: (target) => import("node:fs/promises").then((fs) => fs.rm(target, { force: true })),
      });
      expect(saved).toEqual({ stored: true });
      const raw = await readFile(path, "utf8");
      expect(raw).not.toContain("alice");
      expect(raw).not.toContain("secret-pass");
      expect((await stat(path)).mode & 0o777).toBe(0o600);
      await expect(readRememberedLogin({
        path,
        expectedInstanceUrl: "https://notes.example",
        secureStorage,
        readFile,
      })).resolves.toEqual({ instanceUrl: "https://notes.example", username: "alice", password: "secret-pass" });
      await expect(readRememberedLogin({
        path,
        expectedInstanceUrl: "https://other.example",
        secureStorage,
        readFile,
      })).resolves.toBeNull();

      await writeRememberedLogin({
        path,
        credential: null,
        secureStorage,
        writeFile,
        rename: (from, to) => import("node:fs/promises").then((fs) => fs.rename(from, to)),
        rm: (target) => import("node:fs/promises").then((fs) => fs.rm(target, { force: true })),
      });
      await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await cleanup();
    }
  });

  test("never stores credentials without secure storage and ignores corrupt files", async () => {
    const { path, cleanup } = await createFile();
    try {
      await expect(writeRememberedLogin({
        path,
        credential: { instanceUrl: "https://notes.example", username: "alice", password: "secret-pass" },
        secureStorage: { isEncryptionAvailable: () => false },
        writeFile,
        rename: (from, to) => import("node:fs/promises").then((fs) => fs.rename(from, to)),
        rm: (target) => import("node:fs/promises").then((fs) => fs.rm(target, { force: true })),
      })).rejects.toThrow("secure_storage_unavailable");
      await writeFile(path, "corrupt");
      await expect(readRememberedLogin({
        path,
        expectedInstanceUrl: "https://notes.example",
        secureStorage,
        readFile,
      })).resolves.toBeNull();
      await expect(readRememberedLogin({
        path: `${path}-missing`,
        expectedInstanceUrl: "https://notes.example",
        secureStorage,
        readFile,
      })).resolves.toBeNull();
    } finally {
      await cleanup();
    }
  });

  test("wires secure remembered login storage into desktop IPC and the login screen", () => {
    const mainSource = readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
    const preloadSource = readFileSync(new URL("../preload/index.cjs", import.meta.url), "utf8");
    const loginSource = readFileSync(new URL("../../../web/src/components/LoginScreen.tsx", import.meta.url), "utf8");
    const appSource = readFileSync(new URL("../../../web/src/app/App.tsx", import.meta.url), "utf8");
    expect(mainSource).toContain('ipcMain.handle("desktop:get-remembered-login"');
    expect(mainSource).toContain('ipcMain.handle("desktop:set-remembered-login"');
    expect(mainSource).toContain("readRememberedLogin({");
    expect(mainSource).toContain("writeRememberedLogin({");
    expect(preloadSource).toContain('getRememberedLogin: () => ipcRenderer.invoke("desktop:get-remembered-login")');
    expect(preloadSource).toContain('setRememberedLogin: (input) => ipcRenderer.invoke("desktop:set-remembered-login", input)');
    expect(loginSource).toContain('t("login.rememberPassword")');
    expect(loginSource).toContain("bridge.getRememberedLogin()");
    expect(appSource).toContain("persistRememberedLogin(payload)");
    expect(appSource).toContain("pendingRememberedLoginRef");
  });
});
