import Foundation

/// Loads the generated 9-language translation catalog (`iOSLocaleCatalog.json`) bundled in `EdgeEver/Resources/`.
final class IOSLocaleCatalog: Sendable {
    static let shared = IOSLocaleCatalog()

    private struct RawCatalog: Decodable {
        struct RawTemplate: Decodable {
            let pattern: String
            let translations: [String: String]
        }

        let version: Int
        let locales: [String]
        let exact: [String: [String: String]]
        let templates: [RawTemplate]
    }

    private struct CompiledTemplate: Sendable {
        let regex: NSRegularExpression
        let translations: [String: String]
    }

    private final class BundleLocator {}

    private let exact: [String: [String: String]]
    private let templates: [CompiledTemplate]

    var isLoaded: Bool { !exact.isEmpty }

    init(bundle: Bundle? = nil) {
        let data = Self.loadCatalogData(preferredBundle: bundle)
        guard let data,
              let raw = try? JSONDecoder().decode(RawCatalog.self, from: data)
        else {
            self.exact = [:]
            self.templates = []
            return
        }
        self.exact = raw.exact
        self.templates = raw.templates.compactMap { entry in
            guard let regex = try? NSRegularExpression(pattern: entry.pattern) else { return nil }
            return CompiledTemplate(regex: regex, translations: entry.translations)
        }
    }

    func translate(_ zh: String, to language: AppUILanguage) -> String? {
        let localeKey = language.rawValue
        if let hit = exact[localeKey]?[zh] {
            return hit
        }
        guard !templates.isEmpty else { return nil }
        let ns = zh as NSString
        let fullRange = NSRange(location: 0, length: ns.length)
        for item in templates {
            guard let template = item.translations[localeKey],
                  let match = item.regex.firstMatch(in: zh, range: fullRange),
                  match.range == fullRange
            else { continue }
            return Self.applyCaptureGroups(template: template, match: match, source: ns)
        }
        return nil
    }

    private static func applyCaptureGroups(template: String, match: NSTextCheckingResult, source: NSString) -> String {
        var result = template
        if match.numberOfRanges > 1 {
            for idx in stride(from: match.numberOfRanges - 1, through: 1, by: -1) {
                let range = match.range(at: idx)
                let captured = range.location == NSNotFound ? "" : source.substring(with: range)
                result = result.replacingOccurrences(of: "$\(idx)", with: captured)
            }
        }
        return result
    }

    private static func loadCatalogData(preferredBundle: Bundle?) -> Data? {
        let candidates: [Bundle] = [
            preferredBundle,
            Bundle.main,
            Bundle(for: BundleLocator.self),
        ].compactMap { $0 }

        for bundle in candidates {
            if let url = bundle.url(forResource: "iOSLocaleCatalog", withExtension: "json"),
               let data = try? Data(contentsOf: url)
            {
                return data
            }
        }
        return nil
    }
}
