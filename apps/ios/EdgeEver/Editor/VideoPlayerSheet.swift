import AVFoundation
import AVKit
import SwiftUI
import UIKit

enum VideoPlaybackSource: Equatable {
    case localFile(URL)
    case remoteStream(URL, headers: [String: String])

    static func resolve(
        target: ResourceTarget,
        baseURL: URL?,
        token: String?,
        cachedFileURL: URL?
    ) -> VideoPlaybackSource? {
        if let cachedFileURL {
            return .localFile(cachedFileURL)
        }
        guard let baseURL else { return nil }
        let normalizedPath = ResourceCache.normalizeProtectedResourcePath(target.href, baseURL: baseURL)
        let resolvedURL: URL? = {
            if normalizedPath.hasPrefix("http://") || normalizedPath.hasPrefix("https://") {
                return URL(string: normalizedPath)
            }
            let baseString = baseURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            let path = normalizedPath.hasPrefix("/") ? normalizedPath : "/\(normalizedPath)"
            return URL(string: baseString + path)
        }()
        guard let resolvedURL else { return nil }
        let trimmedToken = token?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let headers = trimmedToken.isEmpty ? [:] : ["Authorization": "Bearer \(trimmedToken)"]
        return .remoteStream(resolvedURL, headers: headers)
    }
}

actor VideoThumbnailGenerator {
    static let shared = VideoThumbnailGenerator()

    private let maxConcurrent = 2
    private var activeCount = 0
    private var waiters: [CheckedContinuation<Void, Never>] = []
    private var inFlight: [String: Task<String?, Never>] = [:]

    func loadThumbnailDisplayURL(
        target: ResourceTarget,
        baseURL: URL?,
        token: String?,
        resourceCache: ResourceCache
    ) async -> String? {
        guard target.isVideo else { return nil }
        let blobId = "vthumb-\(target.resourceId)"

        if let cached = await resourceCache.cachedVideoThumbnailData(for: target.resourceId) {
            await ResourceBlobStore.shared.put(id: blobId, data: cached, mimeType: "image/jpeg")
            return EdgeEverResourceSchemeHandler.localURL(for: blobId)
        }

        let key = "\(baseURL?.absoluteString ?? "")|\(target.resourceId)"
        if let existing = inFlight[key] {
            return await existing.value
        }

        let task = Task<String?, Never> {
            await acquireSlot()
            defer { releaseSlot() }

            if let rechecked = await resourceCache.cachedVideoThumbnailData(for: target.resourceId) {
                await ResourceBlobStore.shared.put(id: blobId, data: rechecked, mimeType: "image/jpeg")
                return EdgeEverResourceSchemeHandler.localURL(for: blobId)
            }

            let cachedVideoURL = await resourceCache.cachedVideoFileURL(
                for: target.resourceId,
                filename: target.filename,
                mimeType: target.mimeType
            )
            guard let source = VideoPlaybackSource.resolve(
                target: target,
                baseURL: baseURL,
                token: token,
                cachedFileURL: cachedVideoURL
            ) else {
                return nil
            }

            let asset: AVURLAsset
            switch source {
            case .localFile(let fileURL):
                asset = AVURLAsset(url: fileURL)
            case .remoteStream(let streamURL, let headers):
                let options: [String: Any]? = headers.isEmpty
                    ? nil
                    : ["AVURLAssetHTTPHeaderFieldsKey": headers]
                asset = AVURLAsset(url: streamURL, options: options)
            }

            guard let jpegData = await Self.generateJPEGData(from: asset) else {
                return nil
            }
            await resourceCache.storeVideoThumbnailData(jpegData, for: target.resourceId)
            await ResourceBlobStore.shared.put(id: blobId, data: jpegData, mimeType: "image/jpeg")
            return EdgeEverResourceSchemeHandler.localURL(for: blobId)
        }

        inFlight[key] = task
        let result = await task.value
        inFlight[key] = nil
        return result
    }

    private func acquireSlot() async {
        if activeCount < maxConcurrent {
            activeCount += 1
            return
        }
        await withCheckedContinuation { continuation in
            waiters.append(continuation)
        }
        activeCount += 1
    }

    private func releaseSlot() {
        activeCount = max(0, activeCount - 1)
        if !waiters.isEmpty {
            let next = waiters.removeFirst()
            next.resume()
        }
    }

    static func generateJPEGData(
        from asset: AVAsset,
        maxSize: CGSize = CGSize(width: 960, height: 540)
    ) async -> Data? {
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = maxSize
        generator.requestedTimeToleranceBefore = CMTime(seconds: 0.5, preferredTimescale: 600)
        generator.requestedTimeToleranceAfter = CMTime(seconds: 2.0, preferredTimescale: 600)

        let candidateTimes = [
            CMTime(seconds: 0.1, preferredTimescale: 600),
            CMTime.zero,
        ]
        for time in candidateTimes {
            if let result = try? await generator.image(at: time),
               let jpeg = UIImage(cgImage: result.image).jpegData(compressionQuality: 0.78),
               !jpeg.isEmpty
            {
                return jpeg
            }
        }
        return nil
    }
}

@MainActor
final class NativeVideoPlayerController: ObservableObject {
    enum LoadState: Equatable {
        case loading
        case ready
        case failed(String?)
    }

    @Published private(set) var loadState: LoadState = .loading
    @Published private(set) var player: AVPlayer?

    private var statusObservation: NSKeyValueObservation?
    private var activeToken = UUID()

    func load(source: VideoPlaybackSource) {
        teardown()
        loadState = .loading

        let token = UUID()
        activeToken = token

        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)

        let asset: AVURLAsset
        switch source {
        case .localFile(let fileURL):
            asset = AVURLAsset(url: fileURL)
        case .remoteStream(let streamURL, let headers):
            let options: [String: Any]? = headers.isEmpty
                ? nil
                : ["AVURLAssetHTTPHeaderFieldsKey": headers]
            asset = AVURLAsset(url: streamURL, options: options)
        }

        let item = AVPlayerItem(asset: asset)
        let nextPlayer = AVPlayer(playerItem: item)
        nextPlayer.automaticallyWaitsToMinimizeStalling = true

        statusObservation = item.observe(\.status, options: [.initial, .new]) { [weak self] observedItem, _ in
            let status = observedItem.status
            let errorMessage = observedItem.error?.localizedDescription
            Task { @MainActor [weak self] in
                guard let self, self.activeToken == token else { return }
                switch status {
                case .readyToPlay:
                    self.loadState = .ready
                    self.player?.play()
                case .failed:
                    self.loadState = .failed(errorMessage)
                case .unknown:
                    self.loadState = .loading
                @unknown default:
                    break
                }
            }
        }

        player = nextPlayer
    }

    func pause() {
        player?.pause()
    }

    func fail(message: String? = nil) {
        teardown()
        loadState = .failed(message)
    }

    func teardown() {
        activeToken = UUID()
        statusObservation?.invalidate()
        statusObservation = nil
        player?.pause()
        player?.replaceCurrentItem(with: nil)
        player = nil
    }
}

private struct NativeAVPlayerView: UIViewControllerRepresentable {
    let player: AVPlayer

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let controller = AVPlayerViewController()
        controller.player = player
        controller.showsPlaybackControls = true
        controller.allowsPictureInPicturePlayback = true
        controller.videoGravity = .resizeAspect
        controller.view.backgroundColor = .black
        return controller
    }

    func updateUIViewController(_ uiViewController: AVPlayerViewController, context: Context) {
        if uiViewController.player !== player {
            uiViewController.player = player
        }
    }
}

struct ResourceVideoPlayerHost: View {
    @Environment(AppEnvironment.self) private var env

    let target: ResourceTarget
    let baseURL: URL?
    let token: String?
    let onClose: () -> Void
    var canMutate: Bool = false
    var onContentChanged: (() -> Void)? = nil

    @StateObject private var controller = NativeVideoPlayerController()
    @State private var actionsTarget: ResourceTarget?
    @State private var reloadNonce = 0

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Button {
                    controller.teardown()
                    onClose()
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 40, height: 40)
                        .background(Color.white.opacity(0.14), in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(env.preferences.t("关闭", en: "Close", pl: "Zamknij"))

                Text(target.filename)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, alignment: .center)

                Button {
                    controller.pause()
                    actionsTarget = target
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 40, height: 40)
                        .background(Color.white.opacity(0.14), in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(env.preferences.t("附件操作", en: "Attachment actions", pl: "Działania na załączniku"))
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Color.black)

            ZStack {
                Color.black.ignoresSafeArea(edges: .bottom)

                if let player = controller.player {
                    NativeAVPlayerView(player: player)
                        .ignoresSafeArea(edges: .bottom)
                }

                switch controller.loadState {
                case .loading:
                    ProgressView()
                        .tint(.white)
                        .scaleEffect(1.15)
                case .ready:
                    EmptyView()
                case .failed(let detail):
                    VStack(spacing: 14) {
                        Image(systemName: "video.slash")
                            .font(.system(size: 34, weight: .light))
                            .foregroundStyle(.white.opacity(0.6))
                        Text(env.preferences.t(
                            "当前设备无法播放此视频格式，你仍可下载或在外部打开。",
                            en: "This video format cannot be played on this device. You can still download it or open it externally.",
                            pl: "Ten format wideo nie może być odtwarzany na tym urządzeniu. Nadal możesz go pobrać lub otworzyć zewnętrznie."
                        ))
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(.white.opacity(0.9))
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)

                        if let detail, !detail.isEmpty {
                            Text(detail)
                                .font(.system(size: 12))
                                .foregroundStyle(.white.opacity(0.55))
                                .multilineTextAlignment(.center)
                                .lineLimit(3)
                                .padding(.horizontal, 24)
                        }

                        HStack(spacing: 12) {
                            Button {
                                reloadNonce += 1
                            } label: {
                                Text(env.preferences.t("重试", en: "Retry", pl: "Ponów"))
                                    .font(.system(size: 14, weight: .bold))
                                    .foregroundStyle(Color(hex: 0x2A3037))
                                    .frame(minWidth: 96, minHeight: 40)
                                    .background(Color.white, in: RoundedRectangle(cornerRadius: 10))
                            }
                            .buttonStyle(.plain)

                            Button {
                                controller.pause()
                                actionsTarget = target
                            } label: {
                                Text(env.preferences.t("更多操作", en: "More actions", pl: "Więcej działań"))
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .frame(minWidth: 96, minHeight: 40)
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 10)
                                            .stroke(Color.white.opacity(0.32), lineWidth: 1)
                                    )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color.black.opacity(0.92))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color.black.ignoresSafeArea())
        .task(id: "\(target.resourceId):\(reloadNonce)") {
            let cache = ResourceCache()
            let cachedURL = await cache.cachedVideoFileURL(
                for: target.resourceId,
                filename: target.filename,
                mimeType: target.mimeType
            )
            guard !Task.isCancelled else { return }
            guard let source = VideoPlaybackSource.resolve(
                target: target,
                baseURL: baseURL,
                token: token,
                cachedFileURL: cachedURL
            ) else {
                controller.fail(message: env.preferences.t("当前无法读取资源。", en: "The resource cannot be read right now."))
                return
            }
            controller.load(source: source)
        }
        .onDisappear {
            controller.teardown()
        }
        .sheet(item: $actionsTarget) { activeTarget in
            ResourceActionSheet(
                target: activeTarget,
                canMutate: canMutate,
                onContentChanged: {
                    onContentChanged?()
                    onClose()
                }
            )
            .presentationDetents([.height(420), .medium])
            .presentationDragIndicator(.hidden)
        }
    }
}
