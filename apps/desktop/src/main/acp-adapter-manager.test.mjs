import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { zipSync } from "fflate";
import { ADAPTER_DOWNLOAD_TIMEOUT_MS, MAX_ARCHIVE_BYTES, MAX_EXTRACTED_BYTES, createAcpAdapterManager, managedAdapterCommand, selectAdapterRelease, selectPiAdapterRelease } from "./acp-adapter-manager.mjs";

const codexEntry = (version) => ({
  id: "codex-acp",
  version,
  distribution: { npx: { package: `@agentclientprotocol/codex-acp@${version}` } },
});

const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");

const tarGzSync = (entries, { zeroBlocks = 2, trailingNonZero = false } = {}) => {
  const blocks = [];
  for (const entry of entries) {
    const content = typeof entry.content === "string"
      ? Buffer.from(entry.content, "utf8")
      : Buffer.from(entry.content ?? []);
    const header = Buffer.alloc(512, 0);
    header.write(entry.name, 0, 100, "utf8");
    header.write("0000755\0", 100, 8, "ascii");
    header.write("0000000\0", 108, 8, "ascii");
    header.write("0000000\0", 116, 8, "ascii");
    header.write(`${(entry.sizeOverride ?? content.length).toString(8).padStart(11, "0")}\0`, 124, 12, "ascii");
    header.write("00000000000\0", 136, 12, "ascii");
    header.fill(0x20, 148, 156);
    header[156] = (entry.typeflag ?? "0").charCodeAt(0);
    if (entry.linkname) header.write(entry.linkname, 157, 100, "utf8");
    header.write(entry.magic ?? "ustar ", 257, 6, "ascii");
    header.write("00", 263, 2, "ascii");
    if (entry.prefix) header.write(entry.prefix, 345, 155, "utf8");
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += header[i];
    if (entry.corruptChecksum) sum += 1;
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
    blocks.push(header);
    if (content.length > 0) {
      blocks.push(content);
      const remainder = content.length % 512;
      if (remainder !== 0) blocks.push(Buffer.alloc(512 - remainder, 0));
    }
  }
  for (let i = 0; i < zeroBlocks; i += 1) blocks.push(Buffer.alloc(512, 0));
  if (trailingNonZero) {
    const junk = Buffer.alloc(512, 0);
    junk[0] = 0x41;
    blocks.push(junk);
  }
  return gzipSync(Buffer.concat(blocks));
};

const antigravityCliEntry = (version = "1.5.29", hashes = {}) => ({
  id: "antigravity-acp",
  version,
  distribution: {
    binary: {
      "darwin-aarch64": {
        archive: `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-4984632496750592/darwin-arm/cli_mac_arm64.tar.gz`,
        cmd: "./antigravity",
        args: ["acp", "--process-per-session"],
        ...(hashes["darwin-aarch64"] ? { sha256: hashes["darwin-aarch64"] } : {}),
      },
      "darwin-x86_64": {
        archive: `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-4984632496750592/darwin-x64/cli_mac_x64.tar.gz`,
        cmd: "./antigravity",
        args: ["acp", "--process-per-session"],
        ...(hashes["darwin-x86_64"] ? { sha256: hashes["darwin-x86_64"] } : {}),
      },
      "linux-x86_64": {
        archive: `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-4984632496750592/linux-x64/cli_linux_x64.tar.gz`,
        cmd: "./antigravity",
        args: ["acp", "--process-per-session"],
        ...(hashes["linux-x86_64"] ? { sha256: hashes["linux-x86_64"] } : {}),
      },
      "linux-aarch64": {
        archive: `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-4984632496750592/linux-arm/cli_linux_arm64.tar.gz`,
        cmd: "./antigravity",
        args: ["acp", "--process-per-session"],
        ...(hashes["linux-aarch64"] ? { sha256: hashes["linux-aarch64"] } : {}),
      },
      "windows-x86_64": {
        archive: `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-4984632496750592/windows-x64/cli_windows_x64.exe`,
        cmd: "./cli_windows_x64.exe",
        args: ["acp", "--process-per-session"],
        ...(hashes["windows-x86_64"] ? { sha256: hashes["windows-x86_64"] } : {}),
      },
      "windows-aarch64": {
        archive: `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-4984632496750592/windows-arm/cli_windows_arm64.exe`,
        cmd: "./cli_windows_arm64.exe",
        args: ["acp", "--process-per-session"],
        ...(hashes["windows-aarch64"] ? { sha256: hashes["windows-aarch64"] } : {}),
      },
    },
  },
});

describe("managed ACP adapters", () => {
  test("reports the failed stage and HTTP status, retains the old binary, and retries using the supplied network transport", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-acp-network-"));
    const oldDir = path.join(root, "antigravity", "1.3.0");
    await mkdir(oldDir, { recursive: true });
    await writeFile(path.join(oldDir, "agy_acp_server.par"), "old");
    await writeFile(path.join(root, "installed.json"), JSON.stringify({ antigravity: { version: "1.3.0" } }));
    let failure = "registry";
    const requests = [];
    const archive = "https://dl.google.com/agy-extensions/releases/macos/test.zip";
    const manager = createAcpAdapterManager({
      root, platform: "darwin", arch: "arm64",
      fetchImpl: async (url, init) => {
        requests.push(url);
        expect(init.redirect).toBe("error");
        expect(init.signal.aborted).toBe(false);
        if (url === archive) return failure === "download" ? new Response("", { status: 503 }) : new Response(zipSync({ "agy_acp_server.par": new TextEncoder().encode("new") }));
        if (failure === "registry") return new Response("", { status: 502 });
        return new Response(JSON.stringify({ agents: [{ id: "antigravity-acp", version: "1.4.0", distribution: { binary: { "darwin-aarch64": { archive, cmd: "./agy_acp_server.par" } } } }] }));
      },
    });
    try {
      for (const stage of ["registry", "download"]) {
        failure = stage;
        let error;
        try { await manager.install("antigravity", async () => ({ state: "available" })); } catch (caught) { error = caught; }
        expect(error.updateStage).toBe(stage);
        expect(error.message).toContain(stage === "registry" ? "HTTP 502" : "HTTP 503");
        expect(manager.get("antigravity").version).toBe("1.3.0");
        expect(await readdir(path.join(root, "antigravity"))).toEqual(["1.3.0"]);
      }
      failure = null;
      expect((await manager.install("antigravity", async () => ({ state: "available" }))).version).toBe("1.4.0");
      expect(requests.filter((url) => url === archive)).toHaveLength(2);
      expect(ADAPTER_DOWNLOAD_TIMEOUT_MS).toBe(600_000);
      expect(await readFile(path.join(oldDir, "agy_acp_server.par"), "utf8")).toBe("old");
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  test("accepts only the expected pi ACP npm package and retains the old adapter on a failed update", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-managed-pi-"));
    let version = "0.0.34";
    const metadata = () => ({ name: "pi-acp", version, bin: { "pi-acp": "dist/index.js" } });
    expect(selectPiAdapterRelease(metadata()).packageName).toBe("pi-acp@0.0.34");
    expect(() => selectPiAdapterRelease({ ...metadata(), name: "other-package" })).toThrow("unsupported_release");
    expect(() => selectPiAdapterRelease({ ...metadata(), version: "0.1.0" })).toThrow("unsupported_release");
    const manager = createAcpAdapterManager({
      root,
      executablePath: "/usr/bin/node",
      fetchImpl: async () => new Response(JSON.stringify(metadata()), { status: 200 }),
      installNpmImpl: async (args, stage) => {
        expect(args).toContain(`pi-acp@${version}`);
        const directory = path.join(stage, "node_modules", "pi-acp", "dist");
        await mkdir(directory, { recursive: true });
        await writeFile(path.join(directory, "index.js"), "// fake ACP adapter");
      },
    });
    try {
      expect((await manager.install("piAgent", async () => ({ state: "available" }))).updated).toBe(true);
      expect(manager.get("piAgent")?.command.args[0].endsWith(path.join("pi-acp", "dist", "index.js"))).toBe(true);
      version = "0.0.35";
      await expect(manager.install("piAgent", async () => ({ state: "failed", detail: "handshake_failed" }), { updateOnly: true })).rejects.toThrow("handshake_failed");
      expect(manager.get("piAgent")?.version).toBe("0.0.34");
      expect((await manager.install("piAgent", async () => ({ state: "available" }), { updateOnly: true })).version).toBe("0.0.35");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  test("installs Claude, preserves a working version on failed updates, and restores it after restart", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-managed-claude-"));
    let version = "0.88.0";
    const entry = () => ({ id: "claude-acp", version, distribution: { npx: { package: `@agentclientprotocol/claude-agent-acp@${version}` } } });
    expect(selectAdapterRelease([entry()], "claudeCode").packageName).toBe("@agentclientprotocol/claude-agent-acp@0.88.0");
    expect(() => selectAdapterRelease([{ ...entry(), distribution: { npx: { package: "other@0.88.0" } } }], "claudeCode")).toThrow("unsupported_release");
    expect(() => selectAdapterRelease([{ ...entry(), version: "1.0.0" }], "claudeCode")).toThrow("unsupported_release");
    const options = {
      root,
      executablePath: "/usr/bin/node",
      fetchImpl: async () => new Response(JSON.stringify({ agents: [entry()] })),
      installNpmImpl: async (args, stage) => {
        expect(args).toContain(`@agentclientprotocol/claude-agent-acp@${version}`);
        expect(args).toContain("--ignore-scripts");
        const folder = path.join(stage, "node_modules", "@agentclientprotocol", "claude-agent-acp", "dist");
        await mkdir(folder, { recursive: true });
        await writeFile(path.join(folder, "index.js"), "// fake Claude adapter");
      },
    };
    const manager = createAcpAdapterManager(options);
    try {
      await manager.install("claudeCode", async () => ({ state: "available" }));
      expect(manager.installedIds()).toEqual(["claudeCode"]);
      expect(manager.get("claudeCode").command.args[0]).toContain("claude-agent-acp");
      version = "0.89.0";
      await expect(manager.install("claudeCode", async () => ({ state: "failed", detail: "handshake_failed" }), { updateOnly: true })).rejects.toThrow("handshake_failed");
      expect(createAcpAdapterManager(options).get("claudeCode").version).toBe("0.88.0");
      await expect(manager.install("claudeCode", async (command) => ({ state: command.args[0].includes(".stage-") ? "needs_login" : "available" }), { updateOnly: true })).rejects.toThrow("adapter_probe_failed");
      expect(manager.get("claudeCode").version).toBe("0.88.0");
      await manager.install("claudeCode", async () => ({ state: "needs_login" }), { updateOnly: true });
      expect(createAcpAdapterManager(options).get("claudeCode").version).toBe("0.89.0");
      expect((await manager.install("claudeCode", async () => ({ state: "available" }))).updated).toBe(false);
      await manager.prune();
      expect((await readdir(path.join(root, "claudeCode"))).sort()).toEqual(["0.88.0", "0.89.0"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("accepts only the supported official distribution and platform command", () => {
    expect(selectAdapterRelease([codexEntry("2.0.1")], "codex").version).toBe("2.0.1");
    expect(() => selectAdapterRelease([{ ...codexEntry("2.0.1"), distribution: { npx: { package: "evil@2.0.1" } } }], "codex")).toThrow("unsupported_release");
    const entry = {
      id: "antigravity-acp",
      version: "1.2.1",
      distribution: { binary: { "darwin-aarch64": {
        archive: "https://dl.google.com/agy-extensions/releases/macos/test.zip",
        cmd: "./agy_acp_server.par",
      } } },
    };
    expect(selectAdapterRelease([entry], "antigravity", { platform: "darwin", arch: "arm64" }).kind).toBe("binary");
    entry.distribution.binary["linux-x86_64"] = {
      archive: "https://dl.google.com/agy-extensions/releases/linux/test.zip",
      cmd: "./agy_acp_server.par",
      args: ["--uid="],
    };
    expect(selectAdapterRelease([entry], "antigravity", { platform: "linux", arch: "x64" }).kind).toBe("binary");
    entry.distribution.binary["linux-x86_64"].args = [];
    expect(() => selectAdapterRelease([entry], "antigravity", { platform: "linux", arch: "x64" })).toThrow("unsupported_release");
    entry.distribution.binary["darwin-aarch64"].archive = "https://example.com/test.zip";
    expect(() => selectAdapterRelease([entry], "antigravity", { platform: "darwin", arch: "arm64" })).toThrow("unsupported_release");
  });

  test("keeps the previous version when a staged update fails the ACP handshake", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-managed-acp-"));
    let release = "2.0.1";
    const manager = createAcpAdapterManager({
      root,
      platform: "darwin",
      arch: "arm64",
      executablePath: "/usr/bin/node",
      fetchImpl: async () => new Response(JSON.stringify({ agents: [codexEntry(release)] }), { status: 200 }),
      installNpmImpl: async (_args, stage) => {
        const directory = path.join(stage, "node_modules", "@agentclientprotocol", "codex-acp", "dist");
        await mkdir(directory, { recursive: true });
        await writeFile(path.join(directory, "index.js"), "// fake agent");
      },
    });
    const valid = async () => ({ id: "codex", label: "Codex", state: "available" });
    try {
      expect((await manager.install("codex", valid)).updated).toBe(true);
      expect(manager.get("codex")?.version).toBe("2.0.1");
      expect(manager.installedIds()).toEqual(["codex"]);
      expect((await manager.install("codex", valid, { updateOnly: true })).updated).toBe(false);

      release = "2.0.2";
      await expect(manager.install("codex", async () => ({ state: "failed", detail: "handshake_failed" }), { updateOnly: true })).rejects.toThrow("handshake_failed");
      expect(manager.get("codex")?.version).toBe("2.0.1");
      expect(JSON.parse(await readFile(path.join(root, "installed.json"), "utf8")).codex.version).toBe("2.0.1");

      expect((await manager.install("codex", valid, { updateOnly: true })).updated).toBe(true);
      expect(manager.get("codex")?.version).toBe("2.0.2");
      expect(await readFile(path.join(root, "codex", "2.0.1", "node_modules", "@agentclientprotocol", "codex-acp", "dist", "index.js"), "utf8")).toBe("// fake agent");

      release = "2.0.3";
      expect((await manager.install("codex", valid, { updateOnly: true })).updated).toBe(true);
      await manager.prune();
      expect(existsSync(path.join(root, "codex", "2.0.1"))).toBe(false);
      expect(existsSync(path.join(root, "codex", "2.0.2"))).toBe(true);
      expect(manager.get("codex")?.version).toBe("2.0.3");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test.each([
    ["darwin", "arm64", "darwin-aarch64", "agy_acp_server.par", "localharness_external"],
    ["win32", "x64", "windows-x86_64", "agy_acp_server.exe", "localharness_external.exe"],
  ])("extracts only expected Antigravity files and rejects archive traversal on %s", async (platform, arch, target, executable, helper) => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-managed-agy-"));
    let malicious = false;
    const entry = {
      id: "antigravity-acp",
      version: "1.2.1",
      distribution: { binary: { [target]: {
        archive: "https://dl.google.com/agy-extensions/releases/test.zip",
        cmd: `./${executable}`,
      } } },
    };
    const manager = createAcpAdapterManager({
      root,
      platform,
      arch,
      fetchImpl: async () => new Response(JSON.stringify({ agents: [entry] }), { status: 200 }),
      downloadImpl: async (_url, destination) => {
        const files = malicious
          ? { [`../${helper}`]: [new Uint8Array([1]), { level: 1 }] }
          : { [executable]: [new Uint8Array([1]), { level: 1 }], [helper]: [new Uint8Array([2]), { level: 1 }] };
        await writeFile(destination, zipSync(files));
      },
    });
    try {
      malicious = true;
      await expect(manager.install("antigravity", async () => ({ state: "available" }))).rejects.toThrow("invalid_adapter_archive");
      expect(existsSync(path.join(root, "antigravity", helper))).toBe(false);
      malicious = false;
      expect((await manager.install("antigravity", async () => ({ state: "available" }))).updated).toBe(true);
      expect(manager.get("antigravity")?.version).toBe("1.2.1");
      const command = manager.get("antigravity").command.command;
      expect(path.basename(command)).toBe(executable);
      expect(await readFile(path.join(path.dirname(command), helper))).toEqual(Buffer.from([2]));
      if (platform === "darwin") {
        expect(managedAdapterCommand(root, "antigravity", "1.2.1", { platform: "linux" })?.args).toEqual(["--uid="]);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("updates an unauthenticated connector only when the previous version also needs login", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-acp-login-update-"));
    let release = "2.0.1";
    const manager = createAcpAdapterManager({
      root,
      platform: "darwin",
      arch: "arm64",
      executablePath: "/usr/bin/node",
      fetchImpl: async () => new Response(JSON.stringify({ agents: [codexEntry(release)] }), { status: 200 }),
      installNpmImpl: async (_args, stage) => {
        const directory = path.join(stage, "node_modules", "@agentclientprotocol", "codex-acp", "dist");
        await mkdir(directory, { recursive: true });
        await writeFile(path.join(directory, "index.js"), "// fake agent");
      },
    });
    try {
      await manager.install("codex", async () => ({ state: "needs_login" }));
      release = "2.0.2";
      await expect(manager.install("codex", async (command) => ({
        state: command.args[0].includes(".stage-") ? "needs_login" : "available",
      }), { updateOnly: true })).rejects.toThrow("adapter_probe_failed");
      expect(manager.get("codex")?.version).toBe("2.0.1");
      expect((await manager.install("codex", async () => ({ state: "needs_login" }), { updateOnly: true })).updated).toBe(true);
      expect(manager.get("codex")?.version).toBe("2.0.2");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("prunes orphaned stage directories even when the adapter is uninstalled", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-prune-orphaned-"));
    const stageDir = path.join(root, "antigravity", ".stage-1.3.0-12345-67890");
    await mkdir(stageDir, { recursive: true });
    const manager = createAcpAdapterManager({ root });
    expect(manager.get("antigravity")).toBeNull();
    try {
      await manager.prune();
      expect(existsSync(stageDir)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("configures archive and extracted size limits to 500 MiB and 2 GiB", () => {
    expect(MAX_ARCHIVE_BYTES).toBe(500 * 1024 * 1024);
    expect(MAX_EXTRACTED_BYTES).toBe(2 * 1024 * 1024 * 1024);
  });

  test("updates binary ACP adapters from an older version to a larger newer version with staging and rollback protection (simulated)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-cross-version-agy-"));
    const versionRoot = path.join(root, "antigravity");
    const oldVersionDir = path.join(versionRoot, "1.2.1");
    const ancientVersionDir = path.join(versionRoot, "1.1.0");
    const orphanedStageDir = path.join(versionRoot, ".stage-1.2.0-orphaned");
    await mkdir(oldVersionDir, { recursive: true });
    await mkdir(ancientVersionDir, { recursive: true });
    await mkdir(orphanedStageDir, { recursive: true });

    const oldBinary = path.join(oldVersionDir, "agy_acp_server.par");
    const ancientBinary = path.join(ancientVersionDir, "agy_acp_server.par");
    await writeFile(oldBinary, "#!/bin/sh\necho old-1.2.1", { mode: 0o700 });
    await writeFile(ancientBinary, "#!/bin/sh\necho ancient-1.1.0", { mode: 0o700 });
    await writeFile(path.join(root, "installed.json"), JSON.stringify({ antigravity: { version: "1.2.1" } }), { mode: 0o600 });

    const newZipBytes = zipSync({
      "agy_acp_server.par": [new TextEncoder().encode("#!/bin/sh\necho new-1.3.0"), { level: 1 }],
      localharness_external: [new Uint8Array([42]), { level: 1 }],
    });

    const registryEntry = {
      id: "antigravity-acp",
      version: "1.3.0",
      distribution: { binary: { "linux-x86_64": {
        archive: "https://dl.google.com/agy-extensions/releases/linux/agy-acp-server-1.3.0-linux-x86_64.zip",
        cmd: "./agy_acp_server.par",
        args: ["--uid="],
      } } },
    };

    let downloadBytesCounted = 0;
    const manager = createAcpAdapterManager({
      root,
      platform: "linux",
      arch: "x64",
      fetchImpl: async (url) => {
        if (url.endsWith(".zip")) {
          // Provide 334 MiB content-length header matching real Antigravity v1.3.0 Linux distribution (>300 MiB old cap)
          return new Response(new ReadableStream({
            start(controller) {
              downloadBytesCounted += newZipBytes.length;
              controller.enqueue(newZipBytes);
              controller.close();
            },
          }), {
            status: 200,
            headers: { "content-length": String(334 * 1024 * 1024) },
          });
        }
        return new Response(JSON.stringify({ agents: [registryEntry] }), { status: 200 });
      },
    });

    try {
      // 1. Initial state: verify old version 1.2.1 is recognized
      expect(manager.get("antigravity")?.version).toBe("1.2.1");
      expect(manager.get("antigravity")?.command.command).toBe(oldBinary);

      // 2. Failed update: staged validation fails handshake
      await expect(manager.install("antigravity", async () => ({
        state: "failed",
        detail: "handshake_failed",
      }), { updateOnly: true })).rejects.toThrow("handshake_failed");

      // Verify old version remains intact and active
      expect(manager.get("antigravity")?.version).toBe("1.2.1");
      expect(manager.get("antigravity")?.command.command).toBe(oldBinary);
      expect(JSON.parse(await readFile(path.join(root, "installed.json"), "utf8")).antigravity.version).toBe("1.2.1");
      expect(existsSync(oldBinary)).toBe(true);

      // Verify staged directory was cleanly purged on failure
      const intermediateNames = await readdir(versionRoot);
      expect(intermediateNames.some((name) => name.startsWith(".stage-1.3.0"))).toBe(false);

      // 3. Successful update: staged validation passes
      const updateResult = await manager.install("antigravity", async (command) => {
        expect(command.command).toContain(".stage-1.3.0");
        expect(command.args).toEqual(["--uid="]);
        return { state: "available", promptCapabilities: { image: true } };
      }, { updateOnly: true });

      expect(updateResult.updated).toBe(true);
      expect(updateResult.version).toBe("1.3.0");

      // Verify installed state migrated to 1.3.0
      expect(manager.get("antigravity")?.version).toBe("1.3.0");
      const newBinary = path.join(versionRoot, "1.3.0", "agy_acp_server.par");
      expect(manager.get("antigravity")?.command.command).toBe(newBinary);
      expect(JSON.parse(await readFile(path.join(root, "installed.json"), "utf8")).antigravity.version).toBe("1.3.0");
      expect(await readFile(newBinary, "utf8")).toContain("new-1.3.0");

      // Verify old 1.2.1 directory is still retained alongside 1.3.0 for rollback safety before prune
      expect(existsSync(oldBinary)).toBe(true);

      // 4. Prune: keeps current (1.3.0) and immediate previous fallback (1.2.1), deletes older (1.1.0) and orphaned stages
      await manager.prune();
      expect(existsSync(path.join(versionRoot, "1.3.0"))).toBe(true);
      expect(existsSync(path.join(versionRoot, "1.2.1"))).toBe(true);
      expect(existsSync(ancientVersionDir)).toBe(false);
      expect(existsSync(orphanedStageDir)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("enforces archive size cap of 500 MiB and rejects larger downloads", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-archive-size-"));
    const entry = {
      id: "antigravity-acp",
      version: "1.3.0",
      distribution: { binary: { "darwin-aarch64": {
        archive: "https://dl.google.com/agy-extensions/releases/macos/test.zip",
        cmd: "./agy_acp_server.par",
      } } },
    };
    let contentLength = 350 * 1024 * 1024;
    const manager = createAcpAdapterManager({
      root,
      platform: "darwin",
      arch: "arm64",
      fetchImpl: async (url) => {
        if (url.endsWith(".zip")) {
          return new Response(new Uint8Array([0]), {
            status: 200,
            headers: { "content-length": String(contentLength) },
          });
        }
        return new Response(JSON.stringify({ agents: [entry] }), { status: 200 });
      },
    });
    try {
      await expect(manager.install("antigravity", async () => ({ state: "available" }))).rejects.toThrow("invalid_adapter_archive");
      contentLength = 501 * 1024 * 1024;
      await expect(manager.install("antigravity", async () => ({ state: "available" }))).rejects.toThrow("adapter_too_large");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("accepts official Antigravity CLI registry releases across all 6 platforms and rejects tampered manifests", () => {
    const sha = "a".repeat(64);
    const entry = antigravityCliEntry("1.5.29", {
      "darwin-aarch64": sha,
      "darwin-x86_64": sha,
      "linux-x86_64": sha,
      "linux-aarch64": sha,
      "windows-x86_64": sha,
      "windows-aarch64": sha,
    });

    const cases = [
      ["darwin", "arm64", "tar.gz", "antigravity"],
      ["darwin", "x64", "tar.gz", "antigravity"],
      ["linux", "x64", "tar.gz", "antigravity"],
      ["linux", "arm64", "tar.gz", "antigravity"],
      ["win32", "x64", "executable", "cli_windows_x64.exe"],
      ["win32", "arm64", "executable", "cli_windows_arm64.exe"],
    ];
    for (const [platform, arch, format, entryFile] of cases) {
      const selected = selectAdapterRelease([entry], "antigravity", { platform, arch });
      expect(selected).toMatchObject({
        id: "antigravity",
        version: "1.5.29",
        kind: "binary",
        format,
        entryFile,
        args: ["acp", "--process-per-session"],
        sha256: sha,
      });
    }

    const tampered = (target, patch) => {
      const copy = structuredClone(entry);
      copy.distribution.binary[target] = { ...copy.distribution.binary[target], ...patch };
      return [copy];
    };
    expect(() => selectAdapterRelease(tampered("darwin-aarch64", { archive: "https://storage.googleapis.com/evil/antigravity-cli/1.5.29/cli.tar.gz" }), "antigravity", { platform: "darwin", arch: "arm64" })).toThrow("unsupported_release");
    expect(() => selectAdapterRelease(tampered("darwin-aarch64", { archive: "https://storage.googleapis.com/antigravity-public/antigravity-cli/../../other/cli.tar.gz" }), "antigravity", { platform: "darwin", arch: "arm64" })).toThrow("unsupported_release");
    expect(() => selectAdapterRelease(tampered("darwin-aarch64", { archive: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.29/darwin-arm/cli_mac_arm64.tar.gz?alt=media" }), "antigravity", { platform: "darwin", arch: "arm64" })).toThrow("unsupported_release");
    expect(() => selectAdapterRelease(tampered("darwin-aarch64", { cmd: "./agy_acp_server.par" }), "antigravity", { platform: "darwin", arch: "arm64" })).toThrow("unsupported_release");
    expect(() => selectAdapterRelease(tampered("linux-x86_64", { args: ["acp", "--dangerously-skip-permissions"] }), "antigravity", { platform: "linux", arch: "x64" })).toThrow("unsupported_release");
    expect(() => selectAdapterRelease(tampered("windows-x86_64", { archive: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.29/windows-arm/cli_windows_arm64.exe" }), "antigravity", { platform: "win32", arch: "x64" })).toThrow("unsupported_release");
    expect(() => selectAdapterRelease(tampered("windows-x86_64", { sha256: "not-hex" }), "antigravity", { platform: "win32", arch: "x64" })).toThrow("unsupported_release");
  });

  test.each([
    ["darwin", "arm64", "darwin-aarch64", "agy_acp_server.par", [], "antigravity", true],
    ["linux", "x64", "linux-x86_64", "agy_acp_server.par", ["--uid="], "antigravity", true],
    ["win32", "x64", "windows-x86_64", "agy_acp_server.exe", [], "cli_windows_x64.exe", false],
    ["win32", "arm64", "windows-aarch64", "agy_acp_server.exe", [], "cli_windows_arm64.exe", false],
  ])("upgrades legacy Antigravity 1.5.2 to CLI 1.5.29 with sha256 verification and rollback on %s/%s", async (platform, arch, target, legacyFile, legacyArgs, cliFile, isTarGz) => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-agy-cli-upgrade-"));
    const legacyDir = path.join(root, "antigravity", "1.5.2");
    await mkdir(legacyDir, { recursive: true });
    await writeFile(path.join(legacyDir, legacyFile), "legacy-1.5.2");
    await writeFile(path.join(root, "installed.json"), JSON.stringify({ antigravity: { version: "1.5.2" } }));

    const binaryPayload = Buffer.from(`new-antigravity-${target}`);
    const downloadPayload = isTarGz
      ? tarGzSync([{ name: cliFile, content: binaryPayload }])
      : binaryPayload;
    const validSha = sha256Hex(downloadPayload);
    let advertisedSha = "0".repeat(64);

    const fetchImpl = async (url) => {
      if (url.includes("registry.json")) {
        return new Response(JSON.stringify({ agents: [antigravityCliEntry("1.5.29", { [target]: advertisedSha })] }), { status: 200 });
      }
      return new Response(downloadPayload, { status: 200, headers: { "content-length": String(downloadPayload.length) } });
    };

    const manager = createAcpAdapterManager({ root, platform, arch, fetchImpl });
    try {
      expect(manager.get("antigravity")).toEqual({
        id: "antigravity",
        version: "1.5.2",
        command: { command: path.join(legacyDir, legacyFile), args: legacyArgs },
      });

      let integrityError;
      try {
        await manager.install("antigravity", async () => ({ state: "available" }), { updateOnly: true });
      } catch (caught) {
        integrityError = caught;
      }
      expect(integrityError?.message).toBe("adapter_integrity_failed");
      expect(integrityError?.updateStage).toBe("download");
      expect(manager.get("antigravity")?.version).toBe("1.5.2");
      expect(await readdir(path.join(root, "antigravity"))).toEqual(["1.5.2"]);

      advertisedSha = validSha;
      let probeError;
      try {
        await manager.install("antigravity", async () => ({ state: "failed", detail: "handshake_failed" }), { updateOnly: true });
      } catch (caught) {
        probeError = caught;
      }
      expect(probeError?.message).toBe("handshake_failed");
      expect(probeError?.updateStage).toBe("validate");
      expect(manager.get("antigravity")?.version).toBe("1.5.2");
      expect(await readdir(path.join(root, "antigravity"))).toEqual(["1.5.2"]);

      const result = await manager.install("antigravity", async (command) => {
        expect(command.command).toContain(".stage-1.5.29");
        expect(path.basename(command.command)).toBe(cliFile);
        expect(command.args).toEqual(["acp", "--process-per-session"]);
        return { state: "available" };
      }, { updateOnly: true });
      expect(result).toMatchObject({ updated: true, version: "1.5.29" });

      const expectedNewCommand = path.join(root, "antigravity", "1.5.29", cliFile);
      expect(manager.get("antigravity")).toEqual({
        id: "antigravity",
        version: "1.5.29",
        command: { command: expectedNewCommand, args: ["acp", "--process-per-session"] },
      });
      expect(await readFile(expectedNewCommand)).toEqual(binaryPayload);
      expect(createAcpAdapterManager({ root, platform, arch }).get("antigravity")).toEqual({
        id: "antigravity",
        version: "1.5.29",
        command: { command: expectedNewCommand, args: ["acp", "--process-per-session"] },
      });
      expect(managedAdapterCommand(root, "antigravity", "1.5.2", { platform, arch })).toEqual({
        command: path.join(legacyDir, legacyFile),
        args: legacyArgs,
      });
      if (platform === "win32") {
        const otherArch = arch === "x64" ? "arm64" : "x64";
        expect(managedAdapterCommand(root, "antigravity", "1.5.29", { platform, arch: otherArch })).toBeNull();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("hardened tar.gz extraction accepts ./antigravity and rejects unsafe or corrupted archives", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "edgeever-agy-targz-security-"));
    let payload = new Uint8Array();
    const manager = createAcpAdapterManager({
      root,
      platform: "darwin",
      arch: "arm64",
      fetchImpl: async (url) => {
        if (url.includes("registry.json")) {
          return new Response(JSON.stringify({ agents: [antigravityCliEntry("1.5.29", { "darwin-aarch64": sha256Hex(payload) })] }), { status: 200 });
        }
        return new Response(payload, { status: 200, headers: { "content-length": String(payload.length) } });
      },
    });

    const rejectedPayloads = [
      tarGzSync([{ name: "../evil", content: "x" }]),
      tarGzSync([{ name: "antigravity", content: "ok" }, { name: "extra", content: "bad" }]),
      tarGzSync([{ name: "antigravity", content: "a" }, { name: "antigravity", content: "b" }]),
      tarGzSync([{ name: "antigravity", content: "", typeflag: "2", linkname: "/etc/passwd" }]),
      tarGzSync([{ name: "antigravity", prefix: "bin", content: "ok" }]),
      tarGzSync([{ name: "antigravity", content: "ok", corruptChecksum: true }]),
      tarGzSync([{ name: "antigravity", content: "ok" }], { zeroBlocks: 0 }),
      tarGzSync([{ name: "antigravity", content: "ok" }], { trailingNonZero: true }),
      tarGzSync([]),
      new Uint8Array([0, 1, 2, 3]),
    ];

    try {
      for (const badPayload of rejectedPayloads) {
        payload = badPayload;
        let error;
        try {
          await manager.install("antigravity", async () => ({ state: "available" }));
        } catch (caught) {
          error = caught;
        }
        expect(error?.message).toBe("invalid_adapter_archive");
        expect(error?.updateStage).toBe("extract");
        expect(existsSync(path.join(root, "antigravity", "evil"))).toBe(false);
        expect(await readdir(path.join(root, "antigravity"))).toEqual([]);
      }

      payload = tarGzSync([{ name: "./antigravity", content: "posix-cli-binary", magic: "ustar\0" }]);
      const ok = await manager.install("antigravity", async () => ({ state: "available" }));
      expect(ok.updated).toBe(true);
      expect(await readFile(path.join(root, "antigravity", "1.5.29", "antigravity"), "utf8")).toBe("posix-cli-binary");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

