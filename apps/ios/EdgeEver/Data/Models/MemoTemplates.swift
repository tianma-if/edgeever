import Foundation

struct MemoTemplate: Codable, Equatable, Sendable, Identifiable {
    var id: String
    var name: String
    var description: String?
    var title: String?
    var contentMarkdown: String
    var tags: [String]
    var createdAt: String
    var updatedAt: String
}

struct TemplatesResponse: Codable, Sendable {
    var templates: [MemoTemplate]
}

/// Optional template from the server's gallery; it is not saved in the workspace.
struct MemoTemplateGalleryEntry: Codable, Equatable, Sendable {
    var key: String
    var name: String
    var description: String
    var title: String
    var contentMarkdown: String
    var tags: [String]
}

struct TemplateGalleryResponse: Codable, Sendable {
    var templates: [MemoTemplateGalleryEntry]
}

struct CreateMemoSeed: Equatable, Sendable {
    var title: String
    var contentMarkdown: String
    var tagsText: String

    var hasContent: Bool {
        !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !contentMarkdown.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !tagsText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

enum TemplateTitleRenderer {
    static func render(
        _ title: String?,
        now: Date = Date(),
        locale: Locale = .autoupdatingCurrent,
        timeZone: TimeZone = .autoupdatingCurrent,
        templateName: String? = nil
    ) -> String {
        guard let title, !title.isEmpty else { return "" }
        guard title.contains("{{") else { return title }

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let components = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: now)
        let year = components.year ?? 1970
        let month = components.month ?? 1
        let day = components.day ?? 1
        let hour = components.hour ?? 0
        let minute = components.minute ?? 0
        let second = components.second ?? 0

        var isoCalendar = Calendar(identifier: .iso8601)
        isoCalendar.timeZone = timeZone
        let isoWeek = isoCalendar.component(.weekOfYear, from: now)

        let weekdayFormatter = DateFormatter()
        weekdayFormatter.calendar = calendar
        weekdayFormatter.locale = locale
        weekdayFormatter.timeZone = timeZone
        weekdayFormatter.dateFormat = "EEE"
        let weekday = weekdayFormatter.string(from: now)

        let nsTitle = title as NSString
        guard let regex = try? NSRegularExpression(pattern: #"\{\{([^{}]+)\}\}"#) else {
            return title
        }
        let matches = regex.matches(in: title, range: NSRange(location: 0, length: nsTitle.length))
        if matches.isEmpty { return title }

        let result = NSMutableString(string: title)
        for match in matches.reversed() {
            let full = nsTitle.substring(with: match.range)
            let token = nsTitle.substring(with: match.range(at: 1))
            let replacement: String
            if token == "date" {
                replacement = String(format: "%04d-%02d-%02d", year, month, day)
            } else if token.hasPrefix("date:") {
                let pattern = String(token.dropFirst(5))
                if pattern.isEmpty {
                    replacement = full
                } else {
                    replacement = formatDatePattern(
                        pattern,
                        year: year,
                        month: month,
                        day: day,
                        hour: hour,
                        minute: minute,
                        second: second
                    )
                }
            } else if token == "time" {
                replacement = String(format: "%02d:%02d", hour, minute)
            } else if token == "weekday" {
                replacement = weekday
            } else if token == "title" {
                replacement = templateName ?? ""
            } else if token == "周次" {
                replacement = String(isoWeek)
            } else {
                replacement = full
            }
            result.replaceCharacters(in: match.range, with: replacement)
        }
        return result as String
    }

    private static func formatDatePattern(
        _ pattern: String,
        year: Int,
        month: Int,
        day: Int,
        hour: Int,
        minute: Int,
        second: Int
    ) -> String {
        guard let regex = try? NSRegularExpression(pattern: "YYYY|YY|MM|M|DD|D|HH|H|mm|m|ss|s") else {
            return pattern
        }
        let nsPattern = pattern as NSString
        let matches = regex.matches(in: pattern, range: NSRange(location: 0, length: nsPattern.length))
        if matches.isEmpty { return pattern }
        let result = NSMutableString(string: pattern)
        for match in matches.reversed() {
            let token = nsPattern.substring(with: match.range)
            let replacement: String
            switch token {
            case "YYYY": replacement = String(format: "%04d", year)
            case "YY": replacement = String(format: "%02d", year % 100)
            case "MM": replacement = String(format: "%02d", month)
            case "M": replacement = String(month)
            case "DD": replacement = String(format: "%02d", day)
            case "D": replacement = String(day)
            case "HH": replacement = String(format: "%02d", hour)
            case "H": replacement = String(hour)
            case "mm": replacement = String(format: "%02d", minute)
            case "m": replacement = String(minute)
            case "ss": replacement = String(format: "%02d", second)
            case "s": replacement = String(second)
            default: replacement = token
            }
            result.replaceCharacters(in: match.range, with: replacement)
        }
        return result as String
    }
}

struct SelectableMemoTemplate: Identifiable, Equatable, Sendable {
    var id: String
    var name: String
    var description: String
    var title: String
    var contentMarkdown: String
    var tags: [String]

    init(_ template: MemoTemplate) {
        id = template.id
        name = template.name
        description = template.description ?? ""
        title = template.title ?? template.name
        contentMarkdown = template.contentMarkdown
        tags = template.tags
    }

    init(_ entry: MemoTemplateGalleryEntry) {
        id = "gallery:\(entry.key)"
        name = entry.name
        description = entry.description
        title = entry.title
        contentMarkdown = entry.contentMarkdown
        tags = entry.tags
    }

    var createSeed: CreateMemoSeed {
        renderedSeed()
    }

    func renderedSeed(
        now: Date = Date(),
        locale: Locale = .autoupdatingCurrent,
        timeZone: TimeZone = .autoupdatingCurrent
    ) -> CreateMemoSeed {
        CreateMemoSeed(
            title: TemplateTitleRenderer.render(
                title,
                now: now,
                locale: locale,
                timeZone: timeZone,
                templateName: name
            ),
            contentMarkdown: contentMarkdown,
            tagsText: tags.joined(separator: ", ")
        )
    }
}
