import SwiftUI

/// The start page (src/app/page.tsx): the hero, the result preview and "How a Case Moves", every figure from /api/v1/home.
struct HomeView: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<HomeData> = .loading
    @State private var runner = ActionRunner()
    @State private var share: URL?

    var body: some View {
        Group {
            switch state {
            case .loading: LoadingView()
            case .failed(let e): ErrorView(error: e) { await load() }
            case .loaded(let home): page(home)
            }
        }
        .task(id: app.generation) { await load() }
        .sheet(item: $share) { ShareSheet(url: $0) }
    }

    private func load() async {
        do {
            let home = try await app.api.home()
            app.signedIn = home.signedIn
            app.demoOnly = home.demoOnly
            state = .loaded(home)
        } catch let e as APIError {
            state = .failed(e)
        } catch {
            state = .failed(.failed)
        }
    }

    private func page(_ home: HomeData) -> some View {
        let r = home.preview
        return ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 12) {
                    SnapMark()
                    Spacer()
                    AccountLink()
                    Button { app.open("/account") } label: {
                        PersonGlyph().stroke(Palette.gold, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round)).frame(width: 24, height: 24).frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Account")
                }
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .padding(.top, 20)

                VStack(alignment: .leading, spacing: 20) {
                    DemoNotice()
                    RichText(rich: .text("Hospital Bills, Handled for ") + .accent("Your Parent."), base: .display, size: .xxxl, weight: 500)
                        .tracking(-0.02 * TextSize.xxxl.points)
                        .accessibilityAddTraits(.isHeader)
                    Text("Photograph the bill and Medicare notice; it finds the gap and drafts the letter.").snapFont(.body, .lg)
                    Text("Every finding shows the bill line it rests on, and the hospital's own assistance policy is quoted, not summarised.").snapFont().foregroundStyle(Palette.ink2)
                    VStack(spacing: 10) {
                        Button { app.open("/snap") } label: { Busy(label: "Snap a bill", icon: AnyView(CameraIcon(size: 22))) }.buttonStyle(.primary)
                        Button { seeACase() } label: { Text("See a case") }
                            .buttonStyle(.secondary)
                            .disabled(runner.pending != nil)
                        Button { Task { await downloadPracticeBill() } } label: {
                            Text("Download a practice bill").snapFont(.body, .sm, weight: 600).underline().foregroundStyle(Palette.gold)
                                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        }
                        .buttonStyle(.plain)
                        if let m = runner.message { Text(m).snapFont(.body, .sm).foregroundStyle(Palette.ink) }
                    }
                }
                .padding(.vertical, 32)
                .modifier(RiseOnce())

                ResultPreview(r: r)
                    .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass).shadow(color: Color(hex: 0x8C5A14, opacity: 0.12), radius: 15, y: 12))
                    .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))

                VStack(alignment: .leading, spacing: 16) {
                    Text("How a Case Moves").snapFont(.display, .xxxl, weight: 500, tracking: -0.018).accessibilityAddTraits(.isHeader)
                    VStack(spacing: 16) {
                        card(title: "Read It", text: "Snap reads every line of the hospital bill and keeps the exact text it rests on.") {
                            Clipping(line: "\(r.billLine.n) \(r.billLine.code) \(r.billLine.description)", amount: Money.usd(r.billLine.chargeCents),
                                     source: .text("Bill, line \(r.billLine.n), statement dated \(r.statementDate)"), tone: .flag, pulse: true, connect: r.policyMatched)
                        }
                        card(title: "Compare It", text: "Medicare's notice for the same visit says this item is included in the CT scan payment.") {
                            Clipping(line: "\(r.msnLine.n) \(Self.withoutDate(r.msnLine.service))", amount: Money.usd(r.msnLine.youMayBeBilledCents),
                                     source: .text("Medicare Summary Notice, line \(r.msnLine.n), you may be billed"), tone: .clear)
                            RichText(rich: .text("The bill asks for ") + .figure(Money.usd(r.owesCents)) + .text(" where Medicare allows ") + .figure(Money.usd(r.allowedCents))
                                + .text(", a gap of ") + .figure(Money.usd(r.billLine.chargeCents)) + .text(": this one line."), size: .sm, color: Palette.ink2)
                        }
                        card(title: "Resolve It", text: "You approve the letter before anything is sent, and the hospital's answer updates the case.") {
                            MoneyBlock(cents: r.estimate.cents, kind: .confirmed, note: "Confirmed adjustment, letter dated 2026-11-21")
                        }
                    }
                    .padding(.top, 32)
                }
                .padding(.vertical, 96)
            }
            .padding(.horizontal, 16)
            GroundSection(r: r) { seeACase() }
            SiteFooter().padding(.horizontal, 16)
        }
        .background(HomeGround().ignoresSafeArea())
        .background(Palette.paper.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
    }

    private func card(title: String, text: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(title).h3()
            Text(text).snapFont()
            content()
        }
        .padding(24)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass).shadow(color: Color(hex: 0x8C5A14, opacity: 0.12), radius: 15, y: 12))
        .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
    }

    /// The web drops the trailing " (YYYY-MM-DD)" from the notice line's service.
    static func withoutDate(_ s: String) -> String {
        s.replacingOccurrences(of: #" \(\d{4}-\d{2}-\d{2}\)$"#, with: "", options: .regularExpression)
    }

    /// "See a case" and "Read the letter" both go to /sample on the web, behind sign-in.
    private func seeACase() {
        Task { await app.gated { runner.run(app, pending: "") { try await app.api.sample() } } }
    }

    /// GET /practice-bill, public as on the web (owner, 2026-12-10): saved to a temporary file and offered to the share
    /// sheet, where the reader saves it, as the web's download link saves the file.
    private func downloadPracticeBill() async {
        do { share = try await app.api.practiceBill() } catch let e as APIError {
            runner.message = e == .offline ? Copy.offline : Copy.failed
        } catch { runner.message = Copy.failed }
    }
}

/// The landing hero's static picture of the result screen (ResultPreview.tsx). Its controls are not interactive.
struct ResultPreview: View {
    let r: HomeData.Preview

    var body: some View {
        let removed = Money.usd(r.billLine.chargeCents)
        let off = Money.usd(r.estimate.cents - r.billLine.chargeCents)
        VStack(alignment: .leading, spacing: 0) {
            Text("Kindred Snap").snapFont(.body, .lg, weight: 800, tracking: -0.01).padding(.horizontal, 24).padding(.top, 24).padding(.bottom, 4)
            VStack(alignment: .leading, spacing: 12) {
                RichText(rich: .text("\(r.firstName) May Get ") + .accent("\(r.percent)% Off"), base: .display, size: .xxl, weight: 400)
                RichText(rich: .text("And ") + .figure(removed) + .text(" of This Bill May Not Be Hers to Pay"), base: .display, size: .xl, weight: 400)
                VStack(spacing: 8) {
                    Clipping(line: "Bill line \(r.billLine.n), contrast dye", amount: removed,
                             source: .text("Bill, page \(r.billLine.source.page), line \(r.billLine.n) (\(r.billLine.code)), statement \(Dates.short(r.statementDate))"),
                             tone: .flag, pulse: true, connect: r.policyMatched)
                    Clipping(line: "Medicare line \(r.msnLine.n), you may be billed", amount: Money.usd(r.msnLine.youMayBeBilledCents),
                             source: .text("Medicare notice, line \(r.msnLine.n) (\(r.msnLine.code)): 'may not bill you separately for it.'"), tone: .clear)
                }
                MoneyBlock(cents: r.estimate.cents, kind: .estimated, note: "Estimated. \(r.hospital) decides. \(removed) removed + \(off) off \(Money.usd(r.correctedCents)).")
                Text("In a real case, one tap sends both letters to \(r.hospital).").small()
                DueAlert(text: .text("Bill due \(Dates.short(r.dueDate)). We ask \(r.hospital) to hold the account while they review."))
            }
            .padding(.horizontal, 24).padding(.bottom, 8)
            VStack(spacing: 8) {
                Text("Draft the letters and send").snapFont(.body, .md, weight: 600).foregroundStyle(Palette.ink)
                    .frame(maxWidth: .infinity, minHeight: 56).background(Capsule().fill(Palette.accent).shadow(color: Color(hex: 0xEC4B37, opacity: 0.28), radius: 11, y: 8))
                Text("Show the letters first").snapFont(.body, .md, weight: 500).underline().foregroundStyle(Palette.gold).frame(maxWidth: .infinity, minHeight: 48)
            }
            .padding(.horizontal, 24).padding(.top, 12).padding(.bottom, 24)
            .accessibilityHidden(true)
        }
        .foregroundStyle(Palette.ink)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Preview of a case result: \(r.firstName) may get \(r.percent)% off")
    }
}

enum Dates {
    /// "Oct 20" from "2026-10-20", as the web's short() does (en-US, UTC).
    static func short(_ iso: String) -> String {
        let p = DateFormatter()
        p.locale = Locale(identifier: "en_US_POSIX")
        p.timeZone = TimeZone(identifier: "UTC")
        p.dateFormat = "yyyy-MM-dd"
        guard let d = p.date(from: String(iso.prefix(10))) else { return iso }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "MMM d"
        return f.string(from: d)
    }
}

/// The faint sun and three clouds behind the start page (HomeGround, motion.css). Still with Reduce Motion.
struct HomeGround: View {
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var on = false

    var body: some View {
        GeometryReader { g in
            let w = g.size.width
            let sun = min(880, w * 1.5)
            ZStack(alignment: .topLeading) {
                Circle()
                    .fill(RadialGradient(stops: [
                        .init(color: Palette.sun.opacity(0.16), location: 0),
                        .init(color: Palette.sun.opacity(0.05), location: 0.42),
                        .init(color: Palette.paper.opacity(0), location: 0.70),
                    ], center: .center, startRadius: 0, endRadius: sun / 2))
                    .frame(width: sun, height: sun)
                    .position(x: w / 2, y: -0.18 * g.size.height + sun / 2)
                    .opacity(reduce ? 0.8 : (on ? 1 : 0.72))
                    .animation(reduce ? nil : .easeInOut(duration: 7).repeatForever(autoreverses: true), value: on)
                cloud(width: w * 0.34, height: 46, x: w * 0.04, y: g.size.height * 0.08, drift: w * 0.28, seconds: 70)
                cloud(width: w * 0.42, height: 54, x: w * 0.42, y: g.size.height * 0.34, drift: -w * 0.22, seconds: 85)
                cloud(width: w * 0.30, height: 42, x: w * 0.08, y: g.size.height * 0.62, drift: w * 0.34, seconds: 95)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onAppear { on = true }
    }

    private func cloud(width: CGFloat, height: CGFloat, x: CGFloat, y: CGFloat, drift: CGFloat, seconds: Double) -> some View {
        // .home-cloud: the two box-shadows are painted only outside the cloud itself (CSS clips an outer shadow under its
        // box), so they are masked out under the main capsule here; stacked, the three whites read as a solid shape
        ZStack {
            ZStack {
                Capsule().fill(.white.opacity(0.42)).frame(width: width + 4, height: height + 4).offset(x: -26, y: 10)
                Capsule().fill(.white.opacity(0.48)).frame(width: width + 12, height: height + 12).offset(x: 28, y: 8)
            }
            .frame(width: width + 80, height: height + 48)
            .mask {
                ZStack {
                    Rectangle()
                    Capsule().frame(width: width, height: height).blendMode(.destinationOut)
                }
                .compositingGroup()
            }
            Capsule().fill(.white.opacity(0.62)).frame(width: width, height: height)
        }
        // the larger mask frame (80 by 48 over the cloud, was 12 by 12) is taken back, so each cloud stays where it was
        .offset(x: x - 34 + (on && !reduce ? drift : 0), y: y - 18)
        .animation(reduce ? nil : .linear(duration: seconds).repeatForever(autoreverses: true), value: on)
    }
}

struct ShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: [url], applicationActivities: nil) }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

extension URL: @retroactive Identifiable { public var id: String { absoluteString } }

/// Home's "One System, Three Grounds" (GroundCard.tsx): the same card on white paper, the green ground and night, and
/// "Read the letter", which goes where "See a case" goes.
struct GroundSection: View {
    let r: HomeData.Preview
    let readTheLetter: () -> Void
    @State private var i = 0

    private struct Ground { let name: String; let bg: Color; let ink: Color; let btnBg: Color; let btnInk: Color }
    private static let grounds = [
        Ground(name: "White paper", bg: .white, ink: Palette.ink, btnBg: Palette.accent, btnInk: Palette.ink),
        Ground(name: "Green ground", bg: Palette.green, ink: Palette.ink, btnBg: Palette.paper, btnInk: Palette.ink),
        Ground(name: "Night", bg: Palette.ink, ink: Palette.paper, btnBg: Palette.sun, btnInk: Palette.ink),
    ]

    var body: some View {
        let g = Self.grounds[i]
        let amount = Money.usd(r.billLine.chargeCents)
        VStack(alignment: .leading, spacing: 64) {
            VStack(alignment: .leading, spacing: 16) {
                Text("One System, Three Grounds").snapFont(.display, .xxxl, weight: 500, tracking: -0.018).accessibilityAddTraits(.isHeader)
                Text("The same screen on white paper, the green ground and night. Press to change.").snapFont()
                Button("Change the ground") { i = (i + 1) % Self.grounds.count }
                    .buttonStyle(.secondary).fixedSize().frame(minWidth: 208, alignment: .leading)
                Text("Ground: \(g.name)").snapFont().foregroundStyle(Palette.muted)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            VStack(alignment: .leading, spacing: 16) {
                RichText(rich: .text("A \(amount) Line Medicare Says the Patient Does Not Owe"), base: .display, size: .xl, weight: 500, color: g.ink)
                    .accessibilityAddTraits(.isHeader)
                Clipping(line: "\(r.billLine.n) \(r.billLine.code) \(r.billLine.description)", amount: amount,
                         source: .text("Bill, line \(r.billLine.n), statement dated \(r.statementDate)"), tone: .ink, inkColor: g.ink)
                Button(action: readTheLetter) {
                    Text("Read the letter").snapFont(.body, .md, weight: 600).foregroundStyle(g.btnInk)
                        .frame(maxWidth: .infinity, minHeight: 56)
                        .background(Capsule().fill(g.btnBg))
                }
                .buttonStyle(GroundButton())
            }
            .padding(24)
            .background(RoundedRectangle(cornerRadius: Radius.card).fill(g.bg).shadow(color: Color(hex: 0x785014, opacity: 0.12), radius: 9, y: 4))
            .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(g.ink.opacity(0.25)))
            .animation(.easeInOut(duration: 0.22), value: i)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 96)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.paper2)
    }
}

private struct GroundButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label.modifier(Press(pressed: configuration.isPressed)) }
}
