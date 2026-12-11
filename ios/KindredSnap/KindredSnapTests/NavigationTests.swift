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
