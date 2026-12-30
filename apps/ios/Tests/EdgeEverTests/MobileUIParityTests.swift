import WebKit
import XCTest
@testable import EdgeEver

/// Exercises shipped parity helpers (same semantics as Android `@edgeever/shared/mobile-ui` + notebooks).
final class MobileUIParityTests: XCTestCase {
    @MainActor
    func testImageShareChoicesPersistAcrossStoreRecreation() throws {
        let suite = "image-share-tests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let first = PreferencesStore(defaults: defaults)
        first.noteImageShare.theme = "book"
        first.noteImageShare.fontStyle = "serif"
        first.noteImageShare.fontSize = "md"
        first.noteImageShare.cardWidth = "compact"
        first.noteImageShare.format = "jpeg"
        first.noteImageShare.showTitle = false
        first.noteImageShare.showNotebook = true
        first.noteImageShare.showTags = true
        first.noteImageShare.showUpdatedAt = false
        first.noteImageShare.showBranding = false
        let reopened = PreferencesStore(defaults: try XCTUnwrap(UserDefaults(suiteName: suite)))
        XCTAssertEqual(reopened.noteImageShare, first.noteImageShare)
        // False and true choices both persist when changed back.
        reopened.noteImageShare = NoteImageSharePreferences()
        XCTAssertEqual(PreferencesStore(defaults: defaults).noteImageShare, NoteImageSharePreferences())
    }

    func testImageShareOldDefaultBecomesGlass() throws {
        let raw = #"{"theme":"gradient","fontStyle":"serif","showTitle":false}"#
        let settings = try JSONDecoder().decode(NoteImageSharePreferences.self, from: Data(raw.utf8))
        XCTAssertEqual(settings.theme, "glass")
        XCTAssertEqual(settings.fontStyle, "serif")
        XCTAssertFalse(settings.showTitle)
    }

    func testImageShareKeepsSixCoreTemplatesAndMigratesRetiredOnes() throws {
        XCTAssertEqual(
            NoteImageSharePreferences.selectableTemplates(includePro: false).map(\.id),
            ["glass", "quote", "book", "memo", "black-sun", "code"]
        )
        for (retired, expected) in [("bento", "glass"), ("frame", "memo"), ("handwritten", "book")] {
            let raw = "{\"theme\":\"\(retired)\",\"fontStyle\":\"serif\",\"showTitle\":true}"
            let settings = try JSONDecoder().decode(NoteImageSharePreferences.self, from: Data(raw.utf8))
            XCTAssertEqual(settings.theme, expected)
            XCTAssertEqual(settings.fontStyle, "serif")
            XCTAssertTrue(settings.showTitle)
        }
    }

    func testImageShareInvalidFieldsDoNotDiscardValidChoices() throws {
        let raw = #"{"theme":"removed","fontStyle":"serif","fontSize":12,"cardWidth":"compact","format":"svg","showTitle":false,"showNotebook":true,"showTags":"true","showUpdatedAt":false,"showBranding":false}"#
        let settings = try JSONDecoder().decode(NoteImageSharePreferences.self, from: Data(raw.utf8))
        XCTAssertEqual(settings.theme, "glass")
        XCTAssertEqual(settings.fontStyle, "serif")
        XCTAssertEqual(settings.fontSize, "lg")
        XCTAssertEqual(settings.cardWidth, "compact")
        XCTAssertEqual(settings.format, "png")
        XCTAssertFalse(settings.showTitle)
        XCTAssertTrue(settings.showNotebook)
        XCTAssertFalse(settings.showTags)
        XCTAssertFalse(settings.showUpdatedAt)
        XCTAssertFalse(settings.showBranding)
    }

    @MainActor
    func testImageShareCorruptStorageFallsBackWithoutRewritingOnLoad() throws {
        let suite = "image-share-corrupt-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let raw = Data("{broken".utf8)
        defaults.set(raw, forKey: "edgeever.ios.noteImagePreferences")
        XCTAssertEqual(PreferencesStore(defaults: defaults).noteImageShare, NoteImageSharePreferences())
        XCTAssertEqual(defaults.data(forKey: "edgeever.ios.noteImagePreferences"), raw)
    }

    func testUnmatchedSystemLanguageUsesEnglishUI() {
        // All 9 product languages resolve directly instead of falling back to English.
        XCTAssertFalse(AppUILocale.usesEnglish(preferenceCode: "system", systemLanguageCode: "ja"))
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "ja"), .japanese)
        XCTAssertFalse(AppUILocale.usesEnglish(preferenceCode: "system", systemLanguageCode: "pl"))
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "pl"), .polish)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "pl", systemLanguageCode: "zh"), .polish)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "PL"), .polish)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "zh-Hant-TW"), .traditionalChinese)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "zh-HK"), .traditionalChinese)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "zh-MO"), .traditionalChinese)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "zh-Hans-CN"), .chinese)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "ru-RU"), .russian)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "es-MX"), .spanish)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "de-AT"), .german)
        XCTAssertEqual(AppUILocale.language(preferenceCode: "system", systemLanguageCode: "fr-CA"), .french)
        XCTAssertEqual(
            AppUILocale.language(preferenceCode: "system", preferredLanguages: ["ko-KR", "zh-Hant-TW", "en-US"]),
            .traditionalChinese
        )
        XCTAssertTrue(AppUILocale.usesEnglish(preferenceCode: "system", systemLanguageCode: "ko"))
        XCTAssertTrue(AppUILocale.usesEnglish(preferenceCode: "system", systemLanguageCode: "en"))
        XCTAssertTrue(AppUILocale.usesEnglish(preferenceCode: "system", systemLanguageCode: nil))
        XCTAssertFalse(AppUILocale.usesEnglish(preferenceCode: "system", systemLanguageCode: "zh"))
        XCTAssertFalse(AppUILocale.usesEnglish(preferenceCode: "zh-CN", systemLanguageCode: "ja"))
        XCTAssertTrue(AppUILocale.usesEnglish(preferenceCode: "en-US", systemLanguageCode: "zh"))
    }

    @MainActor
    func testNineLanguageCatalogTranslatesStaticAndTemplateStrings() throws {
        XCTAssertTrue(IOSLocaleCatalog.shared.isLoaded, "iOSLocaleCatalog.json must be bundled")
        let suite = "locale-catalog-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let preferences = PreferencesStore(defaults: defaults)

        let expectedByLocale: [(String, String, String)] = [
            ("zh-CN", "常规设置", "已选择 3 条"),
            ("zh-TW", "常規設定", "已選取 3 篇"),
            ("en-US", "General", "3 selected"),
            ("ja", "一般", "3 件選択中"),
            ("pl", "Ogólne", "Zaznaczone: 3"),
            ("ru", "Основные", "Выбрано: 3"),
            ("es", "General", "3 seleccionadas"),
            ("de", "Allgemein", "3 ausgewählt"),
            ("fr", "Général", "3 sélectionnées"),
        ]

        for (code, expectedGeneral, expectedSelected) in expectedByLocale {
            preferences.localeCode = code
            XCTAssertEqual(preferences.apiLocale, code)
            XCTAssertEqual(
                preferences.t("常规设置", en: "General", pl: "Ogólne"),
                expectedGeneral,
                "Unexpected static translation for \(code)"
            )
            XCTAssertEqual(
                preferences.t("已选择 3 条", en: "3 selected", pl: "Zaznaczone: 3"),
                expectedSelected,
                "Unexpected template translation for \(code)"
            )
        }
    }

    @MainActor
    func testInteractivePopGestureGuardAndEdgeSwipeGeometry() {
        XCTAssertFalse(InteractivePopGestureController.shouldBeginPop(viewControllerCount: 0, hasActiveTransition: false))
        XCTAssertFalse(InteractivePopGestureController.shouldBeginPop(viewControllerCount: 1, hasActiveTransition: false))
        XCTAssertFalse(InteractivePopGestureController.shouldBeginPop(viewControllerCount: 2, hasActiveTransition: true))
        XCTAssertTrue(InteractivePopGestureController.shouldBeginPop(viewControllerCount: 2, hasActiveTransition: false))

        let nav = UINavigationController(rootViewController: UIViewController())
        InteractivePopGestureController.attach(to: nav)
        XCTAssertEqual(nav.interactivePopGestureRecognizer?.isEnabled, true)
        XCTAssertNotNil(nav.interactivePopGestureRecognizer?.delegate)

        XCTAssertTrue(EdgeSwipeBackGesture.isEligibleStart(x: 10))
        XCTAssertFalse(EdgeSwipeBackGesture.isEligibleStart(x: 40))
        XCTAssertTrue(EdgeSwipeBackGesture.isHorizontalSwipe(translation: CGSize(width: 24, height: 6)))
        XCTAssertFalse(EdgeSwipeBackGesture.isHorizontalSwipe(translation: CGSize(width: 24, height: 30)))
        XCTAssertTrue(EdgeSwipeBackGesture.shouldComplete(translation: CGSize(width: 72, height: 0), predictedEndTranslation: CGSize(width: 80, height: 0)))
        XCTAssertTrue(EdgeSwipeBackGesture.shouldComplete(translation: CGSize(width: 30, height: 0), predictedEndTranslation: CGSize(width: 140, height: 0)))
        XCTAssertFalse(EdgeSwipeBackGesture.shouldComplete(translation: CGSize(width: 30, height: 0), predictedEndTranslation: CGSize(width: 60, height: 0)))
    }

    func testToggleFilterReturnsToAllWhenPressedAgain() {
        XCTAssertEqual(
            MobileUI.toggleMemoFilterMode(current: .all, requested: .pinned),
            .pinned
        )
        XCTAssertEqual(
            MobileUI.toggleMemoFilterMode(current: .pinned, requested: .pinned),
            .all
        )
        XCTAssertEqual(
            MobileUI.toggleMemoFilterMode(current: .pinned, requested: .tagged),
            .tagged
        )
    }

    @MainActor
    func testSelectingTagResetsConflictingListState() {
        let store = WorkspaceStore()
        store.selectedNotebookId = "notebook"
        store.searchText = "query"
        store.filter = .pinned
        store.enterSelection(memoId: "memo")

        store.selectTag("Work")

        XCTAssertEqual(store.selectedTag, "Work")
        XCTAssertNil(store.selectedNotebookId)
        XCTAssertEqual(store.searchText, "")
        XCTAssertEqual(store.filter, .all)
        XCTAssertFalse(store.selectionMode)
        XCTAssertTrue(store.selectedMemoIds.isEmpty)
    }

    func testToggleSelectionAddAndRemove() {
        let once = MobileUI.toggleMemoSelection(current: [], memoId: "a")
        XCTAssertEqual(once, ["a"])
        let twice = MobileUI.toggleMemoSelection(current: once, memoId: "a")
        XCTAssertTrue(twice.isEmpty)
        let multi = MobileUI.toggleMemoSelection(current: once, memoId: "b")
        XCTAssertEqual(multi, ["a", "b"])
    }

    func testSingleTagSelectionReplacesThePreviousTag() {
        XCTAssertEqual(
            MobileUI.toggleTagSelection(current: ["old"], tag: "new", maxSelections: 1),
            ["new"]
        )
        XCTAssertEqual(
            MobileUI.toggleTagSelection(current: ["new"], tag: "new", maxSelections: 1),
            []
        )
    }

    func testExactTagMatchIgnoresCaseAndOverlappingNames() {
        XCTAssertTrue(MobileUI.memoHasExactTag(tags: ["Project Alpha", "Work"], tag: "project alpha"))
        XCTAssertTrue(MobileUI.memoHasExactTag(tags: ["Project Alpha", "Work"], tag: " project alpha "))
        XCTAssertFalse(MobileUI.memoHasExactTag(tags: ["Project Alpha", "Work"], tag: "project"))
        XCTAssertFalse(MobileUI.memoHasExactTag(tags: ["Homework"], tag: "work"))
        XCTAssertFalse(MobileUI.memoHasExactTag(tags: ["demo-extra"], tag: "demo"))
    }

    func testMemoListTimestampMatchesSortMode() {
        let memo = MemoSummary(
            id: "memo",
            notebookId: "notebook",
            title: "Imported",
            excerpt: "",
            tags: [],
            isPinned: false,
            isArchived: false,
            isDeleted: false,
            revision: 0,
            createdAt: "2010-08-30T02:00:00.000Z",
            updatedAt: "2026-08-25T01:59:00.000Z",
            deletedAt: nil
        )

        XCTAssertEqual(MemoListTimestampField.resolve(for: .createdDesc).value(from: memo), memo.createdAt)
        XCTAssertEqual(MemoListTimestampField.resolve(for: .createdAsc).value(from: memo), memo.createdAt)
        XCTAssertEqual(MemoListTimestampField.resolve(for: .updatedDesc).value(from: memo), memo.updatedAt)
        XCTAssertEqual(MemoListTimestampField.resolve(for: .updatedAsc).value(from: memo), memo.updatedAt)
        XCTAssertEqual(MemoListTimestampField.resolve(for: .titleAsc).value(from: memo), memo.updatedAt)
        XCTAssertEqual(MemoListTimestampField.resolve(for: .titleDesc).value(from: memo), memo.updatedAt)
    }

    func testMemoDetailDateIncludesHistoricalYear() {
        let value = MemoDetailDate.format(
            "2010-08-30T12:34:00.000Z",
            locale: Locale(identifier: "en_US"),
            timeZone: TimeZone(secondsFromGMT: 0)!
        )
        XCTAssertTrue(value.contains("2010"))
        XCTAssertEqual(MemoDetailDate.format("not-a-date"), "")
    }

    func testNotebookDescendantsMatchTree() {
        let notebooks = [
            makeNotebook(id: "root", parent: nil, name: "Root", order: 0),
            makeNotebook(id: "child", parent: "root", name: "Child", order: 0),
            makeNotebook(id: "grand", parent: "child", name: "Grand", order: 0),
            makeNotebook(id: "other", parent: nil, name: "Other", order: 1),
        ]
        let ids = NotebookHierarchy.descendantIds(notebooks: notebooks, targetNotebookId: "root")
        XCTAssertEqual(Set(ids), Set(["root", "child", "grand"]))
    }

    func testNotebookScopeFollowsDescendantPreference() {
        let notebooks = [
            makeNotebook(id: "root", parent: nil, name: "Root", order: 0),
            makeNotebook(id: "child", parent: "root", name: "Child", order: 0),
            makeNotebook(id: "grand", parent: "child", name: "Grand", order: 0),
        ]
        XCTAssertEqual(
            Set(NotebookHierarchy.scopeIds(notebooks: notebooks, targetNotebookId: "root", includeDescendants: true)),
            Set(["root", "child", "grand"])
        )
        XCTAssertEqual(
            NotebookHierarchy.scopeIds(notebooks: notebooks, targetNotebookId: "root", includeDescendants: false),
            ["root"]
        )
    }

    func testNotebookDescendantMemoCountExcludesTheNotebookItself() {
        let notebooks = [
            makeNotebook(id: "root", parent: nil, name: "Root", order: 0, memoCount: 2),
            makeNotebook(id: "child", parent: "root", name: "Child", order: 0, memoCount: 3),
            makeNotebook(id: "grand", parent: "child", name: "Grand", order: 0, memoCount: 1),
            makeNotebook(id: "other", parent: nil, name: "Other", order: 1, memoCount: 9),
        ]
        XCTAssertEqual(NotebookHierarchy.descendantMemoCount(notebooks: notebooks, targetNotebookId: "root"), 4)
        XCTAssertEqual(NotebookHierarchy.descendantMemoCount(notebooks: notebooks, targetNotebookId: "grand"), 0)
    }

    func testFilterCollapsedHidesDescendants() {
        let notebooks = [
            makeNotebook(id: "root", parent: nil, name: "Root", order: 0),
            makeNotebook(id: "child", parent: "root", name: "Child", order: 0),
            makeNotebook(id: "grand", parent: "child", name: "Grand", order: 0),
            makeNotebook(id: "other", parent: nil, name: "Other", order: 1),
        ]
        let tree = NotebookHierarchy.treeItems(from: notebooks)
        let filtered = NotebookHierarchy.filterCollapsed(items: tree, collapsedIds: ["root"])
        XCTAssertEqual(filtered.map(\.id), ["root", "other"])
    }

    func testNotebookSearchIncludesAncestorsAndDescendants() {
        let notebooks = [
            makeNotebook(id: "work", parent: nil, name: "Work", order: 0),
            makeNotebook(id: "proj", parent: "work", name: "Project Alpha", order: 0),
            makeNotebook(id: "note", parent: "proj", name: "Daily", order: 0),
            makeNotebook(id: "home", parent: nil, name: "Home", order: 1),
        ]
        let visible = NotebookHierarchy.searchVisibleIds(notebooks: notebooks, searchText: "alpha")
        XCTAssertTrue(visible.contains("proj"))
        XCTAssertTrue(visible.contains("work")) // ancestor
        XCTAssertTrue(visible.contains("note")) // descendant
        XCTAssertFalse(visible.contains("home"))
    }

    func testResourcePathNormalizationAddsBlob() {
        let base = URL(string: "https://demo.edgeever.org")!
        XCTAssertEqual(
            ResourceCache.normalizeProtectedResourcePath("/api/v1/resources/abc123", baseURL: base),
            "/api/v1/resources/abc123/blob"
        )
        XCTAssertEqual(
            ResourceCache.normalizeProtectedResourcePath("/api/v1/resources/abc123/blob", baseURL: base),
            "/api/v1/resources/abc123/blob"
        )
        XCTAssertEqual(
            ResourceCache.normalizeProtectedResourcePath("https://demo.edgeever.org/api/v1/resources/xyz", baseURL: base),
            "/api/v1/resources/xyz/blob"
        )
        XCTAssertTrue(ResourceCache.isProtectedResourceSource("/api/v1/resources/x", baseURL: base))
        XCTAssertTrue(
            ResourceCache.isProtectedResourceSource("https://demo.edgeever.org/api/v1/resources/x/blob", baseURL: base)
        )
        XCTAssertFalse(ResourceCache.isProtectedResourceSource("https://cdn.example/img.png", baseURL: base))
    }

    func testLoadResourceDataURLPassthroughDataURI() async {
        let cache = ResourceCache()
        let dataURL = "data:image/png;base64,iVBORw0KGgo="
        let loaded = await TipTapWebView.Coordinator.loadResourceDataURL(
            source: dataURL,
            baseURL: URL(string: "https://demo.edgeever.org"),
            token: "tok",
            resourceCache: cache
        )
        XCTAssertEqual(loaded, dataURL)
    }

    func testLoadResourceDataURLBuildsSchemeURLFromProtectedBlob() async throws {
        // Local static file server is not required — exercise cache write path via dataURL helper.
        let cache = ResourceCache()
        let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) // PNG magic
        let url = try await cache.dataURL(for: "res-test-1", data: png, mimeType: "image/png")
        XCTAssertTrue(url.hasPrefix("data:image/png;base64,"))
        let cached = await cache.cachedData(for: "res-test-1")
        XCTAssertEqual(cached, png)
        // loadResourceDataURL should hit cache and return edgeever-res:// scheme URL for WKWebView.
        let loaded = await TipTapWebView.Coordinator.loadResourceDataURL(
            source: "/api/v1/resources/res-test-1/blob",
            baseURL: URL(string: "https://demo.edgeever.org"),
            token: "tok",
            resourceCache: cache
        )
        XCTAssertEqual(loaded, EdgeEverResourceSchemeHandler.localURL(for: "res-test-1"))
        let blob = await ResourceBlobStore.shared.get(id: "res-test-1")
        XCTAssertEqual(blob?.data, png)
        XCTAssertEqual(blob?.mimeType, "image/png")
    }

    func testDemoCatSvgIsNotMislabeledAsJpeg() {
        let svg = Data(#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>"#.utf8)
        XCTAssertTrue(TipTapWebView.Coordinator.isSvgData(svg))
        XCTAssertEqual(TipTapWebView.Coordinator.sniffImageMime(svg), "image/svg+xml")
        // Cache re-hit path must not report jpeg for SVG bytes.
        XCTAssertEqual(
            TipTapWebView.Coordinator.resolvedImageMime(header: "application/octet-stream", data: svg),
            "image/svg+xml"
        )
        XCTAssertEqual(
            TipTapWebView.Coordinator.resolvedImageMime(header: "image/svg+xml", data: svg),
            "image/svg+xml"
        )
    }

    func testLoadResourceDataURLReturnsDataURLForCachedSvg() async throws {
        // Use a test-only resource id — never write over real demo cache keys on the simulator.
        let cache = ResourceCache()
        let testId = "res_unit_test_svg_\(UUID().uuidString.prefix(8))"
        let svg = Data(#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle r="4"/></svg>"#.utf8)
        _ = try await cache.dataURL(for: testId, data: svg, mimeType: "image/jpeg") // wrong mime on disk write is OK
        let loaded = await TipTapWebView.Coordinator.loadResourceDataURL(
            source: "/api/v1/resources/\(testId)/blob",
            baseURL: URL(string: "http://127.0.0.1:8787"),
            token: nil,
            resourceCache: cache
        )
        XCTAssertNotNil(loaded)
        XCTAssertTrue(loaded!.hasPrefix("data:image/svg+xml"), "SVG demo asset must become data:image/svg+xml, got \(loaded!.prefix(40))")
        // Cleanup so tests don't leave junk in the shared caches directory.
        let stale = await cache.fileURL(for: testId)
        try? FileManager.default.removeItem(at: stale)
    }

    func testResourceTargetParseExtractsIdFromBlobPath() {
        let json = """
        {"kind":"image","href":"/api/v1/resources/res_demo_cat_image/blob","filename":"猫","resourceId":"blob"}
        """
        let target = ResourceTarget.parse(json)
        XCTAssertEqual(target?.resourceId, "res_demo_cat_image")
        XCTAssertEqual(target?.kind, .image)
        XCTAssertTrue(target?.href.hasSuffix("/blob") == true)
    }

    func testResourceTargetParseAttachment() {
        let json = """
        {"kind":"attachment","href":"/api/v1/resources/res_file_1/blob","filename":"附件：brief.pdf","resourceId":"res_file_1"}
        """
        let target = ResourceTarget.parse(json)
        XCTAssertEqual(target?.resourceId, "res_file_1")
        XCTAssertEqual(target?.filename, "brief.pdf")
        XCTAssertEqual(target?.kind, .attachment)
        XCTAssertFalse(target?.isVideo ?? true)
    }

    func testResourceTargetAndVideoPlaybackSourceResolve() async throws {
        let mp4Target = ResourceTarget.parse("""
        {"kind":"attachment","href":"/api/v1/resources/res_vid_1/blob","filename":"附件：clip.mp4","resourceId":"res_vid_1"}
        """)
        XCTAssertEqual(mp4Target?.isVideo, true)

        let mimeTarget = ResourceTarget.parse("""
        {"kind":"attachment","href":"/api/v1/resources/res_vid_2/blob","filename":"stream","mimeType":"video/mp4","resourceId":"res_vid_2"}
        """)
        XCTAssertEqual(mimeTarget?.mimeType, "video/mp4")
        XCTAssertEqual(mimeTarget?.isVideo, true)

        let stream = VideoPlaybackSource.resolve(
            target: try XCTUnwrap(mp4Target),
            baseURL: URL(string: "https://notes.example.com"),
            token: "tok_ios",
            cachedFileURL: nil
        )
        XCTAssertEqual(
            stream,
            .remoteStream(
                URL(string: "https://notes.example.com/api/v1/resources/res_vid_1/blob")!,
                headers: ["Authorization": "Bearer tok_ios"]
            )
        )

        let cache = ResourceCache()
        let testId = "res_vid_cache_\(UUID().uuidString.prefix(8))"
        let rawURL = await cache.fileURL(for: testId)
        try Data("ftypmp42".utf8).write(to: rawURL, options: .atomic)
        let cachedURL = await cache.cachedVideoFileURL(for: testId, filename: "demo.mp4", mimeType: "video/mp4")
        XCTAssertEqual(cachedURL?.pathExtension, "mp4")
        XCTAssertEqual(
            VideoPlaybackSource.resolve(
                target: ResourceTarget(kind: .attachment, href: "/api/v1/resources/\(testId)/blob", filename: "demo.mp4", resourceId: testId),
                baseURL: URL(string: "https://notes.example.com"),
                token: "tok_ios",
                cachedFileURL: cachedURL
            ),
            cachedURL.map { .localFile($0) }
        )
        try? FileManager.default.removeItem(at: rawURL)
        if let cachedURL { try? FileManager.default.removeItem(at: cachedURL) }
    }

    func testVideoThumbnailCacheIsIsolatedFromAttachmentBlobs() async throws {
        let cache = ResourceCache()
        let testId = "res_vid_thumb_\(UUID().uuidString.prefix(8))"
        let sampleJpeg = Data([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10])
        await cache.storeVideoThumbnailData(sampleJpeg, for: testId)

        let cachedThumb = await cache.cachedVideoThumbnailData(for: testId)
        XCTAssertEqual(cachedThumb, sampleJpeg)
        // Storing a thumbnail must never pollute the raw resource blob cache.
        let rawBlob = await cache.cachedData(for: testId)
        XCTAssertNil(rawBlob)

        let thumbURL = await cache.videoThumbnailFileURL(for: testId)
        let target = ResourceTarget(
            kind: .attachment,
            href: "/api/v1/resources/\(testId)/blob",
            filename: "demo.mp4",
            resourceId: testId,
            mimeType: "video/mp4"
        )
        let displayURL = await VideoThumbnailGenerator.shared.loadThumbnailDisplayURL(
            target: target,
            baseURL: URL(string: "https://notes.example.com"),
            token: "tok_ios",
            resourceCache: cache
        )
        XCTAssertEqual(displayURL, EdgeEverResourceSchemeHandler.localURL(for: "vthumb-\(testId)"))
        try? FileManager.default.removeItem(at: thumbURL)
    }

    func testHydrateImageSourcesInJSONRewritesProtectedSrc() async throws {
        let cache = ResourceCache()
        let testId = "res_unit_test_json_\(UUID().uuidString.prefix(8))"
        let svg = Data(#"<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>"#.utf8)
        _ = try await cache.dataURL(for: testId, data: svg, mimeType: "image/svg+xml")
        let input = """
        {"type":"doc","content":[{"type":"image","attrs":{"src":"/api/v1/resources/\(testId)/blob","alt":"cat","title":null,"width":35}}]}
        """
        let out = await TipTapWebView.Coordinator.hydrateImageSourcesInJSON(
            input,
            baseURL: URL(string: "http://127.0.0.1:8787"),
            token: nil,
            resourceCache: cache
        )
        let data = try XCTUnwrap(out.data(using: .utf8))
        let document = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        let content = try XCTUnwrap(document["content"] as? [[String: Any]])
        let attrs = try XCTUnwrap(content.first?["attrs"] as? [String: Any])
        let hydratedSource = try XCTUnwrap(attrs["src"] as? String)
        XCTAssertTrue(hydratedSource.hasPrefix("data:image/svg+xml"), hydratedSource)
        XCTAssertFalse(
            hydratedSource.contains("/api/v1/resources/\(testId)/blob"),
            "protected path must be rewritten before setContent"
        )
        let stale = await cache.fileURL(for: testId)
        try? FileManager.default.removeItem(at: stale)
    }

    func testIsProtectedResourceSourceMatchesAbsoluteAPIPath() {
        let base = URL(string: "https://demo.edgeever.org")!
        XCTAssertTrue(
            ResourceCache.isProtectedResourceSource(
                "https://other.example/api/v1/resources/abc/blob",
                baseURL: base
            )
        )
    }

    func testResourceSchemeLocalURLRoundTrip() {
        let url = EdgeEverResourceSchemeHandler.localURL(for: "memo_abc-1")
        XCTAssertEqual(url, "edgeever-res://local/memo_abc-1")
        XCTAssertEqual(
            EdgeEverResourceSchemeHandler.resourceId(from: URL(string: url)!),
            "memo_abc-1"
        )
    }

    func testResourceSchemeHandlerServesCachedPNG() async throws {
        // 1x1 transparent PNG
        let png = Data(base64Encoded:
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
        )!
        let id = "scheme-handler-test-\(UUID().uuidString)"
        await ResourceBlobStore.shared.put(id: id, data: png, mimeType: "image/png")

        let handler = EdgeEverResourceSchemeHandler()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(handler, forURLScheme: EdgeEverResourceSchemeHandler.scheme)
        let webView = await MainActor.run {
            WKWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 480), configuration: config)
        }
        let local = EdgeEverResourceSchemeHandler.localURL(for: id)
        let html = """
        <!DOCTYPE html><html><body>
        <img id="i" src="\(local)" width="1" height="1">
        <script>
          const img = document.getElementById('i');
          img.onload = () => window.webkit?.messageHandlers?.edgeever?.postMessage?.({ok:true,w:img.naturalWidth});
          img.onerror = () => window.webkit?.messageHandlers?.edgeever?.postMessage?.({ok:false});
          // Fallback resolve if already complete
          if (img.complete && img.naturalWidth > 0) {
            window.webkit?.messageHandlers?.edgeever?.postMessage?.({ok:true,w:img.naturalWidth});
          }
        </script>
        </body></html>
        """
        // Use navigation + evaluate after load instead of message handler for simplicity.
        let exp = expectation(description: "image loads via edgeever-res scheme")
        final class Nav: NSObject, WKNavigationDelegate {
            var onFinish: (() -> Void)?
            func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
                onFinish?()
            }
        }
        let nav = Nav()
        await MainActor.run {
            webView.navigationDelegate = nav
            nav.onFinish = { exp.fulfill() }
            webView.loadHTMLString(html, baseURL: URL(string: "https://edgeever.local/"))
        }
        // The first WKWebView in the test process cold-starts WebKit's helper processes,
        // which takes well over 5s on CI simulators.
        await fulfillment(of: [exp], timeout: 30)
        // Poll naturalWidth via JS (give the scheme handler a moment if needed).
        var width = 0
        for _ in 0 ..< 20 {
            let result: Any? = await withCheckedContinuation { cont in
                DispatchQueue.main.async {
                    webView.evaluateJavaScript("document.getElementById('i').naturalWidth") { value, _ in
                        cont.resume(returning: value)
                    }
                }
            }
            width = (result as? Int) ?? (result as? Double).map { Int($0) } ?? 0
            if width > 0 { break }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        XCTAssertEqual(width, 1, "edgeever-res scheme should serve PNG so img.naturalWidth==1")
        await ResourceBlobStore.shared.remove(id: id)
    }

    func testListMemosFilterPinnedUsesShippedRepository() throws {
        let db = try AppDatabase.makeEmpty()
        let mirror = LocalMirrorRepository(dbQueue: db)
        let scope = "https://demo|user"
        let now = EdgeEverDate.nowString()
        var pinned = MemoDetail.localPlaceholder(
            id: "p1", notebookId: "nb", title: "Pinned", contentMarkdown: "x", tags: [], createdAt: now
        )
        pinned.isPinned = true
        let plain = MemoDetail.localPlaceholder(
            id: "p2", notebookId: "nb", title: "Plain", contentMarkdown: "y", tags: ["t"], createdAt: now
        )
        try mirror.applyBootstrapBatch(
            scope: scope,
            notebooks: [makeNotebook(id: "nb", parent: nil, name: "N", order: 0)],
            memos: [pinned, plain]
        )
        let pinnedOnly = try mirror.listMemos(
            scope: scope,
            params: LocalMemoListParams(pinnedFirst: false, filter: .pinned)
        )
        let first = try mirror.listMemos(scope: scope, params: LocalMemoListParams(limit: 1))
        XCTAssertEqual(first.memos.map(\.id), ["p1"])
        let latest = try mirror.listMemos(scope: scope, params: LocalMemoListParams(pinnedFirst: false, limit: 1))
        XCTAssertEqual(latest.memos.map(\.id), ["p2"])
        let next = try mirror.listMemos(scope: scope, params: LocalMemoListParams(pinnedFirst: false, limit: 1, offset: 1))
        XCTAssertEqual(next.memos.map(\.id), ["p1"])
        XCTAssertEqual(pinnedOnly.memos.map(\.id), ["p1"])
        let tagged = try mirror.listMemos(
            scope: scope,
            params: LocalMemoListParams(filter: .tagged)
        )
        XCTAssertEqual(tagged.memos.map(\.id), ["p2"])
    }

    func testResolvedDownloadFilenamePreservesOrAppendsPdfExtension() {
        XCTAssertEqual(
            APIClient.resolvedDownloadFilename(suggestedFilename: "report.pdf", mimeType: "application/pdf"),
            "report.pdf"
        )
        XCTAssertEqual(
            APIClient.resolvedDownloadFilename(suggestedFilename: "report", mimeType: "application/pdf; charset=utf-8"),
            "report.pdf"
        )
        XCTAssertEqual(
            APIClient.resolvedDownloadFilename(suggestedFilename: "   ", mimeType: "application/pdf"),
            "resource.pdf"
        )
        XCTAssertEqual(
            APIClient.resolvedDownloadFilename(
                suggestedFilename: "a/b",
                mimeType: "application/octet-stream",
                headerDataPrefix: Data("%PDF-1.7".utf8)
            ),
            "a_b.pdf"
        )
        XCTAssertEqual(
            APIClient.resolvedDownloadFilename(suggestedFilename: "", mimeType: "application/octet-stream"),
            "resource.bin"
        )
        XCTAssertEqual(
            APIClient.resolvedDownloadFilename(
                suggestedFilename: "image-res_1",
                mimeType: "application/octet-stream",
                headerDataPrefix: Data([0xFF, 0xD8, 0xFF, 0xE0])
            ),
            "image-res_1.jpg"
        )
        XCTAssertEqual(
            APIClient.resolvedDownloadFilename(
                suggestedFilename: "image-res_2",
                mimeType: "application/octet-stream",
                headerDataPrefix: Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
            ),
            "image-res_2.png"
        )
        XCTAssertEqual(
            APIClient.resolvedDownloadFilename(
                suggestedFilename: "clip",
                mimeType: "application/octet-stream",
                headerDataPrefix: Data([0x00, 0x00, 0x00, 0x18]) + Data("ftypisom".utf8)
            ),
            "clip.mp4"
        )
    }

    func testPhotoLibrarySaverClassifiesMediaAndSniffsMagicBytes() throws {
        XCTAssertEqual(PhotoLibrarySaver.sniffedExtension(for: Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])), "png")
        XCTAssertEqual(PhotoLibrarySaver.sniffedExtension(for: Data([0xFF, 0xD8, 0xFF, 0xDB])), "jpg")
        XCTAssertEqual(PhotoLibrarySaver.sniffedExtension(for: Data("GIF89a".utf8)), "gif")
        XCTAssertEqual(PhotoLibrarySaver.sniffedExtension(for: Data("RIFF\u{00}\u{00}\u{00}\u{00}WEBP".utf8)), "webp")
        XCTAssertEqual(PhotoLibrarySaver.sniffedExtension(for: Data([0x00, 0x00, 0x00, 0x18]) + Data("ftypheic".utf8)), "heic")
        XCTAssertEqual(PhotoLibrarySaver.sniffedExtension(for: Data([0x00, 0x00, 0x00, 0x18]) + Data("ftypqt  ".utf8)), "mov")
        XCTAssertEqual(PhotoLibrarySaver.sniffedExtension(for: Data([0x00, 0x00, 0x00, 0x18]) + Data("ftypmp42".utf8)), "mp4")
        XCTAssertEqual(PhotoLibrarySaver.sniffedExtension(for: Data([0x1A, 0x45, 0xDF, 0xA3]) + Data("webm".utf8)), "webm")

        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        XCTAssertEqual(PhotoLibrarySaver.mediaKind(for: tempDir.appendingPathComponent("photo.jpg")), .photo)
        XCTAssertEqual(PhotoLibrarySaver.mediaKind(for: tempDir.appendingPathComponent("note.png")), .photo)
        XCTAssertEqual(PhotoLibrarySaver.mediaKind(for: tempDir.appendingPathComponent("clip.mp4")), .video)
        XCTAssertEqual(PhotoLibrarySaver.mediaKind(for: tempDir.appendingPathComponent("clip.mov")), .video)
        XCTAssertNil(PhotoLibrarySaver.mediaKind(for: tempDir.appendingPathComponent("cat.svg")))
        XCTAssertNil(PhotoLibrarySaver.mediaKind(for: tempDir.appendingPathComponent("movie.mkv")))
        XCTAssertNil(PhotoLibrarySaver.mediaKind(for: tempDir.appendingPathComponent("doc.pdf")))

        let extensionlessPng = tempDir.appendingPathComponent("image-123")
        try Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00]).write(to: extensionlessPng)
        XCTAssertEqual(PhotoLibrarySaver.mediaKind(for: extensionlessPng), .photo)

        let extensionlessMp4 = tempDir.appendingPathComponent("video-123")
        try (Data([0x00, 0x00, 0x00, 0x18]) + Data("ftypisom".utf8)).write(to: extensionlessMp4)
        XCTAssertEqual(PhotoLibrarySaver.mediaKind(for: extensionlessMp4), .video)
    }

    private func makeNotebook(id: String, parent: String?, name: String, order: Int, memoCount: Int = 0) -> Notebook {
        Notebook(
            id: id,
            parentId: parent,
            name: name,
            slug: nil,
            icon: nil,
            color: nil,
            sortOrder: order,
            memoCount: memoCount,
            lastMemoUpdatedAt: nil,
            createdAt: EdgeEverDate.nowString(),
            updatedAt: EdgeEverDate.nowString()
        )
    }
}
