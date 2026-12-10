import XCTest

/// Walks the practice path against the local test server (Debug SNAP_BASE_URL, `next dev` on 127.0.0.1:3102 with the
/// sign-in stand-in from playwright.config.ts). Set SHOT_DIR (TEST_RUNNER_SHOT_DIR) to keep a screenshot of each screen.
final class PracticePathUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
        app.launch()
    }

    func testPracticeBillToDone() {
        XCTAssertTrue(app.staticTexts["This is a preview. Real bills are not read and nothing is sent to a hospital yet."].waitForExistence(timeout: 30))
        shot("01-home")
        app.buttons["Snap a bill"].tap()

        XCTAssertTrue(app.buttons["practice-bill"].waitForExistence(timeout: 10))
        shot("02-snap")
        app.buttons["practice-bill"].tap()

        XCTAssertTrue(app.staticTexts["Your Income"].waitForExistence(timeout: 60))
        shot("03-income")
        app.buttons["Start the case"].tap()

        // the investigation runs inside the request, then the working screen polls until the result is ready
        let send = app.buttons["send"]
        XCTAssertTrue(send.waitForExistence(timeout: 90))
        shot("05-result")
        app.buttons["Show the letters first"].tap()
        shot("05b-result-letters")
        send.tap()

        XCTAssertTrue(app.buttons["Back to my case"].waitForExistence(timeout: 60) || app.buttons["See what they said"].waitForExistence(timeout: 5))
        shot("06-done")
    }

    private func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = ProcessInfo.processInfo.environment["SHOT_DIR"] {
            try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }
}
