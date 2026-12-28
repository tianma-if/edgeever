import path from "node:path";
import zlib from "node:zlib";

const ZSTD_MAGIC = 0xFD2FB528;
const ZSTD_SKIPPABLE_MIN = 0x184D2A50;
const ZSTD_SKIPPABLE_MAX = 0x184D2A5F;
const MAX_SQLITE_DB_BYTES = 256 * 1024 * 1024;

const HERMES_REVIEW_HARNESS_PREFIXES = [
  "Review the conversation above and update the skill library",
  "Review the conversation above and consider saving to memory",
];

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

const toEpochMs = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
};

/**
 * Scans an RFC 8878 Zstandard byte stream (including concatenated independent
 * frames used by DeepSeek Harness `.jsonl.zstd` logs) into frame ranges.
 * Returns complete frames and stops cleanly if EOF interrupts a trailing frame.
 */
export const scanZstdFrames = (buffer) => {
  const frames = [];
  let offset = 0;

  while (offset < buffer.length) {
    const start = offset;
    if (buffer.length - offset < 4) return { frames, tornStart: start };
    const magic = buffer.readUInt32LE(offset);
    offset += 4;

    if (magic >= ZSTD_SKIPPABLE_MIN && magic <= ZSTD_SKIPPABLE_MAX) {
      if (buffer.length - offset < 4) return { frames, tornStart: start };
      const frameSize = buffer.readUInt32LE(offset);
      offset += 4;
      if (buffer.length - offset < frameSize) return { frames, tornStart: start };
      offset += frameSize;
      continue;
    }

    if (magic !== ZSTD_MAGIC) {
      throw new Error(`Invalid Zstandard frame magic at byte ${start}`);
    }

    if (offset === buffer.length) return { frames, tornStart: start };
    const descriptor = buffer.readUInt8(offset);
    offset += 1;
    if ((descriptor & 0x18) !== 0) {
      throw new Error(`Reserved Zstandard frame-header bit at byte ${offset - 1}`);
    }

    const contentSizeFlag = descriptor >>> 6;
    const singleSegment = (descriptor & 0x20) !== 0;
    const checksum = (descriptor & 0x04) !== 0;
    const dictionaryFlag = descriptor & 0x03;
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag;
    const contentSizeBytes = contentSizeFlag === 0
      ? (singleSegment ? 1 : 0)
      : 1 << contentSizeFlag;
    const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes;
    if (buffer.length - offset < remainingHeaderBytes) return { frames, tornStart: start };
    offset += remainingHeaderBytes;

    for (;;) {
      if (buffer.length - offset < 3) return { frames, tornStart: start };
      const blockHeader = buffer.readUIntLE(offset, 3);
      offset += 3;
      const lastBlock = (blockHeader & 1) !== 0;
      const blockType = (blockHeader >>> 1) & 0x03;
      const blockSize = blockHeader >>> 3;
      if (blockType === 0x03) {
        throw new Error(`Reserved Zstandard block type at byte ${offset - 3}`);
      }
      const payloadBytes = blockType === 0x01 ? 1 : blockSize;
      if (buffer.length - offset < payloadBytes) return { frames, tornStart: start };
      offset += payloadBytes;
      if (lastBlock) break;
    }

    if (checksum) {
      if (buffer.length - offset < 4) return { frames, tornStart: start };
      offset += 4;
    }
    frames.push({ start, end: offset });
  }

  return { frames };
};

/**
 * Decompresses single-frame or concatenated multi-frame Zstandard payloads
 * while enforcing an overall uncompressed byte cap.
 */
export const decompressZstdConcat = (compressed, maxOutputBytes) => {
  if (typeof zlib.zstdDecompressSync !== "function") {
    throw new Error("Runtime lacks Zstandard decompression support");
  }
  const { frames } = scanZstdFrames(compressed);
  if (frames.length === 0) {
    return Buffer.alloc(0);
  }
  if (frames.length === 1 && frames[0].start === 0 && frames[0].end === compressed.length) {
    return zlib.zstdDecompressSync(compressed, { maxOutputLength: maxOutputBytes });
  }

  const chunks = [];
  let totalBytes = 0;
  for (const frame of frames) {
    const remaining = maxOutputBytes - totalBytes;
    if (remaining <= 0) {
      throw new Error("Decompressed Zstandard stream exceeded size limit");
    }
    const slice = compressed.subarray(frame.start, frame.end);
    const decoded = zlib.zstdDecompressSync(slice, { maxOutputLength: remaining });
    chunks.push(decoded);
    totalBytes += decoded.length;
  }
  return Buffer.concat(chunks, totalBytes);
};

let sqliteBackendPromise = null;

const loadSqliteBackend = async () => {
  if (!sqliteBackendPromise) {
    sqliteBackendPromise = (async () => {
      try {
        const mod = await import("node:sqlite");
        if (typeof mod?.DatabaseSync === "function") {
          return {
            openReadOnly: (dbPath) => new mod.DatabaseSync(dbPath, { readOnly: true }),
          };
        }
      } catch {
        // Fall back to bun:sqlite when executed under Bun tests.
      }
      try {
        const mod = await import("bun:sqlite");
        if (typeof mod?.Database === "function") {
          return {
            openReadOnly: (dbPath) => new mod.Database(dbPath, { readonly: true }),
          };
        }
      } catch {
        // No built-in SQLite backend available in this runtime.
      }
      return null;
    })();
  }
  return sqliteBackendPromise;
};

const getTableColumns = (db, tableName) => {
  try {
    const rows = db.prepare(`PRAGMA table_info(${tableName})`).all();
    return new Set(rows.map((row) => String(row.name)));
  } catch {
    return new Set();
  }
};

const extractHermesMessageText = (rawContent) => {
  if (typeof rawContent !== "string") return "";
  const trimmed = rawContent.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const parts = [];
        for (const block of parsed) {
          if (typeof block === "string" && block.trim()) {
            parts.push(block.trim());
          } else if (block && typeof block === "object") {
            const type = typeof block.type === "string" ? block.type : "text";
            if ((type === "text" || type === "input_text" || type === "output_text") && typeof block.text === "string" && block.text.trim()) {
              parts.push(block.text.trim());
            }
          }
        }
        return parts.join("\n\n").trim();
      }
    } catch {
      // Plain text that happens to start with "[".
    }
  }
  return trimmed;
};

const isHermesBackgroundReviewPrompt = (role, text) => {
  if (role !== "user") return false;
  const head = text.trimStart();
  return HERMES_REVIEW_HARNESS_PREFIXES.some((prefix) => head.startsWith(prefix));
};

const stripHermesReviewHarness = (messages) => {
  const result = [];
  let skipNextAssistant = false;
  for (const msg of messages) {
    if (isHermesBackgroundReviewPrompt(msg.role, msg.text)) {
      skipNextAssistant = true;
      continue;
    }
    if (skipNextAssistant) {
      skipNextAssistant = false;
      if (msg.role === "assistant") continue;
    }
    result.push(msg);
  }
  return result;
};

/**
 * Computes metadata-only status (session count + latest activity timestamp)
 * across one or more Hermes Agent `state.db` files.
 */
export const inspectHermesSqliteStatus = async (dbFiles) => {
  const backend = await loadSqliteBackend();
  if (!backend) {
    return { sessionCount: 0, latestMs: null };
  }

  let sessionCount = 0;
  let latestMs = null;

  for (const dbFile of dbFiles) {
    if (dbFile.size > MAX_SQLITE_DB_BYTES) continue;
    let db;
    try {
      db = backend.openReadOnly(dbFile.path);
      const sessionCols = getTableColumns(db, "sessions");
      const messageCols = getTableColumns(db, "messages");
      if (!sessionCols.has("id") || !messageCols.has("session_id") || !messageCols.has("role")) {
        continue;
      }
      const archivedClause = sessionCols.has("archived") ? "COALESCE(s.archived, 0) = 0" : "1 = 1";
      const activeClause = messageCols.has("active") ? "AND COALESCE(m.active, 1) = 1" : "";
      const endedExpr = sessionCols.has("ended_at") ? "s.ended_at" : "NULL";
      const startedExpr = sessionCols.has("started_at") ? "s.started_at" : "NULL";
      const tsExpr = messageCols.has("timestamp") ? "MAX(m.timestamp)" : "NULL";

      const row = db.prepare(`
        SELECT
          COUNT(*) AS session_count,
          MAX(activity_ts) AS latest_ts
        FROM (
          SELECT
            s.id,
            COALESCE(${tsExpr}, ${endedExpr}, ${startedExpr}) AS activity_ts
          FROM sessions s
          INNER JOIN messages m
            ON m.session_id = s.id
            AND m.role IN ('user', 'assistant')
            ${activeClause}
          WHERE ${archivedClause}
          GROUP BY s.id
        )
      `).get();

      const count = Number(row?.session_count ?? 0);
      if (Number.isFinite(count) && count > 0) {
        sessionCount += count;
      }
      const ms = toEpochMs(row?.latest_ts ?? null);
      if (ms !== null && (latestMs === null || ms > latestMs)) {
        latestMs = ms;
      }
    } catch {
      // Ignore unreadable/corrupt DB during metadata discovery.
    } finally {
      try {
        db?.close();
      } catch {
        // Ignore close error.
      }
    }
  }

  return { sessionCount, latestMs };
};

/**
 * Reads Hermes Agent sessions and messages read-only from discovered `state.db`
 * files (default profile + named profiles).
 */
export const readHermesSqliteSessions = async (dbFiles, { sinceMs, maxSessions, warnings, writeDiagnostic }) => {
  if (dbFiles.length === 0) return [];
  const backend = await loadSqliteBackend();
  if (!backend) {
    warnings.push("Skipped Hermes Agent state.db (runtime lacks built-in SQLite support).");
    return [];
  }

  const parsedSessions = [];

  for (const dbFile of dbFiles) {
    if (dbFile.size > MAX_SQLITE_DB_BYTES) {
      warnings.push(
        `Skipped oversized Hermes Agent database (${Math.round(dbFile.size / (1024 * 1024))} MiB): ${path.basename(dbFile.path)}`,
      );
      continue;
    }

    let db;
    try {
      db = backend.openReadOnly(dbFile.path);
      const sessionCols = getTableColumns(db, "sessions");
      const messageCols = getTableColumns(db, "messages");
      if (!sessionCols.has("id") || !messageCols.has("session_id") || !messageCols.has("role") || !messageCols.has("content")) {
        continue;
      }

      const archivedClause = sessionCols.has("archived") ? "COALESCE(s.archived, 0) = 0" : "1 = 1";
      const activeClause = messageCols.has("active") ? "AND COALESCE(m.active, 1) = 1" : "";
      const selectTitle = sessionCols.has("title") ? "s.title" : "NULL AS title";
      const selectDisplayName = sessionCols.has("display_name") ? "s.display_name" : "NULL AS display_name";
      const selectCwd = sessionCols.has("cwd") ? "s.cwd" : "NULL AS cwd";
      const selectRepoRoot = sessionCols.has("git_repo_root") ? "s.git_repo_root" : "NULL AS git_repo_root";
      const selectStartedAt = sessionCols.has("started_at") ? "s.started_at" : "NULL AS started_at";
      const selectEndedAt = sessionCols.has("ended_at") ? "s.ended_at" : "NULL AS ended_at";
      const selectMsgTs = messageCols.has("timestamp") ? "MAX(m.timestamp)" : "NULL";

      const sessionRows = db.prepare(`
        SELECT
          s.id,
          ${selectTitle},
          ${selectDisplayName},
          ${selectCwd},
          ${selectRepoRoot},
          ${selectStartedAt},
          ${selectEndedAt},
          ${selectMsgTs} AS max_msg_ts
        FROM sessions s
        INNER JOIN messages m
          ON m.session_id = s.id
          AND m.role IN ('user', 'assistant')
          ${activeClause}
        WHERE ${archivedClause}
        GROUP BY s.id
        ORDER BY COALESCE(${selectMsgTs}, ${sessionCols.has("ended_at") ? "s.ended_at" : "NULL"}, ${sessionCols.has("started_at") ? "s.started_at" : "NULL"}) DESC
        LIMIT ?
      `).all(maxSessions);

      const messageStmt = db.prepare(`
        SELECT m.role, m.content, ${messageCols.has("timestamp") ? "m.timestamp" : "NULL AS timestamp"}
        FROM messages m
        WHERE m.session_id = ?
          AND m.role IN ('user', 'assistant')
          ${activeClause}
        ORDER BY ${messageCols.has("id") ? "m.id" : "m.rowid"} ASC
      `);

      for (const row of sessionRows) {
        const activityMs = toEpochMs(row.max_msg_ts)
          ?? toEpochMs(row.ended_at)
          ?? toEpochMs(row.started_at)
          ?? dbFile.mtimeMs;
        if (sinceMs !== null && activityMs < sinceMs) continue;

        const msgRows = messageStmt.all(row.id);
        const rawMessages = [];
        let startedAt = toIsoTimestamp(row.started_at);
        let latestAt = toIsoTimestamp(row.max_msg_ts ?? row.ended_at);

        for (const msgRow of msgRows) {
          const role = msgRow.role === "user" || msgRow.role === "assistant" ? msgRow.role : null;
          if (!role) continue;
          const text = extractHermesMessageText(msgRow.content);
          if (!text) continue;
          const timestamp = toIsoTimestamp(msgRow.timestamp);
          if (timestamp) {
            if (!startedAt || timestamp < startedAt) startedAt = timestamp;
            if (!latestAt || timestamp > latestAt) latestAt = timestamp;
          }
          rawMessages.push({ role, text, timestamp });
        }

        const messages = stripHermesReviewHarness(rawMessages);
        if (messages.length === 0) continue;

        const profilePrefix = dbFile.profileName && dbFile.profileName !== "default"
          ? `${dbFile.profileName}:`
          : "";
        const title = (typeof row.display_name === "string" && row.display_name.trim())
          ? row.display_name.trim()
          : (typeof row.title === "string" && row.title.trim())
            ? row.title.trim()
            : null;
        const workspacePath = (typeof row.cwd === "string" && row.cwd.trim())
          ? row.cwd.trim()
          : (typeof row.git_repo_root === "string" && row.git_repo_root.trim())
            ? row.git_repo_root.trim()
            : null;

        parsedSessions.push({
          source: "hermes-agent",
          sessionId: `${profilePrefix}${row.id}`,
          title,
          workspacePath,
          startedAt,
          updatedAt: latestAt ?? new Date(activityMs).toISOString(),
          updatedMs: activityMs,
          messages,
        });
      }
    } catch (error) {
      warnings.push(`Skipped unreadable Hermes Agent database: ${path.basename(dbFile.path)}`);
      void writeDiagnostic?.("agent-sessions.hermes-read-failed", {
        path: dbFile.path,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      try {
        db?.close();
      } catch {
        // Ignore close error.
      }
    }
  }

  return parsedSessions;
};
