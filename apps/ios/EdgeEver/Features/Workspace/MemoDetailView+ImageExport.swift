import SwiftUI
import UIKit

extension MemoDetailView {
    func openInitialShareImageIfReady() {
        guard initialShareImage, bodyReady, memo?.isDeleted == false, !initialShareImageHandled else { return }
        initialShareImageHandled = true
        imageShareOptionsOpen = true
    }

    func exportMemoImage(
        _ memo: MemoDetail,
        format: String,
        theme: String = "glass",
        fontStyle: String = "auto",
        fontSize: String = "lg",
        cardWidth: String = "wide",
        showTitle: Bool = false,
        showNotebook: Bool = false,
        showTags: Bool = false,
        showUpdatedAt: Bool = true,
        showBranding: Bool = true,
        intent: MemoImageExportIntent = .share
    ) {
        guard !imageExporting, bodyReady else { return }
        let requestId = UUID().uuidString
        imageExportBuffer.start(requestId: requestId)
        imageExportRequestId = requestId
        imageFontRecoveryId = requestId
        imageFontsRecovered = false
        imageFontStatus = "loading"
        retryImageFonts = {
            exportMemoImage(memo, format: format, theme: theme, fontStyle: fontStyle, fontSize: fontSize,
                cardWidth: cardWidth, showTitle: showTitle, showNotebook: showNotebook, showTags: showTags,
                showUpdatedAt: showUpdatedAt, showBranding: showBranding, intent: .preview)
        }
        imageExportIntent = intent
        imageExporting = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) {
            guard imageExportRequestId == requestId else { return }
            imageExportBuffer.cancel(requestId: requestId)
            imageExportRequestId = nil
            imageExporting = false
            imageExportMessage = MemoImageExportMessage(
                title: env.preferences.t("导出失败", en: "Export failed", pl: "Eksport nie powiódł się"),
                message: env.preferences.t(
                    "生成图片超时。请调小导出字号，或尝试较短的笔记。",
                    en: "Image generation timed out. Try a smaller font size or a shorter note.",
                    ja: "画像の生成がタイムアウトしました。文字を小さくするか、短いノートでお試しください。",
                    pl: "Generowanie obrazu przekroczyło limit czasu. Spróbuj mniejszej czcionki lub krótszej notatki."
                )
            )
        }
        let title = memo.title?.trimmingCharacters(in: .whitespacesAndNewlines)
        SharedTipTapRuntime.viewer.exportNoteImage(request: [
            "requestId": requestId,
            "format": format,
            "title": title?.isEmpty == false ? title! : env.preferences.t("无标题笔记", en: "Untitled note", pl: "Notatka bez tytułu"),
            "fallbackTitle": env.preferences.t("无标题笔记", en: "Untitled note", pl: "Notatka bez tytułu"),
            "notebook": showNotebook ? notebookName(for: memo) : "",
            "tags": showTags ? memo.tags : [],
            "updatedAt": showUpdatedAt ? formattedImageExportDate(memo.updatedAt) : "",
            "theme": theme,
            "fontStyle": fontStyle,
            "fontSize": fontSize,
            "cardWidth": cardWidth,
            "showTitle": showTitle,
            "showNotebook": showNotebook,
            "showTags": showTags,
            "showUpdatedAt": showUpdatedAt,
            "branding": showBranding,
        ])
    }

    private func formattedImageExportDate(_ rawValue: String) -> String {
        let parsers = [ISO8601DateFormatter.edgeEver, ISO8601DateFormatter.edgeEverFallback]
        guard let date = parsers.lazy.compactMap({ $0.date(from: rawValue) }).first else { return rawValue }
        let formatter = DateFormatter()
        formatter.locale = env.preferences.resolvedLocale
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        return formatter.string(from: date)
    }

    func handleImageExportEvent(_ event: [String: Any]) {
        if event["type"] as? String == "imageExportFontsReady" {
            guard event["requestId"] as? String == imageFontRecoveryId else { return }
            imageFontsRecovered = true
            if !imageExporting, imageExportPreviewPayload?.fontFallback == true { retryImageFonts?() }
            return
        }
        if event["type"] as? String == "imageExportFontStatus" {
            guard event["requestId"] as? String == imageExportRequestId else { return }
            imageFontStatus = event["status"] as? String ?? "ready"
            return
        }
        switch imageExportBuffer.accept(event) {
        case .none:
            break
        case let .failure(message):
            imageExportRequestId = nil
            imageExporting = false
            let explanation: String
            switch message {
            case "NOTE_IMAGE_TOO_LONG":
                explanation = env.preferences.t(
                    "笔记太长，无法清晰地导出为单张图片。",
                    en: "This note is too long to export clearly as one image.",
                    ja: "ノートが長すぎるため、1枚の画像として鮮明に書き出せません。",
                    pl: "Notatka jest zbyt długa, aby wyeksportować ją czytelnie jako jeden obraz."
                )
            case "NOTE_IMAGE_RENDER_FAILED":
                explanation = env.preferences.t(
                    "图片生成失败，请稍后重试。",
                    en: "The image could not be generated. Please try again.",
                    ja: "画像を生成できませんでした。もう一度お試しください。",
                    pl: "Nie udało się wygenerować obrazu. Spróbuj ponownie."
                )
            default:
                explanation = message
            }
            imageExportMessage = MemoImageExportMessage(
                title: env.preferences.t("导出失败", en: "Export failed", pl: "Eksport nie powiódł się"),
                message: explanation
            )
        case let .complete(data, filename, metadata):
            imageExportRequestId = nil
            imageExporting = false
            do {
                let directory = FileManager.default.temporaryDirectory.appendingPathComponent("EdgeEverNoteExports", isDirectory: true)
                    .appendingPathComponent(UUID().uuidString, isDirectory: true)
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                let safeFilename = (filename as NSString).lastPathComponent
                let url = directory.appendingPathComponent(safeFilename)
                try data.write(to: url, options: .atomic)
                if imageExportIntent == .preview || metadata.fontFallback {
                    imageExportPreviewPayload = MemoImageExportPreviewPayload(
                        id: imageExportPreviewPayload?.id ?? UUID(),
                        fontFallback: metadata.fontFallback,
                        url: url,
                        width: metadata.width,
                        height: metadata.height,
                        totalImages: metadata.totalImages,
                        failedImages: metadata.failedImages
                    )
                    if metadata.fontFallback, imageFontsRecovered {
                        let recoveryId = imageFontRecoveryId
                        DispatchQueue.main.async {
                            if imageFontRecoveryId == recoveryId, imageExportPreviewPayload != nil { retryImageFonts?() }
                        }
                    }
                } else {
                    imageExportSharePayload = MemoImageExportSharePayload(url: url)
                }
            } catch {
                imageExportMessage = MemoImageExportMessage(
                    title: env.preferences.t("导出失败", en: "Export failed", pl: "Eksport nie powiódł się"),
                    message: error.localizedDescription
                )
            }
        }
    }
}

struct MemoImageExportSharePayload: Identifiable {
    let id = UUID()
    let url: URL
}

struct MemoImageExportPreviewPayload: Identifiable {
    let id: UUID
    let fontFallback: Bool
    let url: URL
    let width: Int
    let height: Int
    let totalImages: Int
    let failedImages: Int
}

struct MemoImageExportDocumentPayload: Identifiable {
    let id = UUID()
    let url: URL
}

enum MemoImageExportIntent {
    case preview
    case share
}

struct MemoImageExportMessage: Identifiable {
    let id = UUID()
    let title: String
    let message: String
}

struct MemoImageShareOptionsSheet: View {
    @Bindable var preferences: PreferencesStore
    let canGenerate: Bool
    let onCancel: () -> Void
    let onGenerate: () -> Void

    var body: some View {
        NavigationStack {
            Form {
                Section(preferences.t("主题风格", en: "Theme", pl: "Motyw")) {
                    Picker(preferences.t("主题风格", en: "Theme", pl: "Motyw"), selection: Binding(
                        get: { preferences.noteImageShare.theme },
                        set: { theme in
                            var share = preferences.noteImageShare
                            share.theme = theme
                            share.fontStyle = "auto"
                            preferences.noteImageShare = share
                        }
                    )) {
                        ForEach(NoteImageSharePreferences.selectableTemplates(includePro: false), id: \.id) { template in
                            Text(templateLabel(for: template.id)).tag(template.id)
                        }
                    }
                    .pickerStyle(.menu)
                }
                Section(preferences.t("字体风格", en: "Typography", pl: "Typografia")) {
                    NavigationLink {
                        NoteImageFontPickerView()
                    } label: {
                        HStack {
                            Text(preferences.t("字体风格", en: "Typography", pl: "Typografia"))
                            Spacer()
                            Text(NoteImageFontPickerOptions.label(preferences))
                                .foregroundStyle(.secondary)
                                .multilineTextAlignment(.trailing)
                        }
                    }
                    Text(preferences.t(
                        "下载型字体首次使用需联网并缓存；普惠体等推荐字体使用完整文件，首次下载较大。",
                        en: "Downloadable fonts need a connection on first use and are cached. PuHuiTi and other recommended fonts use larger, complete original files.",
                        pl: "Czcionki są pobierane przy pierwszym użyciu i zapisywane lokalnie. PuHuiTi i inne polecane czcionki używają większych, pełnych plików."
                    ))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                }
                Section(preferences.t("字号大小", en: "Font size", pl: "Rozmiar czcionki")) {
                    Picker(preferences.t("字号大小", en: "Font size", pl: "Rozmiar czcionki"), selection: $preferences.noteImageShare.fontSize) {
                        Text(preferences.t("紧凑", en: "Compact", pl: "Kompaktowy")).tag("sm")
                        Text(preferences.t("标准", en: "Standard", pl: "Standardowy")).tag("md")
                        Text(preferences.t("舒适", en: "Comfortable", pl: "Wygodny")).tag("lg")
                    }
                    .pickerStyle(.segmented)
                }
                Section(preferences.t("卡片宽度", en: "Card width", pl: "Szerokość karty")) {
                    Picker(preferences.t("卡片宽度", en: "Card width", pl: "Szerokość karty"), selection: $preferences.noteImageShare.cardWidth) {
                        Text(preferences.t("紧凑", en: "Compact", pl: "Kompaktowy")).tag("compact")
                        Text(preferences.t("标准", en: "Standard", pl: "Standardowy")).tag("standard")
                        Text(preferences.t("宽屏", en: "Wide", pl: "Szeroka")).tag("wide")
                    }
                    .pickerStyle(.segmented)
                }
                Section(preferences.t("显示内容", en: "Content elements", pl: "Elementy treści")) {
                    Toggle(preferences.t("笔记标题", en: "Note title", pl: "Tytuł notatki"), isOn: $preferences.noteImageShare.showTitle)
                        .tint(AppTheme.switchTint)
                    Toggle(preferences.t("笔记本", en: "Notebook", pl: "Notatnik"), isOn: $preferences.noteImageShare.showNotebook)
                        .tint(AppTheme.switchTint)
                    Toggle(preferences.t("标签", en: "Tags", pl: "Tagi"), isOn: $preferences.noteImageShare.showTags)
                        .tint(AppTheme.switchTint)
                    Toggle(preferences.t("更新时间", en: "Updated time", pl: "Czas aktualizacji"), isOn: $preferences.noteImageShare.showUpdatedAt)
                        .tint(AppTheme.switchTint)
                    Toggle(preferences.t("EdgeEver 品牌标识", en: "EdgeEver branding", pl: "Oznaczenie EdgeEver"), isOn: $preferences.noteImageShare.showBranding)
                        .tint(AppTheme.switchTint)
                }
                Section(preferences.t("图片格式", en: "Image format", pl: "Format obrazu")) {
                    Picker(preferences.t("图片格式", en: "Image format", pl: "Format obrazu"), selection: $preferences.noteImageShare.format) {
                        Text(preferences.t("PNG · 超清无损", en: "PNG · Best for text", pl: "PNG · Najlepszy do tekstu")).tag("png")
                        Text(preferences.t("JPEG · 体积小", en: "JPEG · Smaller file", pl: "JPEG · Mniejszy plik")).tag("jpeg")
                    }
                    .pickerStyle(.segmented)
                }
            }
            .navigationTitle(preferences.t("分享为图片", en: "Share as image", pl: "Udostępnij jako obraz"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(preferences.t("取消", en: "Cancel", pl: "Anuluj"), action: onCancel)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(preferences.t("生成预览", en: "Generate Preview", pl: "Generuj podgląd"), action: onGenerate)
                        .disabled(!canGenerate)
                }
            }
        }
        .preferredColorScheme(preferences.colorScheme)
    }

    private func templateLabel(for id: String) -> String {
        switch id {
        case "glass": return preferences.t("透明", en: "Glass", pl: "Szkło")
        case "quote": return preferences.t("金句", en: "Quote", pl: "Cytat")
        case "book": return preferences.t("书摘", en: "Book excerpt", pl: "Fragment książki")
        case "memo": return preferences.t("备忘录", en: "Memo", pl: "Notatka")
        case "black-sun": return preferences.t("黑日", en: "Black Sun", pl: "Czarne słońce")
        case "code": return preferences.t("代码", en: "Code", pl: "Kod")
        default: return id
        }
    }
}

struct MemoImageExportPreviewView: View {
    @Environment(\.dismiss) private var dismiss
    let payload: MemoImageExportPreviewPayload
    let isLoadingFonts: Bool
    let onRetryFonts: () -> Void
    let preferences: PreferencesStore
    let onCopy: () -> Void
    let onSave: () -> Void
    let onShare: () -> Void

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(spacing: 12) {
                        if let image = UIImage(contentsOfFile: payload.url.path) {
                            Image(uiImage: image)
                                .resizable()
                                .scaledToFit()
                                .clipShape(RoundedRectangle(cornerRadius: 14))
                                .shadow(color: .black.opacity(0.16), radius: 12, y: 5)
                        } else {
                            ContentUnavailableView(
                                preferences.t("无法预览", en: "Preview unavailable", pl: "Podgląd niedostępny"),
                                systemImage: "photo.badge.exclamationmark"
                            )
                        }
                        if payload.fontFallback || isLoadingFonts {
                            if isLoadingFonts {
                                ProgressView(preferences.t("字体加载中…", en: "Loading font…", pl: "Ładowanie czcionki…"))
                            } else {
                                warning(preferences.t(
                                    "暂时使用替代字体，加载成功后将自动恢复",
                                    en: "Temporarily using substitute fonts. The original fonts will be restored automatically when loaded.",
                                    pl: "Tymczasowo używane są czcionki zastępcze. Po załadowaniu oryginalne czcionki zostaną przywrócone automatycznie."
                                ))
                                Button(preferences.t("重试", en: "Retry", pl: "Ponów próbę"), action: onRetryFonts)
                            }
                        }
                        if payload.failedImages > 0 {
                            warning(
                                preferences.t(
                                    "笔记中的 \(payload.totalImages) 张图片有 \(payload.failedImages) 张未能包含。",
                                    en: "\(payload.failedImages) of \(payload.totalImages) note image(s) could not be included.",
                                    pl: "Nie udało się dołączyć obrazów z notatki: \(payload.failedImages) z \(payload.totalImages)."
                                )
                            )
                        }
                        if payload.height > 12_000 {
                            warning(
                                preferences.t(
                                    "图片较长，部分社交平台可能会压缩画质；建议保留保存的原图。",
                                    en: "This is a long image. Some social apps may reduce its quality; keep the saved original.",
                                    pl: "To długi obraz. Niektóre aplikacje społecznościowe mogą obniżyć jego jakość – zachowaj zapisany oryginał."
                                )
                            )
                        }
                    }
                    .padding(16)
                }
                Divider()
                HStack(spacing: 8) {
                    previewButton(preferences.t("复制图片", en: "Copy", pl: "Kopiuj"), systemImage: "doc.on.doc", action: onCopy)
                    previewButton(preferences.t("保存图片", en: "Save", pl: "Zapisz"), systemImage: "square.and.arrow.down", action: onSave)
                    Button(action: onShare) {
                        Label(preferences.t("系统分享", en: "Share", pl: "Udostępnij"), systemImage: "square.and.arrow.up")
                            .foregroundStyle(AppTheme.primaryActionText)
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(AppTheme.charcoalAction)
                }
                .font(.system(size: 13, weight: .semibold))
                .padding(12)
            }
            .background(AppTheme.background)
            .navigationTitle(preferences.t("图片预览", en: "Image Preview", pl: "Podgląd obrazu"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(preferences.t("关闭", en: "Close", pl: "Zamknij")) { dismiss() }
                }
            }
        }
        .preferredColorScheme(preferences.colorScheme)
    }

    private func warning(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 13))
            .foregroundStyle(AppTheme.warningText)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(10)
            .background(AppTheme.warningSurface, in: RoundedRectangle(cornerRadius: 8))
    }

    private func previewButton(_ title: String, systemImage: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: systemImage)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
    }
}

struct MemoImageDocumentExportView: UIViewControllerRepresentable {
    let fileURL: URL
    let onFinish: (Result<Bool, Error>) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onFinish: onFinish) }

    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        let picker = UIDocumentPickerViewController(forExporting: [fileURL], asCopy: true)
        picker.delegate = context.coordinator
        picker.shouldShowFileExtensions = true
        return picker
    }

    func updateUIViewController(_ uiViewController: UIDocumentPickerViewController, context: Context) {}

    final class Coordinator: NSObject, UIDocumentPickerDelegate {
        let onFinish: (Result<Bool, Error>) -> Void
        init(onFinish: @escaping (Result<Bool, Error>) -> Void) { self.onFinish = onFinish }
        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
            onFinish(.success(!urls.isEmpty))
        }
        func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
            onFinish(.success(false))
        }
    }
}

final class MemoImageExportBuffer {
    struct Metadata {
        let fontFallback: Bool
        let width: Int
        let height: Int
        let totalImages: Int
        let failedImages: Int
    }

    enum Result {
        case none
        case complete(Data, filename: String, metadata: Metadata)
        case failure(String)
    }

    private var requestId: String?
    private var chunks: [String] = []

    func start(requestId: String) {
        self.requestId = requestId
        chunks.removeAll(keepingCapacity: true)
    }

    func cancel(requestId: String) {
        guard self.requestId == requestId else { return }
        self.requestId = nil
        chunks.removeAll(keepingCapacity: false)
    }

    func accept(_ event: [String: Any]) -> Result {
        guard let currentRequestId = requestId,
              event["requestId"] as? String == currentRequestId,
              let type = event["type"] as? String
        else { return .none }

        if type == "imageExportChunk" {
            if let chunk = event["chunk"] as? String { chunks.append(chunk) }
            return .none
        }

        defer {
            requestId = nil
            chunks.removeAll(keepingCapacity: false)
        }
        if type == "imageExportError" {
            return .failure(event["message"] as? String ?? "Image export failed")
        }
        guard type == "imageExportComplete",
              let filename = event["filename"] as? String,
              let data = Data(base64Encoded: chunks.joined())
        else { return .failure("Image export returned invalid data") }
        let metadata = Metadata(
            fontFallback: event["fontFallback"] as? Bool ?? false,
            width: (event["width"] as? NSNumber)?.intValue ?? 0,
            height: (event["height"] as? NSNumber)?.intValue ?? 0,
            totalImages: (event["totalImages"] as? NSNumber)?.intValue ?? 0,
            failedImages: (event["failedImages"] as? NSNumber)?.intValue ?? 0
        )
        return .complete(data, filename: filename, metadata: metadata)
    }
}
