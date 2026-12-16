import XCTest
@testable import KindredSnap

/// A16, the app's half: every Fast Scan line the app shows is the web's line for the same key, word for word. Both are
/// checked against FastScanLines.json (tests/fastScanAppLines.test.ts holds the web to it), so neither can drift alone.
final class FastScanLinesTests: XCTestCase {
    private struct File: Decodable {
        struct Case: Decodable {
            struct Lines: Decodable {
                struct Law: Decodable { let citation: String; let label: String; let next: String }
                let title: String
                let body: [String]
                let action: String?
                let law: Law?
                let foot: String?
                let fromPolicy: Bool
            }
            let name: String
            let answer: ScanAnswer
            let hospital: String
            let blanks: ScanBlanks
            let lines: Lines
        }
        struct Text: Decodable { let text: String; let web: String }
        let answers: [Case]
        /// web lines the app does not show, each with why (the App Store's purchase replaces them)
        let webOnly: [String: String]
        let strings: [String: Text]
        let questionErrors: [String: String]
        let states: [String: String]
    }

    /// The file beside this test, read from the source tree: the simulator runs on this Mac and sees it.
    private func file() throws -> File {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("FastScanLines.json")
        return try JSONDecoder().decode(File.self, from: Data(contentsOf: url))
    }

    func testEveryAnswerIsTheWebsWordForWord() throws {
        let f = try file()
        XCTAssertEqual(Set(f.answers.map(\.answer.key)), ["likely", "possible", "none", "silent", "cant", "unreachable", "qmb"])
        var split = 0
        for c in f.answers {
            let got = try FastScanLines.lines(c.answer, hospital: c.hospital, blanks: c.blanks)
            XCTAssertEqual(got.title, c.lines.title, c.name)
            XCTAssertEqual(got.body, c.lines.body, c.name)
            XCTAssertEqual(got.action, c.lines.action, c.name)
            XCTAssertEqual(got.law?.citation, c.lines.law?.citation, c.name)
            XCTAssertEqual(got.law?.label, c.lines.law?.label, c.name)
            XCTAssertEqual(got.law?.next, c.lines.law?.next, c.name)
            XCTAssertEqual(got.foot, c.lines.foot, c.name)
            XCTAssertEqual(got.fromPolicy, c.lines.fromPolicy, c.name)
            // the screen shows one line per body entry, so these are the web's lines one for one
            if got.body.count > 1 + c.answer.reasons.count { split += 1 }
        }
        XCTAssertGreaterThan(split, 0, "the fixture holds lines of more than one sentence, so the one-sentence-per-line split is checked")
    }

    func testEveryScreenStringIsTheWebs() throws {
        let f = try file()
        XCTAssertEqual(Set(FastScanText.all.keys), Set(f.strings.keys).subtracting(f.webOnly.keys), "a Fast Scan string the other side does not have")
        for (key, s) in f.strings where f.webOnly[key] == nil { XCTAssertEqual(FastScanText.all[key], s.text, key) }
        for (key, why) in f.webOnly {
            XCTAssertNotNil(f.strings[key], "webOnly names a shared key: \(key)")
            XCTAssertFalse(why.isEmpty, key)
        }
        XCTAssertEqual(FastScanText.questionErrors, f.questionErrors)
        XCTAssertEqual(USStates.names, f.states)
    }

    func testAMissingBlankShowsNoLine() {
        let a = ScanAnswer(key: "likely", screen: "6a", titleKey: "likely.title", bodyKey: "likely.body", reasons: [], footKey: nil, usesScan: true, caseReview: true)
        XCTAssertThrowsError(try FastScanLines.lines(a, hospital: "Larkfield Memorial Hospital", blanks: .empty))
        let unknown = ScanAnswer(key: "likely", screen: "6a", titleKey: "likely.title", bodyKey: "likely.body.future", reasons: [], footKey: nil, usesScan: true, caseReview: true)
        XCTAssertThrowsError(try FastScanLines.lines(unknown, hospital: "Larkfield Memorial Hospital", blanks: .empty))
        let more = ScanAnswer(key: "more", screen: "6d", titleKey: "more.title", bodyKey: "more.body.income", reasons: [], footKey: nil, usesScan: false, caseReview: false)
        XCTAssertThrowsError(try FastScanLines.lines(more, hospital: "Larkfield Memorial Hospital", blanks: .empty), "6d is not built")
    }

    func testTheBlanks() {
        XCTAssertEqual(FastScanLines.people(1), "one person")
        XCTAssertEqual(FastScanLines.people(10), "ten people")
        XCTAssertEqual(FastScanLines.people(11), "11 people")
        XCTAssertEqual(FastScanLines.level(40000), "400%")
        XCTAssertEqual(FastScanLines.level(25050), "250.5%")
        XCTAssertEqual(FastScanLines.pct(23534), "235")
        XCTAssertEqual(FastScanLines.pct(40040, levels: [40000]), "400.4")
        XCTAssertEqual(FastScanLines.pct(40000, levels: [40000]), "400")
        XCTAssertEqual(FastScanLines.income(6200000), "$62,000")
        XCTAssertEqual(FastScanLines.joinAnd(["Washington", "Oregon"]), "Washington and Oregon")
    }

    /// The questions check what the server's readAnswers checks, in its order, so a wrong answer stays on the questions.
    func testTheQuestionsCheckAsTheServerDoes() {
        let good = ScanForm(household: "2", income: "$37,560", state: "WA", insurance: "not_sure", programs: ["none"], balance: "")
        XCTAssertNil(good.problem())
        var f = good; f.income = ""; XCTAssertEqual(f.problem(), "income")
        f = good; f.income = "about 30k"; XCTAssertEqual(f.problem(), "income")
        f = good; f.income = "-5"; XCTAssertEqual(f.problem(), "income")
        f = good; f.household = "0"; XCTAssertEqual(f.problem(), "household")
        f = good; f.household = "21"; XCTAssertEqual(f.problem(), "household")
        f = good; f.household = "2.5"; XCTAssertEqual(f.problem(), "household")
        f = good; f.state = ""; XCTAssertEqual(f.problem(), "state")
        f = good; f.insurance = ""; XCTAssertEqual(f.problem(), "insurance")
        f = good; f.programs = ["food"]; XCTAssertEqual(f.problem(), "answers")
        f = good; f.balance = "1,250.50"; XCTAssertNil(f.problem())
        f = good; f.balance = "a lot"; XCTAssertEqual(f.problem(), "balance")
        f = good; f.income = ""; f.state = ""; XCTAssertEqual(f.problem(), "income", "the first wrong answer, in the server's order")
        XCTAssertEqual(ScanForm.cents("$37,560"), 3756000)
        XCTAssertEqual(ScanForm.cents("37560.5"), 3756050)
        XCTAssertNil(ScanForm.cents("37.555"))
        XCTAssertEqual(FastScanText.questionError("nope"), "Check your answers and try again.")
    }

    func testMedicaidOrQMBGoesStraightToTheAnswer() {
        XCTAssertTrue(ScanForm(programs: ["medicaid"]).federal)
        XCTAssertTrue(ScanForm(programs: ["qmb", "snap"]).federal)
        XCTAssertFalse(ScanForm(programs: ["snap", "none"]).federal)
    }
}
