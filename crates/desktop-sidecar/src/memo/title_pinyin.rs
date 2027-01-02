//! Connection-local title index. Keep derived phonetics out of the persistent
//! full-text index, its upgrade path and synced memo data.
use pinyin::ToPinyin;
use rusqlite::{params, Connection, Result};

fn sound(ch: char) -> &'static str {
    // Match pinyin-pro's v:true spelling for keyboard input.
    match ch.to_pinyin().map_or("", |py| py.plain()) {
        "lü" => "lv",
        "lüe" => "lve",
        "nü" => "nv",
        "nüe" => "nve",
        other => other,
    }
}

fn initial(ch: char) -> Option<u8> {
    if ch.is_ascii_alphabetic() {
        Some(ch.to_ascii_lowercase() as u8)
    } else {
        sound(ch).as_bytes().first().copied()
    }
}

// A match begins with either two adjacent initials or the first two letters
// of one syllable. Index both without expanding combinations of readings.
fn prefixes(title: &str) -> Vec<u16> {
    let mut keys = Vec::new();
    let mut prev = None;
    for ch in title.chars() {
        let current = initial(ch);
        if let (Some(a), Some(b)) = (prev, current) {
            keys.push(u16::from_be_bytes([a, b]));
        }
        if let [a, b, ..] = sound(ch).as_bytes() {
            keys.push(u16::from_be_bytes([*a, *b]));
        }
        prev = current;
    }
    keys.sort_unstable();
    keys.dedup();
    keys
}

// Like the Web matcher, consume one source character per transition. For
// each query offset only a start at the beginning can improve its tier.
fn tier(title: &str, query: &[u8]) -> f64 {
    let mut active = Vec::new();
    let mut next = Vec::new();
    for (start, ch) in title.char_indices() {
        let Some(first) = initial(ch) else {
            active.clear();
            continue;
        };
        active.push((0, start == 0));
        let syllable = sound(ch).as_bytes();
        for (offset, prefix) in active.drain(..) {
            if query[offset] != first {
                continue;
            }
            next.push((offset + 1, prefix));
            if syllable.len() > 1 && query[offset..].starts_with(syllable) {
                next.push((offset + syllable.len(), prefix));
            }
        }
        next.sort_unstable();
        next.dedup();
        if let Some(&(end, prefix)) = next.last() {
            if end == query.len() {
                return if !prefix {
                    1.0
                } else if start + ch.len_utf8() == title.len() {
                    2.5
                } else {
                    1.5
                };
            }
        }
        std::mem::swap(&mut active, &mut next);
    }
    0.0
}

fn sync_titles(db: &Connection) -> Result<()> {
    let initialized: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_temp_master WHERE name='title_pairs')",
        [],
        |row| row.get(0),
    )?;
    if !initialized {
        db.execute_batch(
            "CREATE TEMP TABLE title_pairs (pair INTEGER, id TEXT, PRIMARY KEY(pair,id)) WITHOUT ROWID;
             CREATE INDEX temp.title_pairs_id ON title_pairs(id);
             CREATE TEMP TABLE dirty_titles (id TEXT PRIMARY KEY) WITHOUT ROWID;
             CREATE TEMP TRIGGER title_insert AFTER INSERT ON main.memos BEGIN
               INSERT INTO dirty_titles VALUES(NEW.id) ON CONFLICT DO NOTHING;
             END;
             CREATE TEMP TRIGGER title_update AFTER UPDATE OF id,title ON main.memos
             WHEN OLD.id IS NOT NEW.id OR OLD.title IS NOT NEW.title BEGIN
               INSERT INTO dirty_titles VALUES(OLD.id),(NEW.id) ON CONFLICT DO NOTHING;
             END;
             CREATE TEMP TRIGGER title_delete AFTER DELETE ON main.memos BEGIN
               INSERT INTO dirty_titles VALUES(OLD.id) ON CONFLICT DO NOTHING;
             END;"
        )?;
    } else {
        db.execute(
            "DELETE FROM title_pairs WHERE id IN (SELECT id FROM dirty_titles)",
            [],
        )?;
    }
    let mut titles = db.prepare(if initialized {
        "SELECT m.id,m.title FROM dirty_titles d CROSS JOIN memos m ON m.id=d.id WHERE m.title IS NOT NULL"
    } else {
        "SELECT id,title FROM memos WHERE title IS NOT NULL"
    })?;
    let mut insert = db.prepare("INSERT INTO title_pairs VALUES (?1,?2)")?;
    let mut rows = titles.query([])?;
    while let Some(row) = rows.next()? {
        let title = row.get_ref(1)?.as_str()?;
        if !title.chars().any(|ch| ch.to_pinyin().is_some()) {
            continue;
        }
        for pair in prefixes(title) {
            insert.execute(params![pair, row.get_ref(0)?.as_str()?])?;
        }
    }
    db.execute("DELETE FROM dirty_titles", [])?;
    Ok(())
}

pub(super) fn matches(db: &Connection, query: &str) -> Result<String> {
    sync_titles(db)?;
    let bytes = query.as_bytes();
    let pair = u16::from_be_bytes([bytes[0], bytes[1]]);
    let mut stmt = db.prepare(
        "SELECT m.id,m.title FROM title_pairs p CROSS JOIN memos m ON m.id=p.id WHERE p.pair=?1",
    )?;
    let mut rows = stmt.query([pair])?;
    let mut hits = serde_json::Map::new();
    while let Some(row) = rows.next()? {
        let score = tier(row.get_ref(1)?.as_str()?.trim(), bytes);
        if score > 0.0 {
            hits.insert(row.get(0)?, score.into());
        }
    }
    Ok(serde_json::Value::Object(hits).to_string())
}
