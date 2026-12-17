import SwiftUI

// The caregiver kit, one view per component in src/components/snap. Sizes are the web's in points (1rem = 18pt).

// MARK: Motion

/// The press: scale .97 on the press spring, back on the release spring. A second press picks the spring up where it is.
/// Off with Reduce Motion.
struct Press: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduce
    let pressed: Bool
    func body(content: Content) -> some View {
        content
            .scaleEffect(pressed && !reduce ? 0.97 : 1)
            .animation(Motion.animation(pressed ? Motion.press : Motion.release, reduce: reduce), value: pressed)
    }
}

/// The press for a control drawn by hand (a link, a disclosure, the wordmark), which `.plain` leaves without one.
struct PlainPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label.modifier(Press(pressed: configuration.isPressed)) }
}

/// One haptic when a view first appears: a result arriving, letters sent, something that failed.
struct HapticOnAppear: ViewModifier {
    let feedback: SensoryFeedback
    @State private var fired = false
    init(_ feedback: SensoryFeedback) { self.feedback = feedback }
    func body(content: Content) -> some View {
        content.sensoryFeedback(feedback, trigger: fired).onAppear { fired = true }
    }
}

enum ControlLook { case primary, secondary, text, tile, compactTile }

struct SnapButtonStyle: ButtonStyle {
    let look: ControlLook
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        styled(configuration.label)
            .modifier(Press(pressed: configuration.isPressed))
            .opacity(enabled ? 1 : 0.6)
    }

    @ViewBuilder private func styled(_ label: some View) -> some View {
        switch look {
        case .primary:
            label.snapFont(.body, .md, weight: 600).foregroundStyle(Palette.ink)
                .frame(maxWidth: .infinity, minHeight: 56).padding(.horizontal, 20)
                .background(Capsule().fill(Palette.accent).shadow(color: Color(hex: 0xEC4B37, opacity: 0.28), radius: 11, y: 8))
                .contentShape(Capsule())
        case .secondary:
            label.snapFont(.body, .md, weight: 600).foregroundStyle(Palette.ink)
                .frame(maxWidth: .infinity, minHeight: 56).padding(.horizontal, 20)
                .background(
                    Capsule().fill(Palette.lineFill)
                        .shadow(color: Color(hex: 0x785014, opacity: 0.14), radius: 11, y: 8)
                        .overlay(Capsule().strokeBorder(Palette.sun.opacity(0.7), lineWidth: 2))
                )
                .contentShape(Capsule())
        case .text:
            label.snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink).underline().multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, minHeight: 48).padding(.horizontal, 8)
                .contentShape(Rectangle())
        case .tile, .compactTile:
            // the income screen's tile is `!min-h-0`: as tall as its words
            label.foregroundStyle(Palette.ink)
                .frame(maxWidth: .infinity, minHeight: look == .tile ? 96 : 44, alignment: .leading).padding(18)
                .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass).shadow(color: Color(hex: 0x785014, opacity: 0.12), radius: 9, y: 4))
                .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
                .contentShape(RoundedRectangle(cornerRadius: Radius.card))
        }
    }
}

extension ButtonStyle where Self == SnapButtonStyle {
    static var primary: SnapButtonStyle { SnapButtonStyle(look: .primary) }
    static var secondary: SnapButtonStyle { SnapButtonStyle(look: .secondary) }
    static var textAction: SnapButtonStyle { SnapButtonStyle(look: .text) }
    static var tile: SnapButtonStyle { SnapButtonStyle(look: .tile) }
}

/// A control's label, or a status line in its place while its call runs (UploadForm's pending text).
struct Busy: View {
    let label: String
    var icon: AnyView? = nil
    var pending: String? = nil
    var reading = false

    var body: some View {
        ZStack {
            HStack(spacing: 10) {
                if let icon { icon }
                Text(label)
            }
            .opacity(pending == nil ? 1 : 0)
            if let pending {
                HStack(spacing: 8) {
                    if reading { ReadingMarks(beside: true).foregroundStyle(Palette.ink) }
                    Text(pending).snapFont(.body, .sm)
                }
                .accessibilityAddTraits(.updatesFrequently)
            }
        }
    }
}

// MARK: Shell

/// The bottom bar of a caregiver screen: the primary action first, then text actions.
struct ActionBar<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        VStack(spacing: 8) { content }
            .padding(.horizontal, 24)
            .padding(.top, 12)
            .padding(.bottom, 12)
            .frame(maxWidth: .infinity)
            .background(BarGround(edge: .bottom))
    }
}

/// The caregiver layout: header, the page in a scroll view with the footer at its end, and the page's ActionBar.
struct Shell<Body: View, Bar: View>: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var type
    @ViewBuilder let content: Body
    @ViewBuilder let bar: Bar
    @State private var keyboard = false
    @State private var visible: CGFloat = 0
    @State private var page: CGFloat = 0
    @State private var footer: CGFloat = 0
    @State private var under: Edge.Set = []

    var body: some View {
        // At the accessibility text sizes a pinned bar would cover most of the screen; it scrolls with the page instead
        let inline = type.isAccessibilitySize
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    content
                        .frame(maxWidth: .infinity, alignment: .leading)
                        // a screen's content arrives once, as the web's [data-enter]; the bar is outside, so it never waits
                        .modifier(RiseOnce())
                    if inline { bar.environment(\.contentUnder, .bottom) }
                }
                .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { page = $0 }
                // the footer shows whole or starts below the fold: when the page fits but the footer does not, the page
                // takes the visible height, so the footer's last line never sits half under the bar at rest
                .frame(minHeight: page < visible && page + footer > visible ? visible : nil, alignment: .top)
                SiteFooter().padding(.horizontal, 24)
                    .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { footer = $0 }
            }
        }
        // the height between the header and the bar (or the keyboard): the scroll view's frame already leaves them out
        .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { visible = $0 }
        .onScrollGeometryChange(for: Edge.Set.self, of: \.contentUnder) { under = $1 }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .top, spacing: 0) { Header() }
        // while the keyboard is up the bar steps aside, so the field being typed in is not covered (it was, on a small phone)
        .safeAreaInset(edge: .bottom, spacing: 0) { if !inline && !keyboard { bar } }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboard = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboard = false }
        .environment(\.contentUnder, under)
        .background(Palette.paper.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
    }
}

extension Shell where Bar == EmptyView {
    init(@ViewBuilder content: () -> Body) {
        self.content = content()
        self.bar = EmptyView()
    }
}

struct Header: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduce

    var body: some View {
        HStack(spacing: 6) {
            // Back, whenever there is a screen to go back to: the same rule and the same screen as the edge swipe (SwipeBack)
            if app.canGoBack {
                Button {
                    // the swipe's pop: it slides, or under Reduce Motion it is instant
                    if reduce { app.back() } else { app.path.removeLast() }
                } label: {
                    ChevronGlyph().stroke(Palette.ink, style: .icon).rotationEffect(.degrees(90)).frame(width: 24, height: 24).frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(PlainPress())
                .accessibilityLabel("Back")
                .accessibilityShowsLargeContentViewer()
                // the glyph, not its 44pt box, lines up with the page edge, as the person icon does on the right
                .padding(.leading, -10)
            }
            Button { app.goHome() } label: {
                // the whole wordmark on one line when it fits, else the mark alone: it never breaks mid-word
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 10) {
                        SnapMark()
                        Text("Kindred Snap").snapFont(.body, .lg, weight: 600, tracking: -0.01).foregroundStyle(Palette.ink)
                            .lineLimit(1).fixedSize()
                    }
                    SnapMark()
                }
                .frame(minHeight: 44)
            }
            .buttonStyle(PlainPress())
            .accessibilityLabel("Kindred Snap")
            .accessibilityShowsLargeContentViewer()
            // offered the whole free width first, so ViewThatFits drops the words only when they truly do not fit
            .layoutPriority(1)
            Spacer(minLength: 0)
            // Back, Sign in/out and Account always keep their size; only the wordmark gives way
            // the header stays capped at xxxLarge; at the accessibility sizes a long press shows each item large
            AccountLink().fixedSize().accessibilityShowsLargeContentViewer()
            AccountButton().padding(.trailing, -10).accessibilityShowsLargeContentViewer()
        }
        .padding(.horizontal, 24)
        .padding(.top, 16)
        .padding(.bottom, 8)
        .background(BarGround(edge: .top))
        // the wordmark and Sign in/out share one line; past this size they broke mid-word ("Kindre / d Snap")
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }
}

/// The person icon that opens Account, on Home and in every screen's header. On Account itself it opens nothing more.
struct AccountButton: View {
    @Environment(AppModel.self) private var app
    var body: some View {
        Button {
            if case .account = app.path.last { return }
            app.open("/account")
        } label: {
            PersonGlyph().stroke(Palette.gold, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round)).frame(width: 24, height: 24).frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(PlainPress())
        .accessibilityLabel("Account")
    }
}

/// "Sign in" or "Sign out", from the server's view of the session.
struct AccountLink: View {
    @Environment(AppModel.self) private var app
    var body: some View {
        Button(app.signedIn ? "Sign out" : "Sign in") {
            Task { app.signedIn ? await app.signOut() : await app.signIn() }
        }
        .buttonStyle(PlainPress())
        .snapFont(.body, .md, weight: 500)
        .underline()
        .foregroundStyle(Palette.ink)
        .frame(minHeight: 44)
    }
}

struct SnapMark: View {
    var body: some View {
        Viewfinder()
            .stroke(Palette.ink, style: StrokeStyle(lineWidth: 2.2 * 18 / 24, lineCap: .round, lineJoin: .round))
            .frame(width: 18, height: 18)
            .frame(width: 32, height: 32)
            .background(RoundedRectangle(cornerRadius: 10).fill(Palette.accentSoft))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.accent.opacity(0.4)))
            .accessibilityHidden(true)
    }
}

struct SiteFooter: View {
    @Environment(\.openURL) private var openURL
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 16) {
                Link("Kindred AI", destination: URL(string: "https://kindred-ai.dev/")!)
                Link("Talk to us", destination: URL(string: "https://kindred-ai.dev/#contact")!)
            }
            .snapFont(.body, .sm, weight: 500)
            .underline()
            .foregroundStyle(Palette.ink)
            .frame(minHeight: 48)
            Text("Not legal or medical advice. The hospital or the program decides.").small()
            Text("Policy data: Waive atlas, CC BY 4.0.").small()
        }
        .padding(.vertical, 16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .top) { Rectangle().fill(Palette.rule).frame(height: 1) }
    }
}

/// The one preview sentence (PREVIEW_SENTENCE in src/components/snap/DemoNotice.tsx).
let previewSentence = "This is a preview. Real bills are not read and nothing is sent to a hospital yet."

struct DemoNotice: View {
    var text = previewSentence
    var body: some View { Text(text).small().frame(maxWidth: .infinity, alignment: .leading) }
}

// MARK: Pieces

/// FlowSteps: digits only, the current step filled, earlier ones green.
struct FlowRow: View {
    let step: Int
    var ready = false

    var body: some View {
        HStack {
            HStack(spacing: 8) {
                ForEach(1...3, id: \.self) { n in
                    Text(String(format: "%02d", n))
                        .snapFont(.display, .md, weight: 500)
                        .monospacedDigit()
                        .foregroundStyle(Palette.ink)
                        .padding(.horizontal, 9)
                        .frame(minWidth: 32, minHeight: 32)
                        .background(Capsule().fill(n == step ? Palette.accent : n < step ? Palette.green : .clear))
                        .overlay(Capsule().strokeBorder(n > step ? Palette.rule : .clear))
                        .modifier(StepIn(current: n == step))
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Step \(step) of 3")
            Spacer()
            if ready { ReadyMark() }
        }
    }
}

/// One row of the progress feed. The status word is already in the title (progress.ts).
struct StepRow: View {
    let step: Step
    @Environment(\.accessibilityReduceMotion) private var reduce

    var body: some View {
        let sub = step.summary.isEmpty && step.status == .waiting ? "Next" : step.summary
        HStack(alignment: .top, spacing: 14) {
            ZStack {
                Circle().fill(iconFill)
                Circle().strokeBorder(iconBorder)
                switch step.status {
                case .done: CheckGlyph().stroke(Palette.ink, style: .icon).frame(width: 16, height: 16)
                        .transition(reduce ? .opacity : .scale(scale: 0.6).combined(with: .opacity))
                case .active: Spinner()
                default: EmptyView()
                }
            }
            .frame(width: 28, height: 28)
            VStack(alignment: .leading, spacing: 0) {
                Text(step.title).snapFont(.body, .md, weight: 500).foregroundStyle(step.status == .waiting ? Palette.ink2 : Palette.ink)
                if !sub.isEmpty { Text(sub).small() }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(RoundedRectangle(cornerRadius: Radius.card).fill(rowFill).shadow(color: rowShadow, radius: 9, y: 4))
        .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(rowBorder))
        // a step finishing: its tray changes and its check lands on the settle spring, or with a plain fade under Reduce Motion
        .animation(Motion.animation(Motion.settle, reduce: reduce, fade: true), value: step.status)
        .accessibilityElement(children: .combine)
    }

    private var rowFill: Color {
        switch step.status {
        case .done: Palette.accentSoft
        case .active, .needs_you: Palette.glass
        case .waiting: Palette.paper2
        }
    }
    private var rowBorder: Color { step.status == .active ? Palette.gold : step.status == .needs_you ? Palette.rule : .clear }
    private var rowShadow: Color { step.status == .active || step.status == .needs_you ? Color(hex: 0x785014, opacity: 0.12) : .clear }
    private var iconFill: Color { step.status == .done ? Palette.accent : Palette.glass }
    private var iconBorder: Color {
        switch step.status {
        case .done: .clear
        case .active: Palette.gold
        default: Palette.rule
        }
    }
}

/// MoneyBlock: estimated (info mark), confirmed (accent stamp) or actual (glass band). The three never merge.
struct MoneyBlock: View {
    enum Kind { case estimated, confirmed, actual }
    let cents: Int
    let kind: Kind
    var label: String? = nil
    var badge: String? = nil
    var note: String? = nil

    var body: some View {
        if kind == .actual {
            VStack(alignment: .leading, spacing: 4) {
                Text(label ?? "Actual savings").snapFont(.body, .md, weight: 500)
                amount
                if let note { Text(note).snapFont(.body, .sm) }
            }
            .padding(.horizontal, 16).padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass))
            .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
            .accessibilityElement(children: .combine)
        } else {
            VStack(alignment: .leading, spacing: 4) {
                if let label { Text(label).snapFont(.body, .md, weight: 500) }
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: 16) { amount; mark }
                    VStack(alignment: .leading, spacing: 4) { amount; mark }
                }
                if let note { Text(note).small() }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }

    private var amount: some View {
        Text(Money.usd(cents)).snapFont(.display, .xxl, weight: 400, tracking: -0.018).monospacedDigit().foregroundStyle(Palette.gold).fixedSize()
    }

    @ViewBuilder private var mark: some View {
        if kind == .estimated {
            HStack(spacing: 6) {
                InfoGlyph().stroke(Palette.ink2, style: .icon).frame(width: 16, height: 16)
                Text("Estimated")
            }
            .snapFont(.body, .sm, weight: 500).foregroundStyle(Palette.ink2).frame(minHeight: 28)
        } else {
            HStack(spacing: 6) {
                CheckGlyph().stroke(Palette.ink, style: .icon).frame(width: 16, height: 16)
                Text(badge ?? "Confirmed by the hospital")
            }
            .snapFont(.body, .sm, weight: 500).foregroundStyle(Palette.ink)
            .padding(.horizontal, 10).frame(minHeight: 28)
            .background(Capsule().fill(Palette.accent))
        }
    }
}

/// Clipping: a document line and its figure, with where it came from.
struct Clipping: View {
    /// ink: follows a ground card's own colour (`inkColor`), as the web's "ink" tone does.
    enum Tone { case plain, flag, clear, ink }
    let line: String
    var amount: String? = nil
    var source: Rich
    var tone: Tone = .plain
    var inkColor: Color = Palette.ink
    var pulse = false
    var connect = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: 14) {
                Text(line).snapFont(.body, .sm, weight: 500).foregroundStyle(tone == .ink ? inkColor : Palette.ink).frame(maxWidth: .infinity, alignment: .leading)
                if let amount {
                    Text(amount).snapFont(.display, .xl, weight: 400).monospacedDigit()
                        .foregroundStyle(tone == .ink ? inkColor : tone == .clear ? Palette.greenInk : Palette.gold).fixedSize()
                }
            }
            RichText(rich: source, size: .sm, color: tone == .ink ? inkColor : Palette.muted)
        }
        .padding(.vertical, 14)
        .padding(.leading, pulse || connect ? 32 : 16)
        .padding(.trailing, 16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            if tone != .ink { RoundedRectangle(cornerRadius: Radius.card).fill(tone == .flag ? Palette.paper3 : .white).shadow(color: Color(hex: 0x785014, opacity: 0.12), radius: 9, y: 4) }
        }
        .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(tone == .ink ? inkColor.opacity(0.25) : tone == .flag ? Palette.accent.opacity(0.4) : Palette.rule))
        .overlay(alignment: .topLeading) {
            ZStack(alignment: .topLeading) {
                if pulse { PulseDot().offset(x: 5, y: 16) }
                if connect {
                    VStack(spacing: 0) {
                        Rectangle().fill(Palette.ink.opacity(0.7)).frame(width: 1, height: 8)
                        Circle().fill(Palette.ink).frame(width: 7, height: 7)
                    }
                    .offset(x: 5, y: 20)
                }
            }
            .accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
    }
}

/// DueAlert: dates and what happens to them, on the paper-3 tray. Never red.
struct DueAlert: View {
    let text: Rich
    var note: String? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top, spacing: 12) {
                CalendarGlyph().stroke(Palette.ink, style: .icon).frame(width: 24, height: 24)
                RichText(rich: text)
                Spacer(minLength: 0)
            }
            if let note { Text(note).small() }
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.paper3))
        .accessibilityElement(children: .combine)
    }
}

/// "Talk to a person": a disclosure with the case code to read out.
struct TalkToPerson: View {
    var code: String? = nil
    @State private var open = false
    @Environment(\.accessibilityReduceMotion) private var reduce

    var body: some View {
        VStack(spacing: 4) {
            Button { withAnimation(Motion.animation(Motion.settle, reduce: reduce, fade: true)) { open.toggle() } } label: {
                HStack {
                    Text("Talk to a person").snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink)
                    Spacer()
                    ChevronGlyph().stroke(Palette.gold, style: .icon).frame(width: 20, height: 20).rotationEffect(.degrees(open ? 180 : 0))
                }
                .padding(.horizontal, 20).padding(.vertical, 12)
                .frame(minHeight: 56)
                .contentShape(Rectangle())
            }
            .buttonStyle(PlainPress())
            .accessibilityValue(open ? "Expanded" : "Collapsed")
            .sensoryFeedback(.selection, trigger: open)
            if open {
                VStack(alignment: .leading, spacing: 4) {
                    Text("A phone line is not open yet.")
                    if let code { RichText(rich: .text("Give the case code ") + .mono(code) + .text("."), size: .sm) }
                }
                .snapFont(.body, .sm).foregroundStyle(Palette.ink)
                .padding(.horizontal, 16).padding(.vertical, 12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.paper2))
                .transition(Motion.appear(reduce: reduce))
            }
        }
        .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass))
        .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
    }
}

/// A status sentence on the paper-3 tray (the working screen's error notice, the unreadable reason).
struct Tray: View {
    let text: String
    var body: some View {
        Text(text).snapFont(.body, .sm).foregroundStyle(Palette.ink)
            .padding(.horizontal, 16).padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.paper3))
    }
}

/// CaseTile: the code, the first name, the amount and due date when known, and where the case stands.
struct CaseTileView: View {
    @Environment(AppModel.self) private var app
    let c: CaseTileData

    var body: some View {
        Button { app.open(c.href) } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text(c.code).snapFont(.mono, .md)
                if let name = c.firstName { Text(name).snapFont(.body, .md) }
                if let b = c.balanceCents, let d = c.dueShort {
                    RichText(rich: .mono(Money.usd(b)) + .text(" due \(d)"))
                } else if let b = c.balanceCents {
                    Text(Money.usd(b)).snapFont(.mono, .md)
                } else if let d = c.dueShort {
                    Text("Bill due \(d)").snapFont(.body, .md)
                }
                if let s = c.status { Text(s).snapFont(.body, .md) }
            }
        }
        .buttonStyle(.tile)
    }
}

/// A labelled 56pt field with optional help (Field.tsx).
struct FieldView: View {
    let label: String
    @Binding var text: String
    var help: String? = nil
    var numeric = false
    var placeholder = ""
    var characters = false
    /// A person's name: any script, each word capitalised, no autocorrect.
    var words = false
    /// An amount with cents: the decimal pad.
    var decimal = false
    /// The line for a wrong answer, under the field; VoiceOver reads it with the field (FieldError in Field.tsx).
    var error: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(label).snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink)
            TextField(placeholder, text: $text)
                .snapFont(numeric ? .mono : .body, .md)
                .keyboardType(decimal ? .decimalPad : numeric ? .numberPad : words ? .default : .asciiCapable)
                .textInputAutocapitalization(characters ? .characters : words ? .words : .never)
                .autocorrectionDisabled()
                .foregroundStyle(Palette.ink)
                .padding(.horizontal, 16)
                .frame(minHeight: 56)
                .background(RoundedRectangle(cornerRadius: Radius.input).fill(Palette.glass))
                .overlay(RoundedRectangle(cornerRadius: Radius.input).strokeBorder(error == nil ? Palette.rule : Palette.gold))
                .accessibilityLabel(label)
                .accessibilityHint([error, help].compactMap { $0 }.joined(separator: " "))
            if let error {
                Text(error).snapFont(.body, .sm, weight: 500).foregroundStyle(Palette.gold).accessibilityHidden(true)
                    .transition(.opacity).modifier(HapticOnAppear(.error))
            }
            if let help { Text(help).small() }
        }
    }
}

// MARK: Marks (motion)

/// Scan line and pairing chip, only while a bill is being read. No words.
struct ReadingMarks: View {
    var beside = false
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var on = false

    var body: some View {
        let tint = beside ? AnyShapeStyle(.foreground) : AnyShapeStyle(Palette.accent)
        ZStack(alignment: .topLeading) {
            Rectangle().fill(tint).opacity(0.9).frame(height: 2)
                .padding(.trailing, beside ? 44 : 72)
                .offset(y: on ? 24 : 0)
                .animation(reduce ? nil : Motion.ease(0.9).repeatForever(autoreverses: false), value: on)
            HStack(spacing: 4) {
                Circle().fill(tint).frame(width: 7, height: 7)
                Rectangle().fill(tint).opacity(0.75).frame(width: 16, height: 2)
                Circle().fill(tint).frame(width: 7, height: 7)
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
            .offset(y: 10)
            .opacity(reduce ? 1 : (on ? 1 : 0.45))
            .animation(reduce ? nil : Motion.ease(0.6).repeatForever(autoreverses: true), value: on)
        }
        .frame(width: beside ? 72 : nil, height: 28)
        .frame(maxWidth: beside ? 72 : .infinity)
        .clipped()
        .accessibilityHidden(true)
        .onAppear { on = true }
    }
}

/// The flagged line's dot: Motion.pulses pulses of 1.6 s, then still.
struct PulseDot: View {
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var dim = false
    var body: some View {
        Circle().fill(Palette.accent).frame(width: 7, height: 7)
            .opacity(dim ? 0.25 : 1)
            .task {
                guard !reduce else { return }
                for _ in 0..<Motion.pulses {
                    withAnimation(Motion.ease(0.8)) { dim = true }
                    try? await Task.sleep(for: .milliseconds(800))
                    withAnimation(Motion.ease(0.8)) { dim = false }
                    try? await Task.sleep(for: .milliseconds(800))
                }
            }
    }
}

/// A drawn mark when the paperwork is ready: scale .6 to 1 with a fade, on the settle spring.
struct ReadyMark: View {
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var shown = false
    var body: some View {
        ReadyGlyph().stroke(Palette.gold, style: StrokeStyle(lineWidth: 2.25, lineCap: .round, lineJoin: .round))
            .frame(width: 24, height: 24)
            .scaleEffect(shown || reduce ? 1 : 0.6)
            .opacity(shown || reduce ? 1 : 0)
            .onAppear { withAnimation(Motion.spring(Motion.settle)) { shown = true } }
            .accessibilityHidden(true)
    }
}

/// The step the person is on lights up as the screen arrives (.step-in): scale .85 to 1 on the settle spring.
struct StepIn: ViewModifier {
    let current: Bool
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var shown = false
    func body(content: Content) -> some View {
        let still = !current || reduce || shown
        content
            .scaleEffect(still ? 1 : 0.85)
            .opacity(still ? 1 : 0.4)
            .onAppear { withAnimation(Motion.spring(Motion.settle).delay(Motion.stagger)) { shown = true } }
    }
}

/// The web's [data-enter] item: opacity and an 8pt rise, once, after `index` staggers. Already there under Reduce Motion.
struct RiseOnce: ViewModifier {
    var index = 0
    var spring = Motion.settle
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var shown = false
    func body(content: Content) -> some View {
        content
            .opacity(shown || reduce ? 1 : 0)
            .offset(y: shown || reduce ? 0 : 8)
            .onAppear { withAnimation(Motion.spring(spring).delay(Motion.delay(index))) { shown = true } }
    }
}

struct Spinner: View {
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var turn = false
    var body: some View {
        SpinnerGlyph().stroke(Palette.gold, style: StrokeStyle(lineWidth: 2.5 * 16 / 24, lineCap: .round))
            .frame(width: 16, height: 16)
            .rotationEffect(.degrees(turn && !reduce ? 360 : 0))
            .animation(reduce ? nil : .linear(duration: 1).repeatForever(autoreverses: false), value: turn)
            .onAppear { turn = true }
    }
}

// MARK: Icons (src/components/snap/icons.tsx, 24-unit viewBox, 2-unit stroke)

extension StrokeStyle {
    static let icon = StrokeStyle(lineWidth: 2 * 16 / 24, lineCap: .round, lineJoin: .round)
}

/// Draws SVG-style points in a 24-unit box scaled to the frame.
private func box(_ rect: CGRect, _ x: CGFloat, _ y: CGFloat) -> CGPoint {
    CGPoint(x: rect.minX + x / 24 * rect.width, y: rect.minY + y / 24 * rect.height)
}

struct CheckGlyph: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in p.move(to: box(r, 5, 12.5)); p.addLine(to: box(r, 9.5, 17)); p.addLine(to: box(r, 19, 7.5)) }
    }
}

struct ReadyGlyph: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in p.move(to: box(r, 5, 12.5)); p.addLine(to: box(r, 9.5, 17)); p.addLine(to: box(r, 19, 7)) }
    }
}

struct InfoGlyph: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            p.addEllipse(in: CGRect(origin: box(r, 3, 3), size: CGSize(width: r.width * 18 / 24, height: r.height * 18 / 24)))
            p.move(to: box(r, 12, 11)); p.addLine(to: box(r, 12, 16))
            p.move(to: box(r, 12, 8)); p.addLine(to: box(r, 12, 8.5))
        }
    }
}

struct CalendarGlyph: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            p.addRoundedRect(in: CGRect(origin: box(r, 3, 5), size: CGSize(width: r.width * 18 / 24, height: r.height * 16 / 24)), cornerSize: CGSize(width: r.width / 12, height: r.width / 12))
            p.move(to: box(r, 3, 10)); p.addLine(to: box(r, 21, 10))
            p.move(to: box(r, 8, 3)); p.addLine(to: box(r, 8, 7))
            p.move(to: box(r, 16, 3)); p.addLine(to: box(r, 16, 7))
        }
    }
}

struct PersonGlyph: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            p.addEllipse(in: CGRect(origin: box(r, 8.5, 4.5), size: CGSize(width: r.width * 7 / 24, height: r.height * 7 / 24)))
            p.move(to: box(r, 5.5, 19.5))
            p.addCurve(to: box(r, 12, 15), control1: box(r, 6.3, 16.3), control2: box(r, 8.7, 15))
            p.addCurve(to: box(r, 18.5, 19.5), control1: box(r, 15.3, 15), control2: box(r, 17.7, 16.3))
        }
    }
}

struct CameraGlyph: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            p.move(to: box(r, 4, 8)); p.addLine(to: box(r, 7, 8)); p.addLine(to: box(r, 9, 5)); p.addLine(to: box(r, 15, 5))
            p.addLine(to: box(r, 17, 8)); p.addLine(to: box(r, 20, 8)); p.addLine(to: box(r, 20, 20)); p.addLine(to: box(r, 4, 20)); p.closeSubpath()
            p.addEllipse(in: CGRect(origin: box(r, 8.5, 9.5), size: CGSize(width: r.width * 7 / 24, height: r.height * 7 / 24)))
        }
    }
}

struct ChevronGlyph: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in p.move(to: box(r, 6, 9)); p.addLine(to: box(r, 12, 15)); p.addLine(to: box(r, 18, 9)) }
    }
}

struct DocumentGlyph: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            p.move(to: box(r, 6, 3)); p.addLine(to: box(r, 14, 3)); p.addLine(to: box(r, 18, 7)); p.addLine(to: box(r, 18, 21)); p.addLine(to: box(r, 6, 21)); p.closeSubpath()
            p.move(to: box(r, 14, 3)); p.addLine(to: box(r, 14, 7)); p.addLine(to: box(r, 18, 7))
            p.move(to: box(r, 9, 12)); p.addLine(to: box(r, 15, 12))
            p.move(to: box(r, 9, 16)); p.addLine(to: box(r, 15, 16))
        }
    }
}

struct SpinnerGlyph: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in p.addArc(center: box(r, 12, 12), radius: r.width * 9 / 24, startAngle: .degrees(-90), endAngle: .degrees(180), clockwise: false) }
    }
}

struct Viewfinder: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            // M4 7V5a1 1 0 011-1h2 and its three turns
            p.move(to: box(r, 4, 7)); p.addLine(to: box(r, 4, 5)); p.addQuadCurve(to: box(r, 5, 4), control: box(r, 4, 4)); p.addLine(to: box(r, 7, 4))
            p.move(to: box(r, 17, 4)); p.addLine(to: box(r, 19, 4)); p.addQuadCurve(to: box(r, 20, 5), control: box(r, 20, 4)); p.addLine(to: box(r, 20, 7))
            p.move(to: box(r, 20, 17)); p.addLine(to: box(r, 20, 19)); p.addQuadCurve(to: box(r, 19, 20), control: box(r, 20, 20)); p.addLine(to: box(r, 17, 20))
            p.move(to: box(r, 7, 20)); p.addLine(to: box(r, 5, 20)); p.addQuadCurve(to: box(r, 4, 19), control: box(r, 4, 20)); p.addLine(to: box(r, 4, 17))
            p.move(to: box(r, 8, 12)); p.addLine(to: box(r, 16, 12))
        }
    }
}

/// The camera glyph as a view at a size, in the current foreground colour.
struct CameraIcon: View {
    var size: CGFloat = 24
    var body: some View {
        CameraGlyph().stroke(.foreground, style: StrokeStyle(lineWidth: 2 * size / 24, lineCap: .round, lineJoin: .round))
            .frame(width: size, height: size).accessibilityHidden(true)
    }
}
