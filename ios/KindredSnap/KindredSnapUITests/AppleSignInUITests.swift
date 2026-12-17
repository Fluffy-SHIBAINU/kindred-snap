import XCTest

/// Sign-in's two buttons, and an Apple account's delete, against the local test server. Nothing here ever reaches Kindred
/// ID, Apple or Google: every sign-in sheet is closed at the system's "wants to use … to sign in" prompt, before it loads.
/// Keeps screenshots when SHOT_DIR is set. The Apple delete needs the server's Apple stand-in (KINDRED_AUTH_BYPASS_APPLE=1)
/// and runs only when SNAP_SERVER_APPLE=1 says the server has it.
final class AppleSignInUITests: XCTestCase {
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    private func shot(_ name: String) {
        sleep(1)
        if let dir = ProcessInfo.processInfo.environment["SHOT_DIR"] {
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    /// The system's prompt before a sign-in sheet opens: its Cancel closes the sheet without loading anything.
    private func cancelSheetPrompt(shot name: String? = nil) {
        let cancel = springboard.buttons["Cancel"]
        XCTAssertTrue(cancel.waitForExistence(timeout: 15))
        if let name { shot(name) }
        cancel.tap()
    }

    func testSignInShowsTwoEqualButtonsAndClosingThemIsQuiet() throws {
        let app = XCUIApplication()
        app.launchEnvironment["SNAP_SIGN_IN"] = "1"
        app.launch()
        let apple = app.buttons["sign-in-apple"]
        let google = app.buttons["sign-in-google"]
        XCTAssertTrue(apple.waitForExistence(timeout: 60))
        XCTAssertTrue(google.exists)
        XCTAssertEqual(apple.frame.size.width, google.frame.size.width, accuracy: 1)
        XCTAssertEqual(apple.frame.size.height, google.frame.size.height, accuracy: 1)
        // 56 points as laid out; the system draws a sheet at a partial height slightly scaled down (about 54 on screen)
        XCTAssertGreaterThanOrEqual(apple.frame.size.height, 53)
        XCTAssertEqual(google.label, "Sign in with Google")
        shot("10a-sign-in-buttons")

        // closed by a swipe: nothing opens, nothing is said
        let handle = apple.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: -0.6))
        handle.press(forDuration: 0.1, thenDragTo: handle.withOffset(CGVector(dx: 0, dy: 500)))
        XCTAssertTrue(apple.waitForNonExistence(timeout: 10))
        XCTAssertFalse(springboard.buttons["Cancel"].waitForExistence(timeout: 3))
        XCTAssertFalse(app.staticTexts["Sign-in didn't finish. Try again."].exists)
        app.terminate()

        // a button opens the sign-in sheet; cancelled at its prompt, the app returns quietly
        app.launch()
        XCTAssertTrue(google.waitForExistence(timeout: 60))
        google.tap()
        cancelSheetPrompt(shot: "10b-sign-in-google-prompt")
        XCTAssertFalse(app.staticTexts["Sign-in didn't finish. Try again."].waitForExistence(timeout: 3))
        app.terminate()
    }

    func testDeletingAnAppleAccountAsksAppleFirstAndIsNeverBlocked() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["SNAP_SERVER_APPLE"] == "1", "needs the server's Apple stand-in")
        let app = XCUIApplication()
        app.launch()
        let account = app.buttons["Account"].firstMatch
        XCTAssertTrue(account.waitForExistence(timeout: 60))
        account.tap()
        XCTAssertTrue(app.staticTexts["Profile"].waitForExistence(timeout: 60))
        let open = app.buttons["Delete my account"].firstMatch
        for _ in 0..<6 where !open.isHittable { app.swipeUp() }
        open.tap()
        let confirm = app.buttons["delete-account"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 10))
        for _ in 0..<4 where !confirm.isHittable { app.swipeUp() }
        shot("11a-delete-confirm")

        // first tap: Apple's disconnect opens; cancelled, nothing is deleted and the approved line says so
        confirm.tap()
        cancelSheetPrompt(shot: "11b-delete-apple-prompt")
        XCTAssertTrue(app.staticTexts["Your account was not deleted. Try again."].waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["Profile"].exists)
        for _ in 0..<4 where !confirm.isHittable { app.swipeUp() }
        shot("11c-delete-after-apple-cancelled")

        // next tap: deleted without Apple; Home
        confirm.tap()
        XCTAssertFalse(springboard.buttons["Cancel"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.staticTexts["Profile"].waitForNonExistence(timeout: 30))
        XCTAssertTrue(app.buttons["Account"].firstMatch.waitForExistence(timeout: 30))
        shot("11d-deleted-home")
        app.terminate()
    }
}
