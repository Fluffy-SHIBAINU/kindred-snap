import XCTest

/// Walks Fast Scan against a local test server with the switch on and the local seam's fictional hospitals and synthetic
/// sheets: `next dev` on 127.0.0.1:3102 (the Debug SNAP_BASE_URL) with the env of playwright.config.ts's 3104 server.
/// Skipped unless FAST_SCAN_UI is set (TEST_RUNNER_FAST_SCAN_UI=1), since the default 3102 server has Fast Scan off.
/// It keeps no screenshots.
final class FastScanUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUpWithError() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["FAST_SCAN_UI"] == "1", "needs the local Fast Scan server")
        continueAfterFailure = false
        app.launch()
    }

    private func text(_ s: String, timeout: TimeInterval = 30) -> Bool { app.staticTexts[s].waitForExistence(timeout: timeout) }

    private func pick(_ hospital: String) {
        XCTAssertTrue(app.buttons["Check a hospital bill"].waitForExistence(timeout: 30), "W28 on Home")
        XCTAssertFalse(app.buttons["Snap a bill"].exists)
        app.buttons["Check a hospital bill"].tap()
        XCTAssertTrue(text("Which Hospital Sent the Bill?"))
        let search = app.textFields["Search by hospital name or city"]
        search.tap()
        search.typeText(String(hospital.prefix(9)))
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", hospital)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 15))
        row.tap()
    }

    private func answer(program: String) {
        XCTAssertTrue(text("A Few Questions"))
        let income = app.textFields["The patient\u{2019}s yearly household income, about"]
        income.tap()
        income.typeText("37560")
        app.toolbars.buttons["Done"].firstMatch.tap()
        app.buttons["The patient\u{2019}s home state"].tap()
        // the menu's list fills as it scrolls
        let washington = app.buttons["Washington"].firstMatch
        XCTAssertTrue(app.collectionViews.firstMatch.waitForExistence(timeout: 5))
        // the menu's list is longer at the largest text sizes
        for _ in 0..<20 where !washington.isHittable { app.collectionViews.firstMatch.swipeUp() }
        washington.tap()
        app.buttons["No"].firstMatch.tap()
        app.buttons[program].firstMatch.tap()
        app.buttons["Continue"].tap()
    }

    func testHomePickerQuestionsReadyAnswer() {
        pick("Riverbend Community Hospital")
        answer(program: "None of these")
        XCTAssertTrue(text("Ready to Check"))
        XCTAssertTrue(app.staticTexts["Free"].exists)
        XCTAssertFalse(app.staticTexts["Your first scan is free."].exists)
        app.buttons["Run Fast Scan"].tap()
        XCTAssertTrue(text("A Reduction Looks Likely", timeout: 60))
        XCTAssertTrue(text("The patient\u{2019}s household income, about 235% of the federal poverty guideline, falls in Riverbend Community Hospital\u{2019}s 75% tier."))
        XCTAssertTrue(app.staticTexts["This is not a guarantee. The hospital decides."].exists)
        XCTAssertTrue(app.buttons["Done for now"].exists)
        XCTAssertFalse(app.buttons["See Case review"].exists)
        app.buttons["Done for now"].tap()
        XCTAssertTrue(app.buttons["Check a hospital bill"].waitForExistence(timeout: 30))
    }

    func testMedicaidGoesStraightTo6g() {
        pick("Riverbend Community Hospital")
        answer(program: "Medicaid")
        XCTAssertTrue(text("Medicaid May Cover This Bill", timeout: 60))
        XCTAssertFalse(app.staticTexts["Ready to Check"].exists, "no 4a")
        XCTAssertTrue(app.staticTexts["Federal rule"].exists)
    }

    /// PR 6f, against the same server with the pay step on (playwright.config.ts's 3106 env; FAST_PAY_UI=1): the account's
    /// free scan on Riverbend, then each seam hospital whose second read (4b's) fails shows the picker's answer in 4b's
    /// place; Coral Cove's Try again reads it again in place and 4b comes back. HOSPITALS (comma separated) picks some of
    /// them and TEXT_SIZE a content size; SHOT_DIR keeps a screenshot of each.
    func testAHospitalThatCannotBeCheckedShowsWhyInFourBsPlace() throws {
        let env = ProcessInfo.processInfo.environment
        try XCTSkipUnless(env["FAST_PAY_UI"] == "1", "needs the local Fast Scan server with the pay step on")
        if let size = env["TEXT_SIZE"] {
            app.terminate()
            app.launchArguments += ["-UIPreferredContentSizeCategoryName", size]
            app.launch()
        }
        pick("Riverbend Community Hospital")
        answer(program: "None of these")
        XCTAssertTrue(text("Your first scan is free."))
        app.buttons["Run Fast Scan"].tap()
        XCTAssertTrue(text("A Reduction Looks Likely", timeout: 60))
        app.buttons["Done for now"].tap()
        let all = [
            ("Aspen Falls Hospital", "We Can\u{2019}t Check This Hospital Yet", "Aspen Falls Hospital is not one yet."),
            ("Birchwood Hospital", "We Can\u{2019}t Check This Hospital Yet", "Birchwood Hospital\u{2019}s policy does not set its help by income, so Snap cannot check it."),
            ("Coral Cove Hospital", "We Can\u{2019}t Check This Hospital Right Now", "Snap could not read Coral Cove Hospital\u{2019}s policy just now."),
        ]
        let wanted = env["HOSPITALS"].map { $0.split(separator: ",").map(String.init) }
        for (hospital, title, line) in all where wanted?.contains(where: { hospital.hasPrefix($0) }) ?? true {
            pick(hospital)
            answer(program: "None of these")
            XCTAssertTrue(text(title), hospital)
            XCTAssertTrue(app.staticTexts[line].exists, line)
            XCTAssertTrue(app.staticTexts["Nothing was charged."].exists)
            XCTAssertFalse(app.staticTexts["Ready to Check"].exists, "no 4b")
            XCTAssertFalse(app.buttons["Continue to payment"].exists)
            save("\(hospital.split(separator: " ")[0].lowercased())-\(env["TEXT_SIZE"] == nil ? "default" : "largest")")
            if title.hasSuffix("Right Now") {
                XCTAssertTrue(app.buttons["Pick another hospital"].exists)
                app.buttons["Try again"].tap()
                XCTAssertTrue(text("Ready to Check"), "4b again once it can be checked")
                XCTAssertFalse(app.staticTexts[title].exists)
            } else {
                XCTAssertTrue(app.buttons["Pick another hospital"].exists)
                app.buttons["Done for now"].tap()
            }
        }
    }

    private func save(_ name: String) {
        sleep(1)
        guard let dir = ProcessInfo.processInfo.environment["SHOT_DIR"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
    }

    func testAHospitalSnapCannotCheckIsRefusedAtThePicker() {
        pick("Juniper Ridge Medical Center")
        XCTAssertTrue(text("We Can\u{2019}t Check This Hospital Yet"))
        XCTAssertTrue(app.staticTexts["Nothing was charged."].exists)
        app.buttons["Pick another hospital"].tap()
        XCTAssertTrue(text("Which Hospital Sent the Bill?"))
    }
}
