import XCTest
@testable import EdgeEver

final class LocalMirrorTests: XCTestCase {
    func testUpsertListAndSearch() throws {
        let db = try AppDatabase.makeEmpty()
        let mirror = LocalMirrorRepository(dbQueue: db)
        let scope = "https://demo.example|u1"
        let now = EdgeEverDate.nowString()
        let notebook = Notebook(
            id: "nb1",
            parentId: nil,
            name: "Inbox",
            slug: nil,
            icon: nil,
            color: nil,
            sortOrder: 0,
            memoCount: 0,
            lastMemoUpdatedAt: nil,
            createdAt: now,
            updatedAt: now
        )
        try mirror.applyBootstrapBatch(scope: scope, notebooks: [notebook], memos: [
            MemoDetail.localPlaceholder(
                id: "m1",
                notebookId: "nb1",
                title: "Hello",
                contentMarkdown: "world content",
                tags: ["a"],
                createdAt: now
            ),
        ])
        try mirror.setCursor(scope: scope, cursor: 1)
        try mirror.setIdentity(scope: scope, identity: "id1")
        XCTAssertTrue(try mirror.isInitialized(scope: scope))

        let notebooks = try mirror.listNotebooks(scope: scope)
        XCTAssertEqual(notebooks.count, 1)
        XCTAssertEqual(notebooks[0].memoCount, 1)

        let listed = try mirror.listMemos(scope: scope, params: .init(q: "world"))
        XCTAssertEqual(listed.totalCount, 1)
        XCTAssertEqual(listed.memos.first?.title, "Hello")

        let tags = try mirror.listTags(scope: scope)
        XCTAssertEqual(tags, [TagSummary(name: "a", memoCount: 1, updatedAt: now)])
    }

    func testListMemosFiltersOneExactTagCaseInsensitively() throws {
        let db = try AppDatabase.makeEmpty()
        let mirror = LocalMirrorRepository(dbQueue: db)
        let scope = "https://demo.example|tag-filter"
        let now = EdgeEverDate.nowString()
        let memos = [
            MemoDetail.localPlaceholder(
                id: "exact",
                notebookId: "nb1",
                title: "Exact",
                contentMarkdown: "",
                tags: ["Project Alpha", "Work"],
                createdAt: now
            ),
            MemoDetail.localPlaceholder(
                id: "substring",
                notebookId: "nb1",
                title: "Substring",
                contentMarkdown: "",
                tags: ["Project"],
                createdAt: now
            ),
        ]
        try mirror.applyBootstrapBatch(scope: scope, notebooks: [], memos: memos)

        let result = try mirror.listMemos(
            scope: scope,
            params: LocalMemoListParams(tag: "project alpha")
        )

        XCTAssertEqual(result.memos.map(\.id), ["exact"])
    }

    func testListMemosSupportsChineseSegmentationCrossFieldAndRelaxedSearch() throws {
        let db = try AppDatabase.makeEmpty()
        let mirror = LocalMirrorRepository(dbQueue: db)
        let scope = "https://demo.example|cn-search"
        let memos = [
            MemoDetail.localPlaceholder(
                id: "m_google_pwd",
                notebookId: "nb1",
                title: "账号备份",
                contentMarkdown: "我的谷歌账号密码和恢复码都在这里",
                tags: ["安全"],
                createdAt: "2026-01-05T00:00:00Z"
            ),
            MemoDetail.localPlaceholder(
                id: "m_deploy",
                notebookId: "nb1",
                title: "深度学习与部署实践",
                contentMarkdown: "使用腾讯云服务器部署模型，完成第二季度验收",
                tags: ["算法"],
                createdAt: "2026-01-04T00:00:00Z"
            ),
            MemoDetail.localPlaceholder(
                id: "m_ops",
                notebookId: "nb1",
                title: "运维演练",
                contentMarkdown: "完成了一次服务器 deployment 演练并泡了绿茶",
                tags: ["运维"],
                createdAt: "2026-01-03T00:00:00Z"
            ),
            MemoDetail.localPlaceholder(
                id: "m_song",
                notebookId: "nb1",
                title: "周末听一首歌",
                contentMarkdown: "今天放松一下",
                tags: ["生活"],
                createdAt: "2026-01-02T00:00:00Z"
            ),
        ]
        try mirror.applyBootstrapBatch(scope: scope, notebooks: [], memos: memos)

        XCTAssertEqual(try mirror.listMemos(scope: scope, params: .init(q: "谷歌密码")).memos.map(\.id), ["m_google_pwd"])
        XCTAssertEqual(try mirror.listMemos(scope: scope, params: .init(q: "腾讯云部署")).memos.map(\.id), ["m_deploy"])
        XCTAssertEqual(try mirror.listMemos(scope: scope, params: .init(q: "算法 第二季度")).memos.map(\.id), ["m_deploy"])
        XCTAssertEqual(try mirror.listMemos(scope: scope, params: .init(q: "deploy")).memos.map(\.id), ["m_ops"])
        XCTAssertEqual(try mirror.listMemos(scope: scope, params: .init(q: "茶")).memos.map(\.id), ["m_ops"])

        let relaxed = try mirror.listMemos(scope: scope, params: .init(q: "深度学习 deployment"))
        XCTAssertEqual(relaxed.totalCount, 2)
        XCTAssertEqual(relaxed.memos.map(\.id), ["m_deploy", "m_ops"])
    }

    func testOutboxCreateAbsorbsUpdate() throws {
        let db = try AppDatabase.makeEmpty()
        let outbox = SyncOutboxRepository(dbQueue: db)
        let scope = "s"
        try outbox.enqueueCreate(
            scope: scope,
            payload: MemoCreatePayload(
                memoId: "local:1",
                title: "A",
                contentMarkdown: "one",
                notebookId: "nb",
                tags: [],
                createdAt: EdgeEverDate.nowString()
            )
        )
        try outbox.enqueueUpdate(
            scope: scope,
            payload: MemoUpdatePayload(
                memoId: "local:1",
                expectedRevision: 0,
                expectedContentHash: "",
                title: "B",
                contentMarkdown: "two",
                notebookId: "nb",
                tags: ["t"]
            )
        )
        let items = try outbox.listItems(scope: scope)
        XCTAssertEqual(items.count, 1)
        XCTAssertEqual(items[0].kind, .memoCreate)
        let payload = try items[0].createPayload()
        XCTAssertEqual(payload.title, "B")
        XCTAssertEqual(payload.contentMarkdown, "two")
        XCTAssertEqual(payload.tags, ["t"])
    }

    func testPromoteCreateToUpdatePreservesNewerLocalContentOnRemappedMemo() throws {
        let db = try AppDatabase.makeEmpty()
        let outbox = SyncOutboxRepository(dbQueue: db)
        let scope = "s"
        let now = EdgeEverDate.nowString()
        try outbox.enqueueCreate(
            scope: scope,
            payload: MemoCreatePayload(
                memoId: "local:promote-1",
                title: "Initial",
                contentMarkdown: "first version",
                notebookId: "nb",
                tags: ["a"],
                createdAt: now
            )
        )
        // User kept typing while create v1 was syncing.
        try outbox.enqueueUpdate(
            scope: scope,
            payload: MemoUpdatePayload(
                memoId: "local:promote-1",
                expectedRevision: 0,
                expectedContentHash: "local:promote-1",
                title: "Updated",
                contentMarkdown: "newer local content",
                notebookId: "nb",
                tags: ["a", "b"]
            )
        )

        var serverMemo = MemoDetail.localPlaceholder(
            id: "srv-promote-1",
            notebookId: "nb",
            title: "Initial",
            contentMarkdown: "first version",
            tags: ["a"],
            createdAt: now
        )
        serverMemo.revision = 1
        serverMemo.contentHash = "srv-hash-1"

        let remapped = try outbox.promoteCreateToUpdate(
            scope: scope,
            createId: SyncOutboxRepository.createQueueId(memoId: "local:promote-1"),
            expectedVersion: 1,
            memo: serverMemo
        )

        XCTAssertEqual(remapped?.id, "srv-promote-1")
        XCTAssertEqual(remapped?.revision, 1)
        XCTAssertEqual(remapped?.contentHash, "srv-hash-1")
        XCTAssertEqual(remapped?.title, "Updated")
        XCTAssertEqual(remapped?.contentMarkdown, "newer local content")
        XCTAssertEqual(remapped?.tags, ["a", "b"])

        let items = try outbox.listItems(scope: scope)
        XCTAssertEqual(items.count, 1)
        XCTAssertEqual(items[0].kind, .memoUpdate)
        XCTAssertEqual(items[0].memoId, "srv-promote-1")
        let updatePayload = try items[0].updatePayload()
        XCTAssertEqual(updatePayload.contentMarkdown, "newer local content")
    }

    func testAsSummaryPreservesAndDerivesMemoTypesFromCachedMarkdown() throws {
        let now = EdgeEverDate.nowString()

        let prose = MemoDetail.localPlaceholder(
            id: "m-prose",
            notebookId: "nb",
            title: "Plain",
            contentMarkdown: "Hello world",
            tags: [],
            createdAt: now
        ).asSummary()
        XCTAssertNil(prose.diagramKind)
        XCTAssertNil(prose.structuredTable)
        XCTAssertNil(prose.poster)
        XCTAssertNil(prose.whiteboard)
        XCTAssertNil(prose.infographic)
        XCTAssertNil(MemoCardContent(memo: prose, language: .chinese).resolveMemoTypePresentation())

        let diagramJSON = #"{"schemaVersion":1,"kind":"mind-map","nodes":[{"id":"r","label":"主题"},{"id":"c1","label":"规划","parentId":"r"},{"id":"c2","label":"执行","parentId":"r"}],"edges":[{"id":"e1","source":"r","target":"c1"},{"id":"e2","source":"r","target":"c2"}]}"#
        let encodedDiagram = Data(diagramJSON.utf8)
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        let diagramSummary = MemoDetail.localPlaceholder(
            id: "m-diagram",
            notebookId: "nb",
            title: "Roadmap",
            contentMarkdown: "<!-- edgeever-diagram-v1:\(encodedDiagram) -->",
            tags: [],
            createdAt: now
        ).asSummary()
        XCTAssertEqual(diagramSummary.diagramKind, "mind-map")
        XCTAssertEqual(diagramSummary.diagramPreview?.nodeCount, 3)
        XCTAssertEqual(diagramSummary.diagramPreview?.edgeCount, 2)
        XCTAssertEqual(diagramSummary.diagramPreview?.labels, ["规划", "执行"])
        let diagramPresentation = MemoCardContent(memo: diagramSummary, language: .chinese).resolveMemoTypePresentation()
        XCTAssertEqual(diagramPresentation?.kind, .mindMap)
        XCTAssertEqual(diagramPresentation?.label, "思维导图")
        XCTAssertEqual(diagramPresentation?.countsText, "3 节点 · 2 连线")
        XCTAssertEqual(diagramPresentation?.detailText, "规划 · 执行")

        let posterSummary = MemoDetail.localPlaceholder(
            id: "m-poster",
            notebookId: "nb",
            title: "Poster",
            contentMarkdown: "Headline\n\n<!-- edgeever-poster-v1:e30 -->",
            tags: [],
            createdAt: now
        ).asSummary()
        XCTAssertEqual(posterSummary.poster, true)
        XCTAssertEqual(MemoCardContent(memo: posterSummary, language: .english).resolveMemoTypePresentation()?.label, "Poster")

        let whiteboardSummary = MemoDetail.localPlaceholder(
            id: "m-whiteboard",
            notebookId: "nb",
            title: "Board",
            contentMarkdown: "<!-- edgeever-whiteboard-v1:e30 -->",
            tags: [],
            createdAt: now
        ).asSummary()
        XCTAssertEqual(whiteboardSummary.whiteboard, true)
        XCTAssertEqual(MemoCardContent(memo: whiteboardSummary, language: .chinese).resolveMemoTypePresentation()?.label, "白板")

        let infographicSummary = MemoDetail.localPlaceholder(
            id: "m-info",
            notebookId: "nb",
            title: "Chart",
            contentMarkdown: "```infographic\ninfographic list-row\n```\n\n<!-- edgeever-infographic-v1:e30 -->",
            tags: [],
            createdAt: now
        ).asSummary()
        XCTAssertEqual(infographicSummary.infographic, true)
        let infoPresentation = MemoCardContent(memo: infographicSummary, language: .chinese).resolveMemoTypePresentation()
        XCTAssertEqual(infoPresentation?.label, "信息图")
        XCTAssertEqual(infoPresentation?.fallbackPreviewText, "信息图")

        var serverTable = MemoDetail.localPlaceholder(
            id: "m-table",
            notebookId: "nb",
            title: "Tasks",
            contentMarkdown: "",
            tags: [],
            createdAt: now
        )
        serverTable.structuredTable = true
        serverTable.tablePreview = TableSummaryPreview(fieldCount: 4, recordCount: 12, fieldNames: ["任务", "状态"])
        let tablePresentation = MemoCardContent(memo: serverTable.asSummary(), language: .english).resolveMemoTypePresentation()
        XCTAssertEqual(tablePresentation?.kind, .table)
        XCTAssertEqual(tablePresentation?.label, "Database")
        XCTAssertEqual(tablePresentation?.countsText, "12 records · 4 fields")
        XCTAssertEqual(tablePresentation?.detailText, "任务 · 状态")
    }

    func testMemoCardListTagsRespectDensityMaxVisibleAndSelectedTagFilter() {
        let now = EdgeEverDate.nowString()
        let memo = MemoDetail.localPlaceholder(
            id: "m-tags",
            notebookId: "nb",
            title: "Tagged Note",
            contentMarkdown: "Body",
            tags: [" Work ", "", "work", "Ideas", "Todo", "Later"],
            createdAt: now
        ).asSummary()

        XCTAssertEqual(
            MemoCardContent(memo: memo, density: .compact).resolveListTags(),
            MemoListTagPresentation(visible: [], overflowCount: 0)
        )
        XCTAssertEqual(
            MemoCardContent(memo: memo, density: .preview).resolveListTags(),
            MemoListTagPresentation(visible: ["Work", "Ideas"], overflowCount: 2)
        )
        XCTAssertEqual(
            MemoCardContent(memo: memo, density: .preview, selectedTag: " work ").resolveListTags(),
            MemoListTagPresentation(visible: ["Ideas", "Todo"], overflowCount: 1)
        )

        let singleTagMemo = MemoDetail.localPlaceholder(
            id: "m-single-tag",
            notebookId: "nb",
            title: "Single Tag",
            contentMarkdown: "Body",
            tags: ["Project"],
            createdAt: now
        ).asSummary()
        XCTAssertEqual(
            MemoCardContent(memo: singleTagMemo, density: .preview, selectedTag: "PROJECT").resolveListTags(),
            MemoListTagPresentation(visible: [], overflowCount: 0)
        )
    }

    func testMemoCardTimestampOmitsUpdatedPrefixAndKeepsCreatedPrefix() {
        let memo = MemoDetail.localPlaceholder(
            id: "m-time",
            notebookId: "nb",
            title: "Time Note",
            contentMarkdown: "Body",
            tags: [],
            createdAt: "2020-08-30T12:34:00.000Z"
        ).asSummary()

        let updatedZh = MemoCardContent(
            memo: memo,
            locale: Locale(identifier: "zh_CN"),
            isEnglish: false,
            language: .chinese,
            sort: .updatedDesc
        ).formattedTimestampText()
        XCTAssertTrue(updatedZh.contains("2020"))
        XCTAssertFalse(updatedZh.contains("更新"))
        XCTAssertFalse(updatedZh.contains("创建"))

        let createdZh = MemoCardContent(
            memo: memo,
            locale: Locale(identifier: "zh_CN"),
            isEnglish: false,
            language: .chinese,
            sort: .createdDesc
        ).formattedTimestampText()
        XCTAssertTrue(createdZh.hasPrefix("创建 "))
        XCTAssertTrue(createdZh.contains("2020"))

        let createdEn = MemoCardContent(
            memo: memo,
            locale: Locale(identifier: "en_US"),
            isEnglish: true,
            language: .english,
            sort: .createdAsc
        ).formattedTimestampText()
        XCTAssertTrue(createdEn.hasPrefix("Created "))
    }

    func testSearchPrioritizesTitleMatchesByDirectnessOverBodyAndPinnedNotes() throws {
        let db = try AppDatabase.makeEmpty()
        let mirror = LocalMirrorRepository(dbQueue: db)
        let scope = "https://demo.example|u-rank"
        let notebook = Notebook(
            id: "nb1",
            parentId: nil,
            name: "Inbox",
            slug: nil,
            icon: nil,
            color: nil,
            sortOrder: 0,
            memoCount: 0,
            lastMemoUpdatedAt: nil,
            createdAt: "2026-06-01T00:00:00.000Z",
            updatedAt: "2026-06-01T00:00:00.000Z"
        )
        let makeNote = { (id: String, title: String, body: String, updatedAt: String, pinned: Bool) -> MemoDetail in
            var memo = MemoDetail.localPlaceholder(
                id: id,
                notebookId: "nb1",
                title: title,
                contentMarkdown: body,
                tags: [],
                createdAt: updatedAt
            )
            memo.updatedAt = updatedAt
            memo.isPinned = pinned
            return memo
        }
        try mirror.applyBootstrapBatch(scope: scope, notebooks: [notebook], memos: [
            makeNote("m-body-pin", "日常随笔", "里面记录了谷歌密码", "2026-06-05T00:00:00.000Z", true),
            makeNote("m-tok", "谷歌与密码", "正文", "2026-06-01T00:00:00.000Z", false),
            makeNote("m-sub", "新谷歌密码", "正文", "2026-06-02T00:00:00.000Z", false),
            makeNote("m-pre", "谷歌密码本", "正文", "2026-06-03T00:00:00.000Z", false),
            makeNote("m-exact", "谷歌密码", "正文", "2026-06-01T00:00:00.000Z", false),
        ])

        let listed = try mirror.listMemos(scope: scope, params: .init(q: "谷歌密码"))
        XCTAssertEqual(listed.memos.map(\.id), ["m-exact", "m-pre", "m-sub", "m-tok", "m-body-pin"])
    }
}
