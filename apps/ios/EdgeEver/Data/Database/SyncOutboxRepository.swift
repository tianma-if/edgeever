import Foundation
import GRDB

final class SyncOutboxRepository: @unchecked Sendable {
    private let dbQueue: DatabaseQueue

    init(dbQueue: DatabaseQueue) {
        self.dbQueue = dbQueue
    }

    static func createQueueId(memoId: String) -> String { "memo.create:\(memoId)" }
    static func updateQueueId(memoId: String) -> String { "memo.update:\(memoId)" }

    func enqueueCreate(scope: String, payload: MemoCreatePayload) throws {
        let now = EdgeEverDate.nowString()
        let id = Self.createQueueId(memoId: payload.memoId)
        let payloadJSON = try String(data: EdgeEverJSON.encoder.encode(payload), encoding: .utf8) ?? "{}"
        try dbQueue.write { db in
            let existingVersion = try Int.fetchOne(
                db,
                sql: "SELECT version FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                arguments: [scope, id]
            ) ?? 0
            let createdAt = try String.fetchOne(
                db,
                sql: "SELECT created_at FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                arguments: [scope, id]
            ) ?? now
            try db.execute(
                sql: """
                INSERT OR REPLACE INTO mobile_sync_outbox
                  (scope, id, kind, memo_id, status, payload_json, attempt_count, last_error,
                   retryable, next_attempt_at, created_at, updated_at, version)
                VALUES (?, ?, ?, ?, 'pending', ?, 0, NULL, 1, NULL, ?, ?, ?)
                """,
                arguments: [scope, id, OutboxKind.memoCreate.rawValue, payload.memoId, payloadJSON, createdAt, now, existingVersion + 1]
            )
        }
    }

    func enqueueUpdate(scope: String, payload: MemoUpdatePayload) throws {
        let now = EdgeEverDate.nowString()
        let createId = Self.createQueueId(memoId: payload.memoId)
        let updateId = Self.updateQueueId(memoId: payload.memoId)
        let updateJSON = try String(data: EdgeEverJSON.encoder.encode(payload), encoding: .utf8) ?? "{}"

        try dbQueue.write { db in
            // Create-absorbs-update: fold into pending create if present.
            if let createRow = try Row.fetchOne(
                db,
                sql: "SELECT * FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                arguments: [scope, createId]
            ) {
                var createPayload = try EdgeEverJSON.decoder.decode(
                    MemoCreatePayload.self,
                    from: Data((createRow["payload_json"] as String).utf8)
                )
                createPayload.title = payload.title
                createPayload.contentMarkdown = payload.contentMarkdown
                if let contentJson = payload.contentJson {
                    createPayload.contentJson = contentJson
                }
                createPayload.notebookId = payload.notebookId
                createPayload.tags = payload.tags
                let json = try String(data: EdgeEverJSON.encoder.encode(createPayload), encoding: .utf8) ?? "{}"
                let version: Int = createRow["version"]
                try db.execute(
                    sql: """
                    UPDATE mobile_sync_outbox
                    SET status = 'pending', payload_json = ?, last_error = NULL, retryable = 1, next_attempt_at = NULL,
                        updated_at = ?, version = ?
                    WHERE scope = ? AND id = ?
                    """,
                    arguments: [json, now, version + 1, scope, createId]
                )
                return
            }

            // Never enqueue a bare update for offline `local:` ids — server has no such memo.
            // Without a pending create this would loop as "Memo not found".
            if payload.memoId.hasPrefix("local:") {
                let createPayload = MemoCreatePayload(
                    memoId: payload.memoId,
                    title: payload.title,
                    contentMarkdown: payload.contentMarkdown,
                    contentJson: payload.contentJson,
                    notebookId: payload.notebookId,
                    tags: payload.tags,
                    createdAt: now
                )
                let json = try String(data: EdgeEverJSON.encoder.encode(createPayload), encoding: .utf8) ?? "{}"
                let existingVersion = try Int.fetchOne(
                    db,
                    sql: "SELECT version FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                    arguments: [scope, createId]
                ) ?? 0
                try db.execute(
                    sql: """
                    INSERT OR REPLACE INTO mobile_sync_outbox
                      (scope, id, kind, memo_id, status, payload_json, attempt_count, last_error,
                       next_attempt_at, created_at, updated_at, version)
                    VALUES (?, ?, ?, ?, 'pending', ?, 0, NULL, NULL, ?, ?, ?)
                    """,
                    arguments: [
                        scope, createId, OutboxKind.memoCreate.rawValue, payload.memoId, json,
                        now, now, existingVersion + 1,
                    ]
                )
                return
            }

            let existingVersion = try Int.fetchOne(
                db,
                sql: "SELECT version FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                arguments: [scope, updateId]
            ) ?? 0
            let createdAt = try String.fetchOne(
                db,
                sql: "SELECT created_at FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                arguments: [scope, updateId]
            ) ?? now
            let attemptCount = try Int.fetchOne(
                db,
                sql: "SELECT attempt_count FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                arguments: [scope, updateId]
            ) ?? 0
            try db.execute(
                sql: """
                INSERT OR REPLACE INTO mobile_sync_outbox
                  (scope, id, kind, memo_id, status, payload_json, attempt_count, last_error,
                   retryable, next_attempt_at, created_at, updated_at, version)
                VALUES (?, ?, ?, ?, 'pending', ?, ?, NULL, 1, NULL, ?, ?, ?)
                """,
                arguments: [
                    scope, updateId, OutboxKind.memoUpdate.rawValue, payload.memoId, updateJSON,
                    attemptCount, createdAt, now, existingVersion + 1,
                ]
            )
        }
    }

    /// Clear backoff so error/conflict items retry immediately (Android force flush).
    func armImmediateRetry(scope: String, includeNonRetryable: Bool = true) throws {
        try dbQueue.write { db in
            if includeNonRetryable {
                try db.execute(
                    sql: """
                    UPDATE mobile_sync_outbox
                    SET status = CASE WHEN status IN ('error', 'conflict', 'syncing') THEN 'pending' ELSE status END,
                        retryable = 1,
                        next_attempt_at = NULL,
                        updated_at = ?
                    WHERE scope = ?
                      AND status IN ('pending', 'error', 'syncing', 'conflict')
                    """,
                    arguments: [EdgeEverDate.nowString(), scope]
                )
            } else {
                try db.execute(
                    sql: """
                    UPDATE mobile_sync_outbox
                    SET status = CASE WHEN status IN ('error', 'conflict', 'syncing') THEN 'pending' ELSE status END,
                        next_attempt_at = NULL,
                        updated_at = ?
                    WHERE scope = ?
                      AND status IN ('pending', 'error', 'syncing', 'conflict')
                      AND (status != 'error' OR retryable = 1)
                    """,
                    arguments: [EdgeEverDate.nowString(), scope]
                )
            }
        }
    }

    func cancelMemo(scope: String, memoId: String) throws {
        try dbQueue.write { db in
            try db.execute(sql: "DELETE FROM mobile_sync_outbox WHERE scope = ? AND memo_id = ?", arguments: [scope, memoId])
        }
    }

    func listItems(scope: String) throws -> [OutboxItem] {
        try dbQueue.read { db in
            let rows = try Row.fetchAll(
                db,
                sql: "SELECT * FROM mobile_sync_outbox WHERE scope = ? ORDER BY updated_at DESC",
                arguments: [scope]
            )
            return rows.compactMap { Self.item(from: $0) }
        }
    }

    func flushableItems(scope: String, now: Date = Date()) throws -> [OutboxItem] {
        let nowString = ISO8601DateFormatter.edgeEver.string(from: now)
        return try dbQueue.read { db in
            // Include `conflict` so a rebase retry can clear stale-base conflicts
            // (expectedRevision lag after a successful prior sync).
            let rows = try Row.fetchAll(
                db,
                sql: """
                SELECT * FROM mobile_sync_outbox
                WHERE scope = ?
                  AND status IN ('pending', 'error', 'syncing', 'conflict')
                  AND (status != 'error' OR retryable = 1)
                  AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
                ORDER BY created_at ASC
                """,
                arguments: [scope, nowString]
            )
            return rows.compactMap { Self.item(from: $0) }
        }
    }

    func markSyncing(scope: String, id: String, expectedVersion: Int) throws -> Bool {
        try dbQueue.write { db in
            try db.execute(
                sql: """
                UPDATE mobile_sync_outbox
                SET status = 'syncing', updated_at = ?
                WHERE scope = ? AND id = ? AND version = ?
                """,
                arguments: [EdgeEverDate.nowString(), scope, id, expectedVersion]
            )
            return db.changesCount > 0
        }
    }

    func remove(scope: String, id: String, expectedVersion: Int?) throws -> Bool {
        try dbQueue.write { db in
            if let expectedVersion {
                try db.execute(
                    sql: "DELETE FROM mobile_sync_outbox WHERE scope = ? AND id = ? AND version = ?",
                    arguments: [scope, id, expectedVersion]
                )
            } else {
                try db.execute(
                    sql: "DELETE FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                    arguments: [scope, id]
                )
            }
            return db.changesCount > 0
        }
    }

    func updateStatus(
        scope: String,
        id: String,
        expectedVersion: Int,
        status: OutboxStatus,
        attemptCount: Int,
        lastError: String?,
        retryable: Bool = true,
        nextAttemptAt: String?
    ) throws {
        try dbQueue.write { db in
            try db.execute(
                sql: """
                UPDATE mobile_sync_outbox
                SET status = ?, attempt_count = ?, last_error = ?, retryable = ?, next_attempt_at = ?, updated_at = ?
                WHERE scope = ? AND id = ? AND version = ?
                """,
                arguments: [
                    status.rawValue, attemptCount, lastError, retryable ? 1 : 0, nextAttemptAt, EdgeEverDate.nowString(),
                    scope, id, expectedVersion,
                ]
            )
        }
    }

    func promoteCreateToUpdate(scope: String, createId: String, expectedVersion: Int, memo: MemoDetail) throws -> MemoDetail? {
        // If create row still exists at same version, remove it (caller remaps id).
        // If version advanced (user edited during sync), convert remaining create payload to update
        // and return a merged MemoDetail preserving newer local content on the server's id/revision.
        try dbQueue.write { db in
            guard let row = try Row.fetchOne(
                db,
                sql: "SELECT * FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                arguments: [scope, createId]
            ) else { return nil }

            let version: Int = row["version"]
            if version == expectedVersion {
                try db.execute(sql: "DELETE FROM mobile_sync_outbox WHERE scope = ? AND id = ?", arguments: [scope, createId])
                return memo
            }
            // Rebase: convert create → update with new revision base
            guard let createPayload = try? EdgeEverJSON.decoder.decode(
                MemoCreatePayload.self,
                from: Data((row["payload_json"] as String).utf8)
            ) else { return nil }
            let update = MemoUpdatePayload(
                memoId: memo.id,
                expectedRevision: memo.revision,
                expectedContentHash: memo.contentHash,
                title: createPayload.title,
                contentMarkdown: createPayload.contentMarkdown,
                contentJson: createPayload.contentJson,
                notebookId: createPayload.notebookId,
                tags: createPayload.tags
            )
            let json = try String(data: EdgeEverJSON.encoder.encode(update), encoding: .utf8) ?? "{}"
            let updateId = Self.updateQueueId(memoId: memo.id)
            let now = EdgeEverDate.nowString()
            try db.execute(sql: "DELETE FROM mobile_sync_outbox WHERE scope = ? AND id = ?", arguments: [scope, createId])
            try db.execute(
                sql: """
                INSERT OR REPLACE INTO mobile_sync_outbox
                  (scope, id, kind, memo_id, status, payload_json, attempt_count, last_error,
                   next_attempt_at, created_at, updated_at, version)
                VALUES (?, ?, 'memo.update', ?, 'pending', ?, 0, NULL, NULL, ?, ?, 1)
                """,
                arguments: [scope, updateId, memo.id, json, now, now]
            )
            var merged = memo
            merged.notebookId = createPayload.notebookId
            merged.title = createPayload.title
            merged.contentMarkdown = createPayload.contentMarkdown
            merged.contentText = createPayload.contentMarkdown
            merged.excerpt = String(createPayload.contentMarkdown.prefix(160))
            merged.tags = createPayload.tags
            merged.updatedAt = (row["updated_at"] as String?) ?? now
            if let rawJson = createPayload.contentJson, let parsed = try? JSONValue.parse(rawJson) {
                merged.contentJson = parsed
            }
            return merged
        }
    }

    func rebaseUpdate(scope: String, id: String, syncedVersion: Int, memo: MemoDetail) throws {
        try dbQueue.write { db in
            guard let row = try Row.fetchOne(
                db,
                sql: "SELECT * FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                arguments: [scope, id]
            ) else { return }
            let version: Int = row["version"]
            guard version > syncedVersion, row["kind"] as String == OutboxKind.memoUpdate.rawValue else { return }
            var payload = try EdgeEverJSON.decoder.decode(
                MemoUpdatePayload.self,
                from: Data((row["payload_json"] as String).utf8)
            )
            payload.expectedRevision = memo.revision
            payload.expectedContentHash = memo.contentHash
            let json = try String(data: EdgeEverJSON.encoder.encode(payload), encoding: .utf8) ?? "{}"
            try db.execute(
                sql: """
                UPDATE mobile_sync_outbox
                SET payload_json = ?, status = 'pending', last_error = NULL, next_attempt_at = NULL, updated_at = ?
                WHERE scope = ? AND id = ?
                """,
                arguments: [json, EdgeEverDate.nowString(), scope, id]
            )
        }
    }

    func pendingCreate(scope: String, memoId: String) throws -> OutboxItem? {
        try dbQueue.read { db in
            let id = Self.createQueueId(memoId: memoId)
            guard let row = try Row.fetchOne(
                db,
                sql: "SELECT * FROM mobile_sync_outbox WHERE scope = ? AND id = ?",
                arguments: [scope, id]
            ) else { return nil }
            return Self.item(from: row)
        }
    }

    private static func item(from row: Row) -> OutboxItem? {
        guard
            let kind = OutboxKind(rawValue: row["kind"]),
            let status = OutboxStatus(rawValue: row["status"])
        else { return nil }
        return OutboxItem(
            id: row["id"],
            kind: kind,
            memoId: row["memo_id"],
            status: status,
            payloadJSON: row["payload_json"],
            attemptCount: row["attempt_count"],
            lastError: row["last_error"],
            retryable: (row["retryable"] as Int? ?? 1) != 0,
            nextAttemptAt: row["next_attempt_at"],
            createdAt: row["created_at"],
            updatedAt: row["updated_at"],
            version: row["version"]
        )
    }
}

enum SyncRetry {
    static let maxRetryAfterSeconds: Double = 15 * 60

    static func nextAttemptAt(
        attemptCount: Int,
        retryAfterSeconds: Int? = nil,
        from date: Date = Date()
    ) -> String {
        // Exponential-ish backoff: 2^min(attempt,6) seconds, honoring server Retry-After when longer.
        let backoff = pow(2.0, Double(min(attemptCount, 6)))
        let serverDelay = retryAfterSeconds.map { min(Double(max(0, $0)), maxRetryAfterSeconds) } ?? 0
        let at = date.addingTimeInterval(max(backoff, serverDelay))
        return ISO8601DateFormatter.edgeEver.string(from: at)
    }
}
