import XCTest

/// The signed-out and offline states. Run with the app built against a server that answers 401 (SNAP_BASE_URL) or
/// against no server at all; STATE (TEST_RUNNER_STATE) names which. Skipped otherwise.
final class StatesUITests: XCTestCase {
    func testState() throws {
        let state = try XCTUnwrap(ProcessInfo.processInfo.environment["STATE"], "set TEST_RUNNER_STATE")
        let app = XCUIApplication()
        if state == "signedout" { app.launchEnvironment["SNAP_OPEN"] = "/account" }
        app.launch()
        let text = state == "signedout" ? "Sign in with Google" : "You're offline. Check the connection and try again."
        XCTAssertTrue(app.descendants(matching: .any)[text].firstMatch.waitForExistence(timeout: 30))
        sleep(1)
        if let dir = ProcessInfo.processInfo.environment["SHOT_DIR"] {
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("10-\(state).png"))
        }
    }

    override func setUpWithError() throws {
        try XCTSkipIf(ProcessInfo.processInfo.environment["STATE"] == nil, "needs TEST_RUNNER_STATE and a matching SNAP_BASE_URL")
    }
}
