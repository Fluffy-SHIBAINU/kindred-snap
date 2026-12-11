import XCTest

/// Account's Profile section against the local test server (the stand-in session's account): the email, a name saved and
/// read back as plain text, and the refusal of a name over 80 characters. Keeps screenshots when SHOT_DIR is set.
final class ProfileUITests: XCTestCase {
    private func shot(_ name: String) {
        sleep(1)
        if let dir = ProcessInfo.processInfo.environment["SHOT_DIR"] {
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    private func save(_ app: XCUIApplication, _ text: String) {
        let field = app.textFields["Your name"]
        for _ in 0..<6 where !field.isHittable { app.swipeUp() }
        // the saved value is short, so a tap in the middle leaves the cursor after it and the deletes reach every character
        field.tap()
        let old = (field.value as? String) ?? ""
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count + 2) + text)
        app.buttons["Save"].tap()
    }

    func testProfile() throws {
        // from Home, as a person goes: Home learns the session (the test server's stand-in), then Account
        let app = XCUIApplication()
        app.launch()
        let account = app.buttons["Account"].firstMatch
        XCTAssertTrue(account.waitForExistence(timeout: 60))
        account.tap()
        XCTAssertTrue(app.staticTexts["Profile"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["profile-email"].exists)

        save(app, "<b>x</b>")
        XCTAssertTrue(app.staticTexts["Saved."].waitForExistence(timeout: 30))
        XCTAssertEqual(app.textFields["Your name"].value as? String, "<b>x</b>")

        save(app, String(repeating: "a", count: 81))
        XCTAssertTrue(app.staticTexts["Your name is too long. Use 80 characters or fewer."].waitForExistence(timeout: 30))
        XCTAssertEqual(app.textFields["Your name"].value as? String, "<b>x</b>")

        save(app, "Ann Lee")
        XCTAssertTrue(app.staticTexts["Saved."].waitForExistence(timeout: 30))
        app.swipeDown()
        shot("08b-account-profile")
        app.terminate()
    }
}
