import CoreText
import SwiftUI
import UIKit

/// The web's tokens (src/app/tokens.css). The web sets html to 112.5%, so 1rem is 18pt here.
enum Palette {
    static let paper = Color(hex: 0xFFF6E4)
    static let paper2 = Color(hex: 0xFFFAF0)
    static let paper3 = Color(hex: 0xFFF2D6)
    static let ink = Color(hex: 0x2B2A3A)
    // Increase Contrast darkens the secondary text and turns the hairlines into lines you can see (3:1 or more), as the
    // web's prefers-contrast: more does in tokens.css
    static let ink2 = Color(hex: 0x5B5A6E, increased: 0x403F52)
    static let muted = Color(hex: 0x5B5A6E, increased: 0x403F52)
    static let rule = Color(hex: 0xEADFC6, increased: 0x857C68)
    static let glass = Color.white
    static let lineFill = Color.white.opacity(0.88)
    static let gold = Color(hex: 0xC93A1C)
    static let accent = Color(hex: 0xFF6B4A)
    static let accentSoft = Color(hex: 0xFFF2D6)
    static let sun = Color(hex: 0xFFC531)
    static let green = Color(hex: 0x2FAE66)
    static let greenInk = Color(hex: 0x1A7341)
    static let error = Color(hex: 0xB3261A)
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: opacity)
    }

    /// `hex`, or `increased` while Increase Contrast is on.
    init(hex: UInt32, increased: UInt32) {
        let normal = UIColor(Color(hex: hex)), strong = UIColor(Color(hex: increased))
        self.init(uiColor: UIColor { $0.accessibilityContrast == .high ? strong : normal })
    }
}

enum Radius {
    static let card: CGFloat = 22
    static let input: CGFloat = 10
}

/// The four families the web loads through next/font. All four files are variable fonts, so each face sets its weight
/// axis explicitly: the files' default instances (Fraunces 9pt Black, Atkinson Mono ExtraLight) are not what the web shows.
enum Face {
    case display, body, accent, mono

    var family: String {
        switch self {
        case .display: "Fraunces"
        case .body: "Inter Tight"
        case .accent: "Caveat"
        case .mono: "Atkinson Hyperlegible Mono"
        }
    }

    static func registerFonts() {
        let urls = Bundle.main.urls(forResourcesWithExtension: "ttf", subdirectory: nil) ?? []
        for url in urls { CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil) }
    }
}

/// The web's text sizes in rem, each scaled with Dynamic Type from its nearest text style.
enum TextSize {
    case xs, sm, md, lg, xl, xxl, xxxl

    var points: CGFloat {
        switch self {
        case .xs: 0.875 * 18
        case .sm: 1 * 18
        case .md: 1.125 * 18
        case .lg: 1.375 * 18
        case .xl: 1.625 * 18
        case .xxl: 2 * 18
        case .xxxl: 2.375 * 18
        }
    }

    var style: UIFont.TextStyle {
        switch self {
        case .xs: .footnote
        case .sm: .subheadline
        case .md: .body
        case .lg: .title3
        case .xl: .title2
        case .xxl, .xxxl: .title1
        }
    }
}

enum SnapFont {
    private static let wght = 0x7767_6874 // 'wght'
    private static let opsz = 0x6F70_737A // 'opsz'
    private static let named: [Face: [Int: String]] = [
        .body: [400: "InterTight-Regular", 500: "InterTight-Regular_Medium", 600: "InterTight-Regular_SemiBold", 700: "InterTight-Regular_Bold", 800: "InterTight-Regular_ExtraBold"],
        .mono: [400: "AtkinsonHyperlegibleMono-ExtraLight_Regular"],
        .accent: [700: "CaveatRoman-Bold"],
    ]

    /// A face at a weight; the display face's optical size follows the point size, as the browser's font-optical-sizing does.
    static func uiFont(_ face: Face, _ size: TextSize, weight: CGFloat, dynamicType: DynamicTypeSize) -> UIFont {
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(dynamicType))
        let points = UIFontMetrics(forTextStyle: size.style).scaledValue(for: size.points, compatibleWith: traits)
        // a named instance where the file has one, so layout and drawing use the same widths (see RichText's accent)
        if let name = named[face]?[Int(weight)], let font = UIFont(name: name, size: points) { return font }
        var variation: [Int: CGFloat] = [wght: weight]
        if face == .display { variation[opsz] = min(144, max(9, points)) }
        let descriptor = UIFontDescriptor(fontAttributes: [
            .family: face.family,
            UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): variation,
        ])
        return UIFont(descriptor: descriptor, size: points)
    }
}

extension UIContentSizeCategory {
    init(_ size: DynamicTypeSize) {
        switch size {
        case .xSmall: self = .extraSmall
        case .small: self = .small
        case .medium: self = .medium
        case .large: self = .large
        case .xLarge: self = .extraLarge
        case .xxLarge: self = .extraExtraLarge
        case .xxxLarge: self = .extraExtraExtraLarge
        case .accessibility1: self = .accessibilityMedium
        case .accessibility2: self = .accessibilityLarge
        case .accessibility3: self = .accessibilityExtraLarge
        case .accessibility4: self = .accessibilityExtraExtraLarge
        case .accessibility5: self = .accessibilityExtraExtraExtraLarge
        @unknown default: self = .large
        }
    }
}

/// body { line-height: 1.55 } (base.css) less Inter Tight's own line height of about 1.21em. At the accessibility text sizes
/// that gap read as loose (a blank half line between lines), so there it closes to about 1.33.
func bodyLeading(_ size: DynamicTypeSize) -> CGFloat { size.isAccessibilitySize ? 0.12 : 0.34 }

/// `.snapFont(.body, .md)`: rebuilds the font when the reader changes the text size.
struct SnapFontModifier: ViewModifier {
    @Environment(\.dynamicTypeSize) private var dynamicType
    let face: Face
    let size: TextSize
    let weight: CGFloat
    var tracking: CGFloat = 0

    func body(content: Content) -> some View {
        let font = SnapFont.uiFont(face, size, weight: weight, dynamicType: dynamicType)
        content.font(Font(font)).tracking(tracking * font.pointSize).lineSpacing(face == .body ? bodyLeading(dynamicType) * font.pointSize : 0)
    }
}

extension View {
    func snapFont(_ face: Face = .body, _ size: TextSize = .md, weight: CGFloat = 400, tracking: CGFloat = 0) -> some View {
        modifier(SnapFontModifier(face: face, size: size, weight: weight, tracking: tracking))
    }

    /// Caregiver h1: display serif, 2rem, weight 500, tracking -0.018em.
    func h1() -> some View { snapFont(.display, .xxl, weight: 500, tracking: -0.018).foregroundStyle(Palette.ink).accessibilityAddTraits(.isHeader) }
    func h2() -> some View { snapFont(.display, .xl, weight: 500, tracking: -0.018).foregroundStyle(Palette.ink).accessibilityAddTraits(.isHeader) }
    func h3() -> some View { snapFont(.display, .lg, weight: 500, tracking: -0.018).foregroundStyle(Palette.ink).accessibilityAddTraits(.isHeader) }
    func small() -> some View { snapFont(.body, .sm).foregroundStyle(Palette.muted) }
}

/// Money as the web formats it (Intl en-US USD): "$1,234.56".
enum Money {
    private static let formatter: NumberFormatter = {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "en_US")
        f.numberStyle = .currency
        f.currencyCode = "USD"
        return f
    }()

    static func usd(_ cents: Int) -> String {
        formatter.string(from: NSNumber(value: Double(cents) / 100)) ?? "$\(cents / 100)"
    }
}

/// A heading or sentence whose parts take different faces (the Caveat accent word, a serif figure, a mono amount).
struct Rich {
    enum Kind { case plain, accent, figure, mono }
    var parts: [(String, Kind)] = []

    static func text(_ s: String) -> Rich { Rich(parts: [(s, .plain)]) }
    /// `<em>` in a heading: Caveat 700, gold, 1.1em.
    static func accent(_ s: String) -> Rich { Rich(parts: [(s, .accent)]) }
    /// FIGURE_CLASS text-gold: serif figures.
    static func figure(_ s: String) -> Rich { Rich(parts: [(s, .figure)]) }
    static func mono(_ s: String) -> Rich { Rich(parts: [(s, .mono)]) }
    static func + (a: Rich, b: Rich) -> Rich { Rich(parts: a.parts + b.parts) }

    var plainText: String { parts.map(\.0).joined() }
}

/// Renders a `Rich` with the base face and size of the element it stands in for.
struct RichText: View {
    @Environment(\.dynamicTypeSize) private var dynamicType
    let rich: Rich
    var base: Face = .body
    var size: TextSize = .md
    var weight: CGFloat = 400
    var color: Color = Palette.ink

    var body: some View {
        var out = AttributedString()
        for (s, kind) in rich.parts {
            let font: UIFont
            var tint = color
            switch kind {
            case .plain: font = SnapFont.uiFont(base, size, weight: weight, dynamicType: dynamicType)
            case .accent:
                let f = SnapFont.uiFont(.accent, size, weight: 700, dynamicType: dynamicType)
                font = f.withSize(f.pointSize * 1.1)
                tint = Palette.gold
            case .figure:
                font = SnapFont.uiFont(.display, size, weight: base == .display ? weight : 400, dynamicType: dynamicType)
                tint = Palette.gold
            case .mono: font = SnapFont.uiFont(.mono, size, weight: 400, dynamicType: dynamicType)
            }
            var piece = AttributedString(s)
            piece.font = Font(font)
            piece.foregroundColor = tint
            if base == .display && kind != .accent { piece.tracking = -0.018 * font.pointSize }
            if kind == .accent, let last = piece.characters.indices.last {
                // Caveat's slanted strokes ("ll", "ff") reach past their advance; Text clips at its measured width, so the
                // last letter carries the overhang as kerning
                piece[last...].kern = 0.12 * font.pointSize
            }
            out += piece
        }
        let points = SnapFont.uiFont(base, size, weight: weight, dynamicType: dynamicType).pointSize
        return Text(out).lineSpacing(base == .body ? bodyLeading(dynamicType) * points : 0)
    }
}
