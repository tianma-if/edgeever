import Foundation

actor APIClient {
    static let cloudEntitlementHeader = "X-EdgeEver-Cloud-Entitlement"

    private(set) var baseURL: URL
    private(set) var token: String?
    var onUnauthorized: (@Sendable () -> Void)?
    private var onMfaRebindRequired: (@Sendable () -> Void)?
    private var onEntitlementChanged: (@Sendable (String) -> Void)?
    private var lastObservedEntitlementFingerprint: String?
    private var expectCloudEntitlementBaseline = false

    let session: URLSession
    /// The models.dev fallback for model limits (#652); `nil` turns it off.
    let modelCatalog: ModelsDevCatalog?
    /// The longest a generation waits for model limit detection before going on without it (#652).
    let capabilityDetectionTimeout: TimeInterval

    init(
        baseURL: URL,
        token: String? = nil,
        session: URLSession = .shared,
        modelCatalog: ModelsDevCatalog? = .shared,
        capabilityDetectionTimeout: TimeInterval = AiModelCapabilityDetector.defaultTimeout,
        onUnauthorized: (@Sendable () -> Void)? = nil
    ) {
        self.baseURL = baseURL.edgeEverNormalizedBase
        self.token = token
        self.session = session
        self.modelCatalog = modelCatalog
        self.capabilityDetectionTimeout = capabilityDetectionTimeout
        self.onUnauthorized = onUnauthorized
    }

    func update(baseURL: URL, token: String?, onUnauthorized: (@Sendable () -> Void)? = nil) {
        let normalizedBase = baseURL.edgeEverNormalizedBase
        if normalizedBase != self.baseURL || token != self.token {
            lastObservedEntitlementFingerprint = nil
            expectCloudEntitlementBaseline = false
        }
        self.baseURL = normalizedBase
        self.token = token
        if let onUnauthorized {
            self.onUnauthorized = onUnauthorized
        }
    }

    func configureEntitlementTracking(persistedFingerprint: String?, isCloudSession: Bool) {
        let trimmed = persistedFingerprint?.trimmingCharacters(in: .whitespacesAndNewlines)
        lastObservedEntitlementFingerprint = (trimmed?.isEmpty == false) ? trimmed : nil
        expectCloudEntitlementBaseline = isCloudSession
    }

    var currentEntitlementFingerprint: String? {
        lastObservedEntitlementFingerprint
    }

    func setOnUnauthorized(_ handler: (@Sendable () -> Void)?) {
        onUnauthorized = handler
    }

    /// Called when a business API answers 403 `mfa_rebind_required` (restricted
    /// recovery-code session). The UI must switch to the forced rebind screen.
    func setOnMfaRebindRequired(_ handler: (@Sendable () -> Void)?) {
        onMfaRebindRequired = handler
    }

    /// Called when an authenticated API response returns a changed `X-EdgeEver-Cloud-Entitlement` header.
    func setOnEntitlementChanged(_ handler: (@Sendable (String) -> Void)?) {
        onEntitlementChanged = handler
    }

    // MARK: - Instance diagnostics

    func getInstanceHealth() async throws -> InstanceHealth {
        try await request(path: "/api/health")
    }

    func getInstanceRelease() async throws -> InstanceRelease {
        try await request(path: "/api/release")
    }

    // MARK: - Auth

    /// Password step. When TOTP is enabled the server answers 401 `mfa_required`;
    /// that surfaces as `APIError.mfaChallenge` and is never treated as session loss.
    func login(_ input: LoginInput) async throws -> AuthSession {
        try await request(path: "/api/v1/auth/login", method: "POST", body: input, notifyUnauthorized: false)
    }

    /// Second login step (TOTP code or recovery code). 401s here are inline errors.
    func completeMfaLogin(_ input: LoginMfaInput) async throws -> AuthSession {
        try await request(path: "/api/v1/auth/login/mfa", method: "POST", body: input, notifyUnauthorized: false)
    }

    // MARK: - TOTP

    func getTotpStatus() async throws -> TotpStatus {
        try await request(path: "/api/v1/auth/totp")
    }

    /// Body: `{password}` (enable), `{password, code|recoveryCode}` (voluntary rebind)
    /// or `{}` (restricted session).
    func startTotpSetup(_ input: TotpReauthInput) async throws -> TotpSetupResponse {
        try await request(path: "/api/v1/auth/totp/setup", method: "POST", body: input)
    }

    /// Step 2: the code for the setup this client was shown. A setup replaced by a
    /// newer one (another tab or device of the same session) answers 409 `totp_setup_expired`.
    func verifyTotpSetup(setupId: String, code: String) async throws -> TotpRecoveryCodesResponse {
        struct Body: Encodable { var setupId: String; var code: String }
        return try await request(path: "/api/v1/auth/totp/setup/verify", method: "POST", body: Body(setupId: setupId, code: code))
    }

    /// Last step: activates exactly the batch of recovery codes the user saved.
    func confirmTotpSetup(batchId: String) async throws -> TotpConfirmResponse {
        try await request(path: "/api/v1/auth/totp/setup/confirm", method: "POST", body: TotpBatchBody(batchId: batchId))
    }

    func regenerateRecoveryCodes(_ input: TotpReauthInput) async throws -> TotpRecoveryCodesResponse {
        try await request(path: "/api/v1/auth/totp/recovery-codes", method: "POST", body: input)
    }

    /// Activates exactly the batch from `regenerateRecoveryCodes`; a replaced batch answers 409.
    func confirmRecoveryCodes(batchId: String) async throws {
        let _: OkResponse = try await request(
            path: "/api/v1/auth/totp/recovery-codes/confirm",
            method: "POST",
            body: TotpBatchBody(batchId: batchId)
        )
    }

    func disableTotp(_ input: TotpReauthInput) async throws {
        let _: OkResponse = try await request(path: "/api/v1/auth/totp/disable", method: "POST", body: input)
    }

    func logout() async throws {
        let _: OkResponse = try await request(path: "/api/v1/auth/logout", method: "POST", body: EmptyBody())
    }

    func getSession() async throws -> AuthSession {
        try await request(path: "/api/v1/auth/session")
    }

    func changePassword(current: String, newPassword: String, confirm: String) async throws {
        struct Body: Encodable {
            var currentPassword: String
            var newPassword: String
            var confirmPassword: String
        }
        let _: OkResponse = try await request(
            path: "/api/v1/auth/change-password",
            method: "POST",
            body: Body(currentPassword: current, newPassword: newPassword, confirmPassword: confirm)
        )
    }

    func listLoginDeviceSessions() async throws -> [LoginDeviceSession] {
        let response: SessionsResponse = try await request(path: "/api/v1/auth/sessions")
        return response.sessions
    }

    func revokeLoginDeviceSession(id: String) async throws {
        let _: OkResponse = try await request(path: "/api/v1/auth/sessions/\(id)", method: "DELETE")
    }

    func revokeOtherLoginDeviceSessions() async throws {
        let _: OkResponse = try await request(path: "/api/v1/auth/sessions", method: "DELETE")
    }

    // MARK: - Sync

    func getMobileSyncBootstrapPage(afterId: String?, limit: Int = 200, tableRecords: Bool = false) async throws -> MobileSyncBootstrapPage {
        var items: [URLQueryItem] = [.init(name: "limit", value: String(limit))]
        if tableRecords {
            items.append(.init(name: "tableRecords", value: "1"))
        }
        if let afterId, !afterId.isEmpty {
            items.append(.init(name: "afterId", value: afterId))
            items.append(.init(name: "includeMetadata", value: "0"))
        }
        return try await request(path: "/api/v1/sync/bootstrap", query: items)
    }

    func getMobileSyncChanges(cursor: Int, limit: Int = 200, tableRecords: Bool = false) async throws -> MobileSyncChangesPage {
        var query: [URLQueryItem] = [
            .init(name: "cursor", value: String(cursor)),
            .init(name: "limit", value: String(limit)),
        ]
        if tableRecords {
            query.append(.init(name: "tableRecords", value: "1"))
        }
        return try await request(
            path: "/api/v1/sync/changes",
            query: query
        )
    }

    // MARK: - Notebooks

    func createNotebook(name: String, parentId: String?) async throws -> Notebook {
        struct Body: Encodable {
            var name: String
            var parentId: String?
        }
        let response: NotebookResponse = try await request(
            path: "/api/v1/notebooks",
            method: "POST",
            body: Body(name: name, parentId: parentId)
        )
        return response.notebook
    }

    // MARK: - Memos

    func createMemo(
        notebookId: String,
        title: String?,
        contentMarkdown: String?,
        contentJson: JSONValue? = nil,
        tags: [String]?,
        createdAt: String? = nil,
        updatedAt: String? = nil
    ) async throws -> MemoDetail {
        struct Body: Encodable {
            var notebookId: String
            var title: String?
            var contentMarkdown: String?
            var contentJson: JSONValue?
            var tags: [String]?
            var createdAt: String?
            var updatedAt: String?
        }
        let response: MemoResponse = try await request(
            path: "/api/v1/memos",
            method: "POST",
            body: Body(
                notebookId: notebookId,
                title: title,
                contentMarkdown: contentMarkdown,
                contentJson: contentJson,
                tags: tags,
                createdAt: createdAt,
                updatedAt: updatedAt
            )
        )
        return response.memo
    }

    func updateMemo(
        id: String,
        expectedRevision: Int?,
        expectedContentHash: String?,
        editSessionId: String?,
        notebookId: String?,
        title: String?,
        isPinned: Bool?,
        contentMarkdown: String?,
        contentJson: JSONValue? = nil,
        tags: [String]?
    ) async throws -> MemoDetail {
        struct Body: Encodable {
            var expectedRevision: Int?
            var expectedContentHash: String?
            var editSessionId: String?
            var notebookId: String?
            var title: String?
            var isPinned: Bool?
            var contentMarkdown: String?
            var contentJson: JSONValue?
            var tags: [String]?
        }
        let response: MemoResponse = try await request(
            path: "/api/v1/memos/\(id)",
            method: "PATCH",
            body: Body(
                expectedRevision: expectedRevision,
                expectedContentHash: expectedContentHash,
                editSessionId: editSessionId,
                notebookId: notebookId,
                title: title,
                isPinned: isPinned,
                contentMarkdown: contentMarkdown,
                contentJson: contentJson,
                tags: tags
            )
        )
        return response.memo
    }

    func applyTableOperations(
        memoId: String,
        expectedRevision: Int,
        operations: [JSONValue],
        compactTable: Bool = false
    ) async throws -> MemoDetail {
        struct Body: Encodable {
            var expectedRevision: Int
            var operations: [JSONValue]
        }
        var query: [URLQueryItem] = []
        if compactTable { query.append(.init(name: "compactTable", value: "1")) }
        let response: MemoResponse = try await request(
            path: "/api/v1/memos/\(memoId)/table/operations",
            method: "POST",
            query: query,
            body: Body(expectedRevision: expectedRevision, operations: operations)
        )
        return response.memo
    }

    func queryTableRecords(
        memoId: String,
        revision: Int? = nil,
        cursor: String? = nil,
        limit: Int = 100
    ) async throws -> TableQueryPageResponse {
        struct ViewSpec: Encodable {
            var match = "all"
            var filters: [String] = []
            var sorts: [String] = []
        }
        struct Body: Encodable {
            var revision: Int?
            var cursor: String?
            var limit: Int
            var view: ViewSpec
            var includeTotal: Bool
        }
        return try await request(
            path: "/api/v1/memos/\(memoId)/table/query",
            method: "POST",
            body: Body(revision: revision, cursor: cursor, limit: limit, view: ViewSpec(), includeTotal: false)
        )
    }

    func getMemo(id: String, includeDeleted: Bool = false, compactTable: Bool = false) async throws -> MemoDetail {
        var query: [URLQueryItem] = []
        if includeDeleted { query.append(.init(name: "includeDeleted", value: "1")) }
        if compactTable { query.append(.init(name: "compactTable", value: "1")) }
        let response: MemoResponse = try await request(path: "/api/v1/memos/\(id)", query: query)
        return response.memo
    }

    func deleteMemo(id: String, permanent: Bool = false) async throws {
        var query: [URLQueryItem] = []
        if permanent { query.append(.init(name: "permanent", value: "1")) }
        let _: OkResponse = try await request(path: "/api/v1/memos/\(id)", method: "DELETE", query: query)
    }

    func createMemoEditSession(memoId: String) async throws -> MemoEditSession {
        let response: EditSessionResponse = try await request(
            path: "/api/v1/memos/\(memoId)/edit-sessions",
            method: "POST",
            body: EmptyBody()
        )
        return response.editSession
    }

    // MARK: - Templates

    func listTemplates() async throws -> [MemoTemplate] {
        let response: TemplatesResponse = try await request(path: "/api/v1/templates")
        return response.templates
    }

    func listTemplateGallery(locale: String) async throws -> [MemoTemplateGalleryEntry] {
        let response: TemplateGalleryResponse = try await request(
            path: "/api/v1/templates/gallery",
            query: [.init(name: "locale", value: locale)]
        )
        return response.templates
    }

    func useTemplate(templateId: String, notebookId: String) async throws -> MemoDetail {
        struct Body: Encodable {
            var notebookId: String
        }
        let response: MemoResponse = try await request(
            path: "/api/v1/templates/\(templateId)/use",
            method: "POST",
            body: Body(notebookId: notebookId)
        )
        return response.memo
    }

    // MARK: - Tokens / tags / revisions / shares / users

    func listApiTokens() async throws -> ApiTokensResponse {
        try await request(path: "/api/v1/api-tokens")
    }

    func createApiToken(name: String, scopes: [String]) async throws -> CreatedApiToken {
        struct Body: Encodable {
            var name: String
            var scopes: [String]
        }
        return try await request(path: "/api/v1/api-tokens", method: "POST", body: Body(name: name, scopes: scopes))
    }

    func revokeApiToken(id: String) async throws {
        let _: OkResponse = try await request(path: "/api/v1/api-tokens/\(id)", method: "DELETE")
    }

    func listTags() async throws -> [TagSummary] {
        let response: TagsResponse = try await request(path: "/api/v1/tags")
        return response.tags
    }

    func renameTag(tag: String, name: String) async throws {
        struct Body: Encodable { var name: String }
        let encoded = tag.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? tag
        let _: OkResponse = try await request(
            path: "/api/v1/tags/\(encoded)",
            method: "PATCH",
            body: Body(name: name)
        )
    }

    func deleteTag(tag: String) async throws {
        let encoded = tag.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? tag
        let _: OkResponse = try await request(path: "/api/v1/tags/\(encoded)", method: "DELETE")
    }

    func listMemoRevisions(memoId: String) async throws -> [MemoRevision] {
        struct Response: Codable { var revisions: [MemoRevision] }
        let response: Response = try await request(path: "/api/v1/memos/\(memoId)/revisions")
        return response.revisions
    }

    func restoreMemoRevision(memoId: String, revisionId: String) async throws -> MemoDetail {
        let response: MemoResponse = try await request(
            path: "/api/v1/memos/\(memoId)/revisions/\(revisionId)/restore",
            method: "POST",
            body: EmptyBody()
        )
        return response.memo
    }

    func getMemoShare(memoId: String) async throws -> MemoShare? {
        struct Response: Codable { var share: MemoShare? }
        let response: Response = try await request(path: "/api/v1/memos/\(memoId)/share")
        return response.share
    }

    func createMemoShare(memoId: String) async throws -> MemoShare {
        struct Response: Codable { var share: MemoShare }
        let response: Response = try await request(
            path: "/api/v1/memos/\(memoId)/share",
            method: "POST",
            body: EmptyBody()
        )
        return response.share
    }

    func revokeMemoShare(memoId: String) async throws {
        let _: OkResponse = try await request(path: "/api/v1/memos/\(memoId)/share", method: "DELETE")
    }

    func listUsers() async throws -> [InstanceUser] {
        struct Response: Codable { var users: [InstanceUser] }
        let response: Response = try await request(path: "/api/v1/users")
        return response.users
    }

    func createUser(username: String, displayName: String?, password: String) async throws -> InstanceUser {
        struct Body: Encodable {
            var username: String
            var displayName: String?
            var password: String
        }
        struct Response: Codable { var user: InstanceUser }
        let response: Response = try await request(
            path: "/api/v1/users",
            method: "POST",
            body: Body(username: username, displayName: displayName, password: password)
        )
        return response.user
    }

    func updateUser(userId: String, displayName: String?, password: String?, isDisabled: Bool?) async throws -> InstanceUser {
        struct Body: Encodable {
            var displayName: String?
            var password: String?
            var isDisabled: Bool?
        }
        struct Response: Codable { var user: InstanceUser }
        let response: Response = try await request(
            path: "/api/v1/users/\(userId)",
            method: "PATCH",
            body: Body(displayName: displayName, password: password, isDisabled: isDisabled)
        )
        return response.user
    }

    func deleteMemos(memoIds: [String], permanent: Bool = false) async throws {
        struct Body: Encodable {
            var memoIds: [String]
            var permanent: Bool?
        }
        let _: OkResponse = try await request(
            path: "/api/v1/memos/batch/delete",
            method: "POST",
            body: Body(memoIds: memoIds, permanent: permanent ? true : nil)
        )
    }

    func moveMemos(memoIds: [String], notebookId: String) async throws {
        struct Body: Encodable {
            var memoIds: [String]
            var notebookId: String
        }
        let _: OkResponse = try await request(
            path: "/api/v1/memos/batch/move",
            method: "POST",
            body: Body(memoIds: memoIds, notebookId: notebookId)
        )
    }

    func mergeMemos(memoIds: [String], notebookId: String? = nil, title: String? = nil) async throws -> MemoDetail {
        struct Body: Encodable {
            var memoIds: [String]
            var notebookId: String?
            var title: String?
        }
        let response: MemoResponse = try await request(
            path: "/api/v1/memos/merge",
            method: "POST",
            body: Body(memoIds: memoIds, notebookId: notebookId, title: title)
        )
        return response.memo
    }

    // MARK: - Core request

    struct EmptyBody: Encodable {}
    private struct TotpBatchBody: Encodable { var batchId: String }

    func request<T: Decodable>(
        path: String,
        method: String = "GET",
        query: [URLQueryItem] = [],
        body: (any Encodable)? = nil,
        notifyUnauthorized: Bool = true
    ) async throws -> T {
        var request = URLRequest(url: makeURL(path: path, query: query))
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try EdgeEverJSON.encoder.encode(AnyEncodable(body))
        }
        let data = try await performRaw(request, notifyUnauthorized: notifyUnauthorized)
        return try EdgeEverJSON.decoder.decode(T.self, from: data)
    }

    private func perform(_ request: URLRequest) async throws -> ResourceResponse {
        let data = try await performRaw(request)
        return try EdgeEverJSON.decoder.decode(ResourceResponse.self, from: data)
    }

    func performRaw(_ request: URLRequest, notifyUnauthorized: Bool = true) async throws -> Data {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw APIError(status: -1, code: nil, message: "Invalid response")
        }
        if http.statusCode == 401, notifyUnauthorized {
            onUnauthorized?()
        } else if http.statusCode != 401 {
            observeEntitlementHeader(
                http.value(forHTTPHeaderField: Self.cloudEntitlementHeader),
                path: request.url?.path ?? ""
            )
        }
        guard (200 ..< 300).contains(http.statusCode) else {
            let error = Self.decodeAPIError(
                status: http.statusCode,
                data: data,
                retryAfter: http.value(forHTTPHeaderField: "Retry-After")
            )
            if error.isMfaRebindRequired {
                onMfaRebindRequired?()
            }
            throw error
        }
        return data
    }

    private func observeEntitlementHeader(_ rawHeader: String?, path: String) {
        guard let fingerprint = rawHeader?.trimmingCharacters(in: .whitespacesAndNewlines),
              !fingerprint.isEmpty
        else { return }

        if path == "/api/v1/auth/session" {
            lastObservedEntitlementFingerprint = fingerprint
            return
        }

        if let previous = lastObservedEntitlementFingerprint {
            guard previous != fingerprint else { return }
            lastObservedEntitlementFingerprint = fingerprint
            onEntitlementChanged?(fingerprint)
            return
        }

        lastObservedEntitlementFingerprint = fingerprint
        if expectCloudEntitlementBaseline {
            onEntitlementChanged?(fingerprint)
        }
    }

    /// Build an `APIError` from an `{ "error": { code, message, details? } }` body.
    static func decodeAPIError(status: Int, data: Data, retryAfter: String? = nil) -> APIError {
        let rawMessage = parseErrorMessage(data: data) ?? HTTPURLResponse.localizedString(forStatusCode: status)
        let code = parseErrorCode(data: data)
        // App Store 3.1.1 compliance: never render external billing/renewal URLs inside the iOS app.
        let message: String
        if status == 402 || code == "tenant_suspended" {
            message = "This workspace is currently paused. Please check the notifications sent to your registered email."
        } else {
            message = rawMessage
        }
        var challenge: MfaChallenge?
        if code == "mfa_required" {
            struct Envelope: Decodable {
                struct Body: Decodable { var details: MfaChallenge? }
                var error: Body
            }
            challenge = (try? EdgeEverJSON.decoder.decode(Envelope.self, from: data))?.error.details
        }
        let retrySeconds = retryAfter
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .flatMap { Int($0) }
        return APIError(
            status: status,
            code: code,
            message: message,
            mfaChallenge: challenge,
            retryAfterSeconds: retrySeconds
        )
    }

    func makeURL(path: String, query: [URLQueryItem] = []) -> URL {
        let base = baseURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let suffix = path.hasPrefix("/") ? path : "/\(path)"
        guard var components = URLComponents(string: base + suffix) else {
            preconditionFailure("Invalid URL for path \(path)")
        }
        if !query.isEmpty {
            components.queryItems = query
        }
        guard let url = components.url else {
            preconditionFailure("Invalid URL components for path \(path)")
        }
        return url
    }

    private static func parseErrorMessage(data: Data) -> String? {
        guard
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let error = json["error"] as? [String: Any],
            let message = error["message"] as? String
        else { return nil }
        return message
    }

    private static func parseErrorCode(data: Data) -> String? {
        guard
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let error = json["error"] as? [String: Any],
            let code = error["code"] as? String
        else { return nil }
        return code
    }
}

struct APIError: Error, LocalizedError, Equatable, Sendable {
    let status: Int
    let code: String?
    let message: String
    /// Present when the login password step answered 401 `mfa_required`.
    var mfaChallenge: MfaChallenge? = nil
    /// Parsed `Retry-After` header (seconds) for 429 responses.
    var retryAfterSeconds: Int? = nil

    /// The server accepted the sign-in but predates app sessions.
    static let missingMobileSessionCode = "missing_mobile_session"

    var errorDescription: String? { message }
    var isUnauthorized: Bool { status == 401 }
    var isTenantSuspended: Bool { status == 402 || code == "tenant_suspended" }
    var isTenantDeleted: Bool { status == 410 || code == "tenant_deleted" }
    var isInstanceReadOnly: Bool { code == "instance_read_only" || code == "maintenance_read_only" }
    var isStorageQuotaExceeded: Bool { status == 413 || code == "storage_quota_exceeded" || code == "upload_too_large" }
    var isMfaRebindRequired: Bool { status == 403 && code == "mfa_rebind_required" }
    var isRevisionConflict: Bool { code == "revision_conflict" || status == 409 }
    /// Non-retryable SaaS/auth/quota/read-only 4xx errors must halt automatic outbox retries.
    var isRetryableSyncFailure: Bool {
        if status == 408 || status == 429 || status >= 500 {
            return true
        }
        let nonRetryable: Set<Int> = [400, 401, 402, 403, 405, 410, 413, 415, 422]
        return !nonRetryable.contains(status)
    }
    /// Server has no **memo** row for this id (update / edit-session).
    /// Tight match only — never treat notebook/resource/workspace "not found" as memo 404.
    var isMemoNotFound: Bool {
        let lower = message.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        // API: `notFound(c, "Memo not found")` → code not_found, message "Memo not found".
        let messageIsMemo = lower == "memo not found"
            || lower.hasPrefix("memo not found")
            || (lower.contains("memo") && lower.contains("not found")
                && !lower.contains("notebook")
                && !lower.contains("resource")
                && !lower.contains("revision")
                && !lower.contains("workspace"))
        if status == 404, code == "not_found" || code == nil {
            return messageIsMemo
        }
        return code == "not_found" && messageIsMemo
    }
}

private struct AnyEncodable: Encodable {
    private let encodeFunc: (Encoder) throws -> Void
    init(_ value: any Encodable) { encodeFunc = value.encode }
    func encode(to encoder: Encoder) throws { try encodeFunc(encoder) }
}
