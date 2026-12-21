import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

export const AGENT_SESSION_SOURCES = ["claude-code", "codex", "antigravity"];

const VALID_SOURCES = new Set(AGENT_SESSION_SOURCES);
const MAX_RAW_FILE_BYTES = 25 * 1024 * 1024;
const MAX_COMPRESSED_FILE_BYTES = 12 * 1024 * 1024;
const DEFAULT_MAX_SESSIONS = 40;
const MAX_ALLOWED_SESSIONS = 200;
const DEFAULT_MAX_MESSAGES_PER_SESSION = 40;
const MAX_ALLOWED_MESSAGES_PER_SESSION = 200;
const DEFAULT_MAX_CHARS_PER_MESSAGE = 2000;
const MAX_ALLOWED_CHARS_PER_MESSAGE = 8000;
const DEFAULT_MAX_TOTAL_CHARS = 120_000;
const MAX_ALLOWED_TOTAL_CHARS = 500_000;

const clampInteger = (value, fallback, min, max) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
};

const toIsoTimestamp = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return null;
};

export const redactSecrets = (text) => {
  if (typeof text !== "string" || !text) return "";
  return text
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
      "[REDACTED_PRIVATE_KEY]",
    )
    .replace(/\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,})\b/g, "[REDACTED]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED]")
    .replace(/\b(?:AIza[0-9A-Za-z_-]{25,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g, "[REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{16,}\.eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_JWT]")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi, "$1 [REDACTED]")
    .replace(
      /\b((?:OPENAI|ANTHROPIC|GEMINI|GOOGLE|GITHUB|CLOUDFLARE|AWS|EDGE_EVER|DATABASE|DB|AUTH|JWT|API|ACCESS|REFRESH|CLIENT|WEBHOOK)[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)\s*[:=]\s*["']?)([^\s"'\n,;]{8,})(["']?)/gi,
      "$1[REDACTED]$3",
    );
};

const cleanNoiseTags = (text, patterns) => {
  let result = text;
  for (const pattern of patterns) {
    result = result.replace(pattern, "");
  }
  return result.replace(/\n{3,}/g, "\n\n").trim();
};

const CLAUDE_NOISE_PATTERNS = [
  /<system-reminder>[\s\S]*?<\/system-reminder>/gi,
  /<local-command-caveat>[\s\S]*?<\/local-command-caveat>/gi,
  /<local-command-stdout>[\s\S]*?<\/local-command-stdout>/gi,
  /<command-name>[\s\S]*?<\/command-name>/gi,
  /<command-message>[\s\S]*?<\/command-message>/gi,
  /<command-args>[\s\S]*?<\/command-args>/gi,
];

const CODEX_NOISE_PATTERNS = [
  /<environment_context>[\s\S]*?<\/environment_context>/gi,
  /<INSTRUCTIONS>[\s\S]*?<\/INSTRUCTIONS>/gi,
  /<permissions instructions>[\s\S]*?<\/permissions instructions>/gi,
  /<collaboration_mode>[\s\S]*?<\/collaboration_mode>/gi,
  /<skills_instructions>[\s\S]*?<\/skills_instructions>/gi,
  /<turn_aborted>[\s\S]*?<\/turn_aborted>/gi,
];

const ANTIGRAVITY_METADATA_PATTERN = /<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi;
const ANTIGRAVITY_USER_REQUEST_PATTERN = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i;

const cleanAntigravityUserText = (raw) => {
  const withoutMetadata = raw.replace(ANTIGRAVITY_METADATA_PATTERN, "").trim();
  const match = withoutMetadata.match(ANTIGRAVITY_USER_REQUEST_PATTERN);
  return (match ? match[1] : withoutMetadata).replace(/\n{3,}/g, "\n\n").trim();
};

const extractTextFromContent = (content, allowedBlockTypes) => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    if (allowedBlockTypes && !allowedBlockTypes.has(block.type)) continue;
    if (typeof block.text === "string" && block.text.trim()) {
      parts.push(block.text.trim());
    }
  }
  return parts.join("\n\n");
};

const deriveTitle = (messages) => {
  const firstUser = messages.find((item) => item.role === "user" && item.text.trim());
  const source = firstUser?.text ?? messages[0]?.text ?? "";
  const firstLine = source
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, "").trim())
    .find(Boolean);
  if (!firstLine) return null;
  return firstLine.length > 96 ? `${firstLine.slice(0, 93)}...` : firstLine;
};

const isPathWithinRoot = (rootRealPath, targetRealPath) => {
  const relative = path.relative(rootRealPath, targetRealPath);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

const safeStatFile = async (rootRealPath, filePath) => {
  try {
    const linkStats = await lstat(filePath);
    if (linkStats.isSymbolicLink()) {
      const targetRealPath = await realpath(filePath);
      if (!isPathWithinRoot(rootRealPath, targetRealPath)) return null;
      const targetStats = await lstat(targetRealPath);
      return targetStats.isFile() ? { path: targetRealPath, mtimeMs: targetStats.mtimeMs, size: targetStats.size } : null;
    }
    return linkStats.isFile() ? { path: filePath, mtimeMs: linkStats.mtimeMs, size: linkStats.size } : null;
  } catch {
    return null;
  }
};

const resolveRootDir = async (dirPath) => {
  if (!dirPath) return null;
  try {
    const resolved = await realpath(dirPath);
    const stats = await lstat(resolved);
    return stats.isDirectory() ? resolved : null;
  } catch {
    return null;
  }
};

const walkJsonlFiles = async (rootRealPath, {
  maxDepth,
  allowZst = false,
  skipDirNames = new Set(),
  skipFilePrefix = null,
}) => {
  const files = [];
  const visit = async (dirPath, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = await readdir(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") && entry.name !== ".system_generated") continue;
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        if (skipDirNames.has(entry.name)) continue;
        await visit(fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      if (skipFilePrefix && entry.name.startsWith(skipFilePrefix)) continue;
      const isJsonl = entry.name.endsWith(".jsonl");
      const isZst = allowZst && entry.name.endsWith(".jsonl.zst");
      if (!isJsonl && !isZst) continue;
      const fileInfo = await safeStatFile(rootRealPath, fullPath);
      if (fileInfo) files.push(fileInfo);
    }
  };
  await visit(rootRealPath, 0);
  return files;
};

const discoverSourceRoots = (source, { homeDir, env }) => {
  if (source === "claude-code") {
    const claudeBase = typeof env.CLAUDE_CONFIG_DIR === "string" && env.CLAUDE_CONFIG_DIR.trim()
      ? env.CLAUDE_CONFIG_DIR.trim()
      : path.join(homeDir, ".claude");
    return [path.join(claudeBase, "projects")];
  }
  if (source === "codex") {
    const codexBase = typeof env.CODEX_HOME === "string" && env.CODEX_HOME.trim()
      ? env.CODEX_HOME.trim()
      : path.join(homeDir, ".codex");
    return [path.join(codexBase, "sessions"), path.join(codexBase, "archived_sessions")];
  }
  if (source === "antigravity") {
    return [path.join(homeDir, ".gemini", "antigravity", "brain")];
  }
  return [];
};

const discoverFilesForSource = async (source, { homeDir, env }) => {
  const candidateRoots = discoverSourceRoots(source, { homeDir, env });
  let primaryRoot = null;
  const files = [];

  for (const candidate of candidateRoots) {
    const rootRealPath = await resolveRootDir(candidate);
    if (!rootRealPath) continue;
    if (!primaryRoot) primaryRoot = rootRealPath;

    if (source === "claude-code") {
      const found = await walkJsonlFiles(rootRealPath, {
        maxDepth: 3,
        skipDirNames: new Set(["subagents", ".git", "node_modules"]),
        skipFilePrefix: "agent-",
      });
      files.push(...found);
    } else if (source === "codex") {
      const found = await walkJsonlFiles(rootRealPath, {
        maxDepth: 5,
        allowZst: true,
        skipDirNames: new Set([".git", "node_modules"]),
      });
      files.push(...found);
    } else if (source === "antigravity") {
      let entries = [];
      try {
        entries = await readdir(rootRealPath, { withFileTypes: true });
      } catch {
        entries = [];
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (entry.name.startsWith(".") || entry.name === "tempmediaStorage") continue;
        const transcriptPath = path.join(rootRealPath, entry.name, ".system_generated", "logs", "transcript.jsonl");
        const fileInfo = await safeStatFile(rootRealPath, transcriptPath);
        if (fileInfo) {
          files.push({ ...fileInfo, conversationId: entry.name });
        }
      }
    }
  }

  return { rootPath: primaryRoot, files };
};

const readJsonlText = async (fileInfo, warnings) => {
  const isZst = fileInfo.path.endsWith(".jsonl.zst");
  const sizeLimit = isZst ? MAX_COMPRESSED_FILE_BYTES : MAX_RAW_FILE_BYTES;
  if (fileInfo.size > sizeLimit) {
    warnings.push(`Skipped oversized session file (${Math.round(fileInfo.size / (1024 * 1024))} MiB): ${path.basename(fileInfo.path)}`);
    return null;
  }
  if (!isZst) {
    return readFile(fileInfo.path, "utf8");
  }
  if (typeof zlib.zstdDecompressSync !== "function") {
    warnings.push(`Skipped zstd-compressed session file (runtime lacks zstd support): ${path.basename(fileInfo.path)}`);
    return null;
  }
  try {
    const compressed = await readFile(fileInfo.path);
    const decompressed = zlib.zstdDecompressSync(compressed, { maxOutputLength: MAX_RAW_FILE_BYTES });
    return decompressed.toString("utf8");
  } catch {
    warnings.push(`Skipped unreadable compressed session file: ${path.basename(fileInfo.path)}`);
    return null;
  }
};

export const parseClaudeCodeJsonl = (rawText, fileInfo) => {
  const messages = [];
  let sessionId = path.basename(fileInfo.path, ".jsonl");
  let workspacePath = null;
  let startedAt = null;
  let latestAt = null;

  for (const line of rawText.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    if (entry.isSidechain === true || entry.isMeta === true) continue;

    if (typeof entry.sessionId === "string" && entry.sessionId.trim()) {
      sessionId = entry.sessionId.trim();
    }
    if (!workspacePath && typeof entry.cwd === "string" && entry.cwd.trim()) {
      workspacePath = entry.cwd.trim();
    }
    const timestamp = toIsoTimestamp(entry.timestamp);
    if (timestamp) {
      if (!startedAt || timestamp < startedAt) startedAt = timestamp;
      if (!latestAt || timestamp > latestAt) latestAt = timestamp;
    }

    const role = entry.type === "user" || entry.message?.role === "user"
      ? "user"
      : entry.type === "assistant" || entry.message?.role === "assistant"
        ? "assistant"
        : null;
    if (!role) continue;

    const rawContent = entry.message?.content ?? entry.content;
    const text = extractTextFromContent(rawContent, new Set(["text"]));
    const cleaned = cleanNoiseTags(text, CLAUDE_NOISE_PATTERNS);
    if (!cleaned) continue;

    messages.push({ role, text: cleaned, timestamp });
  }

  return {
    source: "claude-code",
    sessionId,
    workspacePath,
    startedAt,
    updatedAt: latestAt ?? new Date(fileInfo.mtimeMs).toISOString(),
    messages,
  };
};

export const parseCodexJsonl = (rawText, fileInfo) => {
  const responseMessages = [];
  const legacyMessages = [];
  let sessionId = path.basename(fileInfo.path).replace(/\.jsonl(?:\.zst)?$/, "");
  let workspacePath = null;
  let startedAt = null;
  let latestAt = null;

  let pendingCommentary = null;
  let sawFinalAnswerInTurn = false;

  const flushPendingCommentary = () => {
    if (pendingCommentary && !sawFinalAnswerInTurn) {
      responseMessages.push(pendingCommentary);
    }
    pendingCommentary = null;
    sawFinalAnswerInTurn = false;
  };

  for (const line of rawText.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry || typeof entry !== "object") continue;

    const timestamp = toIsoTimestamp(entry.timestamp);
    if (timestamp) {
      if (!startedAt || timestamp < startedAt) startedAt = timestamp;
      if (!latestAt || timestamp > latestAt) latestAt = timestamp;
    }

    const payload = entry.payload;
    if (entry.type === "session_meta" && payload && typeof payload === "object") {
      if (typeof payload.session_id === "string" && payload.session_id.trim()) {
        sessionId = payload.session_id.trim();
      } else if (typeof payload.id === "string" && payload.id.trim()) {
        sessionId = payload.id.trim();
      }
      if (!workspacePath && typeof payload.cwd === "string" && payload.cwd.trim()) {
        workspacePath = payload.cwd.trim();
      }
      const metaTs = toIsoTimestamp(payload.timestamp);
      if (metaTs && (!startedAt || metaTs < startedAt)) startedAt = metaTs;
      continue;
    }

    if (entry.type === "turn_context" && payload && typeof payload === "object") {
      if (!workspacePath && typeof payload.cwd === "string" && payload.cwd.trim()) {
        workspacePath = payload.cwd.trim();
      }
      continue;
    }

    if (entry.type === "response_item" && payload && typeof payload === "object" && payload.type === "message") {
      const role = payload.role === "user" || payload.role === "assistant" ? payload.role : null;
      if (!role) continue;
      const rawTextValue = extractTextFromContent(payload.content, new Set(["input_text", "output_text", "text"]));
      let cleaned = cleanNoiseTags(rawTextValue, CODEX_NOISE_PATTERNS);
      if (role === "user" && /^#\s*AGENTS\.md instructions for\b/i.test(cleaned)) {
        continue;
      }
      if (!cleaned) continue;

      if (role === "user") {
        flushPendingCommentary();
        responseMessages.push({ role: "user", text: cleaned, timestamp });
      } else if (payload.phase === "commentary") {
        pendingCommentary = { role: "assistant", text: cleaned, timestamp };
      } else {
        sawFinalAnswerInTurn = true;
        pendingCommentary = null;
        responseMessages.push({ role: "assistant", text: cleaned, timestamp });
      }
      continue;
    }

    if (entry.type === "event_msg" && payload && typeof payload === "object") {
      if (payload.type === "user_message" && typeof payload.message === "string") {
        const cleaned = cleanNoiseTags(payload.message, CODEX_NOISE_PATTERNS);
        if (cleaned) legacyMessages.push({ role: "user", text: cleaned, timestamp });
      } else if (payload.type === "agent_message" && typeof payload.message === "string" && payload.message.trim()) {
        legacyMessages.push({ role: "assistant", text: payload.message.trim(), timestamp });
      } else if (payload.type === "task_complete" && typeof payload.last_agent_message === "string" && payload.last_agent_message.trim()) {
        legacyMessages.push({ role: "assistant", text: payload.last_agent_message.trim(), timestamp });
      }
    }
  }

  flushPendingCommentary();

  return {
    source: "codex",
    sessionId,
    workspacePath,
    startedAt,
    updatedAt: latestAt ?? new Date(fileInfo.mtimeMs).toISOString(),
    messages: responseMessages.length > 0 ? responseMessages : legacyMessages,
  };
};

export const parseAntigravityJsonl = (rawText, fileInfo) => {
  const messages = [];
  const sessionId = fileInfo.conversationId || path.basename(path.dirname(path.dirname(path.dirname(fileInfo.path))));
  let startedAt = null;
  let latestAt = null;

  for (const line of rawText.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry || typeof entry !== "object") continue;

    const timestamp = toIsoTimestamp(entry.created_at ?? entry.timestamp);
    if (timestamp) {
      if (!startedAt || timestamp < startedAt) startedAt = timestamp;
      if (!latestAt || timestamp > latestAt) latestAt = timestamp;
    }

    if (entry.type === "USER_INPUT" && typeof entry.content === "string") {
      const cleaned = cleanAntigravityUserText(entry.content);
      if (cleaned) messages.push({ role: "user", text: cleaned, timestamp });
    } else if (entry.type === "PLANNER_RESPONSE" && typeof entry.content === "string" && entry.content.trim()) {
      messages.push({ role: "assistant", text: entry.content.trim(), timestamp });
    }
  }

  return {
    source: "antigravity",
    sessionId,
    workspacePath: null,
    startedAt,
    updatedAt: latestAt ?? new Date(fileInfo.mtimeMs).toISOString(),
    messages,
  };
};

export const normalizeAgentSessionScanInput = (input) => {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const requestedSources = Array.isArray(raw.sources)
    ? [...new Set(raw.sources.filter((item) => typeof item === "string" && VALID_SOURCES.has(item)))]
    : [...AGENT_SESSION_SOURCES];

  let sinceMs = null;
  if (typeof raw.since === "string" && raw.since.trim()) {
    const parsed = Date.parse(raw.since);
    if (Number.isNaN(parsed)) {
      throw new Error("Invalid `since` timestamp for agent session scan.");
    }
    sinceMs = parsed;
  }

  return {
    sources: requestedSources,
    sinceMs,
    maxSessions: clampInteger(raw.maxSessions, DEFAULT_MAX_SESSIONS, 1, MAX_ALLOWED_SESSIONS),
    maxMessagesPerSession: clampInteger(
      raw.maxMessagesPerSession,
      DEFAULT_MAX_MESSAGES_PER_SESSION,
      1,
      MAX_ALLOWED_MESSAGES_PER_SESSION,
    ),
    maxCharsPerMessage: clampInteger(
      raw.maxCharsPerMessage,
      DEFAULT_MAX_CHARS_PER_MESSAGE,
      100,
      MAX_ALLOWED_CHARS_PER_MESSAGE,
    ),
    maxTotalChars: clampInteger(
      raw.maxTotalChars,
      DEFAULT_MAX_TOTAL_CHARS,
      2000,
      MAX_ALLOWED_TOTAL_CHARS,
    ),
  };
};

export const createAgentSessionScanner = ({
  homeDir = os.homedir(),
  env = process.env,
  now = () => new Date(),
  writeDiagnostic = null,
} = {}) => {
  const listSources = async () => {
    const statuses = [];
    for (const source of AGENT_SESSION_SOURCES) {
      const { rootPath, files } = await discoverFilesForSource(source, { homeDir, env });
      let latestMs = null;
      for (const file of files) {
        if (latestMs === null || file.mtimeMs > latestMs) latestMs = file.mtimeMs;
      }
      statuses.push({
        source,
        available: rootPath !== null,
        rootPath,
        sessionCount: files.length,
        latestUpdatedAt: latestMs === null ? null : new Date(latestMs).toISOString(),
      });
    }
    return statuses;
  };

  const scan = async (input = {}) => {
    const options = normalizeAgentSessionScanInput(input);
    const scannedAt = now().toISOString();
    const warnings = [];
    const candidates = [];

    for (const source of options.sources) {
      const { files } = await discoverFilesForSource(source, { homeDir, env });
      for (const file of files) {
        if (options.sinceMs !== null && file.mtimeMs < options.sinceMs) continue;
        candidates.push({ source, file });
      }
    }

    // Prioritize most recently updated sessions first so caps never drop fresh work.
    candidates.sort((left, right) => right.file.mtimeMs - left.file.mtimeMs);

    const sessions = [];
    let skippedCount = 0;
    let totalChars = 0;
    let truncated = false;

    for (const candidate of candidates) {
      if (sessions.length >= options.maxSessions || totalChars >= options.maxTotalChars) {
        truncated = true;
        break;
      }

      let rawText;
      try {
        rawText = await readJsonlText(candidate.file, warnings);
      } catch (error) {
        skippedCount += 1;
        void writeDiagnostic?.("agent-sessions.read-failed", {
          source: candidate.source,
          message: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
      if (rawText === null) {
        skippedCount += 1;
        continue;
      }

      let parsed;
      if (candidate.source === "claude-code") {
        parsed = parseClaudeCodeJsonl(rawText, candidate.file);
      } else if (candidate.source === "codex") {
        parsed = parseCodexJsonl(rawText, candidate.file);
      } else {
        parsed = parseAntigravityJsonl(rawText, candidate.file);
      }

      const fullMessages = parsed.messages;
      if (fullMessages.length === 0) {
        skippedCount += 1;
        continue;
      }

      const filteredMessages = options.sinceMs === null
        ? fullMessages
        : fullMessages.filter((message) => {
            if (!message.timestamp) return true;
            const ts = Date.parse(message.timestamp);
            return Number.isNaN(ts) || ts > options.sinceMs;
          });

      if (filteredMessages.length === 0) {
        skippedCount += 1;
        continue;
      }

      let sessionTruncated = false;
      let keptMessages = filteredMessages;
      if (keptMessages.length > options.maxMessagesPerSession) {
        keptMessages = keptMessages.slice(-options.maxMessagesPerSession);
        sessionTruncated = true;
      }

      const sanitizedMessages = [];
      for (const message of keptMessages) {
        const redacted = redactSecrets(message.text);
        if (!redacted) continue;
        let bounded = redacted;
        if (bounded.length > options.maxCharsPerMessage) {
          bounded = `${bounded.slice(0, options.maxCharsPerMessage - 3)}...`;
          sessionTruncated = true;
        }
        if (totalChars + bounded.length > options.maxTotalChars) {
          const remaining = options.maxTotalChars - totalChars;
          if (remaining >= 120) {
            sanitizedMessages.push({
              role: message.role,
              text: `${bounded.slice(0, remaining - 3)}...`,
              timestamp: message.timestamp,
            });
            totalChars = options.maxTotalChars;
          }
          sessionTruncated = true;
          truncated = true;
          break;
        }
        sanitizedMessages.push({
          role: message.role,
          text: bounded,
          timestamp: message.timestamp,
        });
        totalChars += bounded.length;
      }

      if (sanitizedMessages.length === 0) {
        skippedCount += 1;
        continue;
      }

      const rawTitle = deriveTitle(fullMessages);
      sessions.push({
        source: parsed.source,
        sessionId: parsed.sessionId,
        title: rawTitle ? redactSecrets(rawTitle) : null,
        workspacePath: parsed.workspacePath,
        startedAt: parsed.startedAt,
        updatedAt: parsed.updatedAt,
        messageCount: filteredMessages.length,
        truncated: sessionTruncated,
        messages: sanitizedMessages,
      });
    }

    return {
      scannedAt,
      sessions,
      skippedCount,
      truncated,
      warnings,
    };
  };

  return {
    listSources,
    scan,
  };
};
