import Foundation
import GRDB
import NaturalLanguage

struct LocalMemoListParams: Sendable {
    var notebookId: String? = nil
    var notebookIds: [String]? = nil
    var q: String? = nil
    var tag: String? = nil
    var trash: Bool = false
    var sort: MemoSortMode = .updatedDesc
    var pinnedFirst = true
    var filter: MemoFilterMode = .all
    var limit: Int = 50
    var offset: Int = 0
}

struct LocalMemoListResult: Sendable {
    var memos: [MemoSummary]
    var totalCount: Int
    var nextOffset: Int?
}

struct LocalSearchPlan: Sendable, Equatable {
    var strictTokens: [String]
    var relaxedGroups: [[String]]
    var coverageTerms: [String]
}

enum LocalSearchQueryPlanner {
    static let haystackSQL = "lower(COALESCE(NULLIF(title, ''), '无标题笔记') || ' ' || content_text || ' ' || tags_text)"

    static func titleMatchTierClause(
        rawQuery: String,
        plan: LocalSearchPlan,
        relaxed: Bool
    ) -> (sql: String, args: [String])? {
        let qLower = rawQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !qLower.isEmpty else { return nil }
        let titleExpr = "trim(lower(COALESCE(title, '')))"
        var branches = [
            "WHEN \(titleExpr) = ? THEN 4",
            "WHEN instr(\(titleExpr), ?) = 1 THEN 3",
            "WHEN instr(\(titleExpr), ?) > 0 THEN 2",
        ]
        var args = [qLower, qLower, qLower]
        if relaxed {
            let source = plan.coverageTerms.isEmpty ? plan.strictTokens : plan.coverageTerms
            let partialTerms = source.filter { !$0.isEmpty && $0 != qLower }
            if !partialTerms.isEmpty {
                let expr = partialTerms.map { _ in "instr(\(titleExpr), ?) > 0" }.joined(separator: " OR ")
                branches.append("WHEN (\(expr)) THEN 1")
                args.append(contentsOf: partialTerms)
            }
        } else if plan.strictTokens.count > 1 || (plan.strictTokens.count == 1 && plan.strictTokens[0] != qLower) {
            let tokens = plan.strictTokens.filter { !$0.isEmpty }
            if !tokens.isEmpty {
                let expr = tokens.map { _ in "instr(\(titleExpr), ?) > 0" }.joined(separator: " AND ")
                branches.append("WHEN (\(expr)) THEN 1")
                args.append(contentsOf: tokens)
            }
        }
        return ("(CASE \(branches.joined(separator: " ")) ELSE 0 END)", args)
    }

    private static func isCJK(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.value {
        case 0x3040...0x309F, 0x30A0...0x30FF, 0x3400...0x4DBF,
             0x4E00...0x9FFF, 0xAC00...0xD7AF, 0xF900...0xFAFF,
             0x20000...0x2A6DF, 0x2A700...0x2B73F, 0x2B740...0x2B81F,
             0x2B820...0x2CEAF, 0x2CEB0...0x2EBEF, 0x30000...0x3134F:
            return true
        default:
            return false
        }
    }

    private static func isCJKChar(_ ch: Character) -> Bool {
        ch.unicodeScalars.contains(where: isCJK)
    }

    private static func isWordChar(_ ch: Character) -> Bool {
        ch == "_" || ch.isLetter || ch.isNumber
    }

    private static func dedup(_ tokens: [String], limit: Int) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for raw in tokens {
            let norm = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            guard !norm.isEmpty, seen.insert(norm).inserted else { continue }
            out.append(norm)
            if out.count >= limit { break }
        }
        return out
    }

    private static func dedupGroups(_ groups: [[String]]) -> [[String]] {
        var seen = Set<String>()
        var out: [[String]] = []
        for group in groups {
            let clean = dedup(group, limit: 8)
            guard !clean.isEmpty else { continue }
            let key = clean.joined(separator: "\u{0000}")
            guard seen.insert(key).inserted else { continue }
            out.append(clean)
            if out.count >= 12 { break }
        }
        return out
    }

    private static func segmentCJKRun(_ part: String) -> [String] {
        let chars = Array(part)
        if chars.count <= 1 { return [part] }

        let tokenizer = NLTokenizer(unit: .word)
        tokenizer.string = part
        tokenizer.setLanguage(.simplifiedChinese)

        var segSpans: [(text: String, start: Int, len: Int)] = []
        var cursor = 0
        tokenizer.enumerateTokens(in: part.startIndex..<part.endIndex) { range, _ in
            let seg = String(part[range])
            let len = seg.count
            if len > 0 {
                segSpans.append((seg, cursor, len))
                cursor += len
            }
            return true
        }
        if segSpans.isEmpty || cursor != chars.count {
            segSpans = [(part, 0, chars.count)]
        }

        let multiSegStarts = Set(segSpans.filter { $0.len >= 2 }.map(\.start))
        var covered = Array(repeating: false, count: chars.count)
        var strictTokens: [String] = []

        for span in segSpans where span.len >= 2 {
            strictTokens.append(span.text)
            for offset in 0..<span.len where span.start + offset < chars.count {
                covered[span.start + offset] = true
            }
        }

        for i in 0..<chars.count where !covered[i] {
            if i > 0 && (i + 1 >= chars.count || multiSegStarts.contains(i + 1)) {
                strictTokens.append(String([chars[i - 1], chars[i]]))
                covered[i] = true
            } else if i + 1 < chars.count {
                strictTokens.append(String([chars[i], chars[i + 1]]))
                covered[i] = true
                covered[i + 1] = true
            } else if i > 0 {
                strictTokens.append(String([chars[i - 1], chars[i]]))
                covered[i] = true
            }
        }

        return dedup(strictTokens, limit: 16)
    }

    static func buildPlan(rawQuery: String) -> LocalSearchPlan? {
        let trimmed = rawQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        let trimmedChars = Array(trimmed)
        if trimmedChars.count == 1, isCJKChar(trimmedChars[0]) {
            let single = trimmed.lowercased()
            return LocalSearchPlan(strictTokens: [single], relaxedGroups: [], coverageTerms: [single])
        }

        var parts: [(text: String, isCJK: Bool)] = []
        var current = ""
        var currentCJK: Bool? = nil

        for ch in trimmed {
            if !isWordChar(ch) {
                if !current.isEmpty {
                    parts.append((current, currentCJK ?? false))
                    current = ""
                    currentCJK = nil
                }
                continue
            }
            let cjk = isCJKChar(ch)
            if let prev = currentCJK, prev != cjk {
                parts.append((current, prev))
                current = ""
            }
            current.append(ch)
            currentCJK = cjk
        }
        if !current.isEmpty {
            parts.append((current, currentCJK ?? false))
        }

        var groups: [[String]] = []
        for part in parts.prefix(8) {
            if part.isCJK {
                let tokens = segmentCJKRun(part.text)
                if !tokens.isEmpty { groups.append(tokens) }
            } else {
                groups.append([part.text.lowercased()])
            }
        }

        let strictTokens = dedup(groups.flatMap { $0 }, limit: 16)
        if strictTokens.isEmpty {
            let literal = trimmed.lowercased()
            return LocalSearchPlan(strictTokens: [literal], relaxedGroups: [], coverageTerms: [literal])
        }

        var candidateRelaxed: [[String]] = []
        if groups.count == 1 {
            let only = groups[0]
            if only.count > 1 {
                candidateRelaxed = only.filter { $0.count >= 2 }.map { [$0] }
            }
        } else if groups.count > 1 {
            candidateRelaxed = groups
        }

        let relaxedGroups = dedupGroups(candidateRelaxed)
        let isRedundant = relaxedGroups.isEmpty || (
            relaxedGroups.count == 1
                && relaxedGroups[0].count == strictTokens.count
                && relaxedGroups[0].allSatisfy { strictTokens.contains($0) }
        )

        return LocalSearchPlan(
            strictTokens: strictTokens,
            relaxedGroups: isRedundant ? [] : relaxedGroups,
            coverageTerms: Array(strictTokens.prefix(12))
        )
    }
}

final class LocalMirrorRepository: @unchecked Sendable {
    private let dbQueue: DatabaseQueue

    init(dbQueue: DatabaseQueue) {
        self.dbQueue = dbQueue
    }

    func isInitialized(scope: String) throws -> Bool {
        try dbQueue.read { db in
            let rows = try Row.fetchAll(
                db,
                sql: "SELECT key, value FROM mobile_sync_meta WHERE scope = ? AND key IN ('cursor', 'identity')",
                arguments: [scope]
            )
            var cursor: String?
            var identity: String?
            for row in rows {
                let key: String = row["key"]
                let value: String = row["value"]
                if key == "cursor" { cursor = value }
                if key == "identity" { identity = value }
            }
            return SyncProtocol.isMetadataInitialized(cursorValue: cursor, identityValue: identity)
        }
    }

    func listNotebooks(scope: String) throws -> [Notebook] {
        try dbQueue.read { db in
            let rows = try Row.fetchAll(
                db,
                sql: """
                SELECT n.data_json,
                       COUNT(CASE WHEN m.is_deleted = 0 THEN 1 END) AS memo_count,
                       MAX(CASE WHEN m.is_deleted = 0 THEN m.updated_at END) AS last_memo_updated_at
                FROM mobile_notebooks n
                LEFT JOIN mobile_memos m ON m.scope = n.scope AND m.notebook_id = n.id
                WHERE n.scope = ?
                GROUP BY n.id, n.data_json
                ORDER BY n.sort_order ASC, n.name COLLATE NOCASE ASC
                """,
                arguments: [scope]
            )
            return try rows.map { row in
                var notebook = try EdgeEverJSON.decoder.decode(Notebook.self, from: Data((row["data_json"] as String).utf8))
                notebook.memoCount = row["memo_count"]
                notebook.lastMemoUpdatedAt = row["last_memo_updated_at"]
                return notebook
            }
        }
    }

    func saveNotebook(scope: String, notebook: Notebook) throws {
        try dbQueue.write { db in
            try upsertNotebook(db, scope: scope, notebook: notebook)
        }
    }

    func listTags(scope: String) throws -> [TagSummary] {
        try dbQueue.read { db in
            let rows = try Row.fetchAll(
                db,
                sql: "SELECT data_json FROM mobile_memos WHERE scope = ? AND is_deleted = 0",
                arguments: [scope]
            )
            var summaries: [String: (memoCount: Int, updatedAt: String?)] = [:]
            for row in rows {
                let raw = row["data_json"] as String
                guard let memo = try? EdgeEverJSON.decoder.decode(MemoDetail.self, from: Data(raw.utf8)) else { continue }
                for name in Set(memo.tags.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }).filter({ !$0.isEmpty }) {
                    var summary = summaries[name] ?? (memoCount: 0, updatedAt: nil)
                    summary.memoCount += 1
                    if summary.updatedAt == nil || memo.updatedAt > summary.updatedAt! {
                        summary.updatedAt = memo.updatedAt
                    }
                    summaries[name] = summary
                }
            }
            return summaries
                .map { TagSummary(name: $0.key, memoCount: $0.value.memoCount, updatedAt: $0.value.updatedAt) }
                .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        }
    }

    func listMemos(scope: String, params: LocalMemoListParams) throws -> LocalMemoListResult {
        try dbQueue.read { db in
            var baseConditions = ["scope = ?", "is_deleted = ?"]
            var baseArguments: [any DatabaseValueConvertible] = [scope, params.trash ? 1 : 0]

            if let notebookIds = params.notebookIds, !notebookIds.isEmpty {
                baseConditions.append("notebook_id IN (\(notebookIds.map { _ in "?" }.joined(separator: ",")))")
                baseArguments.append(contentsOf: notebookIds)
            } else if let notebookId = params.notebookId {
                baseConditions.append("notebook_id = ?")
                baseArguments.append(notebookId)
            }
            switch params.filter {
            case .all: break
            case .tagged: baseConditions.append("tags_text <> ''")
            case .untagged: baseConditions.append("tags_text = ''")
            case .pinned: baseConditions.append("is_pinned = 1")
            }

            let orderBy: String
            if params.trash {
                orderBy = "deleted_at DESC, id DESC"
            } else {
                let prefix = params.pinnedFirst ? "is_pinned DESC, " : ""
                switch params.sort {
                case .updatedAsc: orderBy = prefix + "updated_at ASC, id ASC"
                case .createdDesc: orderBy = prefix + "created_at DESC, id DESC"
                case .createdAsc: orderBy = prefix + "created_at ASC, id ASC"
                case .titleAsc: orderBy = prefix + "title COLLATE NOCASE ASC, updated_at DESC, id DESC"
                case .titleDesc: orderBy = prefix + "title COLLATE NOCASE DESC, updated_at DESC, id DESC"
                case .updatedDesc: orderBy = prefix + "updated_at DESC, id DESC"
                }
            }

            let tag = params.tag?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let limit = params.limit
            let offset = max(0, params.offset)

            let decodeRows = { (rows: [Row]) -> [MemoSummary] in
                var memos: [MemoSummary] = []
                memos.reserveCapacity(rows.count)
                for row in rows {
                    let raw = row["data_json"] as String
                    guard let detail = try? EdgeEverJSON.decoder.decode(MemoDetail.self, from: Data(raw.utf8)) else {
                        #if DEBUG
                        print("LocalMirrorRepository.listMemos: skipped undecodable memo json length=\(raw.count)")
                        #endif
                        continue
                    }
                    memos.append(detail.asSummary())
                }
                return memos
            }

            func runQuery(
                searchWhere: String?,
                searchArgs: [String],
                titleTier: (sql: String, args: [String])?,
                coverageTerms: [String]?
            ) throws -> LocalMemoListResult {
                var conditions = baseConditions
                var whereArgs = baseArguments
                if let searchWhere {
                    conditions.append("(\(searchWhere))")
                    whereArgs.append(contentsOf: searchArgs)
                }
                let whereSQL = conditions.joined(separator: " AND ")

                var orderParts: [String] = []
                var orderArgs: [any DatabaseValueConvertible] = []
                if let terms = coverageTerms, !terms.isEmpty {
                    let coverageExpr = terms
                        .map { _ in "CASE WHEN instr(\(LocalSearchQueryPlanner.haystackSQL), ?) > 0 THEN 1 ELSE 0 END" }
                        .joined(separator: " + ")
                    orderParts.append("(\(coverageExpr)) DESC")
                    orderArgs.append(contentsOf: terms)
                }
                if let titleTier {
                    orderParts.append("\(titleTier.sql) DESC")
                    orderArgs.append(contentsOf: titleTier.args)
                }
                orderParts.append(orderBy)
                let orderSQL = orderParts.joined(separator: ", ")

                if !tag.isEmpty {
                    let rows = try Row.fetchAll(
                        db,
                        sql: "SELECT data_json FROM mobile_memos WHERE \(whereSQL) ORDER BY \(orderSQL)",
                        arguments: StatementArguments(whereArgs + orderArgs)
                    )
                    let memos = decodeRows(rows).filter { MobileUI.memoHasExactTag(tags: $0.tags, tag: tag) }
                    let page = Array(memos.dropFirst(offset).prefix(limit))
                    let next = offset + page.count
                    return LocalMemoListResult(memos: page, totalCount: memos.count, nextOffset: next < memos.count ? next : nil)
                }

                let count = try Int.fetchOne(
                    db,
                    sql: "SELECT COUNT(*) FROM mobile_memos WHERE \(whereSQL)",
                    arguments: StatementArguments(whereArgs)
                ) ?? 0
                if count == 0 {
                    return LocalMemoListResult(memos: [], totalCount: 0, nextOffset: nil)
                }
                var listArgs = whereArgs + orderArgs
                listArgs.append(limit)
                listArgs.append(offset)
                let rows = try Row.fetchAll(
                    db,
                    sql: "SELECT data_json FROM mobile_memos WHERE \(whereSQL) ORDER BY \(orderSQL) LIMIT ? OFFSET ?",
                    arguments: StatementArguments(listArgs)
                )
                // Skip corrupt rows instead of failing the entire list (one bad data_json must not blank the feed).
                let memos = decodeRows(rows)
                let next = offset + rows.count
                return LocalMemoListResult(memos: memos, totalCount: count, nextOffset: next < count ? next : nil)
            }

            guard let rawQuery = params.q, let plan = LocalSearchQueryPlanner.buildPlan(rawQuery: rawQuery) else {
                return try runQuery(searchWhere: nil, searchArgs: [], titleTier: nil, coverageTerms: nil)
            }

            let strictWhere = plan.strictTokens
                .map { _ in "instr(\(LocalSearchQueryPlanner.haystackSQL), ?) > 0" }
                .joined(separator: " AND ")
            let strictTier = LocalSearchQueryPlanner.titleMatchTierClause(rawQuery: rawQuery, plan: plan, relaxed: false)
            let strictResult = try runQuery(
                searchWhere: strictWhere,
                searchArgs: plan.strictTokens,
                titleTier: strictTier,
                coverageTerms: nil
            )
            if strictResult.totalCount > 0 || plan.relaxedGroups.isEmpty {
                return strictResult
            }

            var relaxedArgs: [String] = []
            let relaxedWhere = plan.relaxedGroups.map { group in
                let parts = group.map { token -> String in
                    relaxedArgs.append(token)
                    return "instr(\(LocalSearchQueryPlanner.haystackSQL), ?) > 0"
                }
                return parts.count == 1 ? parts[0] : "(\(parts.joined(separator: " AND ")))"
            }.joined(separator: " OR ")
            let relaxedTier = LocalSearchQueryPlanner.titleMatchTierClause(rawQuery: rawQuery, plan: plan, relaxed: true)
            return try runQuery(
                searchWhere: relaxedWhere,
                searchArgs: relaxedArgs,
                titleTier: relaxedTier,
                coverageTerms: plan.coverageTerms
            )
        }
    }

    func getMemo(scope: String, id: String) throws -> MemoDetail? {
        try dbQueue.read { db in
            guard let json = try String.fetchOne(
                db,
                sql: "SELECT data_json FROM mobile_memos WHERE scope = ? AND id = ?",
                arguments: [scope, id]
            ) else { return nil }
            return try EdgeEverJSON.decoder.decode(MemoDetail.self, from: Data(json.utf8))
        }
    }

    func resolveMemo(scope: String, id: String) throws -> MemoDetail? {
        if let direct = try getMemo(scope: scope, id: id) { return direct }
        return try dbQueue.read { db in
            guard let remoteId = try String.fetchOne(
                db,
                sql: "SELECT remote_id FROM mobile_id_mappings WHERE scope = ? AND temporary_id = ?",
                arguments: [scope, id]
            ) else { return nil }
            guard let json = try String.fetchOne(
                db,
                sql: "SELECT data_json FROM mobile_memos WHERE scope = ? AND id = ?",
                arguments: [scope, remoteId]
            ) else { return nil }
            return try EdgeEverJSON.decoder.decode(MemoDetail.self, from: Data(json.utf8))
        }
    }

    func upsertMemo(scope: String, memo: MemoDetail) throws {
        try dbQueue.write { db in
            try upsertMemo(db, scope: scope, memo: memo)
        }
    }

    func softDeleteMemo(scope: String, id: String) throws -> Bool {
        guard var memo = try getMemo(scope: scope, id: id), !memo.isDeleted else { return false }
        let now = ISO8601DateFormatter.edgeEver.string(from: Date())
        memo.isDeleted = true
        memo.deletedAt = now
        memo.updatedAt = now
        try upsertMemo(scope: scope, memo: memo)
        return true
    }

    func deleteMemo(scope: String, id: String) throws {
        try dbQueue.write { db in
            try db.execute(sql: "DELETE FROM mobile_memos WHERE scope = ? AND id = ?", arguments: [scope, id])
        }
    }

    func replaceLocalMemoId(scope: String, temporaryId: String, memo: MemoDetail) throws {
        try dbQueue.write { db in
            try upsertMemo(db, scope: scope, memo: memo)
            try db.execute(sql: "DELETE FROM mobile_memos WHERE scope = ? AND id = ?", arguments: [scope, temporaryId])
            try db.execute(
                sql: """
                INSERT OR REPLACE INTO mobile_id_mappings (scope, temporary_id, remote_id, created_at)
                VALUES (?, ?, ?, ?)
                """,
                arguments: [scope, temporaryId, memo.id, ISO8601DateFormatter.edgeEver.string(from: Date())]
            )
        }
    }

    func clearRemoteMirrorPreservingLocal(scope: String) throws {
        try dbQueue.write { db in
            try db.execute(sql: "DELETE FROM mobile_notebooks WHERE scope = ?", arguments: [scope])
            try db.execute(sql: "DELETE FROM mobile_memos WHERE scope = ? AND id NOT LIKE 'local:%'", arguments: [scope])
        }
    }

    func clearSyncCursor(scope: String) throws {
        try dbQueue.write { db in
            try db.execute(
                sql: "DELETE FROM mobile_sync_meta WHERE scope = ? AND key IN ('cursor', 'identity')",
                arguments: [scope]
            )
        }
    }

    func setCursor(scope: String, cursor: Int) throws {
        try dbQueue.write { db in
            try db.execute(
                sql: "INSERT OR REPLACE INTO mobile_sync_meta (scope, key, value) VALUES (?, 'cursor', ?)",
                arguments: [scope, String(cursor)]
            )
        }
    }

    func setIdentity(scope: String, identity: String) throws {
        try dbQueue.write { db in
            try db.execute(
                sql: "INSERT OR REPLACE INTO mobile_sync_meta (scope, key, value) VALUES (?, 'identity', ?)",
                arguments: [scope, identity]
            )
        }
    }

    func getCursor(scope: String) throws -> Int? {
        try dbQueue.read { db in
            guard let value = try String.fetchOne(
                db,
                sql: "SELECT value FROM mobile_sync_meta WHERE scope = ? AND key = 'cursor'",
                arguments: [scope]
            ) else { return nil }
            return Int(value)
        }
    }

    func getIdentity(scope: String) throws -> String? {
        try dbQueue.read { db in
            try String.fetchOne(
                db,
                sql: "SELECT value FROM mobile_sync_meta WHERE scope = ? AND key = 'identity'",
                arguments: [scope]
            )
        }
    }

    func applyBootstrapBatch(scope: String, notebooks: [Notebook]?, memos: [MemoDetail]) throws {
        try dbQueue.write { db in
            if let notebooks {
                for notebook in notebooks {
                    try upsertNotebook(db, scope: scope, notebook: notebook)
                }
            }
            for memo in memos {
                try upsertMemo(db, scope: scope, memo: memo)
            }
        }
    }

    func applyChanges(scope: String, changes: [MobileSyncChange], cursor: Int) throws {
        try dbQueue.write { db in
            for change in changes {
                if change.entityType == "memo" {
                    if let memo = change.memo {
                        try upsertMemo(db, scope: scope, memo: memo)
                    } else {
                        try db.execute(
                            sql: "DELETE FROM mobile_memos WHERE scope = ? AND id = ?",
                            arguments: [scope, change.entityId]
                        )
                    }
                } else if let notebook = change.notebook {
                    try upsertNotebook(db, scope: scope, notebook: notebook)
                } else {
                    try db.execute(
                        sql: "DELETE FROM mobile_notebooks WHERE scope = ? AND id = ?",
                        arguments: [scope, change.entityId]
                    )
                }
            }
            try db.execute(
                sql: "INSERT OR REPLACE INTO mobile_sync_meta (scope, key, value) VALUES (?, 'cursor', ?)",
                arguments: [scope, String(cursor)]
            )
        }
    }

    // MARK: - Private upserts

    private func upsertNotebook(_ db: Database, scope: String, notebook: Notebook) throws {
        let json = try String(data: EdgeEverJSON.encoder.encode(notebook), encoding: .utf8) ?? "{}"
        try db.execute(
            sql: """
            INSERT OR REPLACE INTO mobile_notebooks (scope, id, name, sort_order, data_json)
            VALUES (?, ?, ?, ?, ?)
            """,
            arguments: [scope, notebook.id, notebook.name, notebook.sortOrder, json]
        )
    }

    private func upsertMemo(_ db: Database, scope: String, memo: MemoDetail) throws {
        let json = try String(data: EdgeEverJSON.encoder.encode(memo), encoding: .utf8) ?? "{}"
        try db.execute(
            sql: """
            INSERT OR REPLACE INTO mobile_memos
              (scope, id, notebook_id, title, content_text, tags_text, is_pinned, is_deleted,
               created_at, updated_at, deleted_at, data_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            arguments: [
                scope,
                memo.id,
                memo.notebookId,
                memo.title ?? "",
                memo.contentText,
                memo.tags.joined(separator: " "),
                memo.isPinned ? 1 : 0,
                memo.isDeleted ? 1 : 0,
                memo.createdAt,
                memo.updatedAt,
                memo.deletedAt,
                json,
            ]
        )
    }
}

extension ISO8601DateFormatter {
    static let edgeEver: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    static let edgeEverFallback: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()
}

enum EdgeEverDate {
    static func nowString() -> String {
        ISO8601DateFormatter.edgeEver.string(from: Date())
    }
}
