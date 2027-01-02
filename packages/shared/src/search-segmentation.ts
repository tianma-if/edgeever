const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const CJK_RUN_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu;
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
const CHUNK_RE = /[\p{L}\p{N}_]+/gu;
const CJK_OR_NON_CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu;

const defaultZhWordSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("zh", { granularity: "word" })
  : null;

type WordSegmenterLike = {
  segment(input: string): Iterable<{ segment: string; isWordLike?: boolean }>;
};

const segmentWords = (text: string, segmenter: WordSegmenterLike | null = defaultZhWordSegmenter): string[] => {
  if (!segmenter) return text.match(CHUNK_RE) ?? [];
  const words: string[] = [];
  for (const part of segmenter.segment(text)) {
    if (!part.isWordLike) continue;
    if (!WORD_CHAR_RE.test(part.segment)) continue;
    words.push(part.segment);
  }
  return words;
};

const extractCjkBigrams = (input: string, maxCount = 12): string[] => {
  const chars = Array.from(input);
  const bigrams: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < chars.length - 1 && bigrams.length < maxCount; i++) {
    const pair = chars[i] + chars[i + 1];
    if (!seen.has(pair)) {
      seen.add(pair);
      bigrams.push(pair);
    }
  }
  return bigrams;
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

export type ClientSearchPlan = {
  /** Lowercased terms that must ALL appear in searchable note text (strict AND). */
  strictTokens: string[];
  /** Lowercased OR clauses used only when strict matching returns 0 hits. Each clause is an AND of tokens. */
  relaxedGroups: string[][];
  /** Lowercased terms used to rank relaxed hits by coverage DESC. */
  coverageTerms: string[];
};

const quoteFtsToken = (token: string) => `"${token}"`;

const segmentCjkQueryRun = (part: string, segmenter: WordSegmenterLike | null = defaultZhWordSegmenter) => {
  const chars = Array.from(part);
  if (chars.length <= 1) {
    return {
      strictTokens: [part],
      relaxedTokens: [part],
      highlights: [part],
    };
  }

  const segs = segmentWords(part, segmenter);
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
  const highlights = [...new Set([part, ...uniqStrict, ...segSpans.filter((s) => s.len >= 2).map((s) => s.text)])];
  return { strictTokens: uniqStrict, relaxedTokens, highlights };
};

/**
 * Builds strict (all-term AND) and relaxed (partial-term OR / prefix) FTS5 queries
 * plus highlight/coverage terms for Chinese-segmented and Latin/alphanumeric queries.
 */
export const buildMemoSearchQuery = (
  rawQuery: string,
  options?: { segmenter?: WordSegmenterLike | null },
): MemoSearchQueryPlan => {
  const segmenter = options && "segmenter" in options ? (options.segmenter ?? null) : defaultZhWordSegmenter;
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
        const parsed = segmentCjkQueryRun(part, segmenter);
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

const normalizeToken = (token: string) => token.trim().toLocaleLowerCase();

const deduplicateGroups = (groups: string[][]): string[][] => {
  const seen = new Set<string>();
  const result: string[][] = [];
  for (const group of groups) {
    const clean = [...new Set(group.map(normalizeToken).filter(Boolean))].slice(0, 8);
    if (!clean.length) continue;
    const key = clean.join("\u0000");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= 12) break;
  }
  return result;
};

/**
 * Builds a client-side local search plan (used by Desktop sidecar, Web IndexedDB mirror,
 * and Android SQLite mirror) with strict AND tokens and noise-filtered relaxed OR clauses.
 */
export const buildClientSearchPlan = (
  rawQuery: string,
  options?: { segmenter?: WordSegmenterLike | null },
): ClientSearchPlan => {
  const segmenter = options && "segmenter" in options ? (options.segmenter ?? null) : defaultZhWordSegmenter;
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { strictTokens: [], relaxedGroups: [], coverageTerms: [] };
  }

  const trimmedChars = Array.from(trimmed);
  if (trimmedChars.length === 1 && CJK_CHAR_RE.test(trimmedChars[0])) {
    const single = normalizeToken(trimmed);
    return { strictTokens: [single], relaxedGroups: [], coverageTerms: [single] };
  }

  const plan = buildMemoSearchQuery(trimmed, { segmenter });
  const strictTokens = [...new Set(plan.groups.flatMap((group) => group.strictTokens).map(normalizeToken).filter(Boolean))].slice(0, 16);

  if (strictTokens.length === 0) {
    const literal = normalizeToken(trimmed);
    return { strictTokens: [literal], relaxedGroups: [], coverageTerms: [literal] };
  }

  let candidateRelaxed: string[][] = [];
  let coverageTerms = [...new Set(plan.coverageTerms.map(normalizeToken).filter(Boolean))].slice(0, 12);

  if (plan.groups.length === 1) {
    const only = plan.groups[0];
    const onlyStrict = [...new Set(only.strictTokens.map(normalizeToken).filter(Boolean))];
    if (onlyStrict.length > 1) {
      // Multi-word Chinese run (e.g. "谷歌密码" -> ["密码", "谷歌"]):
      // relax to multi-char terms only so single-char fragments ("谷", "歌") do not pollute results.
      candidateRelaxed = onlyStrict
        .filter((token) => Array.from(token).length >= 2)
        .map((token) => [token]);
    } else if (!segmenter && onlyStrict.length === 1 && CJK_CHAR_RE.test(onlyStrict[0]) && Array.from(onlyStrict[0]).length >= 3) {
      // Runtime without Intl.Segmenter (e.g. older mobile JS engine):
      // fall back to CJK 2-grams in relaxed mode ranked by coverage DESC.
      const bigrams = extractCjkBigrams(onlyStrict[0], 12);
      candidateRelaxed = bigrams.map((token) => [token]);
      coverageTerms = bigrams;
    }
  } else if (plan.groups.length > 1) {
    candidateRelaxed = plan.groups.map((group) => group.strictTokens);
  }

  const relaxedGroups = deduplicateGroups(candidateRelaxed);
  // Drop redundant relaxed plan when it is identical to strict (single clause with same tokens).
  const isRedundant =
    relaxedGroups.length === 0
    || (relaxedGroups.length === 1
      && relaxedGroups[0].length === strictTokens.length
      && relaxedGroups[0].every((token) => strictTokens.includes(token)));

  return {
    strictTokens,
    relaxedGroups: isRedundant ? [] : relaxedGroups,
    coverageTerms: coverageTerms.length ? coverageTerms : strictTokens.slice(0, 12),
  };
};

export const countClientSearchCoverage = (haystackLower: string, coverageTerms: string[]): number => {
  let count = 0;
  for (const term of coverageTerms) {
    if (term && haystackLower.includes(term)) count++;
  }
  return count;
};

export type ClientSearchRankOptions<T> = {
  query?: string;
  getTitleLower?: (item: T) => string;
  /** A positive score represents an alternate match for the entire query, e.g. title pinyin. */
  getAlternateTitleTier?: (item: T) => number;
};

/**
 * Scores how directly a lowercased note title matches the query string/tokens:
 * `4` exact, `3` prefix, `2` contiguous substring, `1` all strict tokens (or any relaxed term), `0` none.
 */
export const computeClientTitleMatchTier = (
  titleLower: string,
  queryLower: string,
  strictTokens: readonly string[],
  coverageTerms: readonly string[] = [],
  relaxed = false,
): number => {
  const title = titleLower.trim();
  const q = queryLower.trim();
  if (!title || !q) return 0;
  if (title === q) return 4;
  if (title.startsWith(q)) return 3;
  if (title.includes(q)) return 2;
  if (relaxed) {
    const terms = coverageTerms.length > 0 ? coverageTerms : strictTokens;
    if (terms.some((term) => term.length > 0 && title.includes(term))) return 1;
    return 0;
  }
  if (strictTokens.length > 0 && strictTokens.every((term) => term.length > 0 && title.includes(term))) {
    return 1;
  }
  return 0;
};

/**
 * Filters and ranks an in-memory memo array using a `ClientSearchPlan`:
 * tries strict AND first; if 0 items match and `relaxedGroups` exist, falls back to
 * relaxed OR ordered by title match tier DESC, `coverage DESC`, and `compareTie`.
 */
export const filterAndRankByClientSearchPlan = <T>(
  items: T[],
  plan: ClientSearchPlan,
  getSearchableTextLower: (item: T) => string,
  compareTie: (left: T, right: T) => number,
  options?: ClientSearchRankOptions<T>,
): { items: T[]; relaxed: boolean } => {
  if (plan.strictTokens.length === 0) {
    return { items: [...items].sort(compareTie), relaxed: false };
  }

  const queryLower = options?.getTitleLower ? (options.query ?? "").trim().toLocaleLowerCase() : "";
  const getTitleLower = options?.getTitleLower;

  const indexed = items.map((item) => ({ item, haystack: getSearchableTextLower(item) }));
  const alternate = options?.getAlternateTitleTier;
  const strictMatches = indexed.filter(({ haystack, item }) =>
    alternate?.(item) || plan.strictTokens.every((token) => haystack.includes(token)),
  );
  if (strictMatches.length > 0 || plan.relaxedGroups.length === 0) {
    if (queryLower && getTitleLower) {
      const scored = strictMatches.map(({ item }) => ({
        item,
        tier: Math.max(
          alternate?.(item) ?? 0,
          computeClientTitleMatchTier(getTitleLower(item), queryLower, plan.strictTokens),
        ),
      }));
      scored.sort((left, right) => right.tier - left.tier || compareTie(left.item, right.item));
      return {
        items: scored.map(({ item }) => item),
        relaxed: false,
      };
    }
    return {
      items: strictMatches.map(({ item }) => item).sort(compareTie),
      relaxed: false,
    };
  }

  const relaxedMatches = indexed
    .filter(({ haystack }) =>
      plan.relaxedGroups.some((group) => group.every((token) => haystack.includes(token))),
    )
    .map(({ item, haystack }) => ({
      item,
      tier:
        queryLower && getTitleLower
          ? computeClientTitleMatchTier(
              getTitleLower(item),
              queryLower,
              plan.strictTokens,
              plan.coverageTerms,
              true,
            )
          : 0,
      coverage: countClientSearchCoverage(haystack, plan.coverageTerms),
    }));

  relaxedMatches.sort(
    (left, right) => right.coverage - left.coverage || right.tier - left.tier || compareTie(left.item, right.item),
  );
  return {
    items: relaxedMatches.map(({ item }) => item),
    relaxed: true,
  };
};

export type SqliteTitleMatchTierClause = {
  sql: string;
  binds: string[];
};

/**
 * Builds a parameterized SQLite `CASE` expression (tiers 4..0) ranking raw-title matches
 * above body/tag-only matches, keeping empty/untitled titles at tier 0.
 */
export const buildSqliteTitleMatchTierClause = (
  rawQuery: string,
  options: {
    strictTokens?: readonly string[];
    coverageTerms?: readonly string[];
    relaxed?: boolean;
  },
  titleColumnExpr: string,
): SqliteTitleMatchTierClause | null => {
  const qLower = rawQuery.trim().toLocaleLowerCase();
  if (!qLower) return null;

  const normTitle = `trim(lower(COALESCE(${titleColumnExpr}, '')))`;
  const strictTokens = [
    ...new Set((options.strictTokens ?? []).map((token) => token.trim().toLocaleLowerCase()).filter(Boolean)),
  ].slice(0, 16);
  const relaxedTerms = [
    ...new Set(
      (options.coverageTerms?.length ? options.coverageTerms : strictTokens)
        .map((token) => token.trim().toLocaleLowerCase())
        .filter(Boolean),
    ),
  ].slice(0, 12);

  const branches = [
    `WHEN ${normTitle} = ? THEN 4`,
    `WHEN instr(${normTitle}, ?) = 1 THEN 3`,
    `WHEN instr(${normTitle}, ?) > 0 THEN 2`,
  ];
  const binds: string[] = [qLower, qLower, qLower];

  if (options.relaxed) {
    const partialTerms = relaxedTerms.filter((term) => term !== qLower);
    if (partialTerms.length > 0) {
      branches.push(
        `WHEN (${partialTerms.map(() => `instr(${normTitle}, ?) > 0`).join(" OR ")}) THEN 1`,
      );
      binds.push(...partialTerms);
    }
  } else if (strictTokens.length > 1 || (strictTokens.length === 1 && strictTokens[0] !== qLower)) {
    branches.push(
      `WHEN (${strictTokens.map(() => `instr(${normTitle}, ?) > 0`).join(" AND ")}) THEN 1`,
    );
    binds.push(...strictTokens);
  }

  return {
    sql: `(CASE ${branches.join(" ")} ELSE 0 END)`,
    binds,
  };
};

export type SqliteSearchClause = {
  whereSql: string;
  binds: string[];
  coverageSql: string | null;
  coverageBinds: string[];
};

/**
 * Builds parameterized SQLite `instr(haystackExpr, ?) > 0` clauses for strict AND
 * and relaxed OR + coverage scoring, avoiding LIKE wildcard escaping issues.
 */
export const buildSqliteClientSearchClauses = (
  plan: ClientSearchPlan,
  haystackExpr: string,
  titleTierOptions?: { rawQuery: string; titleColumnExpr: string },
): {
  strict: (SqliteSearchClause & { titleTierSql?: string | null; titleTierBinds?: string[] }) | null;
  relaxed: (SqliteSearchClause & { titleTierSql?: string | null; titleTierBinds?: string[] }) | null;
} => {
  if (plan.strictTokens.length === 0) {
    return { strict: null, relaxed: null };
  }

  const strictWhere = plan.strictTokens
    .map(() => `instr(${haystackExpr}, ?) > 0`)
    .join(" AND ");

  const strictTitleTier = titleTierOptions
    ? buildSqliteTitleMatchTierClause(
        titleTierOptions.rawQuery,
        { strictTokens: plan.strictTokens, coverageTerms: plan.coverageTerms, relaxed: false },
        titleTierOptions.titleColumnExpr,
      )
    : null;

  const strict: SqliteSearchClause & { titleTierSql?: string | null; titleTierBinds?: string[] } = {
    whereSql: `(${strictWhere})`,
    binds: [...plan.strictTokens],
    coverageSql: null,
    coverageBinds: [],
    ...(strictTitleTier ? { titleTierSql: strictTitleTier.sql, titleTierBinds: strictTitleTier.binds } : {}),
  };

  if (plan.relaxedGroups.length === 0) {
    return { strict, relaxed: null };
  }

  const relaxedBinds: string[] = [];
  const groupClauses = plan.relaxedGroups.map((group) => {
    const parts = group.map((token) => {
      relaxedBinds.push(token);
      return `instr(${haystackExpr}, ?) > 0`;
    });
    return parts.length === 1 ? parts[0] : `(${parts.join(" AND ")})`;
  });

  const coverageBinds = [...plan.coverageTerms];
  const coverageSql = coverageBinds.length > 0
    ? `(${coverageBinds.map(() => `CASE WHEN instr(${haystackExpr}, ?) > 0 THEN 1 ELSE 0 END`).join(" + ")})`
    : null;

  const relaxedTitleTier = titleTierOptions
    ? buildSqliteTitleMatchTierClause(
        titleTierOptions.rawQuery,
        { strictTokens: plan.strictTokens, coverageTerms: plan.coverageTerms, relaxed: true },
        titleTierOptions.titleColumnExpr,
      )
    : null;

  return {
    strict,
    relaxed: {
      whereSql: `(${groupClauses.join(" OR ")})`,
      binds: relaxedBinds,
      coverageSql,
      coverageBinds,
      ...(relaxedTitleTier ? { titleTierSql: relaxedTitleTier.sql, titleTierBinds: relaxedTitleTier.binds } : {}),
    },
  };
};
