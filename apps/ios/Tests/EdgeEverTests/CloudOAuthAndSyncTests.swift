import XCTest
@testable import EdgeEver

final class CloudOAuthAndSyncTests: XCTestCase {
    func testPkceMaterialUsesS256AndUrlSafeEncoding() throws {
        let pkce = try CloudOAuthService.createPkceMaterial()
        XCTAssertEqual(pkce.codeVerifier.count, 43)
        XCTAssertEqual(pkce.state.count, 32)
        XCTAssertEqual(CloudOAuthService.sha256Base64Url(pkce.codeVerifier), pkce.codeChallenge)
        XCTAssertFalse(pkce.codeVerifier.contains("+"))
        XCTAssertFalse(pkce.codeVerifier.contains("/"))
        XCTAssertFalse(pkce.codeVerifier.contains("="))
    }

    func testBuildAuthUrlIncludesRequiredPkceParameters() {
        let url = CloudOAuthService.buildAuthURL(
            provider: .apple,
            codeChallenge: "test_challenge_value_123456789012345678901234",
            state: "state_1234567890",
            locale: "zh-CN"
        )
        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let query = Dictionary(uniqueKeysWithValues: (components?.queryItems ?? []).compactMap { item in
            item.value.map { (item.name, $0) }
        })
        XCTAssertEqual(components?.host, "app.edgeever.app")
        XCTAssertEqual(components?.path, "/_cloud/auth/native/start")
        XCTAssertEqual(query["client"], "mobile")
        XCTAssertEqual(query["provider"], "apple")
        XCTAssertEqual(query["redirect_uri"], "edgeever://auth/callback")
        XCTAssertEqual(query["code_challenge_method"], "S256")
        XCTAssertEqual(query["state"], "state_1234567890")
        XCTAssertEqual(query["locale"], "zh-CN")
    }

    func testParseCallbackUrlValidatesStateAndErrors() {
        let okUrl = URL(string: "edgeever://auth/callback?code=abc123&state=expected_state")!
        XCTAssertEqual(CloudOAuthService.parseCallbackURL(okUrl, expectedState: "expected_state"), .success("abc123"))

        let badStateUrl = URL(string: "edgeever://auth/callback?code=abc123&state=wrong_state")!
        XCTAssertEqual(CloudOAuthService.parseCallbackURL(badStateUrl, expectedState: "expected_state"), .failure(.stateMismatch))

        let cancelledUrl = URL(string: "edgeever://auth/callback?error=access_denied&state=expected_state")!
        XCTAssertEqual(CloudOAuthService.parseCallbackURL(cancelledUrl, expectedState: "expected_state"), .failure(.cancelled))
    }

    func testApiErrorSanitizes402ExternalBillingUrlAndHaltsNonRetryable4xx() {
        let rawBody = Data(#"{"error":{"code":"tenant_suspended","message":"Workspace suspended. Renew at https://cloud.edgeever.org."}}"#.utf8)
        let suspended = APIClient.decodeAPIError(status: 402, data: rawBody)
        XCTAssertTrue(suspended.isTenantSuspended)
        XCTAssertFalse(suspended.isRetryableSyncFailure)
        XCTAssertFalse(suspended.message.contains("cloud.edgeever.org"))
        XCTAssertFalse(suspended.message.lowercased().contains("renew"))
        XCTAssertTrue(suspended.message.lowercased().contains("email"))

        let readOnly = APIClient.decodeAPIError(
            status: 403,
            data: Data(#"{"error":{"code":"instance_read_only","message":"Read only"}}"#.utf8)
        )
        XCTAssertTrue(readOnly.isInstanceReadOnly)
        XCTAssertFalse(readOnly.isRetryableSyncFailure)

        let quota = APIClient.decodeAPIError(
            status: 413,
            data: Data(#"{"error":{"code":"storage_quota_exceeded","message":"Quota exceeded"}}"#.utf8)
        )
        XCTAssertTrue(quota.isStorageQuotaExceeded)
        XCTAssertFalse(quota.isRetryableSyncFailure)

        let rateLimited = APIClient.decodeAPIError(
            status: 429,
            data: Data(#"{"error":{"code":"rate_limit_exceeded","message":"Slow down"}}"#.utf8),
            retryAfter: "90"
        )
        XCTAssertTrue(rateLimited.isRetryableSyncFailure)
        XCTAssertEqual(rateLimited.retryAfterSeconds, 90)
    }

    func testSyncOutboxHaltsNonRetryableErrorsUntilForced() throws {
        let db = try AppDatabase.makeEmpty()
        let outbox = SyncOutboxRepository(dbQueue: db)
        let scope = "https://app.edgeever.app|user-1"
        try outbox.enqueueCreate(
            scope: scope,
            payload: MemoCreatePayload(
                memoId: "local:1",
                title: "Test",
                contentMarkdown: "Body",
                contentJson: nil,
                notebookId: "nb-1",
                tags: [],
                createdAt: "2026-12-28T00:00:00.000Z"
            )
        )
        let items = try outbox.flushableItems(scope: scope)
        XCTAssertEqual(items.count, 1)

        try outbox.updateStatus(
            scope: scope,
            id: items[0].id,
            expectedVersion: items[0].version,
            status: .error,
            attemptCount: 1,
            lastError: "Read only",
            retryable: false,
            nextAttemptAt: nil
        )

        // Halted non-retryable error must NOT be picked up automatically.
        XCTAssertTrue(try outbox.flushableItems(scope: scope).isEmpty)

        // Non-forced foreground arming must NOT re-arm halted errors.
        try outbox.armImmediateRetry(scope: scope, includeNonRetryable: false)
        XCTAssertTrue(try outbox.flushableItems(scope: scope).isEmpty)

        // Explicit user force retry DOES re-arm halted errors.
        try outbox.armImmediateRetry(scope: scope, includeNonRetryable: true)
        XCTAssertEqual(try outbox.flushableItems(scope: scope).count, 1)
    }

    func testCloudAccountStatusDecodesPlanAndQuotaMetadata() throws {
        let fullPayload = Data(
            #"""
            {
              "ok": true,
              "account": {
                "id": "acc_1",
                "email": "user@example.com",
                "locale": "zh-CN",
                "identities": [
                  { "provider": "apple", "email": "user@example.com", "displayName": "User", "linkedAt": "2026-12-28T00:00:00Z" }
                ]
              },
              "tenant": {
                "id": "ten_1",
                "handle": "user",
                "status": "active",
                "effectiveStatus": "active",
                "planCode": "pro",
                "storageQuotaBytes": 10737418240,
                "storageUsedBytes": 536870912,
                "readOnly": false,
                "trialEndsAt": "2027-01-10T00:00:00Z",
                "trialDaysRemaining": 13,
                "isTrialing": true
              },
              "subscription": null
            }
            """#.utf8
        )
        let decoded = try JSONDecoder().decode(CloudAccountStatus.self, from: fullPayload)
        XCTAssertEqual(decoded.account.email, "user@example.com")
        XCTAssertEqual(decoded.tenant?.planCode, "pro")
        XCTAssertEqual(decoded.tenant?.isTrialing, true)
        XCTAssertEqual(decoded.tenant?.trialDaysRemaining, 13)
        XCTAssertEqual(decoded.tenant?.storageQuotaBytes, 10_737_418_240)
        XCTAssertNil(decoded.subscription)

        // Backward compatibility with minimal payloads lacking tenant/subscription
        let minimalPayload = Data(#"{"ok":true,"account":{"id":"acc_2","email":"min@example.com"}}"#.utf8)
        let minimal = try JSONDecoder().decode(CloudAccountStatus.self, from: minimalPayload)
        XCTAssertEqual(minimal.account.email, "min@example.com")
        XCTAssertNil(minimal.tenant)
        XCTAssertNil(minimal.subscription)
    }

    func testApiClientDetectsCloudEntitlementHeaderChangesAcrossDevices() async throws {
        defer { EntitlementHeaderStubURLProtocol.reset() }

        let lock = NSLock()
        var currentHeader = "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0"
        var observedChanges: [String] = []

        EntitlementHeaderStubURLProtocol.setHandler { request in
            let header = lock.withLock { currentHeader }
            if request.url?.path == "/api/v1/auth/session" {
                return (
                    200,
                    #"{"authRequired":true,"authenticated":true,"demoMode":false,"readOnly":false,"publicSharingEnabled":true,"storageQuotaBytes":10737418240,"cloud":{"name":"EdgeEver","planCode":"pro","isTrial":false}}"#,
                    ["Content-Type": "application/json", APIClient.cloudEntitlementHeader: header]
                )
            }
            return (
                200,
                #"{"ok":true,"name":"EdgeEver"}"#,
                ["Content-Type": "application/json", APIClient.cloudEntitlementHeader: header]
            )
        }

        let client = APIClient(
            baseURL: URL(string: "https://app.edgeever.app")!,
            token: "eec1.ten_1.tok",
            session: EntitlementHeaderStubURLProtocol.makeSession(),
            modelCatalog: nil
        )
        await client.configureEntitlementTracking(
            persistedFingerprint: "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0",
            isCloudSession: true
        )
        await client.setOnEntitlementChanged { fingerprint in
            lock.withLock { observedChanges.append(fingerprint) }
        }

        // Same header does not fire
        _ = try await client.getInstanceHealth()
        XCTAssertEqual(lock.withLock { observedChanges }, [])

        // Another device completes subscription payment -> next regular API call triggers change callback once
        lock.withLock { currentHeader = "pro|0||10737418240|0|1|1" }
        _ = try await client.getInstanceHealth()
        XCTAssertEqual(lock.withLock { observedChanges }, ["pro|0||10737418240|0|1|1"])

        // Repeating with upgraded header does not re-fire
        _ = try await client.getInstanceHealth()
        XCTAssertEqual(lock.withLock { observedChanges }, ["pro|0||10737418240|0|1|1"])

        // Refreshing /api/v1/auth/session updates baseline without firing another callback
        lock.withLock { currentHeader = "ultra|0||107374182400|0|1|1" }
        let refreshed = try await client.getSession()
        XCTAssertEqual(refreshed.cloud?.planCode, "pro")
        XCTAssertEqual(lock.withLock { observedChanges }, ["pro|0||10737418240|0|1|1"])
        let latestFp = await client.currentEntitlementFingerprint
        XCTAssertEqual(latestFp, "ultra|0||107374182400|0|1|1")
    }

    func testResolvePlanSummaryCoversTrialFreeProUltraAndReadOnly() {
        let now = ISO8601DateFormatter().date(from: "2026-12-28T00:00:00Z")!

        let trialSession = MobileSession(
            baseUrl: "https://app.edgeever.app",
            token: "tok",
            user: nil,
            cloud: CloudInstanceInfo(
                name: "EdgeEver Cloud",
                planCode: "pro",
                isTrial: true,
                trialEndsAt: "2027-01-02T00:00:00Z",
                billingUrl: nil
            ),
            readOnly: false,
            storageQuotaBytes: 1000,
            storageUsedBytes: 250
        )
        let trialSummary = CloudAccountService.resolvePlanSummary(status: nil, session: trialSession, now: now)
        XCTAssertEqual(trialSummary.kind, .trial)
        XCTAssertEqual(trialSummary.daysRemaining, 5)
        XCTAssertEqual(trialSummary.dateLabel, "2027-01-02")
        XCTAssertTrue(trialSummary.isAlert)

        let freeSession = MobileSession(
            baseUrl: "https://app.edgeever.app",
            token: "tok",
            user: nil,
            cloud: CloudInstanceInfo(
                name: "EdgeEver Cloud",
                planCode: "free",
                isTrial: false,
                trialEndsAt: nil,
                billingUrl: nil
            ),
            readOnly: false
        )
        let freeSummary = CloudAccountService.resolvePlanSummary(status: nil, session: freeSession, now: now)
        XCTAssertEqual(freeSummary.kind, .free)
        XCTAssertFalse(freeSummary.isAlert)

        let ultraStatus = CloudAccountStatus(
            ok: true,
            account: CloudAccountStatus.Account(
                id: "acc_1",
                email: "user@example.com",
                locale: "zh-CN",
                marketingConsent: nil,
                identities: nil
            ),
            tenant: CloudAccountStatus.Tenant(
                id: "ten_1",
                handle: "user",
                status: "active",
                effectiveStatus: "active",
                planCode: "ultra",
                storageQuotaBytes: 5000,
                storageUsedBytes: 1000,
                readOnly: false,
                trialEndsAt: nil,
                trialDaysRemaining: nil,
                isTrialing: false,
                gracePeriodEndsAt: nil,
                readonlyEndsAt: nil
            ),
            subscription: CloudAccountStatus.Subscription(
                id: "sub_1",
                provider: "paddle",
                status: "active",
                billingCycle: "yearly",
                currentPeriodEnd: "2027-12-28T00:00:00Z",
                daysRemaining: 365
            )
        )
        let ultraSummary = CloudAccountService.resolvePlanSummary(status: ultraStatus, session: freeSession, now: now)
        XCTAssertEqual(ultraSummary.kind, .ultra)
        XCTAssertEqual(ultraSummary.dateLabel, "2027-12-28")
        XCTAssertEqual(ultraSummary.daysRemaining, 365)
        XCTAssertFalse(ultraSummary.isAlert)

        let readOnlySession = MobileSession(
            baseUrl: "https://app.edgeever.app",
            token: "tok",
            user: nil,
            cloud: CloudInstanceInfo(
                name: "EdgeEver Cloud",
                planCode: "free",
                isTrial: false,
                trialEndsAt: nil,
                billingUrl: nil
            ),
            readOnly: true
        )
        let readOnlySummary = CloudAccountService.resolvePlanSummary(status: nil, session: readOnlySession, now: now)
        XCTAssertEqual(readOnlySummary.kind, .readonly)
        XCTAssertTrue(readOnlySummary.readOnly)
        XCTAssertTrue(readOnlySummary.isAlert)
    }
}

private final class EntitlementHeaderStubURLProtocol: URLProtocol, @unchecked Sendable {
    typealias Handler = @Sendable (URLRequest) -> (Int, String, [String: String])
    private static let lock = NSLock()
    private static var handler: Handler?

    static func setHandler(_ newHandler: @escaping Handler) {
        lock.withLock { handler = newHandler }
    }

    static func reset() {
        lock.withLock { handler = nil }
    }

    static func makeSession() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [EntitlementHeaderStubURLProtocol.self]
        return URLSession(configuration: config)
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let activeHandler = Self.lock.withLock { Self.handler }
        let (status, body, headers) = activeHandler?(request) ?? (500, "", [:])
        let response = HTTPURLResponse(
            url: request.url!,
            statusCode: status,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}
