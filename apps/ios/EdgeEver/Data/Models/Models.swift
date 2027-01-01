import Foundation

// MARK: - Auth

struct AuthUser: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var username: String
    var displayName: String?
    var role: String
}

struct CloudInstanceInfo: Codable, Equatable, Sendable {
    var name: String
    var planCode: String?
    var isTrial: Bool?
    var trialEndsAt: String?
    var billingUrl: String?
}

struct AuthSession: Codable, Equatable, Sendable {
    var authRequired: Bool
    var authenticated: Bool
    var demoMode: Bool
    var publicShareOrigin: String?
    var publicSharingEnabled: Bool?
    var readOnly: Bool?
    var storageQuotaBytes: Int?
    var storageUsedBytes: Int?
    var user: AuthUser?
    var sessionToken: String?
    /// `true` only for a restricted session created with a TOTP recovery code:
    /// the client must force an authenticator rebind before any business API.
    var mfaRebindRequired: Bool?
    var cloud: CloudInstanceInfo?
}

struct LoginInput: Encodable, Sendable {
    var username: String
    var password: String
    var deviceId: String
}

struct MobileSession: Codable, Equatable, Sendable {
    var baseUrl: String
    var token: String
    var user: AuthUser?
    /// Persisted so a cold start of a restricted (recovery-code) session still lands
    /// on the forced rebind screen. Optional for backward-compatible decoding.
    var mfaRebindRequired: Bool?
    var cloud: CloudInstanceInfo?
    var readOnly: Bool?
    var publicSharingEnabled: Bool?
    var storageQuotaBytes: Int?
    var storageUsedBytes: Int?
    /// Last observed `X-EdgeEver-Cloud-Entitlement` header for cross-device subscription sync.
    var entitlementFingerprint: String?

    var isCloudSession: Bool {
        cloud != nil || CloudAccountService.isManagedCloudOrigin(baseUrl)
    }
}

struct InstanceStorageDiagnostics: Codable, Equatable, Sendable {
    var database: String?
    var resources: String?
}

struct InstanceHealth: Codable, Equatable, Sendable {
    var ok: Bool
    var name: String
    var edition: String?
    var cloudName: String?
    var runtime: String?
    var containerImageSource: String?
    var authMode: String?
    var build: String?
    var deploymentVersionCreatedAt: String?
    var migration: String?
    var storage: InstanceStorageDiagnostics?
    var objectStorageProvider: String?
}

struct InstanceRelease: Codable, Equatable, Sendable {
    var version: String
}

struct LoginDeviceSession: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var userAgent: String?
    var label: String?
    var ipAddress: String?
    var ipCountry: String?
    var ipRegion: String?
    var isCurrent: Bool
    var createdAt: String
    var lastSeenAt: String
    var expiresAt: String
}

// MARK: - Notebook / Memo

struct Notebook: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var parentId: String?
    var name: String
    var slug: String?
    var icon: String?
    var color: String?
    var sortOrder: Int
    var memoCount: Int
    var lastMemoUpdatedAt: String?
    var createdAt: String
    var updatedAt: String
}

struct DiagramSummaryPreview: Codable, Equatable, Sendable {
    var nodeCount: Int
    var edgeCount: Int
    var labels: [String]
}

struct TableSummaryPreview: Codable, Equatable, Sendable {
    var fieldCount: Int
    var recordCount: Int
    var fieldNames: [String]
}

struct MemoSummary: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var notebookId: String
    var title: String?
    var excerpt: String
    var diagramKind: String? = nil
    var diagramPreview: DiagramSummaryPreview? = nil
    var structuredTable: Bool? = nil
    var tablePreview: TableSummaryPreview? = nil
    var infographic: Bool? = nil
    var poster: Bool? = nil
    var whiteboard: Bool? = nil
    var tags: [String]
    var isPinned: Bool
    var isArchived: Bool
    var isDeleted: Bool
    var revision: Int
    var createdAt: String
    var updatedAt: String
    var deletedAt: String?
}

struct MemoDetail: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var notebookId: String
    var title: String?
    var excerpt: String
    var diagramKind: String? = nil
    var diagramPreview: DiagramSummaryPreview? = nil
    var structuredTable: Bool? = nil
    var tablePreview: TableSummaryPreview? = nil
    var sharedTableRevision: Int? = nil
    var tableRecordCount: Int? = nil
    var tableTruncated: Bool? = nil
    var infographic: Bool? = nil
    var poster: Bool? = nil
    var whiteboard: Bool? = nil
    var tags: [String]
    var isPinned: Bool
    var isArchived: Bool
    var isDeleted: Bool
    var revision: Int
    var createdAt: String
    var updatedAt: String
    var deletedAt: String?
    var contentJson: JSONValue
    var contentMarkdown: String
    var contentText: String
    var contentHash: String
    var sourceMemoIds: [String]
    var mergeSourceCount: Int
    var mergedIntoMemoId: String?

    var displayTitle: String {
        let t = title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return t.isEmpty ? "无标题笔记" : t
    }

    func asSummary() -> MemoSummary {
        let resolvedType = MemoContentTypeDetector.resolve(from: self)
        return MemoSummary(
            id: id,
            notebookId: notebookId,
            title: title,
            excerpt: excerpt,
            diagramKind: resolvedType.diagramKind,
            diagramPreview: resolvedType.diagramPreview,
            structuredTable: resolvedType.structuredTable,
            tablePreview: resolvedType.tablePreview,
            infographic: resolvedType.infographic,
            poster: resolvedType.poster,
            whiteboard: resolvedType.whiteboard,
            tags: tags,
            isPinned: isPinned,
            isArchived: isArchived,
            isDeleted: isDeleted,
            revision: revision,
            createdAt: createdAt,
            updatedAt: updatedAt,
            deletedAt: deletedAt
        )
    }
}

/// Preserves server-computed memo type metadata when present and falls back to
/// deriving it from `contentMarkdown` for already-cached local SQLite rows.
enum MemoContentTypeDetector {
    struct ResolvedType: Equatable, Sendable {
        var diagramKind: String?
        var diagramPreview: DiagramSummaryPreview?
        var structuredTable: Bool?
        var tablePreview: TableSummaryPreview?
        var infographic: Bool?
        var poster: Bool?
        var whiteboard: Bool?
    }

    private struct RawDiagramPayload: Decodable {
        struct Node: Decodable {
            var id: String
            var label: String?
            var parentId: String?
            var shape: String?
        }
        struct Edge: Decodable {
            var id: String?
        }
        var kind: String
        var nodes: [Node]
        var edges: [Edge]
    }

    static func resolve(from memo: MemoDetail) -> ResolvedType {
        let markdown = memo.contentMarkdown

        let resolvedDiagramKind: String?
        let resolvedDiagramPreview: DiagramSummaryPreview?
        if let kind = memo.diagramKind {
            resolvedDiagramKind = kind
            resolvedDiagramPreview = memo.diagramPreview
        } else if let parsed = parseDiagramSummary(markdown) {
            resolvedDiagramKind = parsed.kind
            resolvedDiagramPreview = parsed.preview
        } else {
            resolvedDiagramKind = nil
            resolvedDiagramPreview = nil
        }

        let resolvedStructuredTable: Bool?
        let resolvedTablePreview: TableSummaryPreview?
        if let flag = memo.structuredTable {
            resolvedStructuredTable = flag ? true : nil
            resolvedTablePreview = flag ? memo.tablePreview : nil
        } else if markdown.contains("<!-- edgeever-table-v1:") {
            resolvedStructuredTable = true
            if let doc = StructuredTableDocument.parse(markdown) {
                let fieldNames = Array(doc.fields.map(\.name).filter { !$0.isEmpty }.prefix(4))
                resolvedTablePreview = TableSummaryPreview(
                    fieldCount: doc.fields.count,
                    recordCount: doc.records.count,
                    fieldNames: fieldNames
                )
            } else {
                resolvedTablePreview = nil
            }
        } else {
            resolvedStructuredTable = nil
            resolvedTablePreview = nil
        }

        let resolvedInfographic: Bool?
        if let flag = memo.infographic {
            resolvedInfographic = flag ? true : nil
        } else if markdown.contains("<!-- edgeever-infographic-v1:") {
            resolvedInfographic = true
        } else {
            resolvedInfographic = nil
        }

        let resolvedPoster: Bool?
        if let flag = memo.poster {
            resolvedPoster = flag ? true : nil
        } else if markdown.contains("<!-- edgeever-poster-v1:") {
            resolvedPoster = true
        } else {
            resolvedPoster = nil
        }

        let resolvedWhiteboard: Bool?
        if let flag = memo.whiteboard {
            resolvedWhiteboard = flag ? true : nil
        } else if markdown.contains("<!-- edgeever-whiteboard-v1:") {
            resolvedWhiteboard = true
        } else {
            resolvedWhiteboard = nil
        }

        return ResolvedType(
            diagramKind: resolvedDiagramKind,
            diagramPreview: resolvedDiagramPreview,
            structuredTable: resolvedStructuredTable,
            tablePreview: resolvedTablePreview,
            infographic: resolvedInfographic,
            poster: resolvedPoster,
            whiteboard: resolvedWhiteboard
        )
    }

    private static func parseDiagramSummary(_ markdown: String) -> (kind: String, preview: DiagramSummaryPreview)? {
        guard markdown.contains("<!-- edgeever-diagram-v1:") else { return nil }
        guard let regex = try? NSRegularExpression(pattern: #"<!--\s*edgeever-diagram-v1:([A-Za-z0-9_\-\s]+?)\s*-->"#),
              let match = regex.firstMatch(in: markdown, range: NSRange(markdown.startIndex..., in: markdown)),
              let range = Range(match.range(at: 1), in: markdown)
        else {
            return nil
        }
        let encoded = markdown[range].filter { !$0.isWhitespace }
        guard let data = decodeBase64URL(String(encoded)),
              let payload = try? JSONDecoder().decode(RawDiagramPayload.self, from: data),
              ["mind-map", "flowchart", "architecture"].contains(payload.kind)
        else {
            return nil
        }
        let roots = Set(payload.nodes.filter { ($0.parentId ?? "").isEmpty }.map(\.id))
        let primary: [RawDiagramPayload.Node]
        if payload.kind == "mind-map" {
            primary = payload.nodes.filter { node in
                guard let parentId = node.parentId, !parentId.isEmpty else { return false }
                return roots.contains(parentId)
            }
        } else if payload.kind == "architecture" {
            primary = payload.nodes.filter { $0.shape == "boundary" }
        } else {
            primary = []
        }
        let candidates = primary.isEmpty ? payload.nodes : primary
        var seen = Set<String>()
        var labels: [String] = []
        for node in candidates {
            let cleaned = (node.label ?? "")
                .components(separatedBy: .whitespacesAndNewlines)
                .filter { !$0.isEmpty }
                .joined(separator: " ")
            guard !cleaned.isEmpty, seen.insert(cleaned).inserted else { continue }
            labels.append(String(cleaned.prefix(48)))
            if labels.count >= 4 { break }
        }
        return (
            kind: payload.kind,
            preview: DiagramSummaryPreview(
                nodeCount: payload.nodes.count,
                edgeCount: payload.edges.count,
                labels: labels
            )
        )
    }

    private static func decodeBase64URL(_ input: String) -> Data? {
        var base64 = input
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let remainder = base64.count % 4
        if remainder > 0 {
            base64 += String(repeating: "=", count: 4 - remainder)
        }
        return Data(base64Encoded: base64)
    }
}

struct MemoEditSession: Codable, Equatable, Sendable {
    var id: String
    var memoId: String
    var baseRevision: Int
    var baseContentHash: String
    var expiresAt: String
}

// MARK: - AI note processing

enum AiAction: String, Codable, CaseIterable, Sendable, Identifiable {
    case summarize
    case extractKeyPoints = "extract-key-points"
    case extractTodos = "extract-todos"
    case rewriteProofread = "rewrite-proofread"
    case translate
    case improveWriting = "improve-writing"
    case fixSpellingGrammar = "fix-spelling-grammar"
    case makeShorter = "make-shorter"
    case makeLonger = "make-longer"
    case simplifyLanguage = "simplify-language"
    case changeTone = "change-tone"
    case continueWriting = "continue-writing"
    case custom

    var id: String { rawValue }
}

struct AiGenerateInput: Encodable, Sendable {
    var action: AiAction
    var promptId: String? = nil
    var locale: String? = nil
    var title: String
    var contentMarkdown: String
    var targetLanguage: String?
    var tone: String? = nil
    var instruction: String? = nil
    /// This client can send a request without an output limit when none is known (#652).
    var allowUnboundedOutput: Bool? = true
    /// Long runs (#652 PR B): ask for parts, run one part, or continue a cut-off result.
    var segmentation: AiSegmentationRequest? = nil
    var segment: AiSegmentContext? = nil
    var continuation: AiContinuationRequest? = nil
}

struct AiSegmentationRequest: Encodable, Equatable, Sendable {
    /// Above 0 splits a part that was cut off into smaller ones.
    var depth: Int = 0
}

struct AiSegmentContext: Encodable, Equatable, Sendable {
    var index: Int
    var count: Int
    var headingPath: [String]
    var previousSourceTail: String? = nil
    var previousOutputTail: String? = nil
}

struct AiContinuationRequest: Encodable, Equatable, Sendable {
    var round: Int
    var previousOutput: String
}

/// One part of a long note, planned by the server (#652 PR B).
struct AiGenerationSegment: Decodable, Equatable, Sendable {
    var markdown: String
    var headingPath: [String]
    /// Code-only or front matter: kept as is without a request.
    var passthrough: Bool
}

struct AiGenerationResultBoundary: Decodable, Sendable {
    var start: String
    var end: String
}

struct AiPreparedGeneration: Decodable, Sendable {
    var provider: String
    var baseUrl: String
    var apiKey: String
    var modelId: String
    var system: String
    var prompt: String
    /// `nil` asks the client to send no output limit (#652).
    var maxOutputTokens: Int?
    var resultBoundary: AiGenerationResultBoundary
    /// Set when the task runs in parts (#652 PR B).
    var segments: [AiGenerationSegment]? = nil
    /// The server understands parts and continuations; an older one would start over.
    var longGeneration: Bool? = nil
    /// Where to report this model's limits (#652); an older server sends none.
    var capabilityTarget: AiModelCapabilityTarget? = nil
    /// The instance has no fresh limits for this model: read them before generating (#652).
    var detectCapabilities: Bool? = nil
}

struct AiPreparedTagSuggestions: Decodable, Sendable {
    var provider: String
    var baseUrl: String
    var apiKey: String
    var modelId: String
    var system: String
    var prompt: String
    var maxOutputTokens: Int
    var currentTags: [String]
    var canonicalTags: [String: String]
}

struct AiTagSuggestionsInput: Encodable, Sendable {
    var title: String
    var contentMarkdown: String
    var currentTags: [String]
    var locale: String
}

struct AiTagSuggestion: Codable, Equatable, Sendable, Identifiable {
    var name: String
    var existing: Bool

    var id: String { name }
}

struct AiTagSuggestionsResponse: Codable, Equatable, Sendable {
    var suggestions: [AiTagSuggestion]
}

enum AiPromptParameterKind: String, Codable, Sendable {
    case none
    case targetLanguage = "target-language"
    case tone
}

enum AiPromptResultMode: String, Codable, Sendable {
    case append
    case replace
    case both
}

struct AiAssistantLastActionPreference: Codable, Equatable, Sendable {
    var action: AiAction
    var promptId: String?
    var seedKey: String?
    var targetLanguage: String?
    var tone: String?
}

struct AiAssistantLastActionStore: Codable, Equatable, Sendable {
    var selected: AiAssistantLastActionPreference? = nil
    var wholeNote: AiAssistantLastActionPreference? = nil
}

struct AiPromptTemplate: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var origin: String
    var seedKey: String?
    var action: AiAction
    var parameterKind: AiPromptParameterKind
    var resultMode: AiPromptResultMode
    var nameCustomized: Bool
    var descriptionCustomized: Bool
    var instructionCustomized: Bool
    var name: String
    var description: String?
    var instruction: String
    var createdAt: String
    var updatedAt: String
}

struct AiStreamEvent: Decodable, Sendable {
    var type: String
    var text: String?
    var code: String?
    var message: String?
    var finishReason: String?
    var inputTokens: Int?
    var outputTokens: Int?
    /// The provider stopped at its output or context limit, so the result is incomplete (#652).
    var truncated: Bool? = nil
    /// `progress`: the part (1-based) a long run is working on, of `parts` (#652 PR B).
    var part: Int? = nil
    var parts: Int? = nil
    /// `finish` of a long run: parts (1-based) that kept their source text.
    var incompleteParts: [Int]? = nil
}

struct Resource: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var memoId: String
    var originalMemoId: String?
    var kind: String
    var mimeType: String?
    var filename: String?
    var byteSize: Int
    var sha256: String?
    var width: Int?
    var height: Int?
    var createdAt: String
    var updatedAt: String
    var sourceModifiedAt: String?
    var url: String
}

struct ApiToken: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var name: String
    var token: String?
    var scopes: [String]
    var lastUsedAt: String?
    var expiresAt: String?
    var isRevoked: Bool
    var createdAt: String
}

struct CreatedApiToken: Codable, Equatable, Sendable {
    var token: String
    var apiToken: ApiToken
}

struct TagSummary: Codable, Equatable, Sendable {
    var name: String
    var memoCount: Int
    var updatedAt: String?
}

struct MemoRevision: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var memoId: String
    var revision: Int
    var title: String?
    var tags: [String]
    var contentMarkdown: String
    var contentText: String
    var contentHash: String
    var createdBy: String
    var createdAt: String
}

struct MemoShare: Codable, Equatable, Sendable {
    var memoId: String
    var token: String
    var createdAt: String
    var updatedAt: String
    var passwordProtected: Bool?
}

struct InstanceUser: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var username: String
    var displayName: String?
    var role: String
    var isDisabled: Bool
    var lastLoginAt: String?
    var createdAt: String
}

// MARK: - Sync wire types

struct MobileSyncBootstrapPage: Codable, Sendable {
    var notebooks: [Notebook]
    var memos: [MemoDetail]
    var snapshotCursor: Int
    var syncIdentity: String?
    var totalCount: Int?
    var nextAfterId: String?
}

struct MobileSyncChange: Codable, Sendable {
    var cursor: Int
    var entityType: String
    var entityId: String
    var operation: String
    var notebook: Notebook?
    var memo: MemoDetail?
}

struct MobileSyncChangesPage: Codable, Sendable {
    var changes: [MobileSyncChange]
    var cursor: Int
    var hasMore: Bool
    var serverCursor: Int?
    var syncIdentity: String?
}

// MARK: - Envelope helpers

struct MemoResponse: Codable, Sendable {
    var memo: MemoDetail
}

struct NotebookResponse: Codable, Sendable {
    var notebook: Notebook
}

struct NotebooksResponse: Codable, Sendable {
    var notebooks: [Notebook]
}

struct EditSessionResponse: Codable, Sendable {
    var editSession: MemoEditSession
}

struct ResourceResponse: Codable, Sendable {
    var resource: Resource
}

struct OkResponse: Codable, Sendable {
    var ok: Bool
}

struct SessionsResponse: Codable, Sendable {
    var sessions: [LoginDeviceSession]
}

struct ApiTokensResponse: Codable, Sendable {
    var apiTokens: [ApiToken]
    var availableScopes: [String]
}

struct TagsResponse: Codable, Sendable {
    var tags: [TagSummary]
}

struct AiPromptsResponse: Codable, Sendable {
    var prompts: [AiPromptTemplate]
}

// MARK: - Outbox / drafts domain

enum MemoSortMode: String, CaseIterable, Sendable {
    case updatedDesc = "updated-desc"
    case updatedAsc = "updated-asc"
    case createdDesc = "created-desc"
    case createdAsc = "created-asc"
    case titleAsc = "title-asc"
    case titleDesc = "title-desc"
}

enum MemoFilterMode: String, CaseIterable, Sendable {
    case all
    case tagged
    case untagged
    case pinned
}

struct MemoCreatePayload: Codable, Equatable, Sendable {
    var memoId: String
    var title: String
    var contentMarkdown: String
    /// TipTap JSON when available (preserves image width attrs markdown drops).
    var contentJson: String? = nil
    var notebookId: String
    var tags: [String]
    var createdAt: String
}

struct MemoUpdatePayload: Codable, Equatable, Sendable {
    var memoId: String
    var expectedRevision: Int
    var expectedContentHash: String
    var title: String
    var contentMarkdown: String
    /// TipTap JSON when available (preserves image width attrs markdown drops).
    var contentJson: String? = nil
    var notebookId: String
    var tags: [String]
}

enum OutboxKind: String, Codable, Sendable {
    case memoCreate = "memo.create"
    case memoUpdate = "memo.update"
}

enum OutboxStatus: String, Codable, Sendable {
    case pending
    case syncing
    case conflict
    case error
}

struct OutboxItem: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var kind: OutboxKind
    var memoId: String
    var status: OutboxStatus
    var payloadJSON: String
    var attemptCount: Int
    var lastError: String?
    var retryable: Bool = true
    var nextAttemptAt: String?
    var createdAt: String
    var updatedAt: String
    var version: Int

    func createPayload() throws -> MemoCreatePayload {
        try EdgeEverJSON.decoder.decode(MemoCreatePayload.self, from: Data(payloadJSON.utf8))
    }

    func updatePayload() throws -> MemoUpdatePayload {
        try EdgeEverJSON.decoder.decode(MemoUpdatePayload.self, from: Data(payloadJSON.utf8))
    }
}

struct MemoDraft: Codable, Equatable, Sendable {
    var draftKey: String
    var title: String
    var contentMarkdown: String
    var contentJson: String?
    var notebookId: String
    var tagsText: String
    var expectedRevision: Int?
    var updatedAt: String
}

struct SyncRunResult: Equatable, Sendable {
    var attempted = 0
    var synced = 0
    var failed = 0
    var conflicted = 0
}

struct BootstrapProgress: Equatable, Sendable {
    var loadedCount: Int
    var totalCount: Int
}

// MARK: - Flexible JSON for TipTap docs

enum JSONValue: Codable, Equatable, Sendable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case object([String: JSONValue])
    case array([JSONValue])
    case null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([String: JSONValue].self) {
            self = .object(value)
        } else if let value = try? container.decode([JSONValue].self) {
            self = .array(value)
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported JSON")
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .null: try container.encodeNil()
        }
    }

    static var emptyDoc: JSONValue {
        .object([
            "type": .string("doc"),
            "content": .array([.object(["type": .string("paragraph")])]),
        ])
    }

    func jsonString() throws -> String {
        let data = try EdgeEverJSON.encoder.encode(self)
        return String(data: data, encoding: .utf8) ?? "{}"
    }

    static func parse(_ string: String) throws -> JSONValue {
        try EdgeEverJSON.decoder.decode(JSONValue.self, from: Data(string.utf8))
    }
}

struct TableQueryRecord: Decodable, Sendable, Equatable {
    var id: String
    var cells: [String: JSONValue]
}

struct TableQueryPageResponse: Decodable, Sendable {
    var revision: Int
    var schemaRevision: Int
    var sourceRowCount: Int
    var records: [TableQueryRecord]
    var next: String?
}

extension MemoDetail {
    static func localPlaceholder(
        id: String,
        notebookId: String,
        title: String,
        contentMarkdown: String,
        tags: [String],
        createdAt: String
    ) -> MemoDetail {
        MemoDetail(
            id: id,
            notebookId: notebookId,
            title: title,
            excerpt: String(contentMarkdown.prefix(160)),
            tags: tags,
            isPinned: false,
            isArchived: false,
            isDeleted: false,
            revision: 0,
            createdAt: createdAt,
            updatedAt: createdAt,
            deletedAt: nil,
            contentJson: .emptyDoc,
            contentMarkdown: contentMarkdown,
            contentText: contentMarkdown,
            contentHash: "",
            sourceMemoIds: [],
            mergeSourceCount: 0,
            mergedIntoMemoId: nil
        )
    }
}
