import Foundation

// BEGIN GENERATED FONT CATALOG — bun scripts/sync-font-catalog.mjs
enum NoteImageFontCatalog {
    static let choices: [(id: String, zh: String, en: String)] = [
        (id: "smiley", zh: "得意黑", en: "Smiley Sans"),
        (id: "wenkai", zh: "霞鹜文楷", en: "LXGW WenKai"),
        (id: "zhuque", zh: "朱雀仿宋", en: "Zhuque Fangsong"),
        (id: "heavy", zh: "思源黑体 Heavy", en: "Noto Sans SC Heavy"),
        (id: "puhui", zh: "普惠体", en: "PuHuiTi"),
        (id: "puhui-heavy", zh: "普惠体 Heavy", en: "PuHuiTi Heavy"),
        (id: "youshe", zh: "优设标题黑", en: "YouShe Title"),
        (id: "shuhei", zh: "阿里妈妈数黑体", en: "Alimama ShuHei"),
        (id: "source-han-serif", zh: "思源宋体", en: "Noto Serif SC"),
        (id: "anton", zh: "Anton", en: "Anton"),
        (id: "douyin", zh: "抖音美好体", en: "Douyin Sans"),
        (id: "mashan", zh: "马善政楷书", en: "Ma Shan Zheng"),
        (id: "jiangcheng", zh: "江城圆体", en: "Jiangcheng Rounded"),
        (id: "huangyou", zh: "站酷庆科黄油体", en: "ZCOOL QingKe HuangYou"),
        (id: "glow", zh: "未来荧黑", en: "Glow Sans"),
        (id: "kuaile", zh: "站酷快乐体", en: "ZCOOL KuaiLe"),
        (id: "source-han-sans", zh: "思源黑体", en: "Noto Sans SC"),
        (id: "source-han-serif-heavy", zh: "思源宋体 Heavy", en: "Noto Serif SC Heavy"),
        (id: "inter", zh: "Inter", en: "Inter"),
        (id: "dmserif", zh: "DM Serif Display", en: "DM Serif Display"),
        (id: "bebas", zh: "Bebas Neue", en: "Bebas Neue"),
        (id: "spacegrotesk", zh: "Space Grotesk", en: "Space Grotesk"),
        (id: "maple-mono-cn", zh: "Maple Mono CN", en: "Maple Mono CN"),
        (id: "jetbrains", zh: "JetBrains Mono", en: "JetBrains Mono"),
    ]
    static let templateLabels: [String: [String: String]] = [
        "glass": ["zh-CN": "MiSans", "zh-TW": "MiSans", "en-US": "MiSans", "ja": "MiSans", "pl": "MiSans", "ru": "MiSans", "es": "MiSans", "de": "MiSans", "fr": "MiSans"],
        "quote": ["zh-CN": "汇文明朝体", "zh-TW": "匯文明朝體", "en-US": "Huiwen Mincho", "ja": "匯文明朝体", "pl": "Huiwen Mincho", "ru": "Huiwen Mincho", "es": "Huiwen Mincho", "de": "Huiwen Mincho", "fr": "Huiwen Mincho"],
        "book": ["zh-CN": "思源宋体", "zh-TW": "思源宋體", "en-US": "Source Han Serif", "ja": "源ノ明朝", "pl": "Source Han Serif", "ru": "Source Han Serif", "es": "Source Han Serif", "de": "Source Han Serif", "fr": "Source Han Serif"],
        "memo": ["zh-CN": "MiSans", "zh-TW": "MiSans", "en-US": "MiSans", "ja": "MiSans", "pl": "MiSans", "ru": "MiSans", "es": "MiSans", "de": "MiSans", "fr": "MiSans"],
        "black-sun": ["zh-CN": "Geist Mono / MiSans", "zh-TW": "Geist Mono / MiSans", "en-US": "Geist Mono / MiSans", "ja": "Geist Mono / MiSans", "pl": "Geist Mono / MiSans", "ru": "Geist Mono / MiSans", "es": "Geist Mono / MiSans", "de": "Geist Mono / MiSans", "fr": "Geist Mono / MiSans"],
        "code": ["zh-CN": "Geist Mono", "zh-TW": "Geist Mono", "en-US": "Geist Mono", "ja": "Geist Mono", "pl": "Geist Mono", "ru": "Geist Mono", "es": "Geist Mono", "de": "Geist Mono", "fr": "Geist Mono"],
    ]
}
// END GENERATED FONT CATALOG
import Observation
import SwiftUI

enum AppUILanguage: String, CaseIterable, Sendable {
    case chinese = "zh-CN"
    case traditionalChinese = "zh-TW"
    case english = "en-US"
    case japanese = "ja"
    case polish = "pl"
    case russian = "ru"
    case spanish = "es"
    case german = "de"
    case french = "fr"

    var displayName: String {
        switch self {
        case .chinese: return "简体中文"
        case .traditionalChinese: return "繁體中文"
        case .english: return "English"
        case .japanese: return "日本語"
        case .polish: return "Polski"
        case .russian: return "Русский"
        case .spanish: return "Español"
        case .german: return "Deutsch"
        case .french: return "Français"
        }
    }

    var localeIdentifier: String {
        switch self {
        case .chinese: return "zh-Hans"
        case .traditionalChinese: return "zh-Hant-TW"
        case .english: return "en-US"
        case .japanese: return "ja-JP"
        case .polish: return "pl-PL"
        case .russian: return "ru-RU"
        case .spanish: return "es-ES"
        case .german: return "de-DE"
        case .french: return "fr-FR"
        }
    }

    var usesFullwidthColon: Bool {
        switch self {
        case .chinese, .traditionalChinese, .japanese:
            return true
        case .english, .polish, .russian, .spanish, .german, .french:
            return false
        }
    }
}

enum AppUILocale {
    /// Mirrors `matchSupportedLocale` in `packages/shared/src/i18n/locales.ts`.
    static func match(_ raw: String?) -> AppUILanguage? {
        guard let raw else { return nil }
        let normalized = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "_", with: "-")
            .lowercased()
        guard !normalized.isEmpty else { return nil }

        if normalized == "zh-tw" || normalized == "zh-hk" || normalized == "zh-mo" || normalized == "zh-hant"
            || normalized.hasPrefix("zh-tw-") || normalized.hasPrefix("zh-hk-")
            || normalized.hasPrefix("zh-mo-") || normalized.hasPrefix("zh-hant-")
        {
            return .traditionalChinese
        }
        if normalized == "zh" || normalized.hasPrefix("zh-") { return .chinese }
        if normalized == "en" || normalized.hasPrefix("en-") { return .english }
        if normalized == "ja" || normalized.hasPrefix("ja-") { return .japanese }
        if normalized == "pl" || normalized.hasPrefix("pl-") { return .polish }
        if normalized == "ru" || normalized.hasPrefix("ru-") { return .russian }
        if normalized == "es" || normalized.hasPrefix("es-") { return .spanish }
        if normalized == "de" || normalized.hasPrefix("de-") { return .german }
        if normalized == "fr" || normalized.hasPrefix("fr-") { return .french }
        return nil
    }

    /// Unmatched system languages use English, not Simplified Chinese.
    static func language(preferenceCode: String, systemLanguageCode: String?) -> AppUILanguage {
        language(
            preferenceCode: preferenceCode,
            preferredLanguages: systemLanguageCode.map { [$0] } ?? []
        )
    }

    /// Unmatched system languages use English, not Simplified Chinese.
    static func language(preferenceCode: String, preferredLanguages: [String]) -> AppUILanguage {
        if preferenceCode != "system", let explicit = match(preferenceCode) {
            return explicit
        }
        for candidate in preferredLanguages {
            if let matched = match(candidate) {
                return matched
            }
        }
        return .english
    }

    static func usesEnglish(preferenceCode: String, systemLanguageCode: String?) -> Bool {
        language(preferenceCode: preferenceCode, systemLanguageCode: systemLanguageCode) == .english
    }
}

enum NoteImageTemplateTier: String, Codable, Equatable {
    case free
    case pro
}

struct NoteImageTemplateDefinition: Equatable {
    let id: String
    let tier: NoteImageTemplateTier
}

/// Local image-share choices, independent of the current note or sheet lifetime.
struct NoteImageSharePreferences: Codable, Equatable {
    static let templates: [NoteImageTemplateDefinition] = [
        .init(id: "glass", tier: .free),
        .init(id: "quote", tier: .free),
        .init(id: "book", tier: .free),
        .init(id: "memo", tier: .free),
        .init(id: "black-sun", tier: .free),
        .init(id: "code", tier: .free),
    ]

    static let legacyThemeMapping: [String: String] = [
        "bento": "glass",
        "frame": "memo",
        "handwritten": "book",
        "gradient": "glass",
        "paper": "book",
        "press": "book",
        "highlight": "memo",
        "slate": "memo",
        "aurora": "glass",
        "sunset": "glass",
        "midnight": "black-sun",
        "editorial": "book",
        "terminal": "code",
        "film": "book",
        "mint": "quote",
        "lavender": "glass",
        "warm": "glass",
        "notepad": "memo",
        "xuan": "book",
        "polaroid": "memo",
    ]

    static func selectableTemplates(includePro: Bool = false) -> [NoteImageTemplateDefinition] {
        includePro ? templates : templates.filter { $0.tier == .free }
    }

    static func resolveStoredTheme(_ raw: String, allowPro: Bool = false) -> String? {
        let resolved: String?
        if templates.contains(where: { $0.id == raw }) {
            resolved = raw
        } else {
            resolved = legacyThemeMapping[raw]
        }
        guard let resolved else { return nil }
        if !allowPro, templates.first(where: { $0.id == resolved })?.tier == .pro {
            return "glass"
        }
        return resolved
    }

    var theme: String = "glass"
    var fontStyle: String = "auto"
    var fontSize: String = "lg"
    var cardWidth: String = "wide"
    var format: String = "png"
    var showTitle: Bool = false
    var showNotebook: Bool = false
    var showTags: Bool = false
    var showUpdatedAt: Bool = true
    var showBranding: Bool = true

    init() {}

    private enum CodingKeys: String, CodingKey {
        case theme, fontStyle, fontSize, cardWidth, format, showTitle, showNotebook, showTags, showUpdatedAt, showBranding
    }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        if let value = try? values.decode(String.self, forKey: .theme),
           let resolved = Self.resolveStoredTheme(value) {
            theme = resolved
        }
        if let value = try? values.decode(String.self, forKey: .fontStyle),
           (["auto", "serif", "sans", "mono", "kai"] + NoteImageFontCatalog.choices.map(\.id)).contains(value) {
            fontStyle = value
        }
        if let value = try? values.decode(String.self, forKey: .fontSize),
           ["sm", "md", "lg"].contains(value) {
            fontSize = value
        }
        if let value = try? values.decode(String.self, forKey: .cardWidth),
           ["compact", "standard", "wide"].contains(value) {
            cardWidth = value
        }
        if let value = try? values.decode(String.self, forKey: .format),
           ["png", "jpeg"].contains(value) {
            format = value
        }
        showTitle = (try? values.decode(Bool.self, forKey: .showTitle)) ?? false
        showNotebook = (try? values.decode(Bool.self, forKey: .showNotebook)) ?? false
        showTags = (try? values.decode(Bool.self, forKey: .showTags)) ?? false
        showUpdatedAt = (try? values.decode(Bool.self, forKey: .showUpdatedAt)) ?? true
        showBranding = (try? values.decode(Bool.self, forKey: .showBranding)) ?? true
    }
}

@Observable
@MainActor
final class PreferencesStore {
    private let defaults: UserDefaults

    /// system | zh-CN | zh-TW | en-US | ja | pl | ru | es | de | fr — matches Android locale preference.
    var localeCode: String {
        didSet { defaults.set(localeCode, forKey: Keys.locale) }
    }

    var useCompression: Bool {
        didSet { defaults.set(useCompression, forKey: Keys.compression) }
    }

    /// Parent notebooks keep listing their sub-notebooks' notes unless turned off.
    var showDescendantNotes: Bool {
        didSet { defaults.set(showDescendantNotes, forKey: Keys.showDescendantNotes) }
    }

    /// Tapping non-interactive body content in detail view enters edit mode at the tapped location.
    var tapBodyToEdit: Bool {
        didSet { defaults.set(tapBodyToEdit, forKey: Keys.tapBodyToEdit) }
    }

    /// system | light | dark
    var theme: String {
        didSet { defaults.set(theme, forKey: Keys.theme) }
    }

    var listDensity: ListDensity {
        didSet { defaults.set(listDensity.rawValue, forKey: Keys.density) }
    }

    var lastSelfHostedServerUrl: String {
        didSet { defaults.set(lastSelfHostedServerUrl, forKey: Keys.lastSelfHostedServerUrl) }
    }

    var aiAssistantLastActionStore: AiAssistantLastActionStore {
        didSet { persistAiAssistantLastAction() }
    }

    var noteImageShare: NoteImageSharePreferences {
        didSet {
            if let data = try? JSONEncoder().encode(noteImageShare) {
                defaults.set(data, forKey: Keys.noteImageShare)
            }
        }
    }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let data = defaults.data(forKey: Keys.noteImageShare),
           let saved = try? JSONDecoder().decode(NoteImageSharePreferences.self, from: data) {
            self.noteImageShare = saved
        } else {
            self.noteImageShare = NoteImageSharePreferences()
        }
        self.localeCode = defaults.string(forKey: Keys.locale) ?? "system"
        self.useCompression = defaults.object(forKey: Keys.compression) as? Bool ?? true
        self.showDescendantNotes = defaults.object(forKey: Keys.showDescendantNotes) as? Bool ?? true
        self.tapBodyToEdit = defaults.object(forKey: Keys.tapBodyToEdit) as? Bool ?? false
        self.theme = defaults.string(forKey: Keys.theme) ?? "system"
        self.lastSelfHostedServerUrl = defaults.string(forKey: Keys.lastSelfHostedServerUrl) ?? ""
        let densityRaw = defaults.string(forKey: Keys.density) ?? ListDensity.preview.rawValue
        // Migrate legacy "comfortable" → preview
        if densityRaw == "comfortable" {
            self.listDensity = .preview
        } else {
            self.listDensity = ListDensity(rawValue: densityRaw) ?? .preview
        }
        self.aiAssistantLastActionStore = Self.decodeAiAssistantLastActionStore(defaults.string(forKey: Keys.aiAssistantLastAction))
    }

    var resolvedLocale: Locale {
        if localeCode != "system", let matched = AppUILocale.match(localeCode) {
            return Locale(identifier: matched.localeIdentifier)
        }
        return .autoupdatingCurrent
    }

    var uiLanguage: AppUILanguage {
        let candidates = Locale.preferredLanguages.isEmpty
            ? [Locale.autoupdatingCurrent.identifier]
            : Locale.preferredLanguages
        return AppUILocale.language(preferenceCode: localeCode, preferredLanguages: candidates)
    }

    /// Leftover two-way UI branches: non-Chinese languages must not fall through to Chinese.
    var isEnglish: Bool { uiLanguage != .chinese && uiLanguage != .traditionalChinese }

    var apiLocale: String {
        uiLanguage.rawValue
    }

    var colorScheme: ColorScheme? {
        switch theme {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    func t(_ zh: String, en: String, ja: String? = nil, pl: String? = nil) -> String {
        switch uiLanguage {
        case .chinese:
            return zh
        case .english:
            return en
        case .traditionalChinese:
            return IOSLocaleCatalog.shared.translate(zh, to: .traditionalChinese) ?? zh
        case .japanese:
            return ja ?? IOSLocaleCatalog.shared.translate(zh, to: .japanese) ?? en
        case .polish:
            return pl ?? IOSLocaleCatalog.shared.translate(zh, to: .polish) ?? en
        case .russian, .spanish, .german, .french:
            return IOSLocaleCatalog.shared.translate(zh, to: uiLanguage) ?? en
        }
    }

    func lastAiAssistantAction(isSelection: Bool) -> AiAssistantLastActionPreference? {
        isSelection ? aiAssistantLastActionStore.selected : aiAssistantLastActionStore.wholeNote
    }

    func setLastAiAssistantAction(_ preference: AiAssistantLastActionPreference, isSelection: Bool) {
        if isSelection {
            aiAssistantLastActionStore.selected = preference
        } else {
            aiAssistantLastActionStore.wholeNote = preference
        }
    }

    private func persistAiAssistantLastAction() {
        if let data = try? JSONEncoder().encode(aiAssistantLastActionStore),
           let raw = String(data: data, encoding: .utf8) {
            defaults.set(raw, forKey: Keys.aiAssistantLastAction)
        }
    }

    private static func decodeAiAssistantLastActionStore(_ raw: String?) -> AiAssistantLastActionStore {
        guard let raw, let data = raw.data(using: .utf8) else { return AiAssistantLastActionStore() }
        if let store = try? JSONDecoder().decode(AiAssistantLastActionStore.self, from: data) {
            return store
        }
        if let legacy = try? JSONDecoder().decode(AiAssistantLastActionPreference.self, from: data) {
            return AiAssistantLastActionStore(wholeNote: legacy)
        }
        return AiAssistantLastActionStore()
    }

    private enum Keys {
        static let noteImageShare = "edgeever.ios.noteImagePreferences"
        static let locale = "edgeever.ios.locale"
        static let compression = "edgeever.ios.imageCompression"
        static let showDescendantNotes = "edgeever.ios.showDescendantNotes"
        static let tapBodyToEdit = "edgeever.ios.tapBodyToEdit"
        static let theme = "edgeever.ios.theme"
        static let density = "edgeever.ios.listDensity"
        static let lastSelfHostedServerUrl = "edgeever.ios.lastSelfHostedServerUrl"
        static let aiAssistantLastAction = "edgeever.aiAssistant.lastAction"
    }
}
