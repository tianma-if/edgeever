import { acquireMaintenanceLease, releaseMaintenanceLease } from "./maintenance-lease";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";

export const SEARCH_SEGMENTATION_VERSION = 1;
export const SEARCH_BACKFILL_LEASE_NAME = "search-segmentation-backfill";
export const SEARCH_BACKFILL_DEFAULT_LIMIT = 25;
const SEARCH_BACKFILL_LEASE_MS = 30_000;

const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const CJK_RUN_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu;
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
const CHUNK_RE = /[\p{L}\p{N}_]+/gu;
const CJK_OR_NON_CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu;

const zhWordSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("zh", { granularity: "word" })
  : null;

const segmentWords = (text: string): string[] => {
  if (!zhWordSegmenter) return text.match(CHUNK_RE) ?? [];
  const words: string[] = [];
  for (const part of zhWordSegmenter.segment(text)) {
    if (!part.isWordLike) continue;
    if (!WORD_CHAR_RE.test(part.segment)) continue;
    words.push(part.segment);
  }
  return words;
};

/**
 * Tokenizes note text for FTS5 indexing using `Intl.Segmenter("zh", { granularity: "word" })`
 * supplemented by CJK 2-grams within contiguous CJK runs so compound or split words remain searchable.
 */
export const segmentSearchText = (input: string | null | undefined): string => {
  if (!input) return "";
  const tokens = segmentWords(input);
  const emittedTwoCharCjk = new Set(
    tokens.filter((token) => CJK_CHAR_RE.test(token) && Array.from(token).length === 2),
  );

  for (const match of input.matchAll(CJK_RUN_RE)) {
    const chars = Array.from(match[0]);
    for (let i = 0; i < chars.length - 1; i++) {
      const bigram = chars[i] + chars[i + 1];
      if (!emittedTwoCharCjk.has(bigram)) {
        tokens.push(bigram);
      }
    }
  }

  return tokens.join(" ");
};

export type SearchQueryGroup = {
  strictTokens: string[];
  relaxedTokens: string[];
  isPrefix: boolean;
};

export type MemoSearchQueryPlan = {
  strict: string;
  relaxed: string;
  groups: SearchQueryGroup[];
  highlightTerms: string[];
  coverageTerms: string[];
};

const quoteFtsToken = (token: string) => `"${token}"`;

const segmentCjkQueryRun = (part: string) => {
  const chars = Array.from(part);
  if (chars.length <= 1) {
    return {
      strictTokens: [part],
      relaxedTokens: [part],
      highlights: [part],
    };
  }

  const segs = segmentWords(part);
  const segSpans: Array<{ text: string; start: number; len: number }> = [];
  let cursor = 0;
  for (const seg of segs) {
    const len = Array.from(seg).length;
    segSpans.push({ text: seg, start: cursor, len });
    cursor += len;
  }

  const multiSegStarts = new Set(segSpans.filter((s) => s.len >= 2).map((s) => s.start));
  const covered = Array.from({ length: chars.length }, () => false);
  const strictTokens: string[] = [];

  for (const span of segSpans) {
    if (span.len >= 2) {
      strictTokens.push(span.text);
      for (let offset = 0; offset < span.len; offset++) {
        covered[span.start + offset] = true;
      }
    }
  }

  for (let i = 0; i < chars.length; i++) {
    if (covered[i]) continue;
    // Prefer binding a trailing 1-char suffix to its preceding char when a new multi-char word follows.
    if (i > 0 && (i + 1 >= chars.length || multiSegStarts.has(i + 1))) {
      strictTokens.push(chars[i - 1] + chars[i]);
      covered[i] = true;
    } else if (i + 1 < chars.length) {
      strictTokens.push(chars[i] + chars[i + 1]);
      covered[i] = true;
      covered[i + 1] = true;
    } else if (i > 0) {
      strictTokens.push(chars[i - 1] + chars[i]);
      covered[i] = true;
    }
  }

  const uniqStrict = [...new Set(strictTokens)];
  const relaxedTokens = [...new Set([...uniqStrict, ...segs])];
  const highlights = [part, ...segSpans.filter((s) => s.len >= 2).map((s) => s.text)];
  return { strictTokens: uniqStrict, relaxedTokens, highlights };
};

/**
 * Builds strict (all-term AND) and relaxed (partial-term OR / prefix) FTS5 queries
 * plus highlight/coverage terms for Chinese-segmented and Latin/alphanumeric queries.
 */
export const buildMemoSearchQuery = (rawQuery: string): MemoSearchQueryPlan => {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { strict: "", relaxed: "", groups: [], highlightTerms: [], coverageTerms: [] };
  }

  // Single CJK character queries rely on bounded LIKE so substring hits (e.g. "茶" in "绿茶") succeed.
  const trimmedChars = Array.from(trimmed);
  if (trimmedChars.length === 1 && CJK_CHAR_RE.test(trimmedChars[0])) {
    return {
      strict: "",
      relaxed: "",
      groups: [],
      highlightTerms: [trimmed],
      coverageTerms: [trimmed.toLowerCase()],
    };
  }

  const groups: SearchQueryGroup[] = [];
  const highlightTerms: string[] = [];
  const coverageTerms: string[] = [];
  const chunks = trimmed.match(CHUNK_RE) ?? [];

  for (const chunk of chunks.slice(0, 8)) {
    const parts = chunk.match(CJK_OR_NON_CJK_RE) ?? [];
    for (const part of parts) {
      if (CJK_CHAR_RE.test(part)) {
        const parsed = segmentCjkQueryRun(part);
        groups.push({
          strictTokens: parsed.strictTokens,
          relaxedTokens: parsed.relaxedTokens,
          isPrefix: false,
        });
        highlightTerms.push(...parsed.highlights);
        coverageTerms.push(...parsed.strictTokens.map((token) => token.toLowerCase()));
      } else {
        groups.push({
          strictTokens: [part],
          relaxedTokens: [part],
          isPrefix: Array.from(part).length >= 2,
        });
        highlightTerms.push(part);
        coverageTerms.push(part.toLowerCase());
      }
      if (groups.length >= 8) break;
    }
    if (groups.length >= 8) break;
  }

  const strictTokens = [...new Set(groups.flatMap((group) => group.strictTokens))].slice(0, 16);
  const strict = strictTokens.map(quoteFtsToken).join(" ");

  let relaxed = "";
  if (groups.length === 1) {
    const only = groups[0];
    if (only.isPrefix) {
      relaxed = `${quoteFtsToken(only.strictTokens[0])}*`;
    } else if (only.relaxedTokens.length > 1) {
      relaxed = [...new Set(only.relaxedTokens)].slice(0, 16).map(quoteFtsToken).join(" OR ");
    } else if (only.strictTokens.length === 1) {
      relaxed = quoteFtsToken(only.strictTokens[0]);
    }
  } else if (groups.length > 1) {
    const clauses = groups.map((group) => {
      if (group.isPrefix) return `${quoteFtsToken(group.strictTokens[0])}*`;
      if (group.strictTokens.length === 1) return quoteFtsToken(group.strictTokens[0]);
      return `(${group.strictTokens.map(quoteFtsToken).join(" ")})`;
    });
    relaxed = [...new Set(clauses)].join(" OR ");
  }

  return {
    strict,
    relaxed,
    groups,
    highlightTerms: [...new Set(highlightTerms)],
    coverageTerms: [...new Set(coverageTerms)].slice(0, 12),
  };
};

export const upsertMemoSearchDocumentStatement = (
  database: DatabaseAdapter,
  memoId: string,
  title: string | null,
  contentText: string,
  tags: string,
): PreparedStatementAdapter => database.prepare(
  `INSERT INTO memo_search_documents (
     memo_id, title, content_text, tags,
     segmented_version, segmented_title, segmented_content_text, segmented_tags
   )
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(memo_id) DO UPDATE SET
     title = excluded.title,
     content_text = excluded.content_text,
     tags = excluded.tags,
     segmented_version = excluded.segmented_version,
     segmented_title = excluded.segmented_title,
     segmented_content_text = excluded.segmented_content_text,
     segmented_tags = excluded.segmented_tags`,
).bind(
  memoId,
  title,
  contentText,
  tags,
  SEARCH_SEGMENTATION_VERSION,
  segmentSearchText(title),
  segmentSearchText(contentText),
  segmentSearchText(tags),
);

export const deleteMemoSearchDocumentsStatement = (
  database: DatabaseAdapter,
  memoIds: string[],
): PreparedStatementAdapter => {
  const placeholders = memoIds.map(() => "?").join(", ");
  return database.prepare(
    `DELETE FROM memo_search_documents WHERE memo_id IN (${placeholders})`,
  ).bind(...memoIds);
};

export type SearchBackfillResult = {
  processed: number;
  remaining: boolean;
  skippedByLease?: boolean;
};

/**
 * Incrementally backfills legacy `segmented_version = 0` rows in bounded batches
 * guarded by a shared `maintenance_leases` row so remote D1 stays within limits.
 */
export const backfillSearchDocumentsBatch = async (
  db: DatabaseAdapter,
  options: { limit?: number; leaseMs?: number } = {},
): Promise<SearchBackfillResult> => {
  const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? SEARCH_BACKFILL_DEFAULT_LIMIT)));
  const leaseMs = options.leaseMs ?? SEARCH_BACKFILL_LEASE_MS;

  const hasPending = await db.prepare(
    `SELECT 1 AS pending FROM memo_search_documents WHERE segmented_version = 0 LIMIT 1`,
  ).first<{ pending: number }>();
  if (!hasPending) {
    return { processed: 0, remaining: false };
  }

  const leaseOwnerId = await acquireMaintenanceLease(db, SEARCH_BACKFILL_LEASE_NAME, leaseMs);
  if (!leaseOwnerId) {
    return { processed: 0, remaining: true, skippedByLease: true };
  }

  try {
    const rows = await db.prepare(
      `SELECT id, memo_id, title, content_text, tags
       FROM memo_search_documents
       WHERE segmented_version = 0
       ORDER BY id ASC
       LIMIT ?`,
    ).bind(limit).all<{
      id: number;
      memo_id: string;
      title: string | null;
      content_text: string;
      tags: string;
    }>();

    if (!rows.results.length) {
      return { processed: 0, remaining: false };
    }

    const statements = rows.results.map((row) =>
      db.prepare(
        `UPDATE memo_search_documents
         SET segmented_version = ?,
             segmented_title = ?,
             segmented_content_text = ?,
             segmented_tags = ?
         WHERE id = ? AND segmented_version = 0`,
      ).bind(
        SEARCH_SEGMENTATION_VERSION,
        segmentSearchText(row.title),
        segmentSearchText(row.content_text),
        segmentSearchText(row.tags),
        row.id,
      ),
    );
    await db.batch(statements);

    let remaining = false;
    if (rows.results.length === limit) {
      const more = await db.prepare(
        `SELECT 1 AS pending FROM memo_search_documents WHERE segmented_version = 0 LIMIT 1`,
      ).first<{ pending: number }>();
      remaining = Boolean(more);
    }

    return { processed: rows.results.length, remaining };
  } finally {
    await releaseMaintenanceLease(db, SEARCH_BACKFILL_LEASE_NAME, leaseOwnerId).catch(() => undefined);
  }
};

/**
 * Triggers one bounded background backfill via `executionCtx.waitUntil` when
 * running in an environment that supplies an ExecutionContext (e.g. Cloudflare Workers).
 */
export const scheduleSearchBackfillFromContext = (context: {
  env?: { storage?: { db?: DatabaseAdapter } };
  executionCtx?: { waitUntil?: (promise: Promise<unknown>) => void };
}) => {
  const db = context.env?.storage?.db;
  if (!db || typeof db.prepare !== "function") return;
  try {
    const executionCtx = context.executionCtx;
    if (!executionCtx || typeof executionCtx.waitUntil !== "function") return;
    executionCtx.waitUntil(
      backfillSearchDocumentsBatch(db).catch(() => undefined),
    );
  } catch {
    // Hono throws when accessing `context.executionCtx` in direct `app.request()` calls.
  }
};
