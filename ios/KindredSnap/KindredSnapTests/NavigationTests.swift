import XCTest
@testable import KindredSnap

/// The swipe back goes where the web's Back button goes (measured on the web, 2026-12-11): every screen a link or an
/// action's answer opens is a new history entry, and only a redirect (a screen answering `next`) replaces one.
@MainActor
final class NavigationTests: XCTestCase {
    private let income = Route.caseScreen(id: "walk-ABC123", name: "income", query: "")
    private let result = Route.caseScreen(id: "walk-ABC123", name: "result", query: "?a=1")

    private func settle(_ runner: ActionRunner) async {
        for _ in 0..<200 where runner.pending != nil { try? await Task.sleep(for: .milliseconds(5)) }
    }

    func testAnActionsAnswerIsANewScreenAndBackReturnsToTheStep() async {
        let app = AppModel()
        app.signedIn = true
        app.path = [.snap(unreadable: nil), income]
        let runner = ActionRunner()
        runner.run(app, pending: "start") { "/case/walk-ABC123/result?a=1" }
        await settle(runner)
        XCTAssertEqual(app.path, [.snap(unreadable: nil), income, result])
        app.back()
        XCTAssertEqual(app.path, [.snap(unreadable: nil), income])
        app.back()
        app.back()
        app.back()
        XCTAssertEqual(app.path, [])
    }

    // MARK: Fast Scan: the same steps, in the same order, each button leading where the web's does

    private func scanRun(_ app: AppModel, _ runner: ScanRunner, answer: @escaping () async throws -> String?) async -> String? {
        var rejected: String?
        runner.run(app, caseId: "c9", answer) { rejected = $0 }
        for _ in 0..<200 where runner.pending { try? await Task.sleep(for: .milliseconds(5)) }
        try? await Task.sleep(for: .milliseconds(5))
        return rejected
    }

    private let picker = Route.picker(fromBill: false, query: "")
    private let questions = Route.caseScreen(id: "c9", name: "questions", query: "")
    private let ready = Route.caseScreen(id: "c9", name: "ready", query: "")
    private let answer = Route.caseScreen(id: "c9", name: "scan", query: "")

    func testTheFlowInOrderHomePickerQuestionsReadyAnswer() async {
        let app = AppModel()
        app.signedIn = true
        app.fastScan = true
        XCTAssertEqual(HomeEntry(fastScan: true).path, "/scan")
        app.open(HomeEntry(fastScan: true).path)
        XCTAssertEqual(app.path, [picker])
        app.open("/case/c9/questions") // the pick's answer
        XCTAssertEqual(app.path, [picker, questions])
        app.open("/case/c9/ready") // Continue, any answers but Medicaid or QMB
        XCTAssertEqual(app.path, [picker, questions, ready])
        let rejected = await scanRun(app, ScanRunner()) { "/case/c9/scan" } // Run Fast Scan; 5a shows while it runs
        XCTAssertNil(rejected)
        XCTAssertEqual(app.path, [picker, questions, ready, answer])
        app.back()
        XCTAssertEqual(app.path, [picker, questions, ready], "Back goes to 4a, as the browser's does after the scan's redirect")
    }

    func testMedicaidOrQMBGoesFromTheQuestionsStraightTo6g() async {
        let app = AppModel()
        app.signedIn = true
        app.fastScan = true
        app.path = [picker, questions]
        _ = await scanRun(app, ScanRunner()) { "/case/c9/scan" } // Continue with Medicaid or QMB posts the scan at once
        XCTAssertEqual(app.path, [picker, questions, answer], "no 4a")
    }

    func testAWrongAnswerComesBackToTheQuestionsNotANewScreen() async {
        let app = AppModel()
        app.signedIn = true
        app.fastScan = true
        app.path = [picker, questions, ready]
        let rejected = await scanRun(app, ScanRunner()) { "/case/c9/questions?error=balance" }
        XCTAssertEqual(rejected, "balance")
        XCTAssertEqual(app.path, [picker, questions, ready], "the screen that asked decides; nothing is pushed")
        XCTAssertEqual(ScanStep.of(next: "/case/c9/questions", caseId: "c9"), .rejected("answers"))
        XCTAssertEqual(ScanStep.of(next: "/case/c9", caseId: "c9"), .open("/case/c9"))
    }

    /// 409 payment_needed from "Run Fast Scan" (the free scan went to another case meanwhile): 4a is read again, and the
    /// server's `before` then draws 4b, as the web's runFromReady redirects to /ready. Nothing is pushed; Fast Scan stays.
    func testPaymentNeededReadsFourAAgain() async {
        let app = AppModel()
        app.signedIn = true
        app.fastScan = true
        app.path = [picker, questions, ready]
        var reloaded = 0
        let runner = ScanRunner()
        runner.run(app, caseId: "c9", { throw APIError.conflict }, rejected: { _ in }, payStep: { reloaded += 1 })
        for _ in 0..<200 where runner.pending { try? await Task.sleep(for: .milliseconds(5)) }
        try? await Task.sleep(for: .milliseconds(5))
        XCTAssertEqual(reloaded, 1)
        XCTAssertEqual(app.path, [picker, questions, ready])
        XCTAssertTrue(app.fastScan)
        XCTAssertNil(runner.message)
    }

    /// 5a, 5b and 5c draw their own forms; a step this build does not know draws no payment claim ("Nothing was charged."
    /// is 5b's alone) and reads the case's own screen again (`/case/<id>`, the server answers which screen).
    func testAnUnknownPayStepMakesNoPaymentClaim() {
        XCTAssertEqual(PayView.Shape("5a"), .paid)
        XCTAssertEqual(PayView.Shape("5b"), .cancelled)
        XCTAssertEqual(PayView.Shape("5c"), .confirming)
        for step in ["5d", "", "5B", "refunded"] { XCTAssertEqual(PayView.Shape(step), .unknown, step) }
        XCTAssertEqual(Route.parse("/case/c9"), .caseScreen(id: "c9", name: "case", query: ""))
    }

    /// The hand-back (`kindredsnap://paid`, or the app active again while a payment page is open) reads the case's pay
    /// screen from the server. The address grants nothing: with no payment open it only reads the screens again.
    func testTheHandBackReadsThePayScreenAndGrantsNothing() {
        XCTAssertEqual(Route.parse("kindredsnap://paid"), .home, "the address names no screen and no case")
        let app = AppModel()
        app.signedIn = true
        app.fastScan = true
        let generation = app.generation
        app.paymentReturned()
        XCTAssertEqual(app.path, [], "a cold start from the address: nothing opens")
        XCTAssertEqual(app.generation, generation + 1)
        let pay = Route.caseScreen(id: "c9", name: "pay", query: "")
        app.path = [picker, questions, ready]
        app.payingCase = "c9"
        app.paymentReturned()
        XCTAssertEqual(app.path, [picker, questions, pay], "4b is replaced by the pay screen, as the web's return replaces it")
        XCTAssertNil(app.payingCase)
        // the second signal of the same return (the app active again) only reads the screen again
        let before = app.generation
        app.paymentReturned()
        XCTAssertEqual(app.path, [picker, questions, pay])
        XCTAssertEqual(app.generation, before + 1)
        // a return while the pay screen already shows (5b's "Try again") reads it again, without a second screen
        app.payingCase = "c9"
        app.paymentReturned()
        XCTAssertEqual(app.path, [picker, questions, pay])
        // with the switch off, the pay screen is not opened (as the web's pages 404)
        app.fastScan = false
        app.path = [questions, ready]
        app.payingCase = "c9"
        app.paymentReturned()
        XCTAssertEqual(app.path, [], "Home")
    }

    func testTheSwitchGoingOffBetweenTwoTapsLeavesAWorkingHome() async {
        for error in [APIError.notFound] {
            let app = AppModel()
            app.signedIn = true
            app.fastScan = true
            app.path = [picker, questions, ready]
            let generation = app.generation
            _ = await scanRun(app, ScanRunner()) { throw error }
            XCTAssertEqual(app.path, [], "\(error): Home")
            XCTAssertFalse(app.fastScan, "\(error): no Fast Scan entry")
            XCTAssertEqual(app.generation, generation + 1, "\(error): Home reads the switch again")
        }
        let app = AppModel()
        app.signedIn = true
        app.path = [picker, questions, ready]
        let runner = ScanRunner()
        _ = await scanRun(app, runner) { throw APIError.offline }
        XCTAssertEqual(app.path, [picker, questions, ready])
        XCTAssertEqual(runner.message, Copy.offline)
    }

    func testARealBillStoppedByTheLockGoesToThePickerWithW36() async {
        let app = AppModel()
        app.signedIn = true
        app.fastScan = true
        app.path = [.snap(unreadable: nil), income]
        let runner = ActionRunner()
        runner.run(app, pending: "start") { "/scan?from=bill" } // income's answer while the investigation lock holds
        await settle(runner)
        XCTAssertEqual(app.path, [.snap(unreadable: nil), income, .picker(fromBill: true, query: "")])
    }

    func testEachAnswerButtonLeadsWhereTheWebsDoes() {
        let web: [String: [ScanAnswerView.BarAction]] = [
            "likely": [.init(label: "Done for now", path: "/", primary: true)],
            "possible": [.init(label: "Done for now", path: "/", primary: true)],
            "none": [.init(label: "Done for now", path: "/", primary: true)],
            "silent": [.init(label: "Done for now", path: "/", primary: true)],
            "qmb": [.init(label: "Done for now", path: "/", primary: true)],
            "cant": [.init(label: "Pick another hospital", path: "/scan", primary: true), .init(label: "Done for now", path: "/", primary: false)],
            "unreachable": [.init(label: "Try again", path: "/case/c9/ready", primary: true), .init(label: "Pick another hospital", path: "/scan", primary: false)],
        ]
        for (key, actions) in web { XCTAssertEqual(ScanAnswerView.actions(key, caseId: "c9"), actions, key) }
        XCTAssertEqual(Route.parse("/case/c9/ready"), ready)
    }

    /// Switch off (or an older server that does not say): Home's primary action is "Snap a bill", as today.
    func testSwitchOffHomeIsAsToday() {
        XCTAssertEqual(HomeEntry(fastScan: nil), .snap)
        XCTAssertEqual(HomeEntry(fastScan: false), .snap)
        XCTAssertEqual(HomeEntry(fastScan: false).path, "/snap")
        XCTAssertFalse(AppModel().fastScan)
        // and no Fast Scan screen opens, whatever names one (a tile, a resume code, a redirect): Home, as the web's 404
        let app = AppModel()
        app.signedIn = true
        for path in ["/scan", "/scan?from=bill", "/case/c9/questions", "/case/c9/ready", "/case/c9/scan"] {
            app.path = [.resume(query: "")]
            app.open(path)
            XCTAssertEqual(app.path, [], path)
        }
        app.open("/case/c9/result")
        XCTAssertEqual(app.path, [.caseScreen(id: "c9", name: "result", query: "")], "every other screen as today")
    }

    func testBackIsThereOnlyWithAScreenToGoBackTo() {
        let app = AppModel()
        XCTAssertFalse(app.canGoBack)
        app.path = [.snap(unreadable: nil)]
        XCTAssertTrue(app.canGoBack)
        app.back()
        XCTAssertFalse(app.canGoBack)
    }

    func testARedirectReplacesTheScreen() {
        let app = AppModel()
        app.signedIn = true
        app.path = [.resume(query: ""), .caseScreen(id: "walk-ABC123", name: "case", query: "")]
        app.open("/case/walk-ABC123/income", replace: true)
        XCTAssertEqual(app.path, [.resume(query: ""), income])
    }

    func testAnAnswerThatArrivesAfterASwipeBackOpensNothing() async {
        let app = AppModel()
        app.signedIn = true
        app.path = [.snap(unreadable: nil), income]
        let runner = ActionRunner()
        var answer: CheckedContinuation<Void, Never>?
        runner.run(app, pending: "start") {
            await withCheckedContinuation { answer = $0 }
            return "/case/walk-ABC123/result?a=1"
        }
        for _ in 0..<200 where answer == nil { try? await Task.sleep(for: .milliseconds(5)) }
        XCTAssertEqual(runner.pending, "start")
        app.back()
        answer?.resume()
        await settle(runner)
        XCTAssertEqual(app.path, [.snap(unreadable: nil)])
    }
}
