import XCTest

/// The edge swipe goes back one screen, to where the web's Back button goes: from the result to the income step, which
/// the case has left, so it shows the result again (FreshOnReturn on the web, a redirect here); then the Snap screen,
/// then Home. Runs against the local test server like PracticePathUITests.
final class SwipeBackUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
        app.launch()
    }

    func testSwipeBackRetracesThePracticePath() {
        XCTAssertTrue(app.buttons["Snap a bill"].waitForExistence(timeout: 30))
        app.buttons["Snap a bill"].tap()
        XCTAssertTrue(app.buttons["practice-bill"].waitForExistence(timeout: 10))
        app.buttons["practice-bill"].tap()
        XCTAssertTrue(app.staticTexts["Your Income"].waitForExistence(timeout: 60))
        app.buttons["Start the case"].tap()
        XCTAssertTrue(app.buttons["send"].waitForExistence(timeout: 90))

        // back to the income step, which the case has left: it shows the case where it is now, as the web does (#41)
        swipeBack()
        XCTAssertTrue(app.buttons["send"].waitForExistence(timeout: 30))
        XCTAssertFalse(app.buttons["Start the case"].exists)
        swipeBack()
        XCTAssertTrue(app.buttons["practice-bill"].waitForExistence(timeout: 10))
        swipeBack()
        XCTAssertTrue(app.buttons["Snap a bill"].waitForExistence(timeout: 10))
    }

    /// The header's Back goes where the swipe goes, and is there only when there is a screen to go back to.
    func testBackInTheHeaderRetracesThePracticePath() {
        XCTAssertTrue(app.buttons["Snap a bill"].waitForExistence(timeout: 30))
        XCTAssertFalse(app.buttons["Back"].exists)
        app.buttons["Snap a bill"].tap()
        XCTAssertTrue(app.buttons["practice-bill"].waitForExistence(timeout: 10))
        app.buttons["practice-bill"].tap()
        XCTAssertTrue(app.staticTexts["Your Income"].waitForExistence(timeout: 60))
        app.buttons["Start the case"].tap()
        XCTAssertTrue(app.buttons["send"].waitForExistence(timeout: 90))

        app.buttons["Back"].tap()
        XCTAssertTrue(app.buttons["send"].waitForExistence(timeout: 30))
        XCTAssertFalse(app.buttons["Start the case"].exists)
        app.buttons["Back"].tap()
        XCTAssertTrue(app.buttons["practice-bill"].waitForExistence(timeout: 10))
        app.buttons["Back"].tap()
        XCTAssertTrue(app.buttons["Snap a bill"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Back"].exists)
    }

    /// From the very left edge to the right, as a thumb does.
    private func swipeBack() {
        let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
        from.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)))
    }
}
