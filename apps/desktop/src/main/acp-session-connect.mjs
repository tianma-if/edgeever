import { createHash } from "node:crypto";
import { ClientSideConnection, RequestError } from "@agentclientprotocol/sdk";
import { createSessionConfigController } from "./acp-config-options.mjs";
import { sanitizeFailureDetail } from "./acp-command-resolution.mjs";
import {
  acpInitializeParams,
  acpNdJsonStream,
  createAcpWorkspace,
  createEdgeEverAcpClient,
  normalizePromptCapabilities,
  publicAuthMethods,
  spawnAcpChild,
  stopAcpChild,
} from "./acp-process-protocol.mjs";
import { authenticateWorkBuddy } from "./workbuddy-auth.mjs";

export function createAcpConnector({
  spawnImpl,
  mkdtempImpl,
  cleanupWorkspace,
  version,
  options,
}) {
  // accountCheck: true verifies WorkBuddy's stored token; "codebuddy" treats a
  // missing account or token as signed out. onAuthUrl receives CodeBuddy login links.
  return async (
    command,
    requestId,
    emit,
    signal,
    authMethodId,
    mcpServers = [],
    allowPermissions = false,
    workBuddyAuth = null,
    accountCheck = false,
    onAuthUrl = null,
    desiredConfig = null,
    onConfigUpdate = null,
    sessionMeta = null,
  ) => {
    const sink = emit && typeof emit === "object" && typeof emit.emit === "function"
      ? emit
      : { emit: typeof emit === "function" ? emit : () => {} };
    const notifyConnection = (event) => sink.emit(event);
    const liveRequestId = () => (typeof requestId === "function" ? requestId() : requestId);
    const cwd = await createAcpWorkspace(mkdtempImpl, options.tmpRoot);
    let child = null;
    let authMethods = [];
    let authenticationPending = false;
    let authStatusKind;
    let connected = false;
    let resolveAuthStatus;
    let authStatusReceived = new Promise((resolve) => { resolveAuthStatus = resolve; });
    const onAuthStatus = (status) => {
      if (!status || !["none", "account", "api_key", "gateway", "external"].includes(status.kind)) return;
      authStatusKind = status.kind;
      resolveAuthStatus();
      if (connected && status.kind === "none") abort();
    };
    const abort = () => stopAcpChild(child);
    signal?.addEventListener("abort", abort, { once: true });
    try {
      if (signal?.aborted) throw Object.assign(new Error("connection_timeout"), { code: "TIMEOUT" });
      child = await spawnAcpChild(spawnImpl, command, cwd);
      // Correlate transient Windows consoles with adapter connections without
      // logging command arguments, environment variables or credential paths.
      const processDiagnostic = (event, details = {}) => {
        try { options.onProcessDiagnostic?.({ event, requestId: liveRequestId(), pid: child.pid, ...details }); } catch { /* diagnostics are optional */ }
      };
      processDiagnostic("spawned");
      child.once("exit", (code, exitSignal) => processDiagnostic("exited", { code, signal: exitSignal }));
      if (signal?.aborted) throw Object.assign(new Error("connection_timeout"), { code: "TIMEOUT" });
      // Drain stderr even when no logger is configured. Bound each connection's
      // diagnostic output and sanitize before crossing into the log callback.
      const secretValues = [
        ...Object.entries({ ...process.env, ...(typeof command === "object" ? command.env : {}) }),
        ...mcpServers.flatMap((server) => (server.env ?? []).map(({ name, value }) => [name, value])),
      ].filter(([key, value]) => /key|token|secret|password|credential|authorization/i.test(key) && typeof value === "string" && value.length > 0)
        .map(([, value]) => value).sort((a, b) => b.length - a.length);
      let diagnosticBytes = 0;
      let stderrBuffer = "";
      const recordStderr = (line) => {
        if (!line.trim() || diagnosticBytes >= 16_384) return;
        diagnosticBytes += Buffer.byteLength(line);
        for (const secret of secretValues) line = line.split(secret).join("[redacted]");
        try { options.onDiagnostic?.({ requestId, message: sanitizeFailureDetail(line) }); } catch { /* diagnostics are optional */ }
      };
      child.stderr?.setEncoding?.("utf8");
      child.stderr?.on("data", (chunk) => {
        if (diagnosticBytes >= 16_384) return;
        stderrBuffer += String(chunk);
        let newline;
        while ((newline = stderrBuffer.indexOf("\n")) !== -1) {
          recordStderr(stderrBuffer.slice(0, newline));
          stderrBuffer = stderrBuffer.slice(newline + 1);
        }
        // Never log a partial line: a secret can span pipe chunks.
        if (stderrBuffer.length > 16_384) { stderrBuffer = ""; diagnosticBytes = 16_384; }
      });
      child.stderr?.on("end", () => { recordStderr(stderrBuffer); stderrBuffer = ""; });
      const stream = acpNdJsonStream(child);
      const configController = createSessionConfigController({ onConfigUpdate });
      const connection = new ClientSideConnection(() => createEdgeEverAcpClient(liveRequestId, notifyConnection, allowPermissions, onAuthStatus, authMethodId ? onAuthUrl : null, configController.handleConfigOptionsUpdate), stream);
      void connection.closed?.catch(() => {});
      const initialized = await connection.initialize(acpInitializeParams(version));
      authMethods = publicAuthMethods(initialized);
      const readCredential = async () => {
        const result = await connection.extMethod("_codebuddy.ai/getUserInfo", {});
        const token = result?.userInfo?.accessToken ?? result?.userInfo?.token;
        // The bundled CLI can restore account metadata without decrypting tokens.
        if (result?.userInfo && !(typeof token === "string" && token)) throw new Error("workbuddy_credentials_unavailable");
        return typeof token === "string" && token ? createHash("sha256").update(token).digest("hex") : null;
      };
      const hasCodeBuddyAccount = async () => {
        const result = await connection.extMethod("_codebuddy.ai/getUserInfo", {});
        const token = result?.userInfo?.accessToken ?? result?.userInfo?.token;
        return Boolean(result?.userInfo) && typeof token === "string" && token.length > 0;
      };
      if (accountCheck === "codebuddy") {
        if (!authMethodId && !(await hasCodeBuddyAccount())) throw RequestError.authRequired();
      } else if (accountCheck) await readCredential();
      if (authMethodId) {
        if (!authMethods.some((method) => method.id === authMethodId)) throw new Error("invalid_auth_method");
        authenticationPending = true;
        if (authStatusKind === "none") {
          authStatusKind = undefined;
          authStatusReceived = new Promise((resolve) => { resolveAuthStatus = resolve; });
        }
        if (workBuddyAuth) await authenticateWorkBuddy(workBuddyAuth, authMethodId, signal, { readCredential });
        else await connection.authenticate({ methodId: authMethodId });
        // A resolved authenticate call is not proof of a usable sign-in.
        if (accountCheck === "codebuddy" && !(await hasCodeBuddyAccount())) throw new Error("authentication_failed");
        authenticationPending = false;
      }
      if (authStatusKind === "none") throw RequestError.authRequired();
      const newSessionParams = sessionMeta && typeof sessionMeta === "object"
        ? { cwd, mcpServers, _meta: sessionMeta }
        : { cwd, mcpServers };
      const session = await connection.newSession(newSessionParams);
      // The extension is pushed asynchronously after initialize. Only agents
      // advertising it must answer; older ACP adapters keep their existing path.
      if (initialized?.agentCapabilities?._meta?.authStatus != null && authStatusKind === undefined) {
        let timer;
        try {
          await Promise.race([
            authStatusReceived,
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("identity_status_unavailable")), options.authStatusTimeoutMs ?? 5_500); }),
            connection.closed.then(() => { throw new Error("connection_closed"); }),
          ]);
        } finally { clearTimeout(timer); }
      }
      if (authStatusKind === "none") throw RequestError.authRequired();
      configController.attachSession({
        connection,
        sessionId: session.sessionId,
        initialConfigOptions: session?.configOptions,
        initialModels: session?.models,
      });
      if (desiredConfig) await configController.applyConfigValues(desiredConfig);
      connected = true;
      if (signal?.aborted) throw Object.assign(new Error("connection_timeout"), { code: "TIMEOUT" });
      return {
        cwd,
        child,
        connection,
        sessionId: session.sessionId,
        authMethods,
        promptCapabilities: normalizePromptCapabilities(initialized),
        get configOptions() { return configController.getConfigOptions(); },
        getConfigOptions: configController.getConfigOptions,
        setConfigOption: configController.setConfigOption,
        applyConfigValues: configController.applyConfigValues,
        stop: abort,
        authenticationRequired: () => authStatusKind === "none",
      };
    } catch (error) {
      const failure = authStatusKind === "none" && !authenticationPending ? RequestError.authRequired() : error;
      if (authMethods.length && failure && typeof failure === "object") failure.authMethods = authMethods;
      if (authenticationPending && failure && typeof failure === "object") failure.authenticationPending = true;
      await abort();
      await cleanupWorkspace(cwd);
      throw failure;
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  };
}
