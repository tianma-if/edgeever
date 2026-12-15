import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, open, readdir, rename, rm } from "node:fs/promises";
import { once } from "node:events";
import { createRequire } from "node:module";
import path from "node:path";
import { finished } from "node:stream/promises";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { Unzip, UnzipInflate } from "fflate";

const require = createRequire(import.meta.url);
const npmCli = path.join(path.dirname(require.resolve("npm")), "bin", "npm-cli.js");
const REGISTRY_URL = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";
const PI_PACKAGE_URL = "https://registry.npmjs.org/pi-acp/latest";
export const MAX_ARCHIVE_BYTES = 500 * 1024 * 1024;
export const MAX_EXTRACTED_BYTES = 2 * 1024 * 1024 * 1024;
// Official archives exceed 100 MB on macOS and 300 MB on Linux. Allow slow
// downloads to complete while retaining a finite deadline and the size caps.
export const ADAPTER_DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const SUPPORTED_MAJOR = { codex: 2, claudeCode: 0, antigravity: 1 };
const NPM_PACKAGES = { codex: "@agentclientprotocol/codex-acp", claudeCode: "@agentclientprotocol/claude-agent-acp", piAgent: "pi-acp" };
const MANAGED_IDS = ["codex", "claudeCode", "antigravity", "piAgent"];
const TAR_BLOCK_SIZE = 512;
const LEGACY_ANTIGRAVITY_URL = /^https:\/\/dl\.google\.com\/agy-extensions\/releases\/[^?#]+\.zip$/;
const ANTIGRAVITY_CLI_BASE_URL = "https://storage.googleapis.com/antigravity-public/antigravity-cli/";
const ANTIGRAVITY_CLI_ARGS = ["acp", "--process-per-session"];
const npmEntryFile = (root, id) => path.join(root, "node_modules", ...NPM_PACKAGES[id].split("/"), "dist", "index.js");

const platformTarget = (platform, arch) => {
  const system = { darwin: "darwin", linux: "linux", win32: "windows" }[platform];
  const cpu = { arm64: "aarch64", x64: "x86_64" }[arch];
  return system && cpu ? `${system}-${cpu}` : null;
};

const compareVersions = (left, right) => {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

const legacyAntigravityExecutable = (platform) => platform === "win32" ? "agy_acp_server.exe" : "agy_acp_server.par";

const legacyAntigravityArgs = (platform) => platform === "linux" ? ["--uid="] : [];

const antigravityCliSpec = (platform, arch) => {
  if (platform === "darwin" || platform === "linux") {
    return { entryFile: "antigravity", format: "tar.gz", args: ANTIGRAVITY_CLI_ARGS };
  }
  if (platform === "win32") {
    const entryFile = { x64: "cli_windows_x64.exe", arm64: "cli_windows_arm64.exe" }[arch];
    if (entryFile) return { entryFile, format: "executable", args: ANTIGRAVITY_CLI_ARGS };
  }
  return null;
};

const isAllowedAntigravityCliUrl = (archive, spec) => {
  const expectedSuffix = spec.format === "executable" ? `/${spec.entryFile}` : ".tar.gz";
  if (typeof archive !== "string" || !archive.startsWith(ANTIGRAVITY_CLI_BASE_URL) || !archive.endsWith(expectedSuffix)) {
    return false;
  }
  let parsed;
  try { parsed = new URL(archive); } catch { return false; }
  if (parsed.origin !== "https://storage.googleapis.com" || parsed.search || parsed.hash) return false;
  const prefix = "/antigravity-public/antigravity-cli/";
  if (!parsed.pathname.startsWith(prefix)) return false;
  const segments = parsed.pathname.slice(prefix.length).split("/");
  return segments.length >= 1 && segments.every((segment) => segment && segment !== "." && segment !== ".." && /^[A-Za-z0-9._-]+$/.test(segment));
};

export const managedAdapterCommand = (root, id, version, { platform = process.platform, arch = process.arch, executablePath = process.execPath } = {}) => {
  if (!VERSION_PATTERN.test(version) || !MANAGED_IDS.includes(id)) return null;
  if (id !== "antigravity") {
    const file = npmEntryFile(path.join(root, id, version), id);
    if (!existsSync(file)) return null;
    return { command: executablePath, args: [file], env: { ELECTRON_RUN_AS_NODE: "1" } };
  }
  const versionDir = path.join(root, id, version);
  const cliSpec = antigravityCliSpec(platform, arch);
  if (cliSpec) {
    const cliFile = path.join(versionDir, cliSpec.entryFile);
    if (existsSync(cliFile)) return { command: cliFile, args: [...cliSpec.args] };
  }
  const legacyFile = path.join(versionDir, legacyAntigravityExecutable(platform));
  if (!existsSync(legacyFile)) return null;
  return { command: legacyFile, args: legacyAntigravityArgs(platform) };
};

const readRegistry = async (fetchImpl) => {
  const response = await fetchImpl(REGISTRY_URL, { signal: AbortSignal.timeout(15_000), redirect: "error" });
  if (!response.ok) throw new Error(`registry_unavailable (HTTP ${response.status})`);
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > 1024 * 1024) throw new Error("registry_too_large");
  const raw = await response.text();
  if (raw.length > 1024 * 1024) throw new Error("registry_too_large");
  const agents = JSON.parse(raw).agents;
  if (!Array.isArray(agents)) throw new Error("invalid_registry");
  return agents;
};

export const selectPiAdapterRelease = (entry) => {
  if (entry?.name !== "pi-acp" || !/^0\.0\.\d+$/.test(entry.version ?? "") || entry.bin?.["pi-acp"] !== "dist/index.js") {
    throw new Error("unsupported_release");
  }
  return { id: "piAgent", version: entry.version, kind: "npm", packageName: `pi-acp@${entry.version}` };
};

const readPiRelease = async (fetchImpl) => {
  const response = await fetchImpl(PI_PACKAGE_URL, { signal: AbortSignal.timeout(15_000), redirect: "error" });
  if (!response.ok) throw new Error(`registry_unavailable (HTTP ${response.status})`);
  if (Number(response.headers.get("content-length") || 0) > 1024 * 1024) throw new Error("registry_too_large");
  const raw = await response.text();
  if (raw.length > 1024 * 1024) throw new Error("registry_too_large");
  return selectPiAdapterRelease(JSON.parse(raw));
};

export const selectAdapterRelease = (agents, id, { platform = process.platform, arch = process.arch } = {}) => {
  const entry = agents.find((agent) => agent?.id === ({ codex: "codex-acp", claudeCode: "claude-acp", antigravity: "antigravity-acp" }[id]));
  if (!entry || !VERSION_PATTERN.test(entry.version)) throw new Error("unsupported_release");
  if (Number(entry.version.split(".")[0]) !== SUPPORTED_MAJOR[id]) throw new Error("unsupported_release");
  if (id === "codex" || id === "claudeCode") {
    const packageName = entry.distribution?.npx?.package;
    if (packageName !== `${NPM_PACKAGES[id]}@${entry.version}`) throw new Error("unsupported_release");
    return { id, version: entry.version, kind: "npm", packageName };
  }
  const target = platformTarget(platform, arch);
  const binary = target && entry.distribution?.binary?.[target];
  const archive = binary?.archive;
  if (!binary || typeof archive !== "string") throw new Error("unsupported_release");
  if (binary.sha256 != null && !/^[a-fA-F0-9]{64}$/.test(binary.sha256)) throw new Error("unsupported_release");
  const cliSpec = antigravityCliSpec(platform, arch);
  if (cliSpec && isAllowedAntigravityCliUrl(archive, cliSpec)) {
    if (binary.cmd !== `./${cliSpec.entryFile}`) throw new Error("unsupported_release");
    if (JSON.stringify(binary.args ?? []) !== JSON.stringify(cliSpec.args)) throw new Error("unsupported_release");
    return {
      id,
      version: entry.version,
      kind: "binary",
      format: cliSpec.format,
      entryFile: cliSpec.entryFile,
      args: [...cliSpec.args],
      archive,
      sha256: binary.sha256 ?? null,
    };
  }
  if (!LEGACY_ANTIGRAVITY_URL.test(archive)) throw new Error("unsupported_release");
  const expectedCommand = legacyAntigravityExecutable(platform);
  const expectedArgs = legacyAntigravityArgs(platform);
  if (binary.cmd !== `./${expectedCommand}`) throw new Error("unsupported_release");
  if (JSON.stringify(binary.args ?? []) !== JSON.stringify(expectedArgs)) throw new Error("unsupported_release");
  return {
    id,
    version: entry.version,
    kind: "binary",
    format: "zip",
    entryFile: expectedCommand,
    args: expectedArgs,
    archive,
    sha256: binary.sha256 ?? null,
  };
};

const runNpm = (args, cwd, { executablePath = process.execPath, spawnImpl = spawn, npmPath = npmCli } = {}) => new Promise((resolve, reject) => {
  const child = spawnImpl(executablePath, [npmPath, ...args], {
    cwd,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", npm_config_update_notifier: "false" },
    stdio: "ignore",
    windowsHide: true,
    shell: false,
  });
  const timer = setTimeout(() => child.kill(), 5 * 60 * 1000);
  timer.unref?.();
  child.once("error", (error) => { clearTimeout(timer); reject(error); });
  child.once("exit", (code) => {
    clearTimeout(timer);
    if (code === 0) resolve();
    else reject(new Error("adapter_install_failed"));
  });
});

const downloadArchive = async (url, destination, expectedHash, fetchImpl) => {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(ADAPTER_DOWNLOAD_TIMEOUT_MS), redirect: "error" });
  if (!response.ok || !response.body) throw new Error(`adapter_download_failed (HTTP ${response.status})`);
  if (Number(response.headers.get("content-length") || 0) > MAX_ARCHIVE_BYTES) throw new Error("adapter_too_large");
  const handle = await open(destination, "wx", 0o600);
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    for await (const chunk of Readable.fromWeb(response.body)) {
      bytes += chunk.length;
      if (bytes > MAX_ARCHIVE_BYTES) throw new Error("adapter_too_large");
      hash.update(chunk);
      let offset = 0;
      while (offset < chunk.length) {
        const { bytesWritten } = await handle.write(chunk, offset, chunk.length - offset);
        if (!bytesWritten) throw new Error("adapter_download_failed");
        offset += bytesWritten;
      }
    }
  } finally {
    await handle.close();
  }
  if (expectedHash && hash.digest("hex").toLowerCase() !== expectedHash.toLowerCase()) throw new Error("adapter_integrity_failed");
};

const parseTarOctal = (buffer, start, end) => {
  const raw = buffer.subarray(start, end).toString("ascii").replace(/\0.*$/, "").trim();
  if (!/^[0-7]+$/.test(raw)) return Number.NaN;
  return Number.parseInt(raw, 8);
};

const verifyTarHeaderChecksum = (header) => {
  const stored = parseTarOctal(header, 148, 156);
  if (!Number.isSafeInteger(stored)) return false;
  let sum = 0;
  for (let i = 0; i < TAR_BLOCK_SIZE; i += 1) {
    sum += i >= 148 && i < 156 ? 0x20 : header[i];
  }
  return sum === stored;
};

const extractAntigravityTarGz = async (archive, destination, required) => {
  const extracted = new Set();
  const source = createReadStream(archive, { highWaterMark: 64 * 1024 });
  const gunzip = createGunzip({ chunkSize: 64 * 1024 });
  source.on("error", (error) => gunzip.destroy(error));
  source.pipe(gunzip);

  const headerChunk = Buffer.alloc(TAR_BLOCK_SIZE);
  let headerOffset = 0;
  let remaining = 0;
  let padding = 0;
  let decompressedBytes = 0;
  let extractedBytes = 0;
  let zeroBlocks = 0;
  let handle = null;

  const closeHandle = async () => {
    if (!handle) return;
    const current = handle;
    handle = null;
    await current.close();
  };

  try {
    for await (const chunk of gunzip) {
      decompressedBytes += chunk.length;
      if (decompressedBytes > MAX_EXTRACTED_BYTES) throw new Error("adapter_too_large");

      let offset = 0;
      while (offset < chunk.length) {
        if (remaining > 0) {
          const take = Math.min(remaining, chunk.length - offset);
          let written = 0;
          while (written < take) {
            const { bytesWritten } = await handle.write(chunk, offset + written, take - written);
            if (!bytesWritten) throw new Error("invalid_adapter_archive");
            written += bytesWritten;
          }
          offset += take;
          remaining -= take;
          if (remaining === 0) await closeHandle();
          continue;
        }

        if (padding > 0) {
          const take = Math.min(padding, chunk.length - offset);
          offset += take;
          padding -= take;
          continue;
        }

        const take = Math.min(TAR_BLOCK_SIZE - headerOffset, chunk.length - offset);
        chunk.copy(headerChunk, headerOffset, offset, offset + take);
        headerOffset += take;
        offset += take;
        if (headerOffset < TAR_BLOCK_SIZE) continue;
        headerOffset = 0;

        if (headerChunk.every((byte) => byte === 0)) {
          zeroBlocks += 1;
          continue;
        }
        if (zeroBlocks > 0) throw new Error("invalid_adapter_archive");
        if (!verifyTarHeaderChecksum(headerChunk)) throw new Error("invalid_adapter_archive");

        const magic = headerChunk.subarray(257, 263).toString("ascii");
        if (magic !== "ustar\0" && magic !== "ustar ") throw new Error("invalid_adapter_archive");

        const typeflag = headerChunk[156];
        if (typeflag !== 0x30 && typeflag !== 0x00) throw new Error("invalid_adapter_archive");

        const rawName = headerChunk.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
        const prefix = headerChunk.subarray(345, 500).toString("utf8").replace(/\0.*$/, "");
        const linkname = headerChunk.subarray(157, 257).toString("utf8").replace(/\0.*$/, "");
        const entryName = rawName.startsWith("./") ? rawName.slice(2) : rawName;
        if (prefix || linkname || entryName !== required || extracted.has(entryName)) {
          throw new Error("invalid_adapter_archive");
        }

        const size = parseTarOctal(headerChunk, 124, 136);
        if (!Number.isSafeInteger(size) || size < 0) throw new Error("invalid_adapter_archive");
        extractedBytes += size;
        if (extractedBytes > MAX_EXTRACTED_BYTES) throw new Error("adapter_too_large");

        extracted.add(entryName);
        handle = await open(path.join(destination, entryName), "wx", 0o700);
        remaining = size;
        padding = (TAR_BLOCK_SIZE - (size % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;
        if (remaining === 0) await closeHandle();
      }
    }

    if (headerOffset !== 0 || remaining !== 0 || padding !== 0 || zeroBlocks < 2 || !extracted.has(required)) {
      throw new Error("invalid_adapter_archive");
    }
  } catch (error) {
    if (error?.message === "adapter_too_large" || error?.message === "invalid_adapter_archive") {
      throw error;
    }
    if (typeof error?.code === "string" && (error.code.startsWith("Z_") || error.code.startsWith("ERR_ZLIB"))) {
      throw new Error("invalid_adapter_archive", { cause: error });
    }
    throw error;
  } finally {
    await closeHandle().catch(() => {});
    const sourceClosed = source.closed ? null : once(source, "close").catch(() => {});
    source.destroy();
    gunzip.destroy();
    await sourceClosed;
  }
};

const extractAntigravityZip = async (archive, destination, platform) => {
  const required = legacyAntigravityExecutable(platform);
  const allowed = new Set([required, "localharness_external"]);
  if (platform === "win32") allowed.add("localharness_external.exe");
  const extracted = new Set();
  let total = 0;
  let failure = null;
  let drain = null;
  const writes = [];
  const unzip = new Unzip((file) => {
    if (!allowed.has(file.name) || extracted.has(file.name) || file.compression !== 8) {
      failure = new Error("invalid_adapter_archive");
      return;
    }
    extracted.add(file.name);
    const output = createWriteStream(path.join(destination, file.name), { flags: "wx", mode: 0o700 });
    const done = finished(output);
    void done.catch(() => {});
    writes.push(done);
    file.ondata = (error, chunk, final) => {
      if (error) { failure = error; output.destroy(error); return; }
      total += chunk.length;
      if (total > MAX_EXTRACTED_BYTES) {
        failure = new Error("adapter_too_large");
        output.destroy(failure);
        return;
      }
      if (chunk.length && !output.write(chunk) && !final) drain = once(output, "drain");
      if (final) output.end();
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  try {
    for await (const chunk of createReadStream(archive, { highWaterMark: 64 * 1024 })) {
      if (failure) throw failure;
      unzip.push(chunk);
      if (drain) { await drain; drain = null; }
    }
    unzip.push(new Uint8Array(), true);
    if (failure) throw failure;
    await Promise.all(writes);
    if (!extracted.has(required)) throw new Error("invalid_adapter_archive");
  } catch (error) {
    for (const promise of writes) void promise.catch(() => {});
    throw error;
  }
};

const extractAntigravity = async (archive, destination, platform, release) => {
  if (release?.format === "tar.gz") {
    return extractAntigravityTarGz(archive, destination, release.entryFile);
  }
  return extractAntigravityZip(archive, destination, platform);
};

export function createAcpAdapterManager({ root, fetchImpl = fetch, platform = process.platform, arch = process.arch, executablePath = process.execPath, spawnImpl = spawn, npmPath = npmCli, installNpmImpl = runNpm, downloadImpl = downloadArchive, extractImpl = extractAntigravity } = {}) {
  if (!root || !path.isAbsolute(root)) throw new Error("invalid_adapter_store");
  const manifestPath = path.join(root, "installed.json");
  const inFlight = new Map();
  let saveQueue = Promise.resolve();
  let state = {};
  try { state = JSON.parse(readFileSync(manifestPath, "utf8")); } catch { /* First run or damaged manifest. */ }
  if (!state || typeof state !== "object" || Array.isArray(state)) state = {};

  const get = (id) => {
    const version = state[id]?.version;
    if (typeof version !== "string") return null;
    const command = managedAdapterCommand(root, id, version, { platform, arch, executablePath });
    return command ? { id, version, command } : null;
  };

  const save = (id, version) => {
    const write = saveQueue.then(async () => {
      const next = { ...state, [id]: { version } };
      await mkdir(root, { recursive: true, mode: 0o700 });
      const temporary = `${manifestPath}.${process.pid}.tmp`;
      const file = await open(temporary, "w", 0o600);
      try { await file.writeFile(JSON.stringify(next)); } finally { await file.close(); }
      await rename(temporary, manifestPath);
      state = next;
    });
    saveQueue = write.catch(() => {});
    return write;
  };

  const install = (id, validate, { updateOnly = false } = {}) => {
    if (!MANAGED_IDS.includes(id)) return Promise.reject(new Error("unknown_adapter"));
    if (inFlight.has(id)) return inFlight.get(id);
    const task = (async () => {
      let updateStage = "registry";
      try {
        const previous = get(id);
        if (updateOnly && !previous) return { updated: false, reason: "not_managed" };
        const release = id === "piAgent"
          ? await readPiRelease(fetchImpl)
          : selectAdapterRelease(await readRegistry(fetchImpl), id, { platform, arch });
        if (previous && compareVersions(release.version, previous.version) <= 0) return { updated: false, version: previous.version };
        updateStage = "install";
        const versionRoot = path.join(root, id);
        const target = path.join(versionRoot, release.version);
        const stage = path.join(versionRoot, `.stage-${release.version}-${process.pid}-${Date.now()}`);
        await mkdir(stage, { recursive: true, mode: 0o700 });
        try {
          if (release.kind === "npm") {
            await installNpmImpl(["install", "--prefix", stage, "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false", "--registry=https://registry.npmjs.org", release.packageName], stage, { executablePath, spawnImpl, npmPath });
          } else if (release.format === "executable") {
            const stagedBinary = path.join(stage, release.entryFile);
            updateStage = "download";
            await downloadImpl(release.archive, stagedBinary, release.sha256, fetchImpl);
            if (platform !== "win32") await chmod(stagedBinary, 0o700);
          } else {
            const archive = path.join(stage, release.format === "tar.gz" ? "adapter.tar.gz" : "adapter.zip");
            updateStage = "download";
            await downloadImpl(release.archive, archive, release.sha256, fetchImpl);
            updateStage = "extract";
            await extractImpl(archive, stage, platform, release);
            await rm(archive);
            if (platform !== "win32") await chmod(path.join(stage, release.entryFile), 0o700);
          }
          // Inspect the staged command before making it visible to future sessions.
          const stagedFile = release.kind === "npm"
            ? npmEntryFile(stage, id)
            : path.join(stage, release.entryFile);
          if (!existsSync(stagedFile)) throw new Error("adapter_install_failed");
          const stagedCommand = release.kind === "npm"
            ? { command: executablePath, args: [stagedFile], env: { ELECTRON_RUN_AS_NODE: "1" } }
            : { command: stagedFile, args: [...release.args] };
          updateStage = "validate";
          const result = await validate(stagedCommand);
          if (result?.state === "needs_login" && previous) {
            const previousResult = await validate(previous.command);
            if (previousResult?.state !== "needs_login") throw new Error("adapter_probe_failed");
          } else if (result?.state !== "available" && !(result?.state === "needs_login" && !previous)) {
            throw new Error(result?.detail || result?.state || "adapter_probe_failed");
          }
          updateStage = "activate";
          await rm(target, { recursive: true, force: true });
          await rename(stage, target);
          await save(id, release.version);
          return { updated: true, version: release.version, adapter: result };
        } catch (error) {
          await rm(stage, { recursive: true, force: true });
          throw error;
        }
      } catch (error) {
        error.updateStage = updateStage;
        throw error;
      }
    })();
    inFlight.set(id, task);
    void task.finally(() => inFlight.delete(id)).catch(() => {});
    return task;
  };

  const prune = async () => {
    for (const id of MANAGED_IDS) {
      const current = get(id)?.version;
      const folder = path.join(root, id);
      const names = await readdir(folder).catch(() => []);
      const versions = names.filter((name) => VERSION_PATTERN.test(name) && (!current || name !== current))
        .sort((a, b) => compareVersions(b, a));
      for (const name of names) {
        if (name.startsWith(".stage-") || (current && versions.includes(name) && name !== versions[0])) {
          await rm(path.join(folder, name), { recursive: true, force: true });
        }
      }
    }
  };


  return { get, install, prune, installedIds: () => MANAGED_IDS.filter((id) => get(id)) };
}
