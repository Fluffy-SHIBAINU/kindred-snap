import XCTest

/// The signed-out and offline states. Run with the app built against a server that answers 401 except Home
/// (SNAP_BASE_URL), or against no server at all; STATE (TEST_RUNNER_STATE) names which. Skipped otherwise.
final class StatesUITests: XCTestCase {
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    func testState() throws {
        let state = try XCTUnwrap(ProcessInfo.processInfo.environment["STATE"], "set TEST_RUNNER_STATE")
        let app = XCUIApplication()
        if state == "offline" {
            app.launch()
            XCTAssertTrue(app.descendants(matching: .any)["You're offline. Check the connection and try again."].firstMatch.waitForExistence(timeout: 30))
            shot("10-offline")
            return
        }
        // signed out, as on the web: a screen behind sign-in goes straight to Google sign-in; closing it goes Home
        app.launchEnvironment["SNAP_OPEN"] = "/account"
        app.launch()
        try closeSignIn(shot: "10-signedout")
        // Home: Fast Scan's entry when the server's switch is on, else its closed line and no button (never a dead one)
        let entry = app.buttons["Check a hospital bill"].firstMatch
        let closed = app.staticTexts["Hospital bill checks are not open yet."].firstMatch
        XCTAssertTrue(entry.waitForExistence(timeout: 30) || closed.exists)
        shot("10b-home-signedout")
        guard entry.exists else { return }
        // the entry asks for sign-in first, and stays on Home when it is closed
        entry.tap()
        try closeSignIn(shot: nil)
        XCTAssertTrue(entry.waitForExistence(timeout: 10))
    }

    /// The system's "Wants to Use … to Sign In" prompt, in whichever process shows it.
    private func prompt(_ timeout: TimeInterval) -> XCUIApplication? {
        let end = Date().addingTimeInterval(timeout)
        repeat {
            for owner in [XCUIApplication(), springboard] where owner.buttons["Continue"].exists { return owner }
            usleep(250_000)
        } while Date() < end
        return nil
    }

    private func closeSignIn(shot name: String?) throws {
        let owner = try XCTUnwrap(prompt(30), "the sign-in sheet's prompt")
        if let name { shot(name) }
        owner.buttons["Cancel"].tap()
    }

    private func shot(_ name: String) {
        sleep(1)
        if let dir = ProcessInfo.processInfo.environment["SHOT_DIR"] {
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    override func setUpWithError() throws {
        try XCTSkipIf(ProcessInfo.processInfo.environment["STATE"] == nil, "needs TEST_RUNNER_STATE and a matching SNAP_BASE_URL")
    }
}
