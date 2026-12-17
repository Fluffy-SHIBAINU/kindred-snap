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
        // sign-in's two buttons, over whichever screen asked; the sign-in goes on once the choice has left the screen
        .sheet(isPresented: $app.choosingSignIn, onDismiss: { app.chooserClosed() }) { SignInChoice() }
    }

    @ViewBuilder private func screen(_ route: Route) -> some View {
        switch route {
        case .home: HomeView()
        case .snap(let unreadable): SnapView(unreadable: unreadable)
        // keyed on the query, so a save's answer (/account?profile=…) loads the screen again with its message
        case .account(let query): AccountView(query: query).id(query)
        case .resume(let query): ResumeView(query: query)
        case .picker(let fromBill, let query): PickerView(fromBill: fromBill, query: query)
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
        // Fast Scan. 4a has no loader of its own on the API: it reads the questions' loader, as the web's readyScreen reads the case
        case "questions": Loader(load: { try await app.api.screen(id, name, query: query) }) { (d: QuestionsScreen, _) in QuestionsView(q: d) }
        case "ready": Loader(load: { try await app.api.screen(id, "questions", query: "?cant=1") }) { (d: QuestionsScreen, reload) in ReadyView(q: d, reload: reload) }
        case "pay": Loader(load: { try await app.api.screen(id, name) }) { (d: PayScreen, reload) in PayView(p: d, reload: reload) }
        case "scan": Loader(load: { try await app.api.screen(id, name) }) { (d: ScanScreen, reload) in ScanAnswerView(s: d, reload: reload) }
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
                    if let text = page.profile.deleteText { DeleteAccountSection(text: text, provider: page.profile.provider == "apple" ? .apple : .google) }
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
            // empty for an Apple account that shared no address (the server never sends Apple's stand-in): no Email row
            if !profile.email.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Email").snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink)
                    Text(verbatim: profile.email).snapFont().foregroundStyle(Palette.ink).accessibilityIdentifier("profile-email")
                }
            }
            FieldView(label: "Your name", text: $name, words: true)
            Button("Save") { runner.run(app, pending: "save") { try await app.api.saveProfile(name: name) } }
                .buttonStyle(.secondary).disabled(runner.pending != nil)
            status(runner.message ?? profile.message)
        }
    }
}

/// "Delete my account" (App Store guideline 5.1.1(v)), built as the resolved screen's delete control: a text action that
/// opens the confirm step, which says what goes and what stays (the server's words), then the outlined button.
struct DeleteAccountSection: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduce
    let text: String
    var provider: Provider = .google
    @State private var open = false
    @State private var pending = false
    @State private var message: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button { withAnimation(Motion.animation(Motion.settle, reduce: reduce, fade: true)) { open.toggle() } } label: { Text("Delete my account") }
                .buttonStyle(.textAction)
                .accessibilityValue(open ? "Expanded" : "Collapsed")
                .sensoryFeedback(.selection, trigger: open)
            if open {
                VStack(alignment: .leading, spacing: 12) {
                    Text(text).snapFont(.body, .sm)
                    Text("It cannot be undone.").snapFont(.body, .sm)
                    Button {
                        pending = true
                        message = nil
                        Task {
                            message = await app.deleteAccount(provider: provider)
                            pending = false
                        }
                    } label: {
                        Text("Delete my account").snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink).frame(maxWidth: .infinity, minHeight: 56)
                            .overlay(RoundedRectangle(cornerRadius: Radius.input).strokeBorder(Palette.ink))
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(PlainPress()).disabled(pending)
                    .accessibilityIdentifier("delete-account")
                }
                .padding(.horizontal, 16).padding(.vertical, 12)
                .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.paper2))
                .transition(Motion.appear(reduce: reduce))
            }
            status(message)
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

// MARK: Fast Scan: 2 Picker, 3 Questions, 4a and 5a, 6a to 6g

/// Where a Fast Scan call's answer leads, shared by the questions (Medicaid or QMB) and 4a, so both go where the web's do.
enum ScanStep: Equatable {
    /// The answer screen (or any other screen the server names): opened as a new screen, as the web's redirect after a POST.
    case open(String)
    /// An answer was wrong (`/case/<id>/questions?error=<key>`): its line goes next to its question on the live form.
    case rejected(String)
    /// The switch went off between two taps (404): Home, read again.
    case gone
    /// 409 payment_needed: the case has no scan to run on (the free one went to another case meanwhile). 4a again, read
    /// from the server, which now shows the form that applies (4b), as the web's runFromReady redirects to /ready.
    case payStep
    /// The session ended: sign in, then stay here.
    case signedOut
    /// Offline or anything else: a status line, and the person stays where they are.
    case failed(String)

    static func of(next: String?, caseId: String) -> ScanStep {
        guard let next else { return .open("/case/\(caseId)/scan") }
        if case .caseScreen(let id, "questions", let query) = Route.parse(next), id == caseId {
            let key = URLComponents(string: "/x\(query)")?.queryItems?.first { $0.name == "error" }?.value
            return .rejected(key ?? "answers")
        }
        return .open(next)
    }

    static func of(error: Error) -> ScanStep {
        switch error as? APIError {
        case .notFound: .gone
        case .conflict: .payStep
        case .unauthenticated: .signedOut
        case .offline: .failed(Copy.offline)
        default: .failed(Copy.failed)
        }
    }
}

/// Runs a Fast Scan POST and follows its ScanStep. `rejected` hands the key back to the screen that asked.
@MainActor
@Observable
final class ScanRunner {
    var pending = false
    var message: String?

    func run(_ app: AppModel, caseId: String, _ call: @escaping () async throws -> String?, rejected: @escaping (String) -> Void, payStep: (() async -> Void)? = nil) {
        guard !pending else { return }
        pending = true
        message = nil
        let from = app.path.last
        Task {
            let step: ScanStep
            do { step = ScanStep.of(next: try await call(), caseId: caseId) } catch { step = ScanStep.of(error: error) }
            pending = false
            // swiped back while it ran: the answer belongs to a screen the reader has left
            guard app.path.last == from else { return }
            switch step {
            case .open(let next): app.open(next)
            case .rejected(let key): rejected(key)
            case .gone: app.fastScanGone()
            case .payStep: if let payStep { await payStep() } else { app.open("/case/\(caseId)/ready") }
            case .signedOut: app.noteSignedOut(); await app.signIn()
            case .failed(let m): message = m
            }
        }
    }
}

/// 4b's "Continue to payment": the purchase through Apple, inside the app (Purchases.buy). After the server recorded it,
/// the case's pay screen runs the scan (5a), replacing 4b as the web's return page replaces it. Closing Apple's sheet
/// says nothing; a purchase waiting for approval, one that failed, or one the server has not confirmed yet says so here.
/// When no purchase can start, the screen is read again from the server (`fallback`); with the switch gone, Home.
@MainActor
@Observable
final class BuyRunner {
    var pending = false
    var message: String?

    func start(_ app: AppModel, caseId: String, answers: ScanForm?, rejected: @escaping (String) -> Void = { _ in }, fallback: @escaping () async -> Void) {
        guard !pending else { return }
        pending = true
        message = nil
        let from = app.path.last
        Task {
            defer { pending = false }
            let step = await app.purchases.buy(caseId: caseId, answers: answers)
            // swiped back while it ran: the answer belongs to a screen the reader has left (a recorded payment is safe on the server)
            guard app.path.last == from else { return }
            switch step {
            case .paid(let id): app.open("/case/\(id)/pay", replace: true)
            case .scan(.open(let next)): app.open(next)
            case .scan(.rejected(let key)): rejected(key)
            case .scan(.gone), .gone: app.fastScanGone()
            case .scan(.signedOut), .signedOut: app.noteSignedOut(); await app.signIn()
            case .scan(.failed(let m)), .say(let m): message = m
            case .scan(.payStep), .fallback: await fallback()
            case .stay: break
            }
        }
    }
}

// MARK: 2 Hospital picker

struct PickerView: View {
    @Environment(AppModel.self) private var app
    let fromBill: Bool
    let query: String

    var body: some View {
        Loader(load: { .value(try await app.api.hospitals(query: query)) }) { (p: PickerScreen, _) in
            PickerContent(fromBill: fromBill, first: p)
        }
    }
}

/// Mock 2: search by name or city, then a hospital. A usable one starts the case and opens its questions; one Snap may not
/// answer from is refused here, before any question or case (plan §1.3): 6f takes the list's place and VoiceOver moves to
/// its title. The list follows the typing after 250 ms, as the web's does.
struct PickerContent: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduce
    let fromBill: Bool
    let first: PickerScreen
    @State private var text = ""
    @State private var shown: PickerScreen?
    @State private var refusal: (refused: PickerRefusal, ccn: String)?
    @State private var pendingCcn: String?
    @State private var message: String?
    @FocusState private var searchFocused: Bool

    var body: some View {
        Group {
            if let r = refusal, let answer = r.refused.answer, let lines = try? FastScanLines.lines(answer, hospital: r.refused.hospitalName, blanks: .empty) {
                refused(lines, key: answer.key, ccn: r.ccn)
            } else {
                list
            }
        }
        .onAppear { if shown == nil { shown = first; text = first.query } }
    }

    private var results: PickerScreen { shown ?? first }

    private var list: some View {
        Shell {
            pad {
                FlowRow(step: 1)
                Text(FastScanText.pickerTitle).h1().padding(.vertical, 4)
                if fromBill { Text(FastScanText.pickerFromBill).snapFont(.body, .lg) }
                search
                let searched = !text.trimmingCharacters(in: .whitespaces).isEmpty && text == results.query
                VStack(spacing: 8) {
                    if searched && results.hospitals.isEmpty {
                        Text(FastScanText.pickerNoMatch).snapFont().frame(maxWidth: .infinity, alignment: .leading).transition(Motion.appear(reduce: reduce))
                    }
                    ForEach(Array(results.hospitals.enumerated()), id: \.element.id) { i, h in
                        Button { pick(h.ccn) } label: {
                            HStack(spacing: 12) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(h.name).snapFont(.body, .md, weight: 500)
                                    Text("\(h.city), \(h.state)").small()
                                }
                                Spacer(minLength: 0)
                                if pendingCcn == h.ccn { ProgressView().tint(Palette.ink) }
                            }
                        }
                        .buttonStyle(SnapButtonStyle(look: .compactTile))
                        .disabled(pendingCcn != nil)
                        .modifier(RiseOnce(index: i))
                    }
                }
                .animation(Motion.animation(Motion.settle, reduce: reduce, fade: true), value: results)
                status(message)
                TalkToPerson()
            }
        }
        .task(id: text) { await search(text) }
    }

    private var search: some View {
        HStack(spacing: 12) {
            SearchGlyph().stroke(Palette.muted, style: StrokeStyle(lineWidth: 2, lineCap: .round)).frame(width: 20, height: 20).accessibilityHidden(true)
            TextField(FastScanText.pickerSearch, text: $text)
                .snapFont()
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .focused($searchFocused)
                .accessibilityLabel(FastScanText.pickerSearch)
        }
        .foregroundStyle(Palette.ink)
        .padding(.horizontal, 16)
        .frame(minHeight: 56)
        .background(RoundedRectangle(cornerRadius: Radius.input).fill(Palette.glass))
        .overlay(RoundedRectangle(cornerRadius: Radius.input).strokeBorder(searchFocused ? Palette.gold : Palette.rule))
    }

    private func refused(_ lines: FastScanLines, key: String, ccn: String) -> some View {
        Shell {
            pad {
                FlowRow(step: 1)
                FastScanAnswerView(lines: lines, hospitalName: refusal?.refused.hospitalName ?? "", quotes: [])
                status(message)
                TalkToPerson()
            }
        } bar: {
            ActionBar {
                if key == "unreachable" {
                    Button { pick(ccn) } label: { Busy(label: FastScanText.tryAgain, pending: pendingCcn == nil ? nil : FastScanText.tryAgain) }
                        .buttonStyle(.primary).disabled(pendingCcn != nil)
                    Button(FastScanText.pickAnother) { another() }.buttonStyle(.textAction)
                } else {
                    Button(FastScanText.pickAnother) { another() }.buttonStyle(.primary)
                    Button(FastScanText.doneForNow) { app.goHome() }.buttonStyle(.textAction)
                }
            }
        }
    }

    private func another() {
        withAnimation(Motion.animation(Motion.settle, reduce: reduce, fade: true)) { refusal = nil }
        message = nil
        searchFocused = true
    }

    /// The list for what is typed, 250 ms after the last key. A failed search keeps the list it had and says why.
    private func search(_ q: String) async {
        let q = q.trimmingCharacters(in: .whitespacesAndNewlines)
        guard q != results.query else { return }
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        do {
            let found = try await app.api.hospitals(query: q)
            guard !Task.isCancelled else { return }
            message = nil
            shown = found
        } catch {
            switch ScanStep.of(error: error) {
            case .gone: app.fastScanGone()
            case .signedOut: app.noteSignedOut(); await app.signIn()
            case .failed(let m): message = m
            default: break
            }
        }
    }

    private func pick(_ ccn: String) {
        guard pendingCcn == nil else { return }
        pendingCcn = ccn
        message = nil
        let from = app.path.last
        Task {
            defer { pendingCcn = nil }
            do {
                let r = try await app.api.pick(ccn: ccn)
                guard app.path.last == from else { return }
                switch r {
                case .next(let next): app.open(next)
                case .refused(let refused):
                    // a refusal the app has no approved words for is never shown with a hole in it
                    guard let a = refused.answer, (try? FastScanLines.lines(a, hospital: refused.hospitalName, blanks: .empty)) != nil else { message = Copy.failed; return }
                    withAnimation(Motion.animation(Motion.reveal, reduce: reduce, fade: true)) { refusal = (refused, ccn) }
                }
            } catch {
                switch ScanStep.of(error: error) {
                case .gone: app.fastScanGone()
                case .signedOut: app.noteSignedOut(); await app.signIn()
                case .failed(let m): message = m
                default: break
                }
            }
        }
    }
}

// MARK: 3 Questions

/// Mock 3, about the patient. "Continue" checks the answers as the server will; a wrong one gets its line next to its
/// question (W30 to W34), or above them all when no question owns it (W35), and everything typed stays. Medicaid or QMB
/// answers 6g at once, as on the web; any other answers go to 4a.
struct QuestionsView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduce
    let q: QuestionsScreen
    @State private var form = ScanForm()
    @State private var errorKey: String?
    @State private var loaded = false
    @State private var runner = ScanRunner()
    @ScaledMetric(relativeTo: .body) private var chevron: CGFloat = 20

    private static let insurance = [("yes", FastScanText.insuranceYes), ("no", FastScanText.insuranceNo), ("not_sure", FastScanText.insuranceNotSure)]
    private static let programs = [("medicaid", FastScanText.programMedicaid), ("qmb", FastScanText.programQMB), ("snap", FastScanText.programSNAP), ("none", FastScanText.programNone)]

    var body: some View {
        ScrollViewReader { scroll in
            Shell {
                VStack(alignment: .leading, spacing: 16) {
                    FlowRow(step: 2)
                    Text(FastScanText.questionsTitle).h1().padding(.vertical, 4)
                    if errorKey == "answers" { errorLine("answers").id("answers") }
                    FieldView(label: FastScanText.household, text: $form.household, numeric: true, error: err("household")).id("household")
                    FieldView(label: FastScanText.income, text: $form.income, help: FastScanText.incomeHelp, numeric: true, error: err("income")).id("income")
                    statePicker.id("state")
                    choiceGroup(FastScanText.insurance, error: err("insurance")) {
                        FlowLayout(spacing: 8) {
                            ForEach(Self.insurance, id: \.0) { value, label in
                                ChoicePill(label: label, selected: form.insurance == value, round: true) { form.insurance = value }
                            }
                        }
                    }
                    .id("insurance")
                    choiceGroup(FastScanText.programs, error: nil) {
                        VStack(spacing: 8) {
                            ForEach(Self.programs, id: \.0) { value, label in
                                ChoicePill(label: label, selected: form.programs.contains(value), round: false) {
                                    if form.programs.contains(value) { form.programs.remove(value) } else { form.programs.insert(value) }
                                }
                            }
                        }
                    }
                    FieldView(label: FastScanText.balance, text: $form.balance, help: FastScanText.balanceHelp, numeric: true, decimal: true, error: err("balance")).id("balance")
                    status(runner.message)
                    TalkToPerson(code: q.code)
                }
                .padding(.horizontal, 24).padding(.bottom, 16)
                .animation(Motion.animation(Motion.base, reduce: reduce, fade: true), value: errorKey)
            } bar: {
                ActionBar {
                    Button { proceed(scroll) } label: {
                        HStack(spacing: 10) {
                            Text(FastScanText.questionsContinue)
                            if runner.pending { ProgressView().tint(Palette.ink) }
                        }
                    }
                    .buttonStyle(.primary).disabled(runner.pending)
                }
            }
            .onChange(of: app.scanRejections[q.id]) { _, key in
                // 4a's scan came back with a wrong answer: its line, here, with what was typed
                guard let key else { return }
                app.scanRejections[q.id] = nil
                show(key, scroll)
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
            }
        }
        .onAppear {
            if !loaded {
                loaded = true
                form = app.scanDrafts[q.id] ?? Self.form(from: q)
                errorKey = q.errorKey.map { FastScanText.questionErrors[$0] == nil ? "answers" : $0 }
            }
            if let key = app.scanRejections.removeValue(forKey: q.id) { errorKey = FastScanText.questionErrors[key] == nil ? "answers" : key }
        }
    }

    /// The case's kept answers, as the web's form opens with them; "None of these" shows ticked once answers were kept with no program.
    nonisolated static func form(from q: QuestionsScreen) -> ScanForm {
        ScanForm(household: q.household, income: q.income, state: q.homeState ?? "", insurance: q.insurance ?? "",
                 programs: Set(q.programs).union(q.income.isEmpty || !q.programs.isEmpty ? [] : ["none"]), balance: q.balance)
    }

    private func err(_ key: String) -> String? { errorKey == key ? FastScanText.questionError(key) : nil }

    private func errorLine(_ key: String) -> some View {
        Text(FastScanText.questionError(key)).snapFont(.body, .sm, weight: 500).foregroundStyle(Palette.gold)
            .frame(maxWidth: .infinity, alignment: .leading)
            .transition(Motion.appear(reduce: reduce))
            .modifier(HapticOnAppear(.error))
    }

    private var statePicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(FastScanText.state).snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink).accessibilityHidden(true)
            Menu {
                Picker(FastScanText.state, selection: $form.state) {
                    ForEach(USStates.sorted, id: \.code) { Text($0.name).tag($0.code) }
                }
            } label: {
                HStack {
                    Text(USStates.names[form.state] ?? " ").snapFont().foregroundStyle(Palette.ink)
                    Spacer()
                    ChevronGlyph().stroke(Palette.gold, style: .icon).frame(width: chevron, height: chevron)
                }
                .padding(.horizontal, 16)
                .frame(maxWidth: .infinity, minHeight: 56)
                .background(RoundedRectangle(cornerRadius: Radius.input).fill(Palette.glass))
                .overlay(RoundedRectangle(cornerRadius: Radius.input).strokeBorder(err("state") == nil ? Palette.rule : Palette.gold))
                .contentShape(Rectangle())
            }
            .accessibilityLabel(FastScanText.state)
            .accessibilityValue(USStates.names[form.state] ?? "")
            .accessibilityHint(err("state") ?? "")
            if err("state") != nil { errorLine("state") }
        }
    }

    private func choiceGroup(_ legend: String, error: String?, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(legend).snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink).accessibilityAddTraits(.isHeader)
            content()
            if let error { Text(error).snapFont(.body, .sm, weight: 500).foregroundStyle(Palette.gold).transition(Motion.appear(reduce: reduce)).modifier(HapticOnAppear(.error)) }
        }
    }

    /// The line for a wrong answer, next to its question; VoiceOver reads the question with it, and the page scrolls to it.
    private func show(_ key: String, _ scroll: ScrollViewProxy) {
        let key = FastScanText.questionErrors[key] == nil ? "answers" : key
        errorKey = key
        withAnimation(Motion.animation(Motion.settle, reduce: reduce)) { scroll.scrollTo(key, anchor: .top) }
        let label = ["household": FastScanText.household, "income": FastScanText.income, "state": FastScanText.state,
                     "insurance": FastScanText.insurance, "balance": FastScanText.balance][key]
        AccessibilityNotification.Announcement([label, FastScanText.questionError(key)].compactMap { $0 }.joined(separator: ". ")).post()
    }

    private func proceed(_ scroll: ScrollViewProxy) {
        if let key = form.problem() { show(key, scroll); return }
        errorKey = nil
        app.scanDrafts[q.id] = form
        if form.federal {
            runner.run(app, caseId: q.id, { try await app.api.runScan(q.id, form) }) { show($0, scroll) }
        } else {
            app.open("/case/\(q.id)/ready")
        }
    }
}

/// A choice drawn as a pill: the whole pill is the 56pt target, a chosen one fills (the questions' radios and boxes).
struct ChoicePill: View {
    let label: String
    let selected: Bool
    let round: Bool
    let action: () -> Void
    @Environment(\.dynamicTypeSize) private var type
    // the circle and the box grow with the text, as the label does
    @ScaledMetric(relativeTo: .body) private var mark: CGFloat = 20

    var body: some View {
        Button(action: action) {
            // at the accessibility sizes a box sits above its label, so the label has the row's whole width
            let stack = !round && type.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 12))
            stack {
                ZStack {
                    if round {
                        Circle().strokeBorder(selected ? Palette.gold : Palette.ink2, lineWidth: 1.5)
                        if selected { Circle().fill(Palette.gold).padding(mark / 4) }
                    } else {
                        RoundedRectangle(cornerRadius: 4).strokeBorder(selected ? Palette.gold : Palette.ink2, lineWidth: 1.5)
                        if selected {
                            RoundedRectangle(cornerRadius: 4).fill(Palette.gold)
                            CheckGlyph().stroke(.white, style: .icon).padding(mark / 10)
                        }
                    }
                }
                .frame(width: mark, height: mark)
                Text(label).snapFont(.body, .md, weight: 500).foregroundStyle(Palette.ink).multilineTextAlignment(.leading)
            }
            .frame(maxWidth: round ? nil : .infinity, alignment: .leading)
            .padding(.horizontal, 20).padding(.vertical, 10)
            .frame(minHeight: 56)
            .background(Group {
                if round { Capsule().fill(selected ? Palette.accentSoft : Palette.glass) } else { RoundedRectangle(cornerRadius: Radius.card).fill(selected ? Palette.accentSoft : Palette.glass) }
            })
            .overlay(Group {
                if round { Capsule().strokeBorder(selected ? Palette.gold : Palette.rule) } else { RoundedRectangle(cornerRadius: Radius.card).strokeBorder(selected ? Palette.gold : Palette.rule) }
            })
            .contentShape(Rectangle())
        }
        .buttonStyle(PlainPress())
        .accessibilityAddTraits(selected ? .isSelected : [])
        .sensoryFeedback(.selection, trigger: selected)
    }
}

/// Lays its children in rows, wrapping as the web's flex-wrap does (the insurance pills).
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = rows(proposal.width ?? .infinity, subviews)
        let width = rows.map { $0.width }.max() ?? 0
        let height = rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(rows.count - 1, 0))
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(bounds.width, subviews) {
            var x = bounds.minX
            for i in row.items {
                let size = subviews[i].sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
                subviews[i].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: min(size.width, bounds.width), height: size.height))
                x += min(size.width, bounds.width) + spacing
            }
            y += row.height + spacing
        }
    }

    private func rows(_ width: CGFloat, _ subviews: Subviews) -> [(items: [Int], width: CGFloat, height: CGFloat)] {
        var rows: [(items: [Int], width: CGFloat, height: CGFloat)] = []
        for (i, v) in subviews.enumerated() {
            let size = v.sizeThatFits(ProposedViewSize(width: width, height: nil))
            let w = min(size.width, width)
            if let last = rows.last, last.width + spacing + w <= width {
                rows[rows.count - 1] = (last.items + [i], last.width + spacing + w, max(last.height, size.height))
            } else {
                rows.append(([i], w, size.height))
            }
        }
        return rows
    }
}

// MARK: 4a and 4b Before running, then 5a while it runs

/// Which form of 4a, or 4b, the server's `before` key names (scan.ts beforeRun), as the web's ready page draws it.
enum ReadyForm: Equatable {
    /// "Free" (`free`, `rerun`, and anything this build does not know)
    case free
    /// "Free" and "Your first scan is free."
    case firstFree
    /// No price, and "You already paid for a scan." "This one uses it.": the button runs the scan
    case paidUnused
    /// 4b: "$0.99" and "Continue to payment"
    case pay
    /// A refunded or disputed scan allows no re-run: the stored answer, as the web's readyScreen redirects
    case noRerun

    static func of(_ before: String?) -> ReadyForm {
        switch before {
        case "free_first": .firstFree
        case "paid_unused": .paidUnused
        case "pay": .pay
        case "no_rerun": .noRerun
        default: .free
        }
    }
}

/// Mock 4a: "Free", with "Your first scan is free." when the account's free scan is the one this run uses; with no
/// price and the two paid-unused lines when the account holds a paid scan not used yet; or 4b when the next scan is paid
/// for. The answers are the ones typed (kept in memory), else the ones the case keeps; with neither, the questions, as
/// the web's readyScreen redirects. "Run Fast Scan" sends them with the scan; while it runs the screen is 5a in its free
/// form, without "Paid $0.99.". A 409 payment_needed reads the screen again: the server's `before` then says 4b.
struct ReadyView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduce
    let q: QuestionsScreen
    var reload: () async -> Void = {}
    @State private var runner = ScanRunner()
    @State private var buyer = BuyRunner()
    @State private var retrying = false

    var body: some View {
        Group {
            if let form = app.scanDrafts[q.id] ?? Self.kept(q) {
                let shape = ReadyForm.of(q.before)
                if shape == .noRerun {
                    Color.clear.onAppear { app.open("/case/\(q.id)/scan", replace: true) }
                } else if runner.pending {
                    RunningView(hospitalName: q.hospitalName, code: q.code).transition(Motion.appear(reduce: reduce))
                } else if let refusal = Self.refusal(q) {
                    cantCheck(refusal.lines, actions: refusal.actions)
                } else if shape == .pay {
                    payFor(form)
                } else {
                    ready(form, shape)
                }
            } else {
                Color.clear.onAppear { app.open("/case/\(q.id)/questions", replace: true) }
            }
        }
        .animation(Motion.animation(Motion.settle, reduce: reduce, fade: true), value: runner.pending)
    }

    /// The answers the case keeps, when it has them all (the server keeps them with each scan).
    nonisolated static func kept(_ q: QuestionsScreen) -> ScanForm? {
        guard let state = q.homeState, let insurance = q.insurance, !q.income.isEmpty else { return nil }
        return ScanForm(household: q.household, income: q.income, state: state, insurance: insurance, programs: Set(q.programs.isEmpty ? ["none"] : q.programs), balance: q.balance)
    }

    /// The Fast Scan card: its name, and the price or "Free" (none when a paid scan is unused). Side by side as on the
    /// web; when the two do not fit on one line (the largest text sizes), the price goes under the name, so neither breaks.
    private func card(_ price: String?) -> some View {
        let name = Text(FastScanText.readyProduct).h2()
        let tag = price.map { Text($0).snapFont(.display, .xl, weight: 500).foregroundStyle(Palette.gold) }
        return ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline) { name; Spacer(); tag }
            VStack(alignment: .leading, spacing: 4) { name; tag }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20).padding(.vertical, 16)
        .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass).shadow(color: Color(hex: 0x785014, opacity: 0.12), radius: 9, y: 4))
        .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
        .accessibilityElement(children: .combine)
    }

    private func ready(_ form: ScanForm, _ shape: ReadyForm) -> some View {
        Shell {
            pad {
                FlowRow(step: 2)
                Text(FastScanText.readyTitle).h1().padding(.vertical, 4)
                card(shape == .paidUnused ? nil : FastScanText.readyFree)
                if shape == .firstFree { Text(FastScanText.firstFree).snapFont(.body, .lg) }
                if shape == .paidUnused {
                    Text(FastScanText.alreadyPaid).snapFont(.body, .lg)
                    Text(FastScanText.thisOneUsesIt).snapFont(.body, .lg)
                }
                Text(FastScanText.readyBody(q.hospitalName)).snapFont(.body, .lg)
                status(runner.message)
                TalkToPerson(code: q.code)
            }
        } bar: {
            ActionBar {
                Button(FastScanText.readyRun) { run(form) }.buttonStyle(.primary).disabled(runner.pending)
                Button(FastScanText.readyChange) { app.open("/case/\(q.id)/questions") }.buttonStyle(.textAction)
            }
        }
    }

    /// Mock 4b in the app: the price Apple gives for this storefront (Product.displayPrice), the line on paying through
    /// the App Store, and "Continue to payment", which opens Apple's purchase sheet. While the price loads the button
    /// waits; when the product cannot be loaded there is no button, and the screen says so.
    private func payFor(_ form: ScanForm) -> some View {
        let purchases = app.purchases
        return Shell {
            pad {
                FlowRow(step: 2)
                Text(FastScanText.readyTitle).h1().padding(.vertical, 4)
                card(purchases.price)
                Text(purchases.priceFailed ? BuyText.unavailable : BuyText.payThroughApple).snapFont(.body, .lg)
                status(buyer.message)
                TalkToPerson(code: q.code)
            }
        } bar: {
            ActionBar {
                if !purchases.priceFailed {
                    Button(FastScanText.continueToPayment) {
                        buyer.start(app, caseId: q.id, answers: form, rejected: rejected, fallback: reload)
                    }
                    .buttonStyle(.primary).disabled(buyer.pending || purchases.price == nil)
                }
                Button(FastScanText.readyChange) { app.open("/case/\(q.id)/questions") }.buttonStyle(.textAction)
            }
        }
        .task { await purchases.loadPrice() }
    }

    /// 4b's place while the hospital cannot be checked (the server's `cant`): the picker's answer (6f, W19, W18) and the
    /// answer page's buttons, as the web's /ready. Nil, so 4b as before: no `cant` (an older server), not 4b, or an answer
    /// the app has no approved words for (never a line with a hole in it).
    nonisolated static func refusal(_ q: QuestionsScreen) -> (lines: FastScanLines, actions: [ScanAnswerView.BarAction])? {
        guard ReadyForm.of(q.before) == .pay, let cant = q.cant, let lines = try? FastScanLines.lines(cant.answer, hospital: q.hospitalName, blanks: .empty) else { return nil }
        return (lines, ScanAnswerView.actions(cant.answer.key, caseId: q.id))
    }

    /// "Try again" reads the hospital again here, in place (no second ready screen); 4b comes back when it can be checked.
    private func cantCheck(_ lines: FastScanLines, actions: [ScanAnswerView.BarAction]) -> some View {
        Shell {
            pad {
                FlowRow(step: 2)
                FastScanAnswerView(lines: lines, hospitalName: q.hospitalName, quotes: [])
                TalkToPerson(code: q.code)
            }
        } bar: {
            ActionBar {
                ForEach(actions, id: \.label) { a in
                    if a.path == "/case/\(q.id)/ready" {
                        Button { Task { retrying = true; await reload(); retrying = false } } label: { Busy(label: a.label, pending: retrying ? a.label : nil) }
                            .buttonStyle(.primary).disabled(retrying)
                    } else {
                        Button(a.label) { a.path == "/" ? app.goHome() : app.open(a.path) }.buttonStyle(a.primary ? .primary : .textAction)
                    }
                }
            }
        }
    }

    private func run(_ form: ScanForm) {
        runner.run(app, caseId: q.id, { try await app.api.runScan(q.id, form) }, rejected: rejected, payStep: reload)
    }

    /// A wrong answer goes back to the questions, where its line shows with what was typed.
    private func rejected(_ key: String) {
        app.scanRejections[q.id] = key
        let below = app.path.dropLast().last
        if case .caseScreen(let id, "questions", _) = below, id == q.id { app.back() } else { app.open("/case/\(q.id)/questions", replace: true) }
    }
}

/// Mock 5a: "We're On It" and the progress feed while the scan runs. The rows light in turn while the answer is on its
/// way (650 ms each, as the web's); under Reduce Motion they change without moving. After a payment (the pay screen),
/// "Paid $0.99." with the amount the server recorded, and "Next" to the answer, which the screen also goes to by itself once
/// the feed has lit (as the web's PaidRunning: three steps and 300 ms); leaving the screen stops that.
struct RunningView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.screenRoute) private var route
    let hospitalName: String
    let code: String
    var paidCents: Int? = nil
    var next: String? = nil
    @State private var active = 0
    @AccessibilityFocusState private var headingFocused: Bool

    var body: some View {
        let titles = [FastScanText.runningReading(hospitalName), FastScanText.runningIncome, FastScanText.runningWriting]
        Shell {
            pad {
                FlowRow(step: 3)
                Text(FastScanText.runningTitle).h1().padding(.vertical, 4).accessibilityFocused($headingFocused)
                if let paidCents { RichText(rich: .text("\(FastScanText.paid) ") + .mono(Money.usd(paidCents)) + .text(".")) }
                VStack(spacing: 8) {
                    ForEach(Array(titles.enumerated()), id: \.offset) { i, title in
                        StepRow(step: Step(key: String(i), title: title, status: i < active ? .done : i == active ? .active : .waiting, summary: ""))
                            .modifier(RiseOnce(index: i))
                    }
                }
                .accessibilityElement(children: .contain)
                Text(FastScanText.runningNote).small()
                TalkToPerson(code: code)
            }
        } bar: {
            // "Next" is a link on the web (a new screen); only the move by itself replaces 5a, as the web's router.replace
            if let next { ActionBar { Button(FastScanText.next) { app.open(next) }.buttonStyle(.textAction) } }
        }
        .task {
            headingFocused = true
            while active < titles.count - 1 {
                try? await Task.sleep(for: .milliseconds(650))
                if Task.isCancelled { return }
                active += 1
                AccessibilityNotification.Announcement(titles[active]).post()
            }
        }
        .task(id: next) {
            guard let next else { return }
            try? await Task.sleep(for: .milliseconds(650 * 3 + 300))
            // only while 5a is the screen on top: a swipe back just before the move must not replace another screen
            if Task.isCancelled || app.path.last != route { return }
            app.open(next, replace: true)
        }
    }
}

// MARK: 5a, 5b, 5c After the payment page

/// The pay screen (GET /api/v1/cases/<id>/pay), opened once the server recorded the Apple purchase: 5a paid, the scan
/// ran (the feed, then the answer). 5b and 5c come only from a checkout started on the web: 5b cancelled, nothing was
/// charged ("Try again" goes to 4b, where the app buys through Apple; "Done for now" goes Home); 5c still confirming,
/// read again every 1.5 s while the screen shows (as the web's Poller), and never past leaving it.
/// A step this build does not know makes no payment claim: the case's own screen is read from the server again.
struct PayView: View {
    @Environment(AppModel.self) private var app
    let p: PayScreen
    var reload: () async -> Void = {}

    /// The form a pay step draws; `unknown` for a step a newer server may answer.
    enum Shape: Equatable {
        case paid, cancelled, confirming, unknown
        init(_ step: String) {
            switch step {
            case "5a": self = .paid
            case "5b": self = .cancelled
            case "5c": self = .confirming
            default: self = .unknown
            }
        }
    }

    var body: some View {
        switch Shape(p.step) {
        case .unknown:
            Color.clear.onAppear { app.open("/case/\(p.id)", replace: true) }
        case .paid:
            RunningView(hospitalName: p.hospitalName, code: p.code, paidCents: p.amountCents, next: p.next ?? "/case/\(p.id)/scan")
        case .confirming:
            Shell {
                pad {
                    Text(FastScanText.confirmingTitle).h1()
                    // one sentence per line, read by VoiceOver as one element (the web's one role="status")
                    VStack(alignment: .leading, spacing: 16) {
                        Text(FastScanText.takesSeconds).snapFont()
                        Text(FastScanText.movesOnItself).snapFont()
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(FastScanText.takesSeconds) \(FastScanText.movesOnItself)")
                    TalkToPerson(code: p.code)
                }
            }
            .task(id: p) {
                while !Task.isCancelled {
                    try? await Task.sleep(for: .milliseconds(1500))
                    if Task.isCancelled { return }
                    await reload()
                }
            }
        case .cancelled:
            Shell {
                pad {
                    Text(FastScanText.cancelledTitle).h1()
                    Text(FastScanText.nothingCharged).snapFont()
                    TalkToPerson(code: p.code)
                }
            } bar: {
                ActionBar {
                    Button(FastScanText.tryAgain) { app.open("/case/\(p.id)/ready", replace: true) }
                        .buttonStyle(.primary)
                    Button(FastScanText.doneForNow) { app.goHome() }.buttonStyle(.textAction)
                }
            }
        }
    }
}

// MARK: 6a to 6g

/// The stored answer (mocks 6a to 6g), drawn from its key, reasons, foot and blanks. 6a and 6b end with the no-offer bar,
/// "Done for now"; "See Case review" stays hidden, and no answer offers Case review (A9). 6f offers another hospital, or
/// when Waive did not answer, the same scan again. 6d is not built: an answer that needs more goes back to the questions.
struct ScanAnswerView: View {
    @Environment(AppModel.self) private var app
    let s: ScanScreen
    let reload: () async -> Void

    var body: some View {
        if s.answer.key == "more" {
            Color.clear.onAppear { app.open("/case/\(s.id)/questions", replace: true) }
        } else if let lines = try? FastScanLines.lines(s.answer, hospital: s.hospitalName, blanks: s.blanks) {
            Shell {
                pad {
                    FlowRow(step: 3)
                    FastScanAnswerView(lines: lines, hospitalName: s.hospitalName, quotes: s.quotes)
                        .modifier(HapticOnAppear(["likely", "possible", "qmb"].contains(s.answer.key) ? .success : .impact(weight: .light)))
                    TalkToPerson(code: s.code)
                }
            } bar: {
                ActionBar {
                    ForEach(Self.actions(s.answer.key, caseId: s.id), id: \.label) { a in
                        Button(a.label) { a.path == "/" ? app.goHome() : app.open(a.path) }
                            .buttonStyle(a.primary ? .primary : .textAction)
                    }
                }
            }
        } else {
            // a key or blank the app has no approved words for: never a line with a hole in it
            ErrorView(error: .failed) { await reload() }
        }
    }

    struct BarAction: Equatable {
        let label: String
        let path: String
        let primary: Bool
    }

    /// The bar's buttons and where each leads, as the web's scan page: links, nothing posted. Never Case review (A9).
    nonisolated static func actions(_ key: String, caseId: String) -> [BarAction] {
        switch key {
        case "unreachable": [BarAction(label: FastScanText.tryAgain, path: "/case/\(caseId)/ready", primary: true), BarAction(label: FastScanText.pickAnother, path: "/scan", primary: false)]
        case "cant": [BarAction(label: FastScanText.pickAnother, path: "/scan", primary: true), BarAction(label: FastScanText.doneForNow, path: "/", primary: false)]
        default: [BarAction(label: FastScanText.doneForNow, path: "/", primary: true)]
        }
    }
}

/// One Fast Scan answer's words: the title (read first by VoiceOver), the answer one paragraph per reason, then what it
/// rests on: the policy's quoted words and the policy named, or for 6g the law. It arrives on the reveal spring.
struct FastScanAnswerView: View {
    let lines: FastScanLines
    let hospitalName: String
    let quotes: [String]
    @AccessibilityFocusState private var titleFocused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(lines.title).h1().padding(.vertical, 4).accessibilityFocused($titleFocused)
            ForEach(Array(lines.body.enumerated()), id: \.offset) { _, line in
                Text(line).snapFont(.body, .lg).fixedSize(horizontal: false, vertical: true)
            }
            if let action = lines.action { Text(action).snapFont(.body, .md, weight: 500) }
            if let foot = lines.foot { Text(foot).snapFont().foregroundStyle(Palette.muted) }
            if lines.fromPolicy && !quotes.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(quotes, id: \.self) { Text("\u{201C}\($0)\u{201D}").snapFont(.body, .md, weight: 500) }
                    Text(FastScanText.quoteCaption(hospitalName)).small()
                }
                .padding(.horizontal, 20).padding(.vertical, 16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.accentSoft))
                .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.accent.opacity(0.4)))
            }
            if lines.fromPolicy {
                VStack(alignment: .leading, spacing: 8) {
                    Text(FastScanText.restsOn).h2()
                    Text(FastScanText.policy(hospitalName)).snapFont(.body, .md, weight: 500)
                    Text(FastScanText.notAGuarantee).small()
                }
                .padding(.horizontal, 20).padding(.vertical, 16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass).shadow(color: Color(hex: 0x785014, opacity: 0.12), radius: 9, y: 4))
                .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
            }
            if let law = lines.law {
                VStack(alignment: .leading, spacing: 4) {
                    Text(law.citation).snapFont(.body, .md, weight: 500)
                    Text(law.label).small()
                }
                .padding(.horizontal, 20).padding(.vertical, 16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass).shadow(color: Color(hex: 0x785014, opacity: 0.12), radius: 9, y: 4))
                .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
                Text(law.next).snapFont(.body, .lg)
                Text(FastScanText.notAGuarantee).small()
            }
        }
        .modifier(RiseOnce(spring: Motion.reveal))
        .onAppear { titleFocused = true }
    }
}

/// The picker's search mark (the web's magnifier).
struct SearchGlyph: Shape {
    func path(in r: CGRect) -> Path {
        let s = r.width / 24
        return Path { p in
            p.addEllipse(in: CGRect(x: r.minX + 4 * s, y: r.minY + 4 * s, width: 14 * s, height: 14 * s))
            p.move(to: CGPoint(x: r.minX + 20 * s, y: r.minY + 20 * s))
            p.addLine(to: CGPoint(x: r.minX + 16.5 * s, y: r.minY + 16.5 * s))
        }
    }
}
