import SwiftUI

// The caregiver screens, one per page under src/app/(caregiver). Wording is the web's, word for word.

/// The app's navigation: Home at the root, every other screen named by its web path.
struct RootView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        @Bindable var app = app
        NavigationStack(path: $app.path) {
            HomeView()
                .background(SwipeBack(canGoBack: { app.canGoBack }) { app.back() })
                .navigationDestination(for: Route.self) { route in
                    screen(route).toolbar(.hidden, for: .navigationBar).environment(\.screenRoute, route)
                }
        }
        .tint(Palette.gold)
    }

    @ViewBuilder private func screen(_ route: Route) -> some View {
        switch route {
        case .home: HomeView()
        case .snap(let unreadable): SnapView(unreadable: unreadable)
        // keyed on the query, so a save's answer (/account?profile=…) loads the screen again with its message
        case .account(let query): AccountView(query: query).id(query)
        case .resume(let query): ResumeView(query: query)
        case .signIn: SignedOutView()
        case .caseScreen(let id, let name, let query): CaseScreen(id: id, name: name, query: query)
        }
    }
}

struct CaseScreen: View {
    @Environment(AppModel.self) private var app
    let id: String
    let name: String
    let query: String

    var body: some View {
        switch name {
        case "income": Loader(load: { try await app.api.screen(id, name, query: query) }) { (d: IncomeScreen, _) in IncomeView(d: d, query: query) }
        case "working": Loader(load: { try await app.api.screen(id, name, query: query) }) { (d: WorkingScreen, reload) in WorkingView(w: d, reload: reload) }
        case "result": Loader(load: { try await app.api.screen(id, name, query: query) }) { (d: ResultScreen, _) in ResultView(r: d, query: query) }
        case "done": Loader(load: { try await app.api.screen(id, name, query: query) }) { (d: DoneScreen, _) in DoneView(d: d) }
        case "resolved": Loader(load: { try await app.api.screen(id, name, query: query) }) { (d: ResolvedScreen, reload) in ResolvedView(r: d, query: query, reload: reload) }
        // "/case/<id>": the server answers which screen
        default: Loader(load: { try await app.api.screen(id, "case", query: query) as Reply<NeverScreen> }) { (_: NeverScreen, _) in EmptyView() }
        }
    }
}

/// /case/<id> always answers `{next}`.
struct NeverScreen: Decodable, Equatable {}

private func pad(@ViewBuilder _ content: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 16) { content() }.padding(.horizontal, 24).padding(.bottom, 16)
}

/// A failed action's line: it fades in with an error haptic.
private func status(_ message: String?) -> some View {
    Group {
        if let message {
            Text(message).snapFont(.body, .sm).foregroundStyle(Palette.ink).frame(maxWidth: .infinity, alignment: .leading)
                .transition(.opacity)
                .modifier(HapticOnAppear(.error))
        }
    }
    .animation(Motion.ease(Motion.base), value: message)
}

// MARK: M01 Snap and E01 Unreadable

struct SnapView: View {
    @Environment(AppModel.self) private var app
    let unreadable: String?
    @State private var source: UploadSource?
    @State private var runner = ActionRunner()
    @State private var pendingText = ""

    var body: some View {
        Shell {
            pad {
                FlowRow(step: 1)
                if let unreadable {
                    Text("We Couldn\u{2019}t Read That Photo.").h1()
                    Text("The numbers are too blurry to trust, so we won\u{2019}t use them.").snapFont()
                    Text(unreadable).snapFont().padding(.horizontal, 16).padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading)
                        .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.paper3))
                    Text("Try again with the page flat on a table, in good light. Hold still.").snapFont()
                    Text("Nothing you\u{2019}ve done is lost.").snapFont()
                    if app.demoOnly { DemoNotice() }
                } else {
                    RichText(rich: .text("Take a Photo ") + .accent("of the Bill"), base: .display, size: .xxl, weight: 500).accessibilityAddTraits(.isHeader)
                    Text("Lay it flat, whole page in the box, good light.").snapFont()
                    if app.demoOnly { DemoNotice() }
                    PhotoFrame()
                    Menu {
                        Button("Choose a photo") { source = .photos }
                        Button("Choose a file") { source = .files }
                    } label: { Busy(label: "Pick a PDF or photo instead", pending: pendingText == "Reading the document…" ? runner.pending : nil, reading: true) }
                        .buttonStyle(.secondary)
                        .disabled(runner.pending != nil)
                    Button { practice() } label: { Text("Use the practice bill") }.buttonStyle(.textAction).disabled(runner.pending != nil)
                        .accessibilityIdentifier("practice-bill")
                }
                status(runner.message)
                TalkToPerson()
            }
        } bar: {
            ActionBar {
                Button { pick(cameraOrLibrary(), "Reading the bill…") } label: {
                    Busy(label: unreadable == nil ? "Take photo" : "Take another photo", icon: AnyView(CameraIcon()), pending: pendingText == "Reading the bill…" ? runner.pending : nil, reading: true)
                }
                .buttonStyle(.primary).disabled(runner.pending != nil)
                if unreadable != nil {
                    Menu {
                        Button("Choose a photo") { pick(.photos, "Reading the document…") }
                        Button("Choose a file") { pick(.files, "Reading the document…") }
                    } label: { Busy(label: "Upload a PDF instead", pending: pendingText == "Reading the document…" ? runner.pending : nil) }
                        .buttonStyle(.textAction).disabled(runner.pending != nil)
                    Button { practice() } label: { Text("Use the practice bill") }.buttonStyle(.textAction).disabled(runner.pending != nil)
                        .accessibilityIdentifier("practice-bill")
                }
            }
        }
        .uploadSheets($source) { upload in
            guard let upload else { runner.message = Copy.failed; return }
            runner.run(app, pending: pendingText) { try await app.api.createCase(upload) }
        }
        .onChange(of: source) { _, s in if s == .photos || s == .files, pendingText.isEmpty { pendingText = "Reading the document…" } }
    }

    private func pick(_ s: UploadSource, _ text: String) {
        pendingText = text
        source = s
    }

    private func practice() {
        pendingText = ""
        runner.run(app, pending: "") { try await app.api.createCase(nil) }
    }
}

/// The dashed page guide with its two corner marks.
struct PhotoFrame: View {
    var body: some View {
        VStack(spacing: 12) {
            CameraIcon(size: 40)
            Text("Fit the whole page inside this box").small()
        }
        .foregroundStyle(Palette.ink)
        .padding(.vertical, 16).padding(.horizontal, 24)
        .frame(maxWidth: .infinity)
        .background(RoundedRectangle(cornerRadius: Radius.card).fill(LinearGradient(colors: [Palette.accent.opacity(0.08), Palette.accent.opacity(0.02)], startPoint: .top, endPoint: .bottom)))
        .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.accent.opacity(0.5), style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])))
        // small and close to the edge, so the marks stay clear of the caption in the short frame
        .overlay(alignment: .topLeading) { Corner().stroke(Palette.accent, style: StrokeStyle(lineWidth: 3, lineCap: .butt)).frame(width: 20, height: 20).padding(10) }
        .overlay(alignment: .bottomTrailing) { Corner().stroke(Palette.accent, style: StrokeStyle(lineWidth: 3)).frame(width: 20, height: 20).rotationEffect(.degrees(180)).padding(10) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Camera view with a page guide")
        .accessibilityAddTraits(.isImage)
    }

    struct Corner: Shape {
        func path(in r: CGRect) -> Path {
            Path { p in
                p.move(to: CGPoint(x: r.minX + 1.5, y: r.maxY)); p.addLine(to: CGPoint(x: r.minX + 1.5, y: r.minY + 8))
                p.addQuadCurve(to: CGPoint(x: r.minX + 8, y: r.minY + 1.5), control: CGPoint(x: r.minX + 1.5, y: r.minY + 1.5))
                p.addLine(to: CGPoint(x: r.maxX, y: r.minY + 1.5))
            }
        }
    }
}

// MARK: M02 Income

struct IncomeView: View {
    @Environment(AppModel.self) private var app
    let d: IncomeScreen
    let query: String
    @State private var income = ""
    @State private var household = ""
    @State private var loaded = false
    @State private var source: UploadSource?
    @State private var runner = ActionRunner()

    var body: some View {
        Shell {
            VStack(alignment: .leading, spacing: 0) {
                FlowRow(step: 2)
                Text("Your Income").h1().padding(.vertical, 4)
                if let e = d.error { Text(e).snapFont(.body, .sm).padding(.top, 4).modifier(HapticOnAppear(.error)) }
                FieldView(label: "\(d.firstName)\u{2019}s yearly household income, about", text: $income, help: "Social Security plus pension. A close guess is fine.", numeric: true)
                    .padding(.top, 4)
                Menu {
                    Button("Choose a photo") { source = .photos }
                    Button("Choose a file") { source = .files }
                } label: {
                    HStack(spacing: 14) {
                        DocumentGlyph().stroke(Palette.ink, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round)).frame(width: 32, height: 32)
                        VStack(alignment: .leading, spacing: 0) {
                            Text("Snap a document instead").snapFont(.body, .md, weight: 500)
                            Text("A tax form or benefit letter").small()
                        }
                        Spacer(minLength: 0)
                    }
                    .opacity(runner.pending == "Reading the document…" ? 0 : 1)
                    .overlay { if runner.pending == "Reading the document…" { Text("Reading the document…").snapFont(.body, .sm) } }
                }
                .buttonStyle(SnapButtonStyle(look: .compactTile))
                .padding(.top, 8)
                FieldView(label: "People in \(d.firstName)\u{2019}s home", text: $household, numeric: true).padding(.top, 4)
                Text("By continuing you let Kindred handle this bill for \(d.firstName) and prepare the letters. Nothing is sent until you tap Send.")
                    .small().padding(.top, 4)
                status(runner.message).padding(.top, 8)
                TalkToPerson(code: d.code).padding(.top, 16)
            }
            .padding(.horizontal, 24).padding(.bottom, 16)
        } bar: {
            ActionBar {
                Button {
                    runner.run(app, pending: "start") { try await app.api.act(d.id, "income", fields: ["income": income, "household": household], query: query) }
                } label: {
                    HStack(spacing: 10) {
                        Text("Start the case")
                        if runner.pending == "start" { ProgressView().tint(Palette.ink) }
                    }
                }
                .buttonStyle(.primary).disabled(runner.pending != nil)
            }
        }
        .toolbar {
            // the number pad has no return key: without this it cannot be closed to reach "Start the case"
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
            }
        }
        .onAppear {
            guard !loaded else { return }
            loaded = true
            income = d.income
            household = d.household
        }
        .uploadSheets($source) { upload in
            guard let upload else { runner.message = Copy.failed; return }
            runner.run(app, pending: "Reading the document…") { try await app.api.act(d.id, "income-document", upload: upload, query: query) }
        }
    }
}

// MARK: M03 Working, E02, E04, E05

struct WorkingView: View {
    @Environment(AppModel.self) private var app
    let w: WorkingScreen
    let reload: () async -> Void
    @State private var source: UploadSource?
    @State private var runner = ActionRunner()

    var body: some View {
        content
            .task(id: w) {
                if let next = w.next { app.open(next, replace: true); return }
                guard w.poll else { return }
                try? await Task.sleep(for: .milliseconds(1500))
                if !Task.isCancelled { await reload() }
            }
            .uploadSheets($source) { upload in
                guard let upload else { runner.message = Copy.failed; return }
                runner.run(app, pending: "Reading the notice and continuing…", reload: reload) { try await app.api.act(w.id, "notice", upload: upload) }
            }
    }

    private var feed: some View {
        VStack(spacing: 8) { ForEach(Array(w.steps.enumerated()), id: \.element.id) { i, s in StepRow(step: s).modifier(RiseOnce(index: i)) } }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Five steps")
    }

    @ViewBuilder private var notice: some View {
        if let e = w.error { Tray(text: e) }
    }

    @ViewBuilder private var billLine: some View {
        if let due = w.due {
            HStack(alignment: .firstTextBaseline) {
                RichText(rich: .text("Bill: ") + .mono(Money.usd(due.balanceCents)) + .text(" due \(due.dueShort)"))
                Spacer()
                Text(due.daysLeftText).small()
            }
        }
    }

    private var noticeButton: some View {
        Button { source = cameraOrLibrary() } label: {
            Busy(label: w.variant == .needs_notice ? "Photo of the notice" : "Photo of the paper notice", icon: AnyView(CameraIcon()), pending: runner.pending == "Reading the notice and continuing…" ? runner.pending : nil)
        }
        .buttonStyle(.primary).disabled(runner.pending != nil)
    }

    private func retryButton(_ label: String) -> some View {
        Button(label) { runner.run(app, pending: "retry", reload: reload) { try await app.api.act(w.id, "retry") } }
            .buttonStyle(.textAction).disabled(runner.pending != nil)
    }

    @ViewBuilder private var content: some View {
        switch w.variant {
        case .needs_notice:
            Shell {
                pad {
                    billLine
                    Text("To Check It, We Need Medicare\u{2019}s Notice.").h1()
                    notice
                    feed
                    RichText(rich: .text("Until we have it, we won\u{2019}t say whether ") + (w.balanceCents.map { .mono(Money.usd($0)) } ?? .text(""))
                        + .text(" is right. The notice comes by mail or from Medicare.gov."))
                    status(runner.message)
                    TalkToPerson(code: w.code)
                }
            } bar: {
                ActionBar { noticeButton; retryButton("Connect Medicare") }
            }
        case .connector_unavailable:
            Shell {
                pad {
                    billLine
                    Text("Medicare Isn\u{2019}t Responding Right Now.").h1()
                    notice
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Step 2, Medicare\u{2019}s notice: not available").snapFont(.body, .md, weight: 700)
                        Text("We try again when you ask.").small()
                    }
                    .padding(.horizontal, 16).padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.paper3))
                    feed
                    Text("This is on Medicare\u{2019}s side, not yours. Your progress is saved and the case picks up here. If you have the paper notice for this visit, take a photo and we continue now.").snapFont()
                    Text("Nothing has been sent. Nothing leaves without your OK.").small()
                    status(runner.message)
                    TalkToPerson(code: w.code)
                }
            } bar: {
                ActionBar { noticeButton; retryButton("Wait and try later") }
            }
        case .needs_review:
            Shell {
                pad {
                    Text("A Billing Specialist Is Checking This Bill.").h1()
                    Text("Waiting for a billing specialist").snapFont()
                    ForEach(w.review) { f in
                        VStack(alignment: .leading, spacing: 12) {
                            Text(f.explanation).snapFont()
                            ForEach(Array(f.evidence.enumerated()), id: \.offset) { _, e in Clipping(line: e.quote, source: .text(e.source)) }
                        }
                    }
                    Text("This can be correct. A billing specialist will look before we ask \(w.hospitalName) anything.").snapFont()
                    Text("Nothing has been sent. We\u{2019}ll tell you what they find, usually within 2 business days.").small()
                    TalkToPerson(code: w.code)
                }
            } bar: {
                ActionBar {
                    Button("Find your case") { app.open(w.caseHref) }.buttonStyle(.primary)
                }
            }
        case .working:
            Shell {
                pad {
                    Text("We\u{2019}re On It").h1()
                    Text("Nothing for you to do yet. This page updates on its own.").snapFont()
                    if w.readingBill { ReadingMarks() }
                    if let due = w.due {
                        DueAlert(text: .mono(Money.usd(due.balanceCents)) + .text(" due \(due.dueShort)"), note: "\(due.daysLeftText). Saved as \(w.code).")
                    }
                    feed
                    TalkToPerson(code: w.code)
                }
                .accessibilityElement(children: .contain)
                .onChange(of: w.current) { _, step in
                    if let step { AccessibilityNotification.Announcement("\(step.title). \(step.summary)").post() }
                }
            } bar: {
                // no bar at all without "Preview the result": an empty one would only take room
                if let href = w.resultHref {
                    ActionBar { Button("Preview the result") { app.open(href) }.buttonStyle(.textAction) }
                }
            }
        }
    }
}

// MARK: M04 Result and E03

struct ResultView: View {
    @Environment(AppModel.self) private var app
    let r: ResultScreen
    let query: String
    @State private var runner = ActionRunner()
    @State private var lettersOpen = false
    @Environment(\.accessibilityReduceMotion) private var reduce

    var body: some View {
        Shell {
            VStack(alignment: .leading, spacing: 12) {
                FlowRow(step: 3, ready: r.ready)
                VStack(alignment: .leading, spacing: 12) {
                    if let d = r.discrepancy { discrepancy(d) } else if let n = r.noDiscrepancy { noDiscrepancy(n) }
                    if let e = r.estimate {
                        MoneyBlock(cents: e.cents, kind: .estimated, note: e.note)
                            .padding(20)
                            .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass))
                            .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
                    }
                    if !r.letters.isEmpty {
                        Text("One tap sends \(r.letters.count == 1 ? "the letter" : "both letters") to \(r.hospitalName).").small()
                        Button { withAnimation(Motion.animation(Motion.settle, reduce: reduce, fade: true)) { lettersOpen.toggle() } } label: {
                            Text("Show the letters first").snapFont(.body, .md, weight: 500).underline().foregroundStyle(Palette.gold).frame(maxWidth: .infinity, minHeight: 48)
                        }
                        .buttonStyle(PlainPress())
                        .accessibilityValue(lettersOpen ? "Expanded" : "Collapsed")
                        .sensoryFeedback(.selection, trigger: lettersOpen)
                        if lettersOpen {
                            ForEach(r.letters) { a in
                                VStack(alignment: .leading, spacing: 8) {
                                    Text(a.title).h3()
                                    Text(a.draft).snapFont(.body, .sm).foregroundStyle(Palette.ink2).lineSpacing(4)
                                }
                                .padding(.horizontal, 16).padding(.vertical, 12).frame(maxWidth: .infinity, alignment: .leading)
                                .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass).shadow(color: Color(hex: 0x785014, opacity: 0.12), radius: 9, y: 4))
                                .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
                                .transition(Motion.appear(reduce: reduce))
                            }
                        }
                    } else {
                        Text("Nothing to send. The bill agrees with the notice.").snapFont()
                    }
                    if let due = r.dueShort {
                        DueAlert(text: .text("Bill due \(due).\(r.letters.isEmpty ? "" : " We ask \(r.hospitalName) to hold the account while they review.")"))
                    }
                    status(runner.message)
                }
                .modifier(RiseOnce(spring: Motion.reveal))
                .modifier(HapticOnAppear(.success))
                TalkToPerson(code: r.code)
            }
            .padding(.horizontal, 24).padding(.bottom, 8)
        } bar: {
            ActionBar {
                if !r.letters.isEmpty {
                    Button {
                        runner.run(app, pending: "send") { try await app.api.act(r.id, "send", query: query) }
                    } label: {
                        HStack(spacing: 10) {
                            Text(r.gapCents > 0 ? "Draft the letters and send" : "Check the help program")
                            if runner.pending == "send" { ProgressView().tint(Palette.ink) }
                        }
                    }
                    .buttonStyle(.primary).disabled(runner.pending != nil)
                    .accessibilityIdentifier("send")
                    DemoNotice()
                } else {
                    closeButton.buttonStyle(.primary)
                }
                if !r.letters.isEmpty && r.gapCents == 0 { closeButton.buttonStyle(.textAction) }
            }
        }
    }

    private var closeButton: some View {
        Button("Done for now") { runner.run(app, pending: "close") { try await app.api.act(r.id, "close") } }.disabled(runner.pending != nil)
    }

    @ViewBuilder private func discrepancy(_ d: ResultScreen.Discrepancy) -> some View {
        let gap = Money.usd(r.gapCents)
        Group {
            switch r.eligibility?.status {
            case "free": Text("\(r.firstName) May Qualify for Free Care").h1()
            case "discount": RichText(rich: .text("\(r.firstName) May Get ") + .accent("\(r.eligibility?.discountPercent ?? 0)% Off"), base: .display, size: .xxl, weight: 500)
            default: RichText(rich: .text("We Found ") + .figure(gap) + .text(" You May Not Owe"), base: .display, size: .xxl, weight: 500)
            }
        }
        .accessibilityAddTraits(.isHeader)
        RichText(rich: .text("And ") + .figure(gap) + .text(" of This Bill May Not Be \(r.firstName)\u{2019}s to Pay"), base: .display, size: .xl, weight: 500)
            .accessibilityAddTraits(.isHeader)
        VStack(spacing: 8) {
            Clipping(line: d.bill.line, amount: Money.usd(d.bill.amountCents), source: .text(d.bill.source), tone: .flag, pulse: r.marks.pulse, connect: r.marks.connect)
            Clipping(line: d.msn.line, amount: Money.usd(d.msn.amountCents), source: .text(d.msn.source), tone: .clear)
        }
    }

    @ViewBuilder private func noDiscrepancy(_ n: ResultScreen.NoDiscrepancy) -> some View {
        Text("This Bill Matches Medicare").h1()
        HStack(spacing: 8) {
            CheckGlyph().stroke(Palette.ink, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round)).frame(width: 24, height: 24)
            Text("\(n.matched) of \(n.lines) lines match").snapFont()
        }
        VStack(spacing: 8) {
            ForEach(n.matches, id: \.n) { m in
                Clipping(line: m.line, source: .text("Billed \(Money.usd(m.billedCents)). Medicare approved \(Money.usd(m.approvedCents)); your share ") + .figure(Money.usd(m.shareCents)) + .text("."))
            }
        }
        if let t = n.totals {
            RichText(rich: .text("Medicare says you may be billed ") + .figure(Money.usd(t.maxYouMayBeBilledCents)) + .text(". \(r.hospitalName) asks for ")
                + .figure(Money.usd(t.patientOwesCents)) + .text(". Nothing to dispute."))
        }
        if r.helpProgramLetter == true {
            Text("You may still qualify for \(r.hospitalName)\u{2019}s help program; we can prepare that application.").snapFont()
        }
    }
}

// MARK: M05 Done

struct DoneView: View {
    @Environment(AppModel.self) private var app
    let d: DoneScreen

    var body: some View {
        Shell {
            VStack(alignment: .leading, spacing: 12) {
                Text(d.answered ? "\(d.hospitalName) Answered" : "Done! You Will Hear Back in 2 to 4 Weeks").h1()
                VStack(spacing: 8) {
                    ForEach(Array(d.sent.enumerated()), id: \.element.id) { i, a in StepRow(step: Step(key: a.id, title: a.title, status: .done, summary: a.summary)).modifier(RiseOnce(index: i)) }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel("Sent: \(d.sent.count), with your OK")
                .modifier(HapticOnAppear(.success))
                DemoNotice()
                if d.answered {
                    RichText(rich: .text("Their letter arrived \(d.letterReceived ?? ""). Your case code: ") + .mono(d.code) + .text("."))
                } else {
                    RichText(rich: .text("We\u{2019}ll text you the moment \(d.hospitalName) answers. Your case code: ") + .mono(d.code) + .text("."))
                }
                if let e = d.estimate { MoneyBlock(cents: e.cents, kind: .estimated, label: "Possible", note: e.note) }
                if let due = d.dueShort {
                    DueAlert(text: .text("Bill due \(due). We asked \(d.hospitalName) to hold the account; the hold is asked for, not confirmed."))
                }
                TalkToPerson(code: d.code)
            }
            .padding(.horizontal, 24).padding(.bottom, 8)
        } bar: {
            ActionBar {
                if d.answered {
                    Button("See what they said") { app.open(d.resolvedHref) }.buttonStyle(.primary)
                    Button("Find your case") { app.open(d.caseHref) }.buttonStyle(.textAction)
                } else {
                    Button("Find your case") { app.open(d.caseHref) }.buttonStyle(.primary)
                }
            }
        }
    }
}

// MARK: M06 Resolved

struct ResolvedView: View {
    @Environment(AppModel.self) private var app
    let r: ResolvedScreen
    let query: String
    let reload: () async -> Void
    @State private var deleteOpen = false
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var runner = ActionRunner()

    var body: some View {
        Shell {
            VStack(alignment: .leading, spacing: 12) {
                Text(r.title).h1()
                if r.deleted { Text(r.deletedText).snapFont() }
                if let l = r.letter {
                    RichText(rich: .text("\(l.firstName) now owes ") + .mono(Money.usd(l.newBalanceCents)) + .text("."))
                    Clipping(line: l.line, amount: Money.usd(l.newBalanceCents), source: .text(l.source))
                }
                DemoNotice()
                if let m = r.money {
                    Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 8) {
                        GridRow {
                            MoneyBlock(cents: m.estimatedCents, kind: .estimated, label: "Possible")
                            if let c = m.confirmed {
                                MoneyBlock(cents: c.cents, kind: .confirmed, label: c.label, badge: c.badge)
                            } else {
                                Text("Waiting for the hospital\u{2019}s letter to be recorded").small().frame(maxHeight: .infinity, alignment: .bottom)
                            }
                        }
                        if let a = m.actualCents { GridRow { MoneyBlock(cents: a, kind: .actual).gridCellColumns(2) } }
                    }
                }
                if r.canDelete {
                    Button { withAnimation(Motion.animation(Motion.settle, reduce: reduce, fade: true)) { deleteOpen.toggle() } } label: { Text("Delete documents, findings and responses") }
                        .buttonStyle(.textAction)
                        .accessibilityValue(deleteOpen ? "Expanded" : "Collapsed")
                        .sensoryFeedback(.selection, trigger: deleteOpen)
                    if deleteOpen {
                        VStack(alignment: .leading, spacing: 12) {
                            Text(r.deleteText).snapFont(.body, .sm)
                            Text("It cannot be undone.").snapFont(.body, .sm)
                            Button {
                                runner.run(app, pending: "delete", reload: reload) { try await app.api.act(r.id, "delete", query: query) }
                            } label: {
                                Text("Delete them").snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink).frame(maxWidth: .infinity, minHeight: 56)
                                    .overlay(RoundedRectangle(cornerRadius: Radius.input).strokeBorder(Palette.ink))
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(PlainPress()).disabled(runner.pending != nil)
                        }
                        .padding(.horizontal, 16).padding(.vertical, 12)
                        .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.paper2))
                        .transition(Motion.appear(reduce: reduce))
                    }
                }
                status(runner.message)
                TalkToPerson(code: r.code)
            }
            .padding(.horizontal, 24).padding(.bottom, 8)
        } bar: {
            ActionBar {
                Button("Snap another bill") { app.open("/snap") }.buttonStyle(.primary)
            }
        }
    }
}

// MARK: Account and Find Your Case

/// Account's two reads: its newest case (/api/v1/account) and its profile (/api/v1/profile), as the web page reads both.
struct AccountPage: Equatable {
    let account: AccountScreen
    let profile: ProfileScreen
}

struct AccountView: View {
    @Environment(AppModel.self) private var app
    let query: String

    var body: some View {
        Loader(load: {
            async let account = app.api.account()
            async let profile = app.api.profile(query: query)
            switch (try await account, try await profile) {
            case (.value(let a), .value(let p)): return .value(AccountPage(account: a, profile: p))
            case (.next(let next), _), (_, .next(let next)): return .next(next)
            }
        }) { (page: AccountPage, _) in
            let a = page.account
            Shell {
                pad {
                    Text("Account").h1()
                    if let latest = a.latest {
                        CaseTileView(c: latest)
                    } else {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("No case yet.").snapFont()
                            Button("Snap a bill") { app.open("/snap") }.buttonStyle(.primary)
                        }
                        .padding(20)
                        .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass).shadow(color: Color(hex: 0x785014, opacity: 0.12), radius: 9, y: 4))
                        .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
                    }
                    Button("Find your case") { app.open("/resume") }.buttonStyle(.secondary)
                    ProfileSection(profile: page.profile)
                    TalkToPerson(code: a.latest?.code)
                }
            }
        }
    }
}

/// The web's Profile section: the session's email (read only), the name, Save, and the message the save left. The name is
/// shown as plain text (`Text(verbatim:)` and a text field), never as markup.
struct ProfileSection: View {
    @Environment(AppModel.self) private var app
    let profile: ProfileScreen
    @State private var name: String
    @State private var runner = ActionRunner()

    init(profile: ProfileScreen) {
        self.profile = profile
        _name = State(initialValue: profile.name ?? "")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Profile").h2()
            VStack(alignment: .leading, spacing: 8) {
                Text("Email").snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink)
                Text(verbatim: profile.email).snapFont().foregroundStyle(Palette.ink).accessibilityIdentifier("profile-email")
            }
            FieldView(label: "Your name", text: $name, words: true)
            Button("Save") { runner.run(app, pending: "save") { try await app.api.saveProfile(name: name) } }
                .buttonStyle(.secondary).disabled(runner.pending != nil)
            status(runner.message ?? profile.message)
        }
    }
}

struct ResumeView: View {
    @Environment(AppModel.self) private var app
    let query: String
    @State private var code = ""
    @State private var runner = ActionRunner()

    var body: some View {
        Loader(load: { try await app.api.resume(query: query) }) { (s: ResumeScreen, _) in
            Shell {
                pad {
                    Text("Find Your Case").h1()
                    ForEach(s.cases) { CaseTileView(c: $0) }
                    Text("Type the code from the top of your case, like SNAP-7K4M2D.").snapFont()
                    FieldView(label: "Case code", text: $code, placeholder: "SNAP-", characters: true)
                    if s.notFound { Text("No case has that code. Check the letters and try again.").snapFont(.body, .sm) }
                    status(runner.message)
                    TalkToPerson()
                }
            } bar: {
                ActionBar {
                    Button("Open my case") { runner.run(app, pending: "open") { try await app.api.resumeByCode(code) } }
                        .buttonStyle(.primary).disabled(runner.pending != nil)
                    Button("Start a new case instead") { app.open("/snap") }.buttonStyle(.textAction)
                }
            }
        }
    }
}
