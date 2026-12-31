import { spawn as nodeSpawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createAcpAdapterManager } from "./acp-adapter-manager.mjs";
import {
  ADAPTERS,
  accountCheckFor,
  adapterFromResolution,
  adapterShell,
  classifyAcpFailure,
  codexBasenames,
  desktopToolPath,
  detectInstalledAgentApps,
  failureFields,
  isAuthRequiredError,
  localExecutable,
  nvmDefaultVersion,
  promptFailureMessage,
  promptResultFailure,
  resolutionDeps,
  resolveAcpCommand,
  sanitizeFailureDetail,
  withPiPath,
} from "./acp-command-resolution.mjs";
import {
  buildWarmSessionKey,
  createAcpConfigService,
  matchingAdapterStatus,
  publicAcpConfigOptions,
  sanitizeAcpConfigValues,
} from "./acp-config-options.mjs";
import { registerAcpIpc as registerAcpIpcHandlers } from "./acp-ipc.mjs";
import { startAcpMcpBridge } from "./acp-mcp-bridge.mjs";
import { normalizeAntigravityMode } from "./acp-path-store.mjs";
import {
  WORKSPACE_TOOL_INSTRUCTIONS,
  acpInitializeParams,
  automaticAcpPermissionResponse,
  buildPromptContent,
  clientVersion,
  createAcpSpawnPlan,
  createAcpWorkspace,
  eventsFromSessionUpdate,
  nodeReadableToWeb,
  nodeWritableToWeb,
  removeAcpWorkspace,
  spawnAcpChild,
  stopAcpChild,
} from "./acp-process-protocol.mjs";
import { createAcpConnector } from "./acp-session-connect.mjs";
import { withAntigravityProxy } from "./antigravity-proxy.mjs";
import { codeBuddyLoginUrl } from "./codebuddy-cli.mjs";
import { prepareWorkBuddyAuth } from "./workbuddy-auth.mjs";

export {
  acpInitializeParams,
  automaticAcpPermissionResponse,
  buildPromptContent,
  classifyAcpFailure,
  codexBasenames,
  createAcpSpawnPlan,
  createAcpWorkspace,
  desktopToolPath,
  detectInstalledAgentApps,
  eventsFromSessionUpdate,
  isAuthRequiredError,
  nodeReadableToWeb,
  nodeWritableToWeb,
  nvmDefaultVersion,
  promptResultFailure,
  publicAcpConfigOptions,
  removeAcpWorkspace,
  resolveAcpCommand,
  sanitizeAcpConfigValues,
  sanitizeFailureDetail,
  spawnAcpChild,
  stopAcpChild,
};

const HANDSHAKE_TIMEOUT_MS = 20_000;
const PROMPT_HANDSHAKE_TIMEOUT_MS = 45_000;
const WARM_SESSION_LIMIT = 2;
const WARM_IDLE_MS = 10 * 60_000;
const WARM_CANCEL_GRACE_MS = 5_000;
const HISTORY_TEXT_LIMIT = 16_000;
const SESSION_KEY_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const CODEBUDDY_REOPEN_INTERVAL_MS = 3_000;

export function createAcpHostRuntime(options = {}) {
  const spawnImpl = options.spawnImpl ?? nodeSpawn;
  const mkdtempImpl = options.mkdtemp ?? mkdtemp;
  const rmImpl = options.rm ?? rm;
  // Workspace cleanup must not replace a successful handshake or its original failure.
  const cleanupWorkspace = (directory) => removeAcpWorkspace(directory, rmImpl).catch((error) => {
    console.warn("ACP workspace cleanup failed:", sanitizeFailureDetail(error));
  });
  const version = options.clientVersion ?? clientVersion();
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? HANDSHAKE_TIMEOUT_MS;
  const promptHandshakeTimeoutMs = options.promptHandshakeTimeoutMs ?? options.handshakeTimeoutMs ?? PROMPT_HANDSHAKE_TIMEOUT_MS;
  const authenticationTimeoutMs = options.authenticationTimeoutMs ?? 5 * 60_000;
  const commandDeps = options;
  const manager = options.adapterManager ?? (options.adapterStore ? createAcpAdapterManager({ root: options.adapterStore, executablePath: options.executablePath, fetchImpl: options.adapterFetchImpl }) : null);
  const active = new Map();
  const warmSessions = new Map();
  const preparing = new Map();
  const warmLimit = Number.isInteger(options.warmSessionLimit) && options.warmSessionLimit > 0 ? options.warmSessionLimit : WARM_SESSION_LIMIT;
  const warmIdleMs = Number.isInteger(options.warmIdleMs) && options.warmIdleMs >= 0 ? options.warmIdleMs : WARM_IDLE_MS;
  const warmCancelGraceMs = Number.isInteger(options.warmCancelGraceMs) && options.warmCancelGraceMs >= 0 ? options.warmCancelGraceMs : WARM_CANCEL_GRACE_MS;
  const updateFailures = new Map();
  const installingIds = new Set();
  const latestStatus = new Map();
  const mcpScriptPath = options.mcpScriptPath ?? fileURLToPath(new URL("../../../../scripts/edgeever-mcp-stdio.mjs", import.meta.url));
  const mcpServerFor = (bridge) => ({
    name: "edgeever-current-workspace",
    command: options.mcpExecutablePath ?? process.execPath,
    args: [mcpScriptPath],
    env: [
      { name: "ELECTRON_RUN_AS_NODE", value: "1" },
      { name: "EDGEEVER_URL", value: bridge.url },
      { name: "EDGEEVER_TOKEN", value: bridge.secret },
    ],
  });

  const resolveCommand = (input, { prepareProxy = true } = {}) => {
    const adapt = (resolution) => prepareProxy && input?.id === "antigravity" && resolution.ok
      ? { ...resolution, command: withAntigravityProxy(resolution.command, commandDeps) }
      : resolution;
    if (input?.id === "antigravity") {
      const launchMode = normalizeAntigravityMode(input.launchMode);
      if (launchMode === "cli") return adapt(resolveAcpCommand({ ...input, launchMode }, commandDeps));
      if (typeof input.path === "string" && input.path.trim()) return adapt(resolveAcpCommand({ ...input, launchMode }, commandDeps));
      const managed = manager?.get("antigravity");
      if (managed) return adapt({ ok: true, command: managed.command, version: managed.version, managed: true });
      return { ok: false, state: "not_installed" };
    }
    if (input?.id === "piAgent" && !localExecutable("pi", resolutionDeps(commandDeps))) return { ok: false, state: "not_installed" };
    const managed = manager?.get(input?.id);
    if (managed) return adapt({ ok: true, command: input?.id === "piAgent" ? withPiPath(managed.command, resolutionDeps(commandDeps)) : managed.command, version: managed.version, managed: true });
    return adapt(resolveAcpCommand(input, commandDeps));
  };

  const connect = createAcpConnector({
    spawnImpl,
    mkdtempImpl,
    cleanupWorkspace,
    version,
    options,
  });

  const withHandshakeTimeout = async (operation, timeoutMs = handshakeTimeoutMs) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    try {
      return await operation(controller.signal);
    } catch (error) {
      if (controller.signal.aborted && !isAuthRequiredError(error) && error?.code !== "ENOENT") {
        throw Object.assign(new Error("connection_timeout"), { code: "TIMEOUT", authMethods: error?.authMethods, authenticationPending: error?.authenticationPending });
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };

  // One CodeBuddy sign-in at a time. The CLI opens the login page itself; the
  // validated link stays in the main process for an explicit "reopen" request.
  let codeBuddyLogin = null;
  const authenticateCodeBuddy = async (input, resolved) => {
    const id = "codebuddy";
    codeBuddyLogin?.cancel.abort();
    const attempt = { cancel: new AbortController(), url: null, reopenedAt: 0 };
    codeBuddyLogin = attempt;
    const onAuthUrl = (raw) => {
      if (codeBuddyLogin !== attempt || attempt.cancel.signal.aborted) return;
      const url = codeBuddyLoginUrl(raw);
      // Never log the link: its query can carry a temporary login credential.
      if (!url) {
        try { options.onDiagnostic?.({ requestId: `auth-${id}`, message: "codebuddy_login_url_rejected" }); } catch { /* diagnostics are optional */ }
        return;
      }
      attempt.url = url;
    };
    let connected;
    try {
      connected = await withHandshakeTimeout((signal) => connect(
        resolved.command, `auth-${id}`, () => {}, AbortSignal.any([signal, attempt.cancel.signal]),
        input.methodId, [], false, null, "codebuddy", onAuthUrl,
      ), authenticationTimeoutMs);
      await connected.stop();
      await cleanupWorkspace(connected.cwd);
      connected = null;
      if (attempt.cancel.signal.aborted) throw Object.assign(new Error("authentication_cancelled"), { cancelled: true });
      // Login is useful only if a fresh chat process restores the account.
      connected = await withHandshakeTimeout((signal) => connect(
        resolved.command, `auth-check-${id}`, () => {}, AbortSignal.any([signal, attempt.cancel.signal]),
        undefined, [], false, null, "codebuddy",
      ));
      const adapter = { ...adapterShell(id), state: "available", promptCapabilities: connected.promptCapabilities, authMethods: connected.authMethods, ...(connected.getConfigOptions().length ? { configOptions: connected.getConfigOptions() } : {}) };
      latestStatus.set(id, adapter);
      return adapter;
    } catch (error) {
      const authMethods = error?.authMethods ?? latestStatus.get(id)?.authMethods ?? [];
      const detail = attempt.cancel.signal.aborted ? "authentication_cancelled"
        : error?.code === "TIMEOUT" && error?.authenticationPending ? "authentication_timeout"
          : error?.message === "authentication_failed" || isAuthRequiredError(error) ? "authentication_failed"
            : null;
      const adapter = detail
        ? { ...adapterShell(id), state: "needs_login", detail, authMethods }
        : { ...adapterShell(id), ...failureFields(classifyAcpFailure(error)), ...(authMethods.length ? { authMethods } : {}) };
      latestStatus.set(id, adapter);
      return adapter;
    } finally {
      if (codeBuddyLogin === attempt) codeBuddyLogin = null;
      if (connected) {
        await connected.stop();
        await cleanupWorkspace(connected.cwd);
      }
    }
  };

  const sessionKeyOf = (input) => {
    if (input.sessionKey == null || input.sessionKey === "") return null;
    if (typeof input.sessionKey !== "string" || !SESSION_KEY_PATTERN.test(input.sessionKey)) {
      throw new Error("invalid_session");
    }
    return input.sessionKey;
  };
  const oneShotSessionMeta = (adapterId, ephemeral) => (
    ephemeral && adapterId === "codex" ? { codex: { ephemeral: true } } : null
  );
  const commandFingerprint = (command) => (
    typeof command === "string" ? command : `${command?.command ?? ""}\0${(command?.args ?? []).join("\0")}`
  );
  const discardConnected = async (connected, mcpBridge) => {
    const stopped = connected?.stop?.() ?? Promise.resolve();
    const closedBridge = mcpBridge?.close?.() ?? Promise.resolve();
    try { await stopped; } catch { /* The process may already be gone. */ }
    if (connected?.cwd) await cleanupWorkspace(connected.cwd);
    try { await closedBridge; } catch { /* The bridge may already be closed. */ }
  };
  const retireWarm = async (warm) => {
    if (!warm || warm.retired) return;
    warm.retired = true;
    warm.busy = false;
    clearTimeout(warm.idleTimer);
    for (const [key, value] of warmSessions) if (value === warm) warmSessions.delete(key);
    await discardConnected(warm, warm.mcpBridge);
  };
  const armIdle = (warm) => {
    clearTimeout(warm.idleTimer);
    warm.lastUsed = Date.now();
    if (!(warmIdleMs > 0)) return;
    warm.idleTimer = setTimeout(() => {
      if (warm.busy) armIdle(warm);
      else void retireWarm(warm);
    }, warmIdleMs);
    warm.idleTimer.unref?.();
  };
  const retireSiblingSessions = async (keepKey, sessionKey) => {
    const suffix = `\0${sessionKey}`;
    const siblings = [...warmSessions.entries()].filter(([key, warm]) => key !== keepKey && key.endsWith(suffix) && !warm.busy && !warm.retired);
    for (const [, warm] of siblings) await retireWarm(warm);
  };
  const ensureWarmCapacity = async () => {
    while (warmSessions.size >= warmLimit) {
      const idle = [...warmSessions.values()].filter((warm) => !warm.busy && !warm.retired);
      if (!idle.length) return;
      idle.sort((left, right) => left.lastUsed - right.lastUsed);
      await retireWarm(idle[0]);
    }
  };
  // One handshake is shared by a sidebar prepare and the first prompt. The
  // session stays up for later turns instead of spawning a process per message.
  const startWarmSession = (key, spec) => {
    const requestRef = { id: "", open: false, notify: () => {} };
    const job = (async () => {
      await ensureWarmCapacity();
      let mcpBridge = null;
      try {
        if (spec.wantsNotes && spec.access) mcpBridge = await (options.startMcpBridge ?? startAcpMcpBridge)(spec.access);
        const sink = { emit: (event) => { if (requestRef.open) requestRef.notify(event); } };
        const connected = await withHandshakeTimeout((signal) => connect(
          spec.command, () => requestRef.id, sink, signal, undefined,
          mcpBridge ? [mcpServerFor(mcpBridge)] : [], spec.allowPermissions !== false, null, spec.accountCheck,
          null, spec.configValues ?? null,
          (nextConfig) => spec.rememberPromptStatus({
            state: "available",
            ...spec.latestStatus?.(),
            ...(nextConfig.length ? { configOptions: nextConfig } : {}),
          }),
        ), promptHandshakeTimeoutMs);
        spec.rememberPromptStatus({
          state: "available",
          authMethods: connected.authMethods,
          promptCapabilities: connected.promptCapabilities,
          ...(connected.getConfigOptions().length ? { configOptions: connected.getConfigOptions() } : {}),
        });
        const warm = {
          ...connected,
          requestRef,
          mcpBridge,
          busy: false,
          configTask: null,
          prompted: false,
          retired: false,
          lastUsed: Date.now(),
          idleTimer: null,
        };
        warmSessions.set(key, warm);
        connected.child?.once("exit", () => { void retireWarm(warm); });
        armIdle(warm);
        return warm;
      } catch (error) {
        const failure = classifyAcpFailure(error);
        spec.rememberPromptStatus({
          ...failureFields(failure),
          ...(failure.state === "needs_login" ? { authMethods: error.authMethods ?? [] } : {}),
        });
        try { await mcpBridge?.close(); } catch { /* The bridge may already be closed. */ }
        throw error;
      }
    })();
    preparing.set(key, job);
    job.finally(() => { if (preparing.get(key) === job) preparing.delete(key); }).catch(() => {});
    return job;
  };

  const runtime = {
    async releaseWarmSessions() {
      await Promise.all([...warmSessions.values()].map((warm) => retireWarm(warm)));
    },
    clearAdapterStatus(id) { latestStatus.delete(id); },
    listAdapters(configuredPaths = {}, configuredModes = {}) {
      return ["codex", "claudeCode", "antigravity", "openClaw", "openCode", "hermesAgent", "grokBuild", "deepseekHarness", "piAgent", "workbuddyCn", "workbuddyIntl", "codebuddy"].map((id) => {
        const launchMode = id === "antigravity" ? normalizeAntigravityMode(configuredModes[id]) : undefined;
        const modeField = id === "antigravity" ? { antigravityMode: launchMode } : {};
        if (installingIds.has(id) && (id !== "antigravity" || launchMode === "standalone")) {
          return { ...adapterShell(id), ...modeField, state: "installing", ...(manager?.get(id) ? { managed: true, version: manager.get(id).version } : {}), ...(updateFailures.has(id) ? { updateError: updateFailures.get(id) } : {}) };
        }
        const customPath = configuredPaths[id];
        const resolved = resolveCommand({ id, path: customPath, ...(launchMode ? { launchMode } : {}) }, { prepareProxy: false });
        const cached = latestStatus.get(id);
        const matchingStatus = matchingAdapterStatus(cached, id, { launchMode, customPath, normalizeAntigravityMode });
        return resolved.ok
          ? { ...adapterShell(id), ...modeField, ...(matchingStatus ?? { state: "not_probed", detail: "not_probed" }), ...(resolved.version ? { version: resolved.version, managed: true } : {}), ...(customPath ? { customPath, managed: false, version: undefined } : {}), ...(!customPath && resolved.managed && updateFailures.has(id) ? { updateError: updateFailures.get(id) } : {}) }
          : { ...adapterFromResolution(id, resolved), ...modeField };
      });
    },

    async installAdapter(id, { updateOnly = false } = {}) {
      if (!manager) return { updated: false, reason: "adapter_store_unavailable" };
      if (id === "piAgent" && !localExecutable("pi", resolutionDeps(commandDeps))) return { updated: false, reason: "agent_not_installed" };
      installingIds.add(id);
      try {
        const result = await manager.install(id, async (command) => {
          let connected;
          try {
            const prepared = id === "piAgent" ? withPiPath(command, resolutionDeps(commandDeps))
              : id === "antigravity" ? withAntigravityProxy(command, commandDeps) : command;
            connected = await withHandshakeTimeout((signal) => connect(prepared, `install-${id}`, () => {}, signal), 90_000);
            return { ...adapterShell(id), state: "available", promptCapabilities: connected.promptCapabilities, authMethods: connected.authMethods };
          } catch (error) {
            return { ...adapterShell(id), ...failureFields(classifyAcpFailure(error)), ...(isAuthRequiredError(error) ? { authMethods: error.authMethods ?? [] } : {}) };
          } finally {
            if (connected) {
              await connected.stop();
              await cleanupWorkspace(connected.cwd);
            }
          }
        }, { updateOnly });
        if (result.adapter) {
          latestStatus.set(id, id === "antigravity" ? { ...result.adapter, antigravityMode: "standalone" } : result.adapter);
        }
        updateFailures.delete(id);
        return result;
      } catch (error) {
        const reason = sanitizeFailureDetail(`${error.updateStage ? `${error.updateStage}: ` : ""}${error.message ?? error}${error.cause?.code ? ` (${error.cause.code})` : ""}`);
        updateFailures.set(id, reason);
        try { options.onUpdateDiagnostic?.({ id, reason }); } catch { /* diagnostics are optional */ }
        throw new Error(reason);
      } finally {
        installingIds.delete(id);
      }
    },

    async installDetected() {
      if (!manager) return [];
      const detected = options.detectInstalledAgentApps?.() ?? detectInstalledAgentApps();
      const antigravityMode = normalizeAntigravityMode(await options.getAntigravityMode?.());
      const results = [];
      for (const id of detected) {
        if (id === "antigravity" && antigravityMode === "cli") continue;
        if (manager.get(id) || resolveAcpCommand({ id }, commandDeps).ok) continue;
        try {
          results.push({ id, ...await this.installAdapter(id) });
        } catch (error) {
          results.push({ id, updated: false, reason: sanitizeFailureDetail(error) });
        }
      }
      return results;
    },

    async updateInstalled() {
      if (!manager) return [];
      const antigravityMode = normalizeAntigravityMode(await options.getAntigravityMode?.());
      const results = [];
      for (const id of manager.installedIds()) {
        if (id === "piAgent" && !localExecutable("pi", resolutionDeps(commandDeps))) continue;
        if (id === "antigravity" && antigravityMode === "cli") continue;
        try {
          const result = await this.installAdapter(id, { updateOnly: true });
          results.push({ id, ...result });
        } catch (error) {
          const reason = sanitizeFailureDetail(error);
          results.push({ id, updated: false, reason });
        }
      }
      return results;
    },

    async pruneAdapters() {
      await manager?.prune();
    },

    async probeAdapter(input) {
      const id = input?.id;
      if (!Object.hasOwn(ADAPTERS, id)) throw new Error("unknown_adapter");
      const antigravityMeta = id === "antigravity"
        ? { antigravityMode: normalizeAntigravityMode(input?.launchMode), ...(typeof input?.path === "string" && input.path.trim() ? { customPath: input.path.trim() } : {}) }
        : {};
      const resolved = resolveCommand(input);
      if (!resolved.ok) return { ...adapterFromResolution(id, resolved), ...antigravityMeta };
      let connected;
      try {
        connected = await withHandshakeTimeout((signal) => connect(resolved.command, `probe-${id}`, () => {}, signal, undefined, [], false, null, accountCheckFor(id)));
      } catch (error) {
        const failure = { ...adapterShell(id), ...antigravityMeta, ...failureFields(classifyAcpFailure(error)), ...(error.authMethods?.length ? { authMethods: error.authMethods } : {}), ...(resolved.version ? { version: resolved.version, managed: true } : {}) };
        latestStatus.set(id, failure);
        return failure;
      }
      const adapter = {
        ...adapterShell(id),
        ...antigravityMeta,
        state: "available",
        promptCapabilities: connected.promptCapabilities,
        authMethods: connected.authMethods,
        ...(connected.getConfigOptions().length ? { configOptions: connected.getConfigOptions() } : {}),
        ...(resolved.version ? { version: resolved.version, managed: true } : {}),
      };
      latestStatus.set(id, adapter);
      await connected.stop();
      await cleanupWorkspace(connected.cwd);
      return adapter;
    },

    async authenticateAdapter(input) {
      const id = input?.id;
      if (!Object.hasOwn(ADAPTERS, id)) throw new Error("unknown_adapter");
      if (typeof input.methodId !== "string" || !input.methodId || input.methodId.length > 120) throw new Error("invalid_auth_method");
      const antigravityMeta = id === "antigravity"
        ? { antigravityMode: normalizeAntigravityMode(input?.launchMode), ...(typeof input?.path === "string" && input.path.trim() ? { customPath: input.path.trim() } : {}) }
        : {};
      const resolved = resolveCommand(input);
      if (!resolved.ok) return { ...adapterFromResolution(id, resolved), ...antigravityMeta };
      if (id === "codebuddy") return authenticateCodeBuddy(input, resolved);
      let connected;
      try {
        connected = await withHandshakeTimeout(async (signal) => {
          const workBuddyAuth = id === "workbuddyCn" || id === "workbuddyIntl" ? await prepareWorkBuddyAuth(resolved.command) : null;
          return connect(workBuddyAuth?.command ?? resolved.command, `auth-${id}`, () => {}, signal, input.methodId, [], false, workBuddyAuth);
        }, authenticationTimeoutMs);
        if (id === "workbuddyCn" || id === "workbuddyIntl") {
          await connected.stop();
          await cleanupWorkspace(connected.cwd);
          connected = null;
          // Login is useful only if a fresh chat process can restore credentials.
          connected = await withHandshakeTimeout((signal) => connect(resolved.command, `auth-check-${id}`, () => {}, signal, undefined, [], false, null, true));
        }
        const adapter = { ...adapterShell(id), ...antigravityMeta, state: "available", promptCapabilities: connected.promptCapabilities, authMethods: connected.authMethods, ...(connected.getConfigOptions().length ? { configOptions: connected.getConfigOptions() } : {}), ...(resolved.version ? { version: resolved.version, managed: true } : {}) };
        latestStatus.set(id, adapter);
        return adapter;
      } catch (error) {
        const timedOut = error?.code === "TIMEOUT" && error?.authenticationPending;
        const adapter = {
          ...adapterShell(id),
          ...antigravityMeta,
          ...(timedOut ? { state: "needs_login", detail: "authentication_timeout" } : error?.message === "authentication_failed" ? { state: "needs_login", detail: "authentication_failed" } : failureFields(classifyAcpFailure(error))),
          ...(error.authMethods?.length || timedOut || isAuthRequiredError(error) ? { authMethods: error.authMethods ?? latestStatus.get(id)?.authMethods ?? [] } : {}),
          ...(resolved.version ? { version: resolved.version, managed: true } : {}),
        };
        latestStatus.set(id, adapter);
        return adapter;
      } finally {
        if (connected) {
          await connected.stop();
          await cleanupWorkspace(connected.cwd);
        }
      }
    },

    // Open the selected chat's agent before the user sends. Every desktop
    // client uses this; it is not tied to one machine or one agent.
    prepare: (input) => configService.prepare(input),
    getConfigOptions: (input) => configService.getConfigOptions(input),
    setConfigOption: (input) => configService.setConfigOption(input),

    // Sidebar chats reuse one process and ACP session. Follow-up turns skip
    // startup and the replayed transcript. Calls without sessionKey stay one-shot.
    async prompt(input, emit = () => {}) {
      if (!input || typeof input !== "object" || typeof input.prompt !== "string") throw new Error("invalid_prompt");
      if (!Object.hasOwn(ADAPTERS, input.adapterId)) throw new Error("unknown_adapter");
      const requestId = randomUUID();
      const notify = (event) => emit(event);
      const fail = (message) => {
        notify({ requestId, type: "error", message });
        return { requestId };
      };
      let sessionKey;
      try {
        sessionKey = sessionKeyOf(input);
      } catch {
        return fail("invalid_session");
      }
      const resolved = resolveCommand({ id: input.adapterId, path: input.path, launchMode: input.launchMode });
      if (!resolved.ok) return fail(promptFailureMessage(resolved));
      const customPath = input.adapterId === "antigravity" && typeof input.path === "string" ? input.path.trim() : "";
      const antigravityMode = input.adapterId === "antigravity" ? normalizeAntigravityMode(input.launchMode) : undefined;
      const rememberPromptStatus = (fields) => latestStatus.set(input.adapterId, {
        ...adapterShell(input.adapterId),
        ...(antigravityMode ? { antigravityMode } : {}),
        ...fields,
        ...(customPath ? { customPath } : {}),
      });
      // OpenClaw's ACP Gateway bridge rejects session-scoped MCP servers.
      // OpenCode accepts stdio MCP servers over ACP (verified against v2.4.4).
      const wantsNotes = Boolean(options.mcpAccess) && input.noteAccess !== false && input.adapterId !== "openClaw";
      const allowPermissions = input.allowPermissions !== false;
      const ephemeral = !sessionKey && input.ephemeral !== false;
      const sessionMeta = oneShotSessionMeta(input.adapterId, ephemeral);
      let access = null;
      if (wantsNotes) {
        try {
          access = await options.mcpAccess();
        } catch (error) {
          return fail(promptFailureMessage(classifyAcpFailure(error)));
        }
      }
      const key = buildWarmSessionKey({
        adapterId: input.adapterId,
        command: resolved.command,
        commandFingerprint,
        customPath,
        wantsNotes,
        allowPermissions,
        access,
        sessionKey,
      });
      const configValues = sanitizeAcpConfigValues(input.configValues);
      let warm = key ? warmSessions.get(key) ?? null : null;
      if (warm && (warm.retired || warm.child?.exitCode != null || warm.child?.signalCode != null)) {
        await retireWarm(warm);
        warm = null;
      }
      if (warm?.busy) return fail("session_busy");
      // A read-only turn must not continue inside the note-writing process.
      // Dropping the other process makes the next normal turn replay the transcript.
      if (key) await retireSiblingSessions(key, sessionKey);

      const accountCheck = accountCheckFor(input.adapterId);
      const claim = (session) => {
        session.requestRef.id = requestId;
        session.requestRef.open = true;
        session.requestRef.notify = notify;
        session.busy = true;
        clearTimeout(session.idleTimer);
      };
      if (!warm && key) {
        const pending = preparing.get(key) ?? startWarmSession(key, {
          command: resolved.command, wantsNotes, allowPermissions, access, accountCheck, rememberPromptStatus,
          latestStatus: () => latestStatus.get(input.adapterId),
          configValues,
        });
        try {
          warm = await pending;
        } catch (error) {
          return fail(promptFailureMessage(classifyAcpFailure(error)));
        }
        if (warm.retired || warm.child?.exitCode != null || warm.child?.signalCode != null) {
          await retireWarm(warm);
          return fail("connection_failed");
        }
        if (warm.busy) return fail("session_busy");
      }
      let connected = warm;
      let mcpBridge = warm?.mcpBridge ?? null;
      // prompted is set only after a turn is delivered. Preparing a process
      // still sends the transcript with the first real question.
      const resumeConversation = warm?.prompted === true;
      if (warm) {
        claim(warm);
        const waitedForConfigTask = Boolean(warm.configTask);
        if (warm.configTask) {
          try { await warm.configTask; } catch { /* ignore */ }
        }
        if (warm.retired || warm.child?.exitCode != null || warm.child?.signalCode != null) {
          warm.busy = false;
          await retireWarm(warm);
          return fail("connection_failed");
        }
        if (!waitedForConfigTask && configValues) {
          try {
            await warm.applyConfigValues(configValues);
            rememberPromptStatus({
              state: "available",
              authMethods: warm.authMethods,
              promptCapabilities: warm.promptCapabilities,
              ...(warm.getConfigOptions().length ? { configOptions: warm.getConfigOptions() } : {}),
            });
          } catch { /* Proceed with current session config. */ }
        }
        try { options.onProcessDiagnostic?.({ event: resumeConversation ? "reused" : "ready", requestId, pid: warm.child?.pid }); } catch { /* diagnostics are optional */ }
      } else {
        try {
          if (wantsNotes && access) mcpBridge = await (options.startMcpBridge ?? startAcpMcpBridge)(access);
        } catch (error) {
          return fail(promptFailureMessage(classifyAcpFailure(error)));
        }
        const spawnedRequest = { id: requestId, open: true, notify };
        const sink = { emit: (event) => { if (spawnedRequest.open) spawnedRequest.notify(event); } };
        try {
          connected = await withHandshakeTimeout((signal) => connect(
            resolved.command, () => spawnedRequest.id, sink, signal, undefined,
            mcpBridge ? [mcpServerFor(mcpBridge)] : [], allowPermissions, null, accountCheck,
            null, configValues, null, sessionMeta,
          ), promptHandshakeTimeoutMs);
          rememberPromptStatus({
            state: "available",
            authMethods: connected.authMethods,
            promptCapabilities: connected.promptCapabilities,
            ...(connected.getConfigOptions().length ? { configOptions: connected.getConfigOptions() } : {}),
          });
        } catch (error) {
          const failure = classifyAcpFailure(error);
          rememberPromptStatus({
            ...failureFields(failure),
            ...(failure.state === "needs_login" ? { authMethods: error.authMethods ?? [] } : {}),
          });
          try { await mcpBridge?.close(); } catch { /* The bridge may already be closed. */ }
          return fail(promptFailureMessage(failure));
        }
        connected.requestRef = spawnedRequest;
      }

      const requestRef = warm ? warm.requestRef : connected.requestRef;
      let content;
      try {
        const historyText = !resumeConversation && typeof input.historyText === "string" ? input.historyText.slice(-HISTORY_TEXT_LIMIT) : "";
        content = buildPromptContent({
          prompt: input.prompt,
          backgroundInstructions: mcpBridge && !resumeConversation ? WORKSPACE_TOOL_INSTRUCTIONS : undefined,
          contextText: input.contextText,
          historyText,
          attachments: input.attachments,
          promptCapabilities: connected.promptCapabilities,
          // Codex derives its thread title from the start of the first user turn.
          promptFirst: input.adapterId === "codex",
        });
      } catch (error) {
        requestRef.open = false;
        if (warm) {
          warm.busy = false;
          armIdle(warm);
        } else {
          await discardConnected(connected, mcpBridge);
        }
        return fail(promptFailureMessage(classifyAcpFailure(error)));
      }

      let resolveSettled;
      const whenSettled = new Promise((resolve) => { resolveSettled = resolve; });
      const session = {
        cancelled: false,
        settled: false,
        keep: Boolean(warm),
        warm,
        connected,
        mcpBridge,
        connection: connected.connection,
        sessionId: connected.sessionId,
        requestRef,
        whenSettled,
        stop: connected.stop,
      };
      active.set(requestId, session);
      const finish = (event, { drop }) => {
        if (session.settled) return;
        session.settled = true;
        requestRef.open = false;
        notify(event);
        active.delete(requestId);
        if (warm && !drop && !warm.retired) {
          warm.busy = false;
          armIdle(warm);
        } else if (warm) {
          void retireWarm(warm);
        } else {
          void discardConnected(connected, mcpBridge);
        }
        resolveSettled();
      };
      if (warm) warm.prompted = true;
      void connected.connection.prompt({ sessionId: connected.sessionId, prompt: content.blocks }).then((result) => {
        if (session.cancelled) return finish({ requestId, type: "done" }, { drop: false });
        const failure = connected.authenticationRequired() ? "needs_login" : promptResultFailure(result);
        if (failure === "needs_login") {
          rememberPromptStatus({ state: "needs_login", authMethods: connected.authMethods });
        }
        finish(failure ? { requestId, type: "error", message: failure } : { requestId, type: "done" }, { drop: Boolean(failure) });
      }).catch((error) => {
        if (session.cancelled) finish({ requestId, type: "done" }, { drop: warm?.retired === true });
        else {
          const failure = connected.authenticationRequired() ? { state: "needs_login" } : classifyAcpFailure(error);
          if (failure.state === "needs_login") {
            rememberPromptStatus({ state: "needs_login", authMethods: connected.authMethods });
          }
          finish({ requestId, type: "error", message: promptFailureMessage(failure) }, { drop: true });
        }
      });
      return { requestId, rejectedAttachments: content.rejectedAttachments };
    },

    // Ends an in-progress CodeBuddy sign-in; the process and workspace are cleaned up.
    cancelAuthentication(id) {
      if (id !== "codebuddy" || !codeBuddyLogin) return { cancelled: false };
      codeBuddyLogin.cancel.abort();
      return { cancelled: true };
    },

    // Reopens the validated login page of the current CodeBuddy sign-in only.
    reopenLoginPage(id) {
      const attempt = id === "codebuddy" ? codeBuddyLogin : null;
      if (!attempt?.url || attempt.cancel.signal.aborted || !options.openExternal) return { opened: false };
      const now = Date.now();
      if (now - attempt.reopenedAt < CODEBUDDY_REOPEN_INTERVAL_MS) return { opened: false };
      attempt.reopenedAt = now;
      void Promise.resolve(options.openExternal(attempt.url)).catch(() => {});
      return { opened: true };
    },

    async cancel(requestId) {
      const session = active.get(requestId);
      if (!session) return { ok: true };
      session.cancelled = true;
      try {
        if (session.connection && session.sessionId) await session.connection.cancel({ sessionId: session.sessionId });
      } catch {
        // The process may already be gone. Killing it is enough for a one-shot call.
      }
      if (session.keep) {
        let timer;
        const timedOut = new Promise((resolve) => { timer = setTimeout(() => resolve("timeout"), warmCancelGraceMs); });
        const outcome = await Promise.race([session.whenSettled.then(() => "settled"), timedOut]);
        clearTimeout(timer);
        if (outcome === "timeout") await retireWarm(session.warm);
        return { ok: true };
      }
      await session.stop();
      void session.mcpBridge?.close();
      return { ok: true };
    },
  };

  const configService = createAcpConfigService({
    adapterIds: new Set(Object.keys(ADAPTERS)),
    normalizeAntigravityMode,
    adapterShell,
    latestStatus,
    warmSessions,
    preparing,
    mcpAccess: options.mcpAccess,
    resolveCommand,
    sessionKeyOf,
    commandFingerprint,
    accountCheckFor,
    retireWarm,
    armIdle,
    startWarmSession,
    withHandshakeTimeout,
    connect,
    cleanupWorkspace,
    classifyAcpFailure,
    promptFailureMessage,
    runtime,
  });

  return runtime;
}

export function registerAcpIpc(ipcMain, runtime = createAcpHostRuntime(), options) {
  return registerAcpIpcHandlers(ipcMain, runtime, options);
}
