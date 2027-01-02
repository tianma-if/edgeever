use rusqlite::{params_from_iter, types::Value as SqlValue, Connection};
use serde_json::{json, Value};
use std::collections::HashSet;

use crate::bool_param;

use super::summary_from_row;

const HAYSTACK_SQL: &str = "lower(COALESCE(NULLIF(m.title, ''), '无标题笔记') || ' ' || m.excerpt || ' ' || c.content_text || ' ' || m.tags_json)";

struct MemoSearchPlan {
    strict_tokens: Vec<String>,
    relaxed_groups: Vec<Vec<String>>,
    coverage_terms: Vec<String>,
}

fn is_cjk_char(ch: char) -> bool {
    matches!(
        ch as u32,
        0x3040..=0x309F
            | 0x30A0..=0x30FF
            | 0x3400..=0x4DBF
            | 0x4E00..=0x9FFF
            | 0xAC00..=0xD7AF
            | 0xF900..=0xFAFF
            | 0x20000..=0x2A6DF
            | 0x2A700..=0x2B73F
            | 0x2B740..=0x2B81F
            | 0x2B820..=0x2CEAF
            | 0x2CEB0..=0x2EBEF
            | 0x30000..=0x3134F
    )
}

fn is_word_char(ch: char) -> bool {
    ch.is_alphanumeric() || ch == '_'
}

fn is_bigram_char(ch: char) -> bool {
    is_cjk_char(ch) || ch.is_ascii_alphanumeric() || ch == '_'
}

fn extract_search_bigrams(haystack: &str) -> String {
    let mut seen: HashSet<(char, char)> = HashSet::new();
    let mut out = String::new();
    let mut prev: Option<char> = None;
    for ch in haystack.chars() {
        if is_bigram_char(ch) {
            if let Some(p) = prev {
                if seen.insert((p, ch)) {
                    if !out.is_empty() {
                        out.push(' ');
                    }
                    out.push(p);
                    out.push(ch);
                }
            }
            prev = Some(ch);
        } else {
            prev = None;
        }
    }
    out
}

pub(crate) fn sync_dirty_bigrams(database: &Connection) -> rusqlite::Result<()> {
    let mut stmt = database
        .prepare("SELECT id, haystack FROM _edgeever_sidecar_search_docs WHERE dirty = 1")?;
    let dirty_rows: Vec<(i64, String)> = stmt
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    if dirty_rows.is_empty() {
        return Ok(());
    }
    let tx = database.unchecked_transaction()?;
    {
        let mut update = tx.prepare(
            "UPDATE _edgeever_sidecar_search_docs SET bigrams = ?1, dirty = 0 WHERE id = ?2",
        )?;
        for (id, haystack) in dirty_rows {
            let bigrams = extract_search_bigrams(&haystack);
            update.execute(rusqlite::params![bigrams, id])?;
        }
    }
    tx.commit()
}

enum FtsTokenQuery {
    Trigram(String),
    Bigram(String),
}

fn classify_fts_token(token: &str) -> Option<FtsTokenQuery> {
    if token.is_empty() || token.contains('\0') {
        return None;
    }
    let chars: Vec<char> = token.chars().collect();
    let quoted = format!("\"{}\"", token.replace('"', "\"\""));
    if chars.len() >= 3 {
        Some(FtsTokenQuery::Trigram(quoted))
    } else if chars.len() == 2 && chars.iter().all(|&ch| is_bigram_char(ch)) {
        Some(FtsTokenQuery::Bigram(quoted))
    } else {
        None
    }
}

pub(super) struct FtsFilter {
    pub(super) subquery: String,
    pub(super) binds: Vec<String>,
    pub(super) uses_bigrams: bool,
}

fn build_fts_group_branch(tokens: &[String], binds: &mut Vec<String>) -> Option<(String, bool)> {
    let mut trigram_terms = Vec::new();
    let mut bigram_terms = Vec::new();
    for token in tokens {
        match classify_fts_token(token) {
            Some(FtsTokenQuery::Trigram(q)) => trigram_terms.push(q),
            Some(FtsTokenQuery::Bigram(q)) => bigram_terms.push(q),
            None => {}
        }
    }
    if trigram_terms.is_empty() && bigram_terms.is_empty() {
        return None;
    }
    let uses_bigrams = !bigram_terms.is_empty();
    let sql = if !trigram_terms.is_empty() && !bigram_terms.is_empty() {
        binds.push(trigram_terms.join(" "));
        binds.push(bigram_terms.join(" "));
        "SELECT d.memo_id FROM _edgeever_sidecar_fts_trigram f JOIN _edgeever_sidecar_search_docs d ON d.id = f.rowid WHERE _edgeever_sidecar_fts_trigram MATCH ? AND d.id IN (SELECT rowid FROM _edgeever_sidecar_fts_bigrams WHERE _edgeever_sidecar_fts_bigrams MATCH ?)".to_owned()
    } else if !trigram_terms.is_empty() {
        binds.push(trigram_terms.join(" "));
        "SELECT d.memo_id FROM _edgeever_sidecar_fts_trigram f JOIN _edgeever_sidecar_search_docs d ON d.id = f.rowid WHERE _edgeever_sidecar_fts_trigram MATCH ?".to_owned()
    } else {
        binds.push(bigram_terms.join(" "));
        "SELECT d.memo_id FROM _edgeever_sidecar_fts_bigrams f JOIN _edgeever_sidecar_search_docs d ON d.id = f.rowid WHERE _edgeever_sidecar_fts_bigrams MATCH ?".to_owned()
    };
    Some((sql, uses_bigrams))
}

pub(super) fn build_fts_strict_filter(tokens: &[String]) -> Option<FtsFilter> {
    let mut binds = Vec::new();
    let (branch, uses_bigrams) = build_fts_group_branch(tokens, &mut binds)?;
    Some(FtsFilter {
        subquery: branch,
        binds,
        uses_bigrams,
    })
}

pub(super) fn build_fts_relaxed_filter(groups: &[Vec<String>]) -> Option<FtsFilter> {
    if groups.is_empty() {
        return None;
    }
    let mut binds = Vec::new();
    let mut branches = Vec::with_capacity(groups.len());
    let mut uses_bigrams = false;
    for group in groups {
        let (branch, group_uses_bigrams) = build_fts_group_branch(group, &mut binds)?;
        uses_bigrams |= group_uses_bigrams;
        branches.push(branch);
    }
    Some(FtsFilter {
        subquery: branches.join(" UNION "),
        binds,
        uses_bigrams,
    })
}

fn sidecar_search_index_available(database: &Connection) -> Result<bool, String> {
    database
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_edgeever_sidecar_search_docs')",
            [],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())
}

fn dedup_tokens(tokens: impl IntoIterator<Item = String>, limit: usize) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in tokens {
        let normalized = raw.trim().to_lowercase();
        if normalized.is_empty() || !seen.insert(normalized.clone()) {
            continue;
        }
        out.push(normalized);
        if out.len() >= limit {
            break;
        }
    }
    out
}

fn dedup_groups(groups: Vec<Vec<String>>) -> Vec<Vec<String>> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for group in groups {
        let clean = dedup_tokens(group, 8);
        if clean.is_empty() {
            continue;
        }
        let key = clean.join("\0");
        if !seen.insert(key) {
            continue;
        }
        out.push(clean);
        if out.len() >= 12 {
            break;
        }
    }
    out
}

fn build_title_match_tier_sql(
    raw_query: &str,
    plan: &MemoSearchPlan,
    relaxed: bool,
) -> Option<(String, Vec<String>)> {
    let q_lower = raw_query.trim().to_lowercase();
    if q_lower.is_empty() {
        return None;
    }

    let title_expr = "trim(lower(COALESCE(m.title, '')))";
    let mut branches = vec![
        format!("WHEN {title_expr} = ? THEN 4"),
        format!("WHEN instr({title_expr}, ?) = 1 THEN 3"),
        format!("WHEN instr({title_expr}, ?) > 0 THEN 2"),
    ];
    let mut binds = vec![q_lower.clone(), q_lower.clone(), q_lower.clone()];

    if relaxed {
        let source = if plan.coverage_terms.is_empty() {
            &plan.strict_tokens
        } else {
            &plan.coverage_terms
        };
        let partial_terms: Vec<String> = source
            .iter()
            .filter(|t| !t.is_empty() && **t != q_lower)
            .cloned()
            .collect();
        if !partial_terms.is_empty() {
            let expr = partial_terms
                .iter()
                .map(|_| format!("instr({title_expr}, ?) > 0"))
                .collect::<Vec<_>>()
                .join(" OR ");
            branches.push(format!("WHEN ({expr}) THEN 1"));
            binds.extend(partial_terms);
        }
    } else if plan.strict_tokens.len() > 1
        || (plan.strict_tokens.len() == 1 && plan.strict_tokens[0] != q_lower)
    {
        let tokens: Vec<String> = plan
            .strict_tokens
            .iter()
            .filter(|t| !t.is_empty())
            .cloned()
            .collect();
        if !tokens.is_empty() {
            let expr = tokens
                .iter()
                .map(|_| format!("instr({title_expr}, ?) > 0"))
                .collect::<Vec<_>>()
                .join(" AND ");
            branches.push(format!("WHEN ({expr}) THEN 1"));
            binds.extend(tokens);
        }
    }

    Some((format!("(CASE {} ELSE 0 END)", branches.join(" ")), binds))
}

fn fallback_search_plan(raw_query: &str) -> Option<MemoSearchPlan> {
    let trimmed = raw_query.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Split into contiguous word chunks, separating CJK runs from non-CJK alphanumeric runs.
    let mut parts: Vec<(String, bool)> = Vec::new();
    let mut current = String::new();
    let mut current_cjk: Option<bool> = None;

    for ch in trimmed.chars() {
        if !is_word_char(ch) {
            if !current.is_empty() {
                parts.push((std::mem::take(&mut current), current_cjk.unwrap_or(false)));
                current_cjk = None;
            }
            continue;
        }
        let cjk = is_cjk_char(ch);
        if let Some(prev_cjk) = current_cjk {
            if prev_cjk != cjk {
                parts.push((std::mem::take(&mut current), prev_cjk));
            }
        }
        current.push(ch);
        current_cjk = Some(cjk);
    }
    if !current.is_empty() {
        parts.push((current, current_cjk.unwrap_or(false)));
    }

    let strict_tokens = dedup_tokens(parts.iter().map(|(part, _)| part.clone()), 16);
    if strict_tokens.is_empty() {
        let literal = trimmed.to_lowercase();
        return Some(MemoSearchPlan {
            strict_tokens: vec![literal.clone()],
            relaxed_groups: Vec::new(),
            coverage_terms: vec![literal],
        });
    }

    let mut relaxed_groups = Vec::new();
    let mut coverage_terms = strict_tokens.clone();

    if strict_tokens.len() > 1 {
        relaxed_groups = strict_tokens
            .iter()
            .map(|token| vec![token.clone()])
            .collect();
    } else if parts.len() == 1 && parts[0].1 {
        let chars: Vec<char> = strict_tokens[0].chars().collect();
        if chars.len() >= 3 {
            let mut bigrams = Vec::new();
            for pair in chars.windows(2) {
                bigrams.push(pair.iter().collect::<String>());
            }
            let uniq_bigrams = dedup_tokens(bigrams, 12);
            if uniq_bigrams.len() > 1 {
                relaxed_groups = uniq_bigrams.iter().map(|b| vec![b.clone()]).collect();
                coverage_terms = uniq_bigrams;
            }
        }
    }

    let relaxed_groups = dedup_groups(relaxed_groups);
    let is_redundant = relaxed_groups.is_empty()
        || (relaxed_groups.len() == 1
            && relaxed_groups[0].len() == strict_tokens.len()
            && relaxed_groups[0].iter().all(|t| strict_tokens.contains(t)));

    Some(MemoSearchPlan {
        strict_tokens,
        relaxed_groups: if is_redundant {
            Vec::new()
        } else {
            relaxed_groups
        },
        coverage_terms: dedup_tokens(coverage_terms, 12),
    })
}

fn parse_search_plan(params: &Value, q: &str) -> Option<MemoSearchPlan> {
    if q.trim().is_empty() {
        return None;
    }

    if let Some(plan) = params.get("searchPlan").and_then(Value::as_object) {
        let strict_tokens = plan
            .get("strictTokens")
            .and_then(Value::as_array)
            .map(|items| {
                dedup_tokens(
                    items.iter().filter_map(Value::as_str).map(str::to_owned),
                    16,
                )
            })
            .unwrap_or_default();

        if !strict_tokens.is_empty() {
            let raw_relaxed = plan
                .get("relaxedGroups")
                .and_then(Value::as_array)
                .map(|groups| {
                    groups
                        .iter()
                        .filter_map(Value::as_array)
                        .map(|group| {
                            group
                                .iter()
                                .filter_map(Value::as_str)
                                .map(str::to_owned)
                                .collect::<Vec<_>>()
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let relaxed_groups = dedup_groups(raw_relaxed);
            let is_redundant = relaxed_groups.is_empty()
                || (relaxed_groups.len() == 1
                    && relaxed_groups[0].len() == strict_tokens.len()
                    && relaxed_groups[0].iter().all(|t| strict_tokens.contains(t)));

            let parsed_coverage = plan
                .get("coverageTerms")
                .and_then(Value::as_array)
                .map(|items| {
                    dedup_tokens(
                        items.iter().filter_map(Value::as_str).map(str::to_owned),
                        12,
                    )
                })
                .unwrap_or_default();
            let coverage_terms = if parsed_coverage.is_empty() {
                strict_tokens.iter().take(12).cloned().collect()
            } else {
                parsed_coverage
            };

            return Some(MemoSearchPlan {
                strict_tokens,
                relaxed_groups: if is_redundant {
                    Vec::new()
                } else {
                    relaxed_groups
                },
                coverage_terms,
            });
        }
    }

    fallback_search_plan(q)
}

#[allow(clippy::too_many_arguments)]
fn ordered_memo_page(
    database: &Connection,
    notebooks: Option<String>,
    hidden: bool,
    filter: &str,
    order: &str,
    offset: i64,
    limit: i64,
    include_total: bool,
) -> rusqlite::Result<Value> {
    let scope = if notebooks.is_some() {
        "m.notebook_id IN (SELECT value FROM json_each(?1))"
    } else {
        "m.notebook_id NOT IN (SELECT notebook_id FROM all_notes_hidden_notebooks WHERE user_id = 'local')"
    };
    let visibility = if hidden {
        "AND (m.row_record_id IS NULL OR m.row_table_id IS NULL OR m.row_table_id NOT IN (SELECT value FROM json_each(?)))"
    } else {
        ""
    };
    let query = format!(
        "INSERT INTO all_notes_order(id)
         SELECT m.id FROM memos m JOIN memo_contents c ON c.memo_id = m.id
         WHERE m.is_deleted = 0 {filter}
           AND {scope} {visibility}
         ORDER BY m.is_pinned DESC, {order}"
    );
    let cache_key = format!("{query} {notebooks:?}");
    cached_memo_page(database, cache_key, offset, limit, include_total, |tx| {
        let mut args: Vec<String> = notebooks.into_iter().collect();
        if hidden {
            let mut statement = tx.prepare(
                "SELECT p.id, c.content_markdown FROM memos p JOIN memo_contents c ON c.memo_id = p.id
                 WHERE p.is_deleted = 0 AND p.id IN
                   (SELECT row_table_id FROM memos WHERE row_table_id IS NOT NULL)",
            )?;
            let mut ids = Vec::new();
            let mut rows = statement.query([])?;
            while let Some(row) = rows.next()? {
                if crate::note_summary::has_row_entry(&row.get::<_, String>(1)?) {
                    ids.push(row.get::<_, String>(0)?);
                }
            }
            args.push(json!(ids).to_string());
        }
        let total = tx.execute(&query, params_from_iter(args))? as i64;
        Ok(total)
    })
}

fn cached_memo_page(
    database: &Connection,
    cache_key: String,
    offset: i64,
    limit: i64,
    include_total: bool,
    populate: impl FnOnce(&Connection) -> rusqlite::Result<i64>,
) -> rusqlite::Result<Value> {
    // One ordered ID list per connection. Writes, including sync and preference
    // changes, invalidate the list before the next offset can use it.
    database.execute_batch(
        "CREATE TEMP TABLE IF NOT EXISTS all_notes_order (id TEXT NOT NULL);
         CREATE TEMP TABLE IF NOT EXISTS all_notes_state (query TEXT, revision INTEGER, total INTEGER);",
    )?;
    let cached: Option<i64> = database.query_row(
        "SELECT MAX(total) FROM all_notes_state WHERE query = ?1 AND revision = total_changes()",
        [&cache_key],
        |row| row.get(0),
    )?;
    let total = if let Some(total) = cached {
        total
    } else {
        let tx = database.unchecked_transaction()?;
        tx.execute_batch("DELETE FROM all_notes_order; DELETE FROM all_notes_state;")?;
        let total = populate(&tx)?;
        // The state row itself is the final change in this transaction.
        tx.execute(
            "INSERT INTO all_notes_state VALUES (?1, total_changes() + 1, ?2)",
            rusqlite::params![cache_key, total],
        )?;
        tx.commit()?;
        total
    };
    let mut stmt = database.prepare(
        "SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned, m.is_archived, m.is_deleted,
                c.revision, m.created_at, m.updated_at, m.deleted_at, c.content_markdown, p.id AS source_id, p.title AS source_title
           FROM all_notes_order o CROSS JOIN memos m ON m.id = o.id JOIN memo_contents c ON c.memo_id = m.id
          LEFT JOIN memos p ON p.id=m.row_table_id AND p.is_deleted=0 AND m.row_record_id IS NOT NULL
          WHERE o.rowid > ?1 ORDER BY o.rowid LIMIT ?2",
    )?;
    let rows = stmt.query_map([offset, limit], summary_from_row)?;
    let memos = rows.collect::<rusqlite::Result<Vec<_>>>()?;
    #[cfg(test)]
    assert_eq!(
        stmt.get_status(rusqlite::StatementStatus::FullscanStep),
        0,
        "cached pages must seek the ordered row IDs and fetch only the requested summaries"
    );
    let next = offset + memos.len() as i64;
    let mut result =
        json!({ "memos": memos, "nextCursor": (next < total).then(|| next.to_string()) });
    if include_total {
        result["totalCount"] = json!(total);
    }
    Ok(result)
}

pub(crate) fn list_memos(database: &Connection, params: &Value) -> Result<Value, String> {
    let trash = bool_param(params, "trash", false);
    let q = params
        .get("q")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_owned();
    let search_plan = parse_search_plan(params, &q);
    let notebook_ids = params
        .get("notebookIds")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    // A notebookIds collection represents the complete notebook subtree and
    // therefore supersedes the singular notebookId. Applying both filters
    // would reduce the subtree back to the parent notebook alone.
    let notebook_id = if notebook_ids.is_empty() {
        params.get("notebookId").and_then(Value::as_str)
    } else {
        None
    };
    let tag = params
        .get("tag")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_owned();
    let all_notes = params.get("scope").and_then(Value::as_str) == Some("all-notes")
        && notebook_ids.is_empty()
        && notebook_id.is_none()
        && q.is_empty()
        && tag.is_empty()
        && !trash;
    let notebook_ids_json = Value::Array(notebook_ids).to_string();
    let filter = match params.get("filter").and_then(Value::as_str) {
        Some("pinned") => " AND m.is_pinned = 1",
        Some("tagged") => " AND json_array_length(m.tags_json) > 0",
        Some("untagged") => " AND json_array_length(m.tags_json) = 0",
        _ => "",
    };
    let hidden = bool_param(params, "hideRowPages", false)
        && (all_notes || notebook_id.is_some() || notebook_ids_json != "[]")
        && !trash
        && q.is_empty()
        && tag.is_empty();
    let pinned_order = if trash { "" } else { "m.is_pinned DESC, " };
    let order = match params.get("sort").and_then(Value::as_str) {
        Some("updated-asc") => "m.updated_at ASC, m.id ASC",
        Some("created-desc") => "m.created_at DESC, m.id DESC",
        Some("created-asc") => "m.created_at ASC, m.id ASC",
        Some("title-asc") => {
            "(SELECT sort_key FROM memo_title_keys WHERE id=m.id) ASC, m.updated_at DESC, m.id DESC"
        }
        Some("title-desc") => {
            "(SELECT sort_key FROM memo_title_keys WHERE id=m.id) DESC, m.updated_at DESC, m.id DESC"
        }
        _ if trash => "m.deleted_at DESC, m.id DESC",
        _ => "m.updated_at DESC, m.id DESC",
    };
    let limit = params
        .get("limit")
        .and_then(Value::as_i64)
        .unwrap_or(50)
        .clamp(1, 200);
    let offset = params
        .get("offset")
        .and_then(Value::as_i64)
        .unwrap_or(0)
        .max(0);

    if all_notes || hidden {
        let scope = if all_notes {
            None
        } else {
            Some(notebook_id.map_or(notebook_ids_json, |id| json!([id]).to_string()))
        };
        return ordered_memo_page(
            database,
            scope,
            hidden,
            filter,
            order,
            offset,
            limit,
            bool_param(params, "includeTotal", true),
        )
        .map_err(|e| e.to_string());
    }

    let base_where = format!(
        "m.is_deleted = ?
            AND (? IS NULL OR m.notebook_id = ?)
            AND (? = '[]' OR m.notebook_id IN (SELECT value FROM json_each(?)))
            AND (? = '' OR EXISTS (
                SELECT 1 FROM json_each(m.tags_json) AS memo_tag
                WHERE LOWER(TRIM(CAST(memo_tag.value AS TEXT))) = LOWER(?)
            )){filter}"
    );
    let base_binds = || -> Vec<SqlValue> {
        let nb = notebook_id
            .map(|id| SqlValue::Text(id.to_owned()))
            .unwrap_or(SqlValue::Null);
        vec![
            SqlValue::Integer(trash as i64),
            nb.clone(),
            nb,
            SqlValue::Text(notebook_ids_json.clone()),
            SqlValue::Text(notebook_ids_json.clone()),
            SqlValue::Text(tag.clone()),
            SqlValue::Text(tag.clone()),
        ]
    };

    let execute_query = |fts_filter: Option<&FtsFilter>,
                         search_where: Option<&str>,
                         search_binds: &[String],
                         title_tier: Option<&(String, Vec<String>)>,
                         coverage_terms: Option<&[String]>|
     -> Result<(i64, Vec<Value>), String> {
        if let Some(filter) = fts_filter {
            if filter.uses_bigrams {
                sync_dirty_bigrams(database).map_err(|e| e.to_string())?;
            }
        }
        let from_clause = match fts_filter {
            Some(filter) => format!(
                "FROM ({}) fts CROSS JOIN memos m ON m.id = fts.memo_id JOIN memo_contents c ON c.memo_id = m.id",
                filter.subquery
            ),
            None => "FROM memos m JOIN memo_contents c ON c.memo_id = m.id".to_owned(),
        };
        let full_where = match search_where {
            Some(clause) => format!("{base_where} AND ({clause})"),
            None => base_where.clone(),
        };

        let mut count_params: Vec<SqlValue> = Vec::new();
        if let Some(filter) = fts_filter {
            for bind in &filter.binds {
                count_params.push(SqlValue::Text(bind.clone()));
            }
        }
        count_params.extend(base_binds());
        for token in search_binds {
            count_params.push(SqlValue::Text(token.clone()));
        }
        let count_query = format!("SELECT COUNT(*) {from_clause} WHERE {full_where}");
        let total: i64 = database
            .query_row(&count_query, params_from_iter(count_params), |row| {
                row.get(0)
            })
            .map_err(|e| e.to_string())?;
        if total == 0 {
            return Ok((0, Vec::new()));
        }

        let mut list_params: Vec<SqlValue> = Vec::new();
        if let Some(filter) = fts_filter {
            for bind in &filter.binds {
                list_params.push(SqlValue::Text(bind.clone()));
            }
        }
        list_params.extend(base_binds());
        for token in search_binds {
            list_params.push(SqlValue::Text(token.clone()));
        }
        let coverage_order = match coverage_terms {
            Some(terms) if !terms.is_empty() => {
                let expr = terms
                    .iter()
                    .map(|_| format!("CASE WHEN instr({HAYSTACK_SQL}, ?) > 0 THEN 1 ELSE 0 END"))
                    .collect::<Vec<_>>()
                    .join(" + ");
                for term in terms {
                    list_params.push(SqlValue::Text(term.clone()));
                }
                format!("({expr}) DESC, ")
            }
            _ => String::new(),
        };
        let title_tier_order = match title_tier {
            Some((expr, binds)) => {
                for bind in binds {
                    list_params.push(SqlValue::Text(bind.clone()));
                }
                format!("{expr} DESC, ")
            }
            None => String::new(),
        };
        list_params.push(SqlValue::Integer(limit));
        list_params.push(SqlValue::Integer(offset));

        let query = format!(
            "SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned, m.is_archived, m.is_deleted,
                    c.revision, m.created_at, m.updated_at, m.deleted_at, c.content_markdown, p.id AS source_id, p.title AS source_title
               {from_clause}
              LEFT JOIN memos p ON p.id=m.row_table_id AND p.is_deleted=0 AND m.row_record_id IS NOT NULL
              WHERE {full_where}
              ORDER BY {coverage_order}{title_tier_order}{pinned_order}{order} LIMIT ? OFFSET ?"
        );
        let mut statement = database.prepare(&query).map_err(|e| e.to_string())?;
        let rows = statement
            .query_map(params_from_iter(list_params), summary_from_row)
            .map_err(|e| e.to_string())?;
        let memos: Result<Vec<_>, _> = rows.collect();
        Ok((total, memos.map_err(|e| e.to_string())?))
    };

    let fts_available = if search_plan.is_some() {
        sidecar_search_index_available(database)?
    } else {
        false
    };

    let (total, memos) = match search_plan {
        None => execute_query(None, None, &[], None, None)?,
        Some(plan) => {
            let strict_fts = if fts_available {
                build_fts_strict_filter(&plan.strict_tokens)
            } else {
                None
            };
            let strict_clause = plan
                .strict_tokens
                .iter()
                .map(|_| format!("instr({HAYSTACK_SQL}, ?) > 0"))
                .collect::<Vec<_>>()
                .join(" AND ");
            let strict_tier = build_title_match_tier_sql(&q, &plan, false);
            // Match the Web query gate. Single initials and segmented searches
            // keep their existing literal and relaxed behavior.
            let term = q.to_lowercase();
            if term.len() >= 2
                && term.bytes().all(|b| b.is_ascii_lowercase())
                && plan.strict_tokens == [term.as_str()]
                && plan.relaxed_groups.is_empty()
            {
                let literal = if let Some(filter) = strict_fts {
                    if filter.uses_bigrams {
                        sync_dirty_bigrams(database).map_err(|e| e.to_string())?;
                    }
                    filter
                } else {
                    FtsFilter {
                        subquery: "SELECT id AS memo_id FROM memos".to_owned(),
                        binds: Vec::new(),
                        uses_bigrams: false,
                    }
                };
                let (tier, tier_binds) = strict_tier.unwrap();
                // Merge IDs before filtering, sorting and paging. A literal body
                // hit and a phonetic title hit on the same memo count only once.
                let sql = format!(
                    "INSERT INTO all_notes_order(id)
                     SELECT m.id FROM (
                       SELECT memo_id, MAX(score) AS phonetic FROM (
                         SELECT key AS memo_id, value AS score FROM json_each(?)
                         UNION ALL SELECT memo_id, 0 FROM ({})
                       ) GROUP BY memo_id
                     ) hits CROSS JOIN memos m ON m.id=hits.memo_id
                     JOIN memo_contents c ON c.memo_id=m.id
                     WHERE {base_where} AND (hits.phonetic > 0 OR ({strict_clause}))
                     ORDER BY MAX(hits.phonetic, {tier}) DESC, {pinned_order}{order}",
                    literal.subquery
                );
                let mut binds: Vec<_> = literal.binds.into_iter().map(SqlValue::Text).collect();
                binds.extend(base_binds());
                binds.push(SqlValue::Text(term.clone()));
                binds.extend(tier_binds.into_iter().map(SqlValue::Text));
                let key = format!("{sql} {binds:?}");
                return cached_memo_page(database, key, offset, limit, true, |tx| {
                    let hits = super::title_pinyin::matches(tx, &term)?;
                    binds.insert(0, SqlValue::Text(hits));
                    Ok(tx.execute(&sql, params_from_iter(binds))? as i64)
                })
                .map_err(|e| e.to_string());
            }
            let (strict_total, strict_memos) = execute_query(
                strict_fts.as_ref(),
                Some(&strict_clause),
                &plan.strict_tokens,
                strict_tier.as_ref(),
                None,
            )?;

            if strict_total > 0 || plan.relaxed_groups.is_empty() {
                (strict_total, strict_memos)
            } else {
                let relaxed_fts = if fts_available {
                    build_fts_relaxed_filter(&plan.relaxed_groups)
                } else {
                    None
                };
                let mut relaxed_binds = Vec::new();
                let group_clauses = plan
                    .relaxed_groups
                    .iter()
                    .map(|group| {
                        let terms = group
                            .iter()
                            .map(|token| {
                                relaxed_binds.push(token.clone());
                                format!("instr({HAYSTACK_SQL}, ?) > 0")
                            })
                            .collect::<Vec<_>>();
                        if terms.len() == 1 {
                            terms[0].clone()
                        } else {
                            format!("({})", terms.join(" AND "))
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(" OR ");
                let relaxed_tier = build_title_match_tier_sql(&q, &plan, true);
                execute_query(
                    relaxed_fts.as_ref(),
                    Some(&group_clauses),
                    &relaxed_binds,
                    relaxed_tier.as_ref(),
                    Some(&plan.coverage_terms),
                )?
            }
        }
    };

    let next_cursor = if offset + (memos.len() as i64) < total {
        Some((offset + memos.len() as i64).to_string())
    } else {
        None
    };
    Ok(json!({ "memos": memos, "totalCount": total, "nextCursor": next_cursor }))
}
