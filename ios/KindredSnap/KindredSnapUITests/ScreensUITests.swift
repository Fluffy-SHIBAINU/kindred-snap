import XCTest

/// Opens each screen the practice path does not reach by its web path (SNAP_OPEN, Debug only) and keeps a screenshot.
/// WALK (TEST_RUNNER_WALK) is a sample case id from POST /api/v1/sample on the local test server.
final class ScreensUITests: XCTestCase {
    private func open(_ path: String, until text: String, name: String) {
        let app = XCUIApplication()
        app.launchEnvironment["SNAP_OPEN"] = path
        app.launch()
        XCTAssertTrue(app.descendants(matching: .any)[text].firstMatch.waitForExistence(timeout: 60), "\(name): \(text)")
        save(name)
        app.terminate()
    }

    private func save(_ name: String) {
        sleep(1)
        let png = XCUIScreen.main.screenshot().pngRepresentation
        if let dir = ProcessInfo.processInfo.environment["SHOT_DIR"] {
            try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }

    func testScreens() throws {
        let walk = try XCTUnwrap(ProcessInfo.processInfo.environment["WALK"])
        open("/case/\(walk)/resolved?income=3756000&hh=1&sent=1&responded=1", until: "Snap another bill", name: "07-resolved")
        open("/case/\(walk)/done?income=3756000&hh=1&sent=1&responded=1", until: "See what they said", name: "06b-done-answered")
        open("/account", until: "Account", name: "08-account")
        open("/resume", until: "Find Your Case", name: "09-resume")
        open("/resume?notfound=1", until: "No case has that code. Check the letters and try again.", name: "09b-resume-notfound")
        // optional: cases made on the test server from the repo's synthetic fixture images (bill-ekg.png, bill-caseb.png)
        if let review = ProcessInfo.processInfo.environment["REVIEW_ID"] {
            open("/case/\(review)/working", until: "A Billing Specialist Is Checking This Bill.", name: "04-working-review")
        }
        if let match = ProcessInfo.processInfo.environment["NODISC_ID"] {
            open("/case/\(match)/result", until: "This Bill Matches Medicare", name: "05c-result-matches")
        }
        // Home's ground section, below the fold: change the ground once, as a reader would
        let home = XCUIApplication()
        home.launchEnvironment["SNAP_OPEN"] = "/"
        home.launch()
        let change = home.buttons["Change the ground"]
        XCTAssertTrue(home.buttons["Snap a bill"].firstMatch.waitForExistence(timeout: 60))
        for _ in 0..<12 where !change.isHittable { home.swipeUp() }
        XCTAssertTrue(change.isHittable, "Change the ground")
        home.swipeUp(velocity: .slow)
        XCTAssertTrue(home.buttons["Read the letter"].firstMatch.exists)
        save("01b-home-ground")
        change.tap()
        XCTAssertTrue(home.descendants(matching: .any)["Ground: Green ground"].firstMatch.waitForExistence(timeout: 5))
        home.terminate()
        open("/snap?unreadable=The%20photo%20is%20too%20dark%20or%20blurred%20to%20read.", until: "Nothing you\u{2019}ve done is lost.", name: "02b-unreadable")
    }
}
