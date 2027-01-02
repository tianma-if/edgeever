import AVFoundation
import SwiftUI

extension MemoEditView {
    // MARK: - Image source

    @MainActor
    func handlePendingImageSourceDismissal() {
        guard let route = pendingImageSourceAction else { return }
        pendingImageSourceAction = nil
        switch route {
        case .camera:
            beginCameraCapture()
        case .library:
            imagePickerRoute = .library
        }
    }

    func scheduleImagePicker(_ route: ImagePickerRoute) {
        Task { @MainActor in
            // Let the confirmation dialog finish dismissing before presenting UIKit.
            try? await Task.sleep(nanoseconds: 150_000_000)
            guard !Task.isCancelled else { return }
            imagePickerRoute = route
        }
    }

    func scheduleCameraCapture() {
        Task { @MainActor in
            // Permission prompts and full-screen covers must not race the source dialog dismissal.
            try? await Task.sleep(nanoseconds: 150_000_000)
            guard !Task.isCancelled else { return }
            beginCameraCapture()
        }
    }

    @MainActor
    private func beginCameraCapture() {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        switch CameraCaptureAccess.nextStep(
            isCameraAvailable: SystemCameraPicker.isAvailable,
            authorizationStatus: status
        ) {
        case .openCamera:
            imagePickerRoute = .camera
        case .requestPermission:
            Task {
                let granted = await AVCaptureDevice.requestAccess(for: .video)
                await MainActor.run {
                    if granted {
                        imagePickerRoute = .camera
                    } else {
                        showCameraSettingsAlert()
                    }
                }
            }
        case .showSettings:
            showCameraSettingsAlert()
        case .unavailable:
            cameraAccessCanOpenSettings = false
            cameraAccessMessage = env.preferences.t(
                "此设备没有可用相机。",
                en: "This device does not have an available camera.",
                pl: "To urządzenie nie ma dostępnego aparatu."
            )
            showCameraAccessAlert = true
        }
    }

    @MainActor
    private func showCameraSettingsAlert() {
        cameraAccessCanOpenSettings = true
        cameraAccessMessage = env.preferences.t(
            "请前往系统设置，允许 EdgeEver 使用相机后再试。",
            en: "Open system settings and allow EdgeEver to use the camera, then try again.",
            pl: "Otwórz ustawienia systemu i zezwól EdgeEver na używanie aparatu, a następnie spróbuj ponownie."
        )
        showCameraAccessAlert = true
    }

    @MainActor
    func handleImagePickerResult(_ result: ImagePickerResult) {
        imagePickerRoute = nil
        switch result {
        case .cancelled:
            break
        case .failed(let failure):
            error = failure.message(preferences: env.preferences)
            showUploadError = true
        case .picked(let data, let filename):
            Task { _ = await insertImageData(data, filename: filename) }
        case .pickedImages(let images):
            Task { await insertImageBatch(images) }
        }
    }

    // MARK: - Smart tags

    func generateAndApplySmartTags() {
        guard !isSuggestingTags, !busyChrome, viewModel.tags.count < 24 else { return }
        smartTagTask?.cancel()
        isSuggestingTags = true
        smartTagsAdded = false
        smartTagTask = Task { @MainActor in
            await pullEditorSnapshotIfPossible()
            let currentTags = viewModel.tags
            let input = AiTagSuggestionsInput(
                title: title,
                contentMarkdown: contentMarkdown,
                currentTags: currentTags,
                locale: env.preferences.apiLocale
            )
            do {
                let response = try await env.session.client.suggestAiTags(input)
                try Task.checkCancellation()
                let availableSlots = max(0, 24 - currentTags.count)
                let additions = Array(response.suggestions
                    .map(\.name)
                    .filter { name in
                        !currentTags.contains { $0.caseInsensitiveCompare(name) == .orderedSame }
                    }
                    .prefix(availableSlots))
                guard !additions.isEmpty else {
                    isSuggestingTags = false
                    smartTagAlertTitle = env.preferences.t("智能标签", en: "Smart tags", pl: "Inteligentne tagi")
                    smartTagAlertMessage = env.preferences.t(
                        "没有找到适合这篇笔记的新标签。",
                        en: "No useful new tags were found for this note.",
                        pl: "Nie znaleziono przydatnych nowych tagów dla tej notatki."
                    )
                    showSmartTagAlert = true
                    smartTagTask = nil
                    return
                }
                tagsText = (currentTags + additions).joined(separator: ", ")
                markDirtyAndScheduleSave()
                isSuggestingTags = false
                smartTagsAdded = true
                try? await Task.sleep(nanoseconds: 4_000_000_000)
                guard !Task.isCancelled else { return }
                smartTagsAdded = false
                smartTagTask = nil
            } catch is CancellationError {
                isSuggestingTags = false
            } catch let apiError as APIError where apiError.code == "ai_not_configured" {
                isSuggestingTags = false
                smartTagAlertTitle = env.preferences.t("智能标签生成失败", en: "Couldn't generate smart tags", pl: "Nie udało się wygenerować inteligentnych tagów")
                smartTagAlertMessage = env.preferences.t(
                    "请先在“模型与代理”中配置默认模型。",
                    en: "Configure a model in Models and agents first.",
                    pl: "Najpierw skonfiguruj model w sekcji „Modele i agenci”."
                )
                showSmartTagAlert = true
                smartTagTask = nil
            } catch {
                isSuggestingTags = false
                smartTagAlertTitle = env.preferences.t("智能标签生成失败", en: "Couldn't generate smart tags", pl: "Nie udało się wygenerować inteligentnych tagów")
                smartTagAlertMessage = error.localizedDescription
                showSmartTagAlert = true
                smartTagTask = nil
            }
        }
    }

    // MARK: - Image upload & share import

    /// K24 materialize: ensure a server memo id before image upload.
    private func materializeForImage() async throws -> String {
        if let memoId, !memoId.hasPrefix("local:") {
            return memoId
        }
        guard let scope = env.session.dataScope else {
            throw APIError(status: 0, code: nil, message: env.preferences.t("未登录", en: "Not signed in", pl: "Nie zalogowano"))
        }
        if isMaterializing {
            try await Task.sleep(nanoseconds: 300_000_000)
            if let memoId, !memoId.hasPrefix("local:") { return memoId }
        }
        isMaterializing = true
        defer { isMaterializing = false }

        var existingLocalId: String?
        if let localId = memoId, localId.hasPrefix("local:") {
            // Check whether a background sync already remapped this local: memo to a server id.
            if let resolved = try env.mirror.resolveMemo(scope: scope, id: localId), !resolved.id.hasPrefix("local:") {
                memoId = resolved.id
                expectedRevision = resolved.revision
                expectedContentHash = resolved.contentHash
                return resolved.id
            }
            // Flush latest edits into the local memo and try syncing it via the outbox first
            // so we avoid racing the outbox or minting a duplicate server note.
            await pullEditorSnapshotIfPossible()
            _ = persistLocalToStore(allowCreateLocal: false)
            await env.runSyncCycle()
            if let resolved = try env.mirror.resolveMemo(scope: scope, id: localId), !resolved.id.hasPrefix("local:") {
                memoId = resolved.id
                expectedRevision = resolved.revision
                expectedContentHash = resolved.contentHash
                return resolved.id
            }
            existingLocalId = localId
        }

        // Capture latest editor body before minting the server memo (avoid stale empty markdown).
        await pullEditorSnapshotIfPossible()
        viewModel.reconcileMarkdownWithJSON()
        let memo = try await env.session.client.createMemo(
            notebookId: notebookId.isEmpty ? (availableNotebooks.first?.id ?? "") : notebookId,
            title: title.isEmpty ? untitledNoteTitle : title,
            contentMarkdown: contentMarkdown,
            contentJson: try? JSONValue.parse(contentJSON),
            tags: tags
        )
        if let localId = existingLocalId {
            try env.outbox.cancelMemo(scope: scope, memoId: localId)
            try env.mirror.replaceLocalMemoId(scope: scope, temporaryId: localId, memo: memo)
        } else {
            try env.mirror.upsertMemo(scope: scope, memo: memo)
        }
        try env.drafts.clear(scope: scope, key: DraftRepository.newKey)
        memoId = memo.id
        expectedRevision = memo.revision
        expectedContentHash = memo.contentHash
        notebookId = memo.notebookId
        return memo.id
    }

    /// Upload bytes from the system PHPicker and insert into TipTap.
    private func insertImageBatch(_ images: [(data: Data, filename: String)]) async {
        guard !isUploading, !images.isEmpty else { return }
        isImportingImageBatch = true
        var sources: [String] = []
        for image in images {
            let succeeded = await insertImageData(image.data, filename: image.filename) { sources.append($0) }
            if !succeeded { break }
        }
        if !sources.isEmpty {
            _ = await SharedTipTapRuntime.editor.groupImages(sources: sources)
            await pullEditorSnapshotIfPossible()
        }
        isImportingImageBatch = false
        if !sources.isEmpty {
            editGeneration &+= 1
            isDirty = true
            await drainPendingSave()
        }
    }

    private func insertImageData(_ data: Data, filename: String, onInserted: ((String) -> Void)? = nil) async -> Bool {
        let succeeded = await viewModel.performUpload {
            NSLog("MemoEditView insertImageData: start bytes=%d name=%@", data.count, filename)
            let compress = env.preferences.useCompression
                && TipTapResourceLoader.sniffImageMime(data) != "image/svg+xml"
            let prepared = compress
                ? ImageCompressor.compressIfNeeded(data, preferredName: filename)
                : Self.preparedUpload(from: data, preferredName: filename)
            NSLog(
                "MemoEditView insertImageData: start=%d → prepared=%d mime=%@ file=%@ compress=%d",
                data.count,
                prepared.data.count,
                prepared.mimeType,
                prepared.filename,
                compress ? 1 : 0
            )
            let serverId = try await materializeForImage()
            NSLog("MemoEditView insertImageData: memoId=%@", serverId)
            let resource = try await env.session.client.uploadMemoResource(
                memoId: serverId,
                filename: prepared.filename,
                mimeType: prepared.mimeType,
                data: prepared.data
            )
            NSLog("MemoEditView insertImageData: uploaded resourceId=%@ url=%@", resource.id, resource.url)
            // Prefer protected relative path so hydrate + menus work offline/online.
            let imageSrc: String = {
                if resource.url.contains("/api/v1/resources/") {
                    return ResourceCache.normalizeProtectedResourcePath(
                        resource.url,
                        baseURL: env.session.session.flatMap { URL(string: $0.baseUrl) }
                    )
                }
                return "/api/v1/resources/\(resource.id)/blob"
            }()
            // TipTap is JSON-driven: must insert via JS (markdown-only never re-renders).
            // Seed blob cache + hydrate so file:// WebView can paint the protected src.
            let inserted = await SharedTipTapRuntime.editor.insertImage(
                src: imageSrc,
                alt: prepared.filename,
                displayData: prepared.data,
                mimeType: prepared.mimeType
            )
            if !inserted {
                throw APIError(
                    status: 0,
                    code: nil,
                    message: env.preferences.t(
                        "图片已上传，但插入编辑器失败，请重试。",
                        en: "Upload succeeded but insert into editor failed. Please try again.",
                        pl: "Przesłano obraz, ale nie udało się wstawić go do edytora. Spróbuj ponownie."
                    )
                )
            }
            onInserted?(imageSrc)
            if !isImportingImageBatch {
                _ = await SharedTipTapRuntime.editor.groupImages(sources: [imageSrc])
            }
            // Snapshot TipTap JSON (order is authoritative). Only inject if the resource
            // is truly missing — never append a second image node at document end.
            await pullEditorSnapshotIfPossible()
            if !EditorContentCodec.jsonContainsResource(contentJSON, src: imageSrc) {
                viewModel.ensureImageInContent(imageSrc: imageSrc, alt: prepared.filename)
            } else {
                viewModel.reconcileMarkdownWithJSON()
            }
            editGeneration &+= 1
            isDirty = true
            // Persist immediately so leaving the editor cannot orphan the resource.
            await drainPendingSave()
            NSLog(
                "MemoEditView insertImageData: done src=%@ mdHas=%d jsonHas=%d textLen=%d",
                imageSrc,
                contentMarkdown.contains(imageSrc) ? 1 : 0,
                EditorContentCodec.jsonContainsResource(contentJSON, src: imageSrc) ? 1 : 0,
                EditorContentCodec.plainText(markdown: contentMarkdown, json: contentJSON).count
            )
        }
        if !succeeded {
            showUploadError = true
            NSLog("MemoEditView insertImageData failed: %@", error ?? "unknown")
        }
        return succeeded
    }

    func importInitialSharedImagesIfNeeded() async {
        guard !didImportSharedImages, !initialSharedImages.isEmpty else { return }
        didImportSharedImages = true
        for image in initialSharedImages {
            do {
                let data = try Data(contentsOf: image.fileURL)
                let succeeded = await insertImageData(data, filename: image.filename)
                env.shareHandoff.removeImage(image)
                guard succeeded else { return }
            } catch {
                env.shareHandoff.removeImage(image)
                self.error = error.localizedDescription
                showUploadError = true
                return
            }
        }
    }

    /// When compression is off, still normalize HEIC → JPEG for reliable upload mime.
    private static func preparedUpload(
        from data: Data,
        preferredName: String
    ) -> (data: Data, mimeType: String, filename: String) {
        let normalized = ImagePickerData.normalize(data)
        let mime = TipTapResourceLoader.sniffImageMime(normalized)
        let resolvedMime = mime == "application/octet-stream" ? "image/jpeg" : mime
        let ext: String
        switch resolvedMime {
        case "image/png": ext = "png"
        case "image/gif": ext = "gif"
        case "image/webp": ext = "webp"
        case "image/svg+xml": ext = "svg"
        default: ext = "jpg"
        }
        let base = (preferredName as NSString).deletingPathExtension
        let name = base.isEmpty ? "image.\(ext)" : "\(base).\(ext)"
        return (normalized, resolvedMime, name)
    }
}
