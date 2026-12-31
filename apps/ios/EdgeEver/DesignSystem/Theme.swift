import SwiftUI
import UIKit

/// Native UI colors, with dark surfaces aligned to the EdgeEver workspace palette.
enum AppTheme {
    // Surfaces
    static let background = Color(light: 0xF8FAFC, dark: 0x121315)
    static let card = Color(light: 0xFFFFFF, dark: 0x1D1E20)
    static let cardElevated = Color(light: 0xFFFFFF, dark: 0x27282A)
    static let cardBorder = Color(light: 0xF1F5F9, dark: 0x323437)
    static let border = Color(light: 0xE2E8F0, dark: 0x383A3D)
    static let inputFill = Color(light: 0xFFFFFF, dark: 0x161719)
    static let inputBorder = Color(light: 0xE2E8F0, dark: 0x696B6D)
    static let searchFill = Color(light: 0xF1F5F9, dark: 0x2A2B2D)
    static let searchActiveFill = Color(light: 0xF1F5F9, dark: 0x27282A)
    static let disabledFill = Color(light: 0xCBD5E1, dark: 0x383A3D)
    static let disabledText = Color(light: 0xF8FAFC, dark: 0x949598)
    static let primaryActionText = Color(light: 0xFFFFFF, dark: 0x121315)
    static let sheetHandle = Color(light: 0xCBD5E1, dark: 0x696B6D)

    // Text
    static let title = Color(light: 0x2A3037, dark: 0xF2F2F2)
    static let body = Color(light: 0x2A3037, dark: 0xF2F2F2)
    static let secondary = Color(light: 0x64748B, dark: 0xB6B6B8)
    static let meta = Color(light: 0x334155, dark: 0xDDDDDF)
    static let muted = Color(light: 0x94A3B8, dark: 0x949598)
    static let slate = Color(light: 0x475569, dark: 0xDDDDDF)
    static let filterActive = Color(light: 0x525252, dark: 0x484A4C)
    static let switchTint = Color(light: 0x525252, dark: 0x64748B)
    static let avatarSurface = Color(light: 0xE8ECF0, dark: 0x323437)

    // Brand & Actions
    /// Desktop create-memo button gradient (`linear-gradient(135deg, #36d98e, #12c578)`).
    static let newNoteGradientStart = Color(hex: 0x36D98E)
    static let newNoteGradientEnd = Color(hex: 0x12C578)
    static let newNoteGradient = LinearGradient(
        colors: [newNoteGradientStart, newNoteGradientEnd],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
    )
    /// Canonical brand green reserved for New Note FABs, Edit FAB, empty-state New Note CTA, and active bottom tab.
    static let newNoteAction = Color(light: 0x12C578, dark: 0x36D98E)
    static let bottomTabActive = Color(light: 0x12C578, dark: 0x36D98E)
    static let newNoteFabShadow = Color(light: 0x2A3037, dark: 0x000000).opacity(0.18)
    /// Neutral charcoal primary action fill for non-brand controls (aligned with Web `bg-primary/85`).
    static let charcoalAction = Color(light: 0x45494E, dark: 0xE8EAED)

    static let accent = Color(light: 0x2A3037, dark: 0xE8EAED)
    static let accentStrong = Color(light: 0x2A3037, dark: 0xDDDDDF)
    static let accentBright = Color(light: 0x334155, dark: 0xE8EAED)
    static let accentSoft = Color(light: 0xF1F5F9, dark: 0x27282A)
    static let accentBorder = Color(light: 0xE2E8F0, dark: 0x383A3D)
    static let accentText = Color(light: 0x2A3037, dark: 0xDDDDDF)
    static let danger = Color(light: 0xDC2626, dark: 0xFCA5A5)
    static let dangerStrong = Color(light: 0x9F1239, dark: 0xFDA4AF)
    static let accentAction = Color(light: 0x45494E, dark: 0xE8EAED)
    static let signInAction = Color(light: 0x45494E, dark: 0xE8EAED)
    static let dangerAction = Color(light: 0xBE123C, dark: 0x9F1239)
    static let dangerSurface = Color(light: 0xFFF1F2, dark: 0x4C0519)
    static let dangerBorder = Color(light: 0xFECDD3, dark: 0x9F1239)
    static let infoAction = Color(light: 0x1D4ED8, dark: 0x2563EB)
    static let infoText = Color(light: 0x1E3A8A, dark: 0xBFDBFE)
    static let infoSurface = Color(light: 0xEFF6FF, dark: 0x172554)
    static let warningText = Color(light: 0xC2410C, dark: 0xFDBA74)
    static let warningSurface = Color(light: 0xFFF7ED, dark: 0x431407)

    // First-sync progress / error (Android memoSync* + memoListLoading* / memoListError*)
    static let syncProgressTrack = Color(light: 0xE2E8F0, dark: 0x27282A)
    static let syncProgressFill = Color(light: 0x45494E, dark: 0xE8EAED)
    static let syncErrorBackground = Color(light: 0xFFFBEB, dark: 0x451A03)
    static let syncErrorBorder = Color(light: 0xFCD34D, dark: 0x92400E)
    static let syncErrorTitle = Color(light: 0x451A03, dark: 0xFEF3C7)
    static let syncErrorBody = Color(light: 0x92400E, dark: 0xFDE68A)
    static let syncErrorRetryFill = Color(light: 0xFEF3C7, dark: 0x78350F)
    static let emptyDashBorder = Color(light: 0xCBD5E1, dark: 0x696B6D)

    // Tag chip
    static let tagBackground = Color(light: 0xF1F5F9, dark: 0x2A2B2D)

    static let fabShadow = Color(light: 0x2A3037, dark: 0x000000).opacity(0.22)

    // Typography helpers matching RN sizes
    static let notebookTitleFont = Font.system(size: 17, weight: .bold)
    static let memoTitleFont = Font.system(size: 16, weight: .bold)
    static let memoExcerptFont = Font.system(size: 14)
    static let memoDateFont = Font.system(size: 11, weight: .regular)
    static let tagFont = Font.system(size: 11, weight: .regular)
    static let searchFont = Font.system(size: 14)
    static let bottomNavFont = Font.system(size: 10, weight: .medium)
    static let bottomNavActiveFont = Font.system(size: 10, weight: .semibold)

    /// Android `fontWeight: "800"`.
    static let heavy = Font.Weight.heavy
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        let r = Double((hex >> 16) & 0xFF) / 255
        let g = Double((hex >> 8) & 0xFF) / 255
        let b = Double(hex & 0xFF) / 255
        self.init(.sRGB, red: r, green: g, blue: b, opacity: opacity)
    }

    init(light: UInt32, dark: UInt32, opacity: Double = 1) {
        self.init(uiColor: UIColor { traits in
            UIColor(
                hex: traits.userInterfaceStyle == .dark ? dark : light,
                opacity: opacity
            )
        })
    }
}

private extension UIColor {
    convenience init(hex: UInt32, opacity: Double = 1) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: opacity
        )
    }
}
