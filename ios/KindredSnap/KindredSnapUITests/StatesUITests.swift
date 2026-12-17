import XCTest

/// The signed-out and offline states. Run with the app built against a server that answers 401 except Home and the
/// practice bill (SNAP_BASE_URL), or against no server at all; STATE (TEST_RUNNER_STATE) names which. Skipped otherwise.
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
        // signed out, as on the web: a screen behind sign-in goes straight to sign-in (its two buttons); closing it goes Home
        app.launchEnvironment["SNAP_OPEN"] = "/account"
        app.launch()
        try closeSignIn(shot: "10-signedout")
        let snap = app.buttons["Snap a bill"].firstMatch
        XCTAssertTrue(snap.waitForExistence(timeout: 30))
        // Home's entry points ask for sign-in first, and stay on Home when it is closed
        snap.tap()
        try closeSignIn(shot: nil)
        XCTAssertTrue(snap.waitForExistence(timeout: 10))
        // the practice bill download is public: no sign-in, the file goes to the share sheet
        app.buttons["Download a practice bill"].firstMatch.tap()
        XCTAssertNil(prompt(3), "the practice bill asks for no sign-in")
        XCTAssertTrue(app.descendants(matching: .any)["kindred-snap-practice-bill"].firstMatch.waitForExistence(timeout: 15))
        shot("10b-practice-bill")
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

    /// Sign-in's two buttons, closed by a drag down: nothing opens.
    private func closeSignIn(shot name: String?) throws {
        let apple = XCUIApplication().buttons["sign-in-apple"]
        XCTAssertTrue(apple.waitForExistence(timeout: 30), "sign-in's two buttons")
        if let name { shot(name) }
        let handle = apple.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: -0.6))
        handle.press(forDuration: 0.1, thenDragTo: handle.withOffset(CGVector(dx: 0, dy: 500)))
        XCTAssertTrue(apple.waitForNonExistence(timeout: 10))
        XCTAssertNil(prompt(2), "closing the buttons opens no sign-in sheet")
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
