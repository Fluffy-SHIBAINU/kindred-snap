import XCTest
@testable import KindredSnap

/// Answers every request from a table, and records what was sent.
final class StubProtocol: URLProtocol {
    nonisolated(unsafe) static var reply: (Int, String) = (200, "{}")
    nonisolated(unsafe) static var failure: URLError?
    nonisolated(unsafe) static var bytes: Data?
    nonisolated(unsafe) static var lastRequest: URLRequest?
    /// Answers taken in turn before `reply` (one per request), and every path asked, in order.
    nonisolated(unsafe) static var queue: [(Int, String)] = []
    nonisolated(unsafe) static var paths: [String] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        Self.lastRequest = request
        Self.paths.append(request.url!.path)
        let reply = Self.queue.isEmpty ? Self.reply : Self.queue.removeFirst()
        if let failure = Self.failure { client?.urlProtocol(self, didFailWithError: failure); return }
        let response = HTTPURLResponse(url: request.url!, statusCode: reply.0, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Self.bytes ?? Data(reply.1.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

final class APIClientTests: XCTestCase {
    private var token: String? = "tok"

    private func client() -> APIClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return APIClient(baseURL: URL(string: "http://127.0.0.1:3102")!, token: { [unowned self] in token }, configuration: config)
    }

    override func setUp() {
        StubProtocol.reply = (200, "{}")
        StubProtocol.failure = nil
        StubProtocol.bytes = nil
        StubProtocol.lastRequest = nil
        StubProtocol.queue = []
        StubProtocol.paths = []
    }

    // MARK: decoding

    func testNextAnswerIsARedirect() async throws {
        StubProtocol.reply = (200, #"{"next":"/case/c1/scan"}"#)
        let reply: Reply<QuestionsScreen> = try await client().screen("c1", "questions")
        XCTAssertEqual(reply, .next("/case/c1/scan"))
    }

    func testActionNextAndOk() async throws {
        StubProtocol.reply = (200, #"{"next":"/case/c1/done?sent=1"}"#)
        let next = try await client().act("c1", "send", query: "?income=1&hh=1")
        XCTAssertEqual(next, "/case/c1/done?sent=1")
        XCTAssertEqual(StubProtocol.lastRequest?.url?.absoluteString, "http://127.0.0.1:3102/api/v1/cases/c1/send?income=1&hh=1")
        StubProtocol.reply = (200, #"{"ok":true}"#)
        let none = try await client().act("c1", "delete")
        XCTAssertNil(none)
    }

    /// The home reply's contract, shared with the web: tests/apiV1.test.ts holds the server to HomeReply.json, and this
    /// holds the app to the same file, so neither side can drift alone.
    static func homeReply() throws -> String {
        try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("HomeReply.json"), encoding: .utf8)
    }

    func testHomeDecodesTheSharedReply() async throws {
        StubProtocol.reply = (200, try Self.homeReply())
        let home = try await client().home()
        XCTAssertFalse(home.signedIn)
        XCTAssertTrue(home.fastScan)
        XCTAssertEqual(home.home.entry, FastScanText.homeEntry, "W28, the same words as the questions' flow")
        XCTAssertEqual(home.home.steps.count, 3)
        XCTAssertFalse(home.home.closed.isEmpty)
        // nothing on Home is from a case, and no practice word reaches the app
        let words = try NSRegularExpression(pattern: "demo|practice|preview|sample|synthetic|simulat", options: .caseInsensitive)
        let raw = try Self.homeReply()
        XCTAssertEqual(words.numberOfMatches(in: raw, range: NSRange(raw.startIndex..., in: raw)), 0)
    }

    func testSessionGrantAndInvalidCode() async throws {
        StubProtocol.reply = (200, #"{"token":"abc","expiresAt":"2026-12-24T10:00:00.000Z"}"#)
        let grant = try await client().redeem(code: "c", verifier: "v")
        XCTAssertEqual(grant.token, "abc")
        let body = try JSONSerialization.jsonObject(with: StubProtocol.lastRequest!.httpBodyStreamData()) as? [String: String]
        XCTAssertEqual(body, ["code": "c", "verifier": "v"])
        StubProtocol.reply = (400, #"{"error":"invalid_code"}"#)
        await assertThrows(.invalidCode) { _ = try await self.client().redeem(code: "c", verifier: "v") }
    }

    func testProfileReadsAndSaves() async throws {
        StubProtocol.reply = (200, #"{"screen":"profile","email":"a@example.test","name":"<b>x</b>","message":"Saved."}"#)
        let reply: Reply<ProfileScreen> = try await client().profile(query: "?profile=saved")
        XCTAssertEqual(reply, .value(ProfileScreen(email: "a@example.test", name: "<b>x</b>", message: "Saved.")))
        XCTAssertEqual(StubProtocol.lastRequest?.url?.absoluteString, "http://127.0.0.1:3102/api/v1/profile?profile=saved")
        StubProtocol.reply = (200, #"{"screen":"profile","email":"a@example.test","name":null,"message":null}"#)
        let empty: Reply<ProfileScreen> = try await client().profile()
        XCTAssertEqual(empty, .value(ProfileScreen(email: "a@example.test", name: nil, message: nil)))

        StubProtocol.reply = (200, #"{"next":"/account?profile=saved"}"#)
        let next = try await client().saveProfile(name: "Ann")
        XCTAssertEqual(next, "/account?profile=saved")
        XCTAssertEqual(StubProtocol.lastRequest?.httpMethod, "POST")
        XCTAssertEqual(StubProtocol.lastRequest?.url?.path, "/api/v1/profile")
        let body = String(decoding: StubProtocol.lastRequest!.httpBodyStreamData(), as: UTF8.self)
        XCTAssertTrue(body.contains("name=\"name\"\r\n\r\nAnn\r\n"), body)
        XCTAssertEqual(body.components(separatedBy: "Content-Disposition").count - 1, 1, "the name is the only field: no account is named")
        StubProtocol.reply = (401, #"{"error":"unauthenticated"}"#)
        await assertThrows(.unauthenticated) { _ = try await self.client().saveProfile(name: "Ann") }
    }

    // MARK: Fast Scan (synthetic fixtures: fictional hospitals and households)

    func testHomeCarriesTheSwitch() async throws {
        let reply = try Self.homeReply()
        StubProtocol.reply = (200, reply)
        let on = try await client().home()
        XCTAssertTrue(on.fastScan)
        StubProtocol.reply = (200, reply.replacingOccurrences(of: #""fastScan": true"#, with: #""fastScan": false"#))
        let off = try await client().home()
        XCTAssertFalse(off.fastScan)
        XCTAssertEqual(off.home, on.home)
    }

    func testPickerSearch() async throws {
        StubProtocol.reply = (200, #"{"screen":"picker","query":"lark tacoma","hospitals":[{"ccn":"990001","name":"LARKFIELD MEMORIAL HOSPITAL","city":"TACOMA","state":"WA"}]}"#)
        let p = try await client().hospitals(query: "lark tacoma")
        XCTAssertEqual(p.hospitals, [Hospital(ccn: "990001", name: "LARKFIELD MEMORIAL HOSPITAL", city: "TACOMA", state: "WA")])
        XCTAssertEqual(StubProtocol.lastRequest?.url?.absoluteString, "http://127.0.0.1:3102/api/v1/hospitals?q=lark%20tacoma")
        StubProtocol.reply = (200, #"{"screen":"picker","query":"","hospitals":[]}"#)
        _ = try await client().hospitals(query: "")
        XCTAssertEqual(StubProtocol.lastRequest?.url?.absoluteString, "http://127.0.0.1:3102/api/v1/hospitals")
        StubProtocol.reply = (404, #"{"error":"not_found"}"#)
        await assertThrows(.notFound) { _ = try await self.client().hospitals(query: "x") }
    }

    func testPickStartsACaseOrIsRefusedAtThePicker() async throws {
        StubProtocol.reply = (200, #"{"next":"/case/c9/questions"}"#)
        let picked = try await client().pick(ccn: "990001")
        XCTAssertEqual(picked, .next("/case/c9/questions"))
        XCTAssertEqual(StubProtocol.lastRequest?.url?.path, "/api/v1/scan")
        let body = String(decoding: StubProtocol.lastRequest!.httpBodyStreamData(), as: UTF8.self)
        XCTAssertTrue(body.contains("name=\"ccn\"\r\n\r\n990001\r\n"), body)

        // each refusal the picker shows: not cleared, no income rules (W18), can't reach (W19, W20)
        let refusals: [(String, String, String, String)] = [
            ("cant", "cant.title", "cant.body", "We Can\u{2019}t Check This Hospital Yet"),
            ("cant", "cant.title", "cant.body.noIncomeRules", "We Can\u{2019}t Check This Hospital Yet"),
            ("unreachable", "unreachable.title", "unreachable.body", "We Can\u{2019}t Check This Hospital Right Now"),
        ]
        for (key, title, body, shown) in refusals {
            StubProtocol.reply = (200, #"{"screen":"scan","hospitalName":"Larkfield Memorial Hospital","answer":{"key":""# + key + #"","screen":"6f","titleKey":""# + title + #"","bodyKey":""# + body + #"","reasons":[],"footKey":"cant.nothingCharged","usesScan":false,"caseReview":false}}"#)
            guard case .refused(let r) = try await client().pick(ccn: "990002") else { return XCTFail("expected 6f for \(body)") }
            XCTAssertEqual(r.answer?.bodyKey, body)
            let lines = try FastScanLines.lines(XCTUnwrap(r.answer), hospital: r.hospitalName, blanks: .empty)
            XCTAssertEqual(lines.title, shown)
            XCTAssertEqual(lines.foot, "Nothing was charged.")
        }
    }

    func testQuestionsScreenWithEachErrorKey() async throws {
        for key in ["income", "household", "state", "insurance", "balance", "answers"] {
            StubProtocol.reply = (200, #"{"screen":"questions","id":"c9","code":"SNAP-AAAAAA","hospitalName":"Larkfield Memorial Hospital","household":"2","income":"37,560","homeState":"WA","insurance":"not_sure","programs":["snap"],"balance":"1,250","errorKey":""# + key + #"","error":"x"}"#)
            let reply: Reply<QuestionsScreen> = try await client().screen("c9", "questions", query: "?error=\(key)")
            guard case .value(let q) = reply else { return XCTFail("expected the questions") }
            XCTAssertEqual(q.errorKey, key)
            XCTAssertEqual(q.programs, ["snap"])
        }
        StubProtocol.reply = (200, #"{"screen":"questions","id":"c9","code":"SNAP-AAAAAA","hospitalName":"Larkfield Memorial Hospital","household":"1","income":"","homeState":null,"insurance":null,"programs":[],"balance":"","errorKey":null,"error":null}"#)
        let fresh: Reply<QuestionsScreen> = try await client().screen("c9", "questions")
        guard case .value(let q) = fresh else { return XCTFail("expected the questions") }
        XCTAssertNil(ReadyView.kept(q), "a new case keeps no answers: 4a sends it back to its questions")
    }

    func testRunScanSendsEveryProgramAndFollowsTheAnswer() async throws {
        StubProtocol.reply = (200, #"{"next":"/case/c9/scan"}"#)
        var form = ScanForm(household: "2", income: "37,560", state: "WA", insurance: "no", programs: ["snap", "none"], balance: "")
        let answered = try await client().runScan("c9", form)
        XCTAssertEqual(answered, "/case/c9/scan")
        XCTAssertEqual(StubProtocol.lastRequest?.url?.path, "/api/v1/cases/c9/scan")
        let body = String(decoding: StubProtocol.lastRequest!.httpBodyStreamData(), as: UTF8.self)
        XCTAssertEqual(body.components(separatedBy: "name=\"program\"").count - 1, 2, body)
        for part in ["name=\"income\"\r\n\r\n37,560", "name=\"household\"\r\n\r\n2", "name=\"state\"\r\n\r\nWA", "name=\"insurance\"\r\n\r\nno", "name=\"program\"\r\n\r\nsnap", "name=\"program\"\r\n\r\nnone"] {
            XCTAssertTrue(body.contains(part), part)
        }
        form.programs = []
        StubProtocol.reply = (200, #"{"next":"/case/c9/questions?error=balance"}"#)
        let rejected = try await client().runScan("c9", form)
        XCTAssertEqual(rejected, "/case/c9/questions?error=balance")
        XCTAssertFalse(String(decoding: StubProtocol.lastRequest!.httpBodyStreamData(), as: UTF8.self).contains("name=\"program\""))
    }

    func testFastScanRoutesWhenTheSwitchGoesOff() async {
        StubProtocol.reply = (404, #"{"error":"not_found"}"#)
        await assertThrows(.notFound) { _ = try await self.client().pick(ccn: "990001") }
        await assertThrows(.notFound) { _ = try await self.client().runScan("c9", ScanForm()) }
        await assertThrows(.notFound) { let _: Reply<ScanScreen> = try await self.client().screen("c9", "scan") }
        StubProtocol.reply = (409, #"{"error":"payment_needed"}"#)
        await assertThrows(.conflict) { _ = try await self.client().runScan("c9", ScanForm()) }
    }

    func testEveryAnswerScreenDecodes() async throws {
        // each key the server sends (6d is not built); several reasons on 6b, in the order given
        let answers: [(String, String, String, [String])] = [
            ("likely", "likely.title", "likely.body", []),
            ("possible", "possible.title", "likely.body", ["possible.body.insuredShare", "possible.body.bandLimit.condition", "possible.body.assets"]),
            ("possible", "possible.title", "possible.body.otherHelp", ["possible.body.otherHelp.upperLimit", "possible.body.uninsured"]),
            ("none", "none.title", "none.body.aboveLevels", []),
            ("none", "none.title", "none.body.residency", []),
            ("silent", "silent.title", "silent.body.gap.between", []),
            ("cant", "cant.title", "cant.body", []),
            ("unreachable", "unreachable.title", "unreachable.body", []),
            ("qmb", "qmb.title", "qmb.body", []),
            ("qmb", "qmb.title.medicaid", "qmb.body.medicaid", []),
        ]
        for (key, title, body, reasons) in answers {
            let reasonsJSON = "[" + reasons.map { "\"\($0)\"" }.joined(separator: ",") + "]"
            let foot = key == "cant" || key == "unreachable" ? "\"cant.nothingCharged\"" : "null"
            StubProtocol.reply = (200, """
            {"screen":"scan","id":"c9","code":"SNAP-AAAAAA","hospitalName":"Larkfield Memorial Hospital",
             "answer":{"key":"\(key)","screen":"6x","titleKey":"\(title)","bodyKey":"\(body)","reasons":\(reasonsJSON),"footKey":\(foot),"usesScan":true,"caseReview":\(key == "likely" || key == "possible")},
             "blanks":{"incomeCents":7200000,"people":1,"homeState":"Oregon","pct":45100,"discountPercent":60,"condition":"Applies to medically necessary care.",
               "levelPassed":40000,"upperLimit":50000,"namedBand":null,"gapBelow":15000,"gapAbove":20000,"uninsured":[{"discountPercent":40,"care":"all"}],
               "hardshipBillsPercent":null,"freeCareLevel":null,"ceilingLevel":null,"residencyStates":["Washington"]},
             "evidence":[{"path":"eligibility.discount_tiers","quote":"Patients up to 400% receive 60% off.","sourceId":null},{"path":"x","quote":"Patients up to 400% receive 60% off.","sourceId":null},{"path":"y","quote":null,"sourceId":null}],
             "sheetVersion":3}
            """)
            let reply: Reply<ScanScreen> = try await client().screen("c9", "scan")
            guard case .value(let s) = reply else { return XCTFail("expected the answer for \(body)") }
            XCTAssertEqual(s.answer.reasons, reasons)
            XCTAssertEqual(s.quotes, ["Patients up to 400% receive 60% off."], "each quote once, none empty")
            let lines = try FastScanLines.lines(s.answer, hospital: s.hospitalName, blanks: s.blanks)
            XCTAssertGreaterThanOrEqual(lines.body.count, 1 + reasons.count, "one line per sentence, each reason in the order given (\(body))")
            // the bar never offers Case review, whatever caseReview says (A9)
            XCTAssertFalse(ScanAnswerView.actions(key, caseId: s.id).contains { $0.label.localizedCaseInsensitiveContains("review") })
        }
    }

    func testANamedBandMayBeANumberOrTheSheetsOwnWords() throws {
        let b = try JSONDecoder().decode(ScanBlanks.Band.self, from: Data(#"{"min":400,"max":"600.5","terms":"Payment plans."}"#.utf8))
        XCTAssertEqual("\(b.min)-\(b.max)", "400-600.5")
    }

    // MARK: Fast Scan's pay step: Apple in-app purchase

    func testAPurchaseStartAsksForATokenAndSendsOnlyTheKindAndTheCase() async throws {
        StubProtocol.reply = (200, #"{"purchaseId":"8f1c2a4e-0000-4000-8000-000000000001","productId":"dev.kindred.snap.fastscan"}"#)
        let answer = try await client().startPurchase(caseId: "c9")
        XCTAssertEqual(answer, .buy(token: UUID(uuidString: "8f1c2a4e-0000-4000-8000-000000000001")!, productId: "dev.kindred.snap.fastscan"))
        let request = StubProtocol.lastRequest!
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.url?.path, "/api/v1/apple/purchase")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Cookie"), "kindred_session=tok", "the app's own session, as every call")
        let body = String(decoding: request.httpBodyStreamData(), as: UTF8.self)
        for part in ["name=\"kind\"\r\n\r\nfast_scan\r\n", "name=\"caseId\"\r\n\r\nc9\r\n"] { XCTAssertTrue(body.contains(part), part) }
        XCTAssertEqual(body.components(separatedBy: "Content-Disposition").count - 1, 2, "kind and caseId only: no price, no amount")
        // a token that is not a UUID, or no product, is not something to hand Apple
        for bad in [#"{"purchaseId":"not-a-uuid","productId":"dev.kindred.snap.fastscan"}"#, #"{"purchaseId":"8f1c2a4e-0000-4000-8000-000000000001","productId":""}"#, "{}", "<html></html>"] {
            StubProtocol.reply = (200, bad)
            let got = try await client().startPurchase(caseId: "c9")
            XCTAssertEqual(got, .refused(status: 200, code: nil), bad)
        }
    }

    func testEachPurchaseStartRefusalKeepsItsCode() async throws {
        let table: [(Int, String)] = [
            (400, "bad_request"), (403, "payments_off"), (404, "not_found"), (409, "already_answered"), (409, "no_answers"), (409, "not_charged"),
            (409, "not_needed"), (409, "cant_check"), (409, "not_a_scan_case"), (409, "try_again"), (429, "too_many_checkouts"),
        ]
        for (status, code) in table {
            StubProtocol.reply = (status, #"{"error":"\#(code)"}"#)
            let got = try await client().startPurchase(caseId: "c9")
            XCTAssertEqual(got, .refused(status: status, code: code), code)
        }
        StubProtocol.reply = (401, #"{"error":"unauthenticated"}"#)
        await assertThrows(.unauthenticated) { _ = try await self.client().startPurchase(caseId: "c9") }
        StubProtocol.failure = URLError(.notConnectedToInternet)
        await assertThrows(.offline) { _ = try await self.client().startPurchase(caseId: "c9") }
    }

    func testARecordSendsOnlyAppleSignedTransactionAndReadsTheServersState() async throws {
        StubProtocol.reply = (200, #"{"state":"recorded","caseId":"c9"}"#)
        let recorded = try await client().recordPurchase(signedTransaction: "eyJ.signed.jws")
        XCTAssertEqual(recorded, .recorded(caseId: "c9"))
        let request = StubProtocol.lastRequest!
        XCTAssertEqual(request.url?.path, "/api/v1/apple/transaction")
        let body = String(decoding: request.httpBodyStreamData(), as: UTF8.self)
        XCTAssertTrue(body.contains("name=\"signedTransaction\"\r\n\r\neyJ.signed.jws\r\n"))
        XCTAssertEqual(body.components(separatedBy: "Content-Disposition").count - 1, 1, "the signed transaction only: no price, product or status of the app's own")
        StubProtocol.reply = (200, #"{"state":"revoked","caseId":"c9"}"#)
        let revoked = try await client().recordPurchase(signedTransaction: "x")
        XCTAssertEqual(revoked, .revoked)
        // a state this build does not know finishes nothing
        StubProtocol.reply = (200, #"{"state":"something_new"}"#)
        let unknown = try await client().recordPurchase(signedTransaction: "x")
        XCTAssertEqual(unknown, .refused(status: 200, code: nil))
        for (status, code) in [(400, "bad_transaction"), (403, "payments_off"), (409, "other_account"), (409, "unknown_purchase"), (409, "try_again"), (503, "apple_unavailable")] {
            StubProtocol.reply = (status, #"{"error":"\#(code)"}"#)
            let got = try await client().recordPurchase(signedTransaction: "x")
            XCTAssertEqual(got, .refused(status: status, code: code), code)
        }
        StubProtocol.reply = (401, #"{"error":"unauthenticated"}"#)
        await assertThrows(.unauthenticated) { _ = try await self.client().recordPurchase(signedTransaction: "x") }
    }

    func testThePayScreenAndTheBeforeKeyDecode() async throws {
        for (step, next) in [("5a", #""/case/c9/scan""#), ("5b", "null"), ("5c", "null")] {
            StubProtocol.reply = (200, """
            {"screen":"pay","id":"c9","code":"SNAP-AAAAAA","hospitalName":"Riverbend Community Hospital","kind":"fast_scan","amountCents":99,"step":"\(step)","next":\(next)}
            """)
            let reply: Reply<PayScreen> = try await client().screen("c9", "pay")
            guard case .value(let p) = reply else { return XCTFail("expected the pay screen for \(step)") }
            XCTAssertEqual(p.step, step)
            XCTAssertEqual(p.amountCents, 99)
            XCTAssertEqual(p.next, step == "5a" ? "/case/c9/scan" : nil)
        }
        // nothing bought, refunded or disputed: the case's own screen
        StubProtocol.reply = (200, #"{"next":"/case/c9/questions"}"#)
        let moved: Reply<PayScreen> = try await client().screen("c9", "pay")
        XCTAssertEqual(moved, .next("/case/c9/questions"))
        let questions = #"{"screen":"questions","id":"c9","code":"SNAP-AAAAAA","hospitalName":"Riverbend","household":"1","income":"","homeState":null,"insurance":null,"programs":[],"balance":"","errorKey":null,"error":null"#
        for before in ["free", "free_first", "pay", "paid_unused", "rerun", "no_rerun"] {
            StubProtocol.reply = (200, questions + #","before":"\#(before)"}"#)
            let reply: Reply<QuestionsScreen> = try await client().screen("c9", "questions")
            guard case .value(let q) = reply else { return XCTFail(before) }
            XCTAssertEqual(q.before, before)
        }
        StubProtocol.reply = (200, questions + "}")
        let older: Reply<QuestionsScreen> = try await client().screen("c9", "questions")
        guard case .value(let q) = older else { return XCTFail("an older server") }
        XCTAssertNil(q.before)
    }

    /// 4b asks why the hospital cannot be checked (cant=1, PR 6f): each reason draws the picker's answer in 4b's place with
    /// the web's /ready buttons; no field, null, another form or an answer without approved words keeps 4b as before.
    func testReadyAsksWhyTheHospitalCannotBeCheckedAndDrawsTheWebsAnswerInFourBsPlace() async throws {
        let base = #"{"screen":"questions","id":"c9","code":"SNAP-AAAAAA","hospitalName":"Aspen Falls Hospital","household":"1","income":"37,560","homeState":"WA","insurance":"no","programs":[],"balance":"","errorKey":null,"error":null,"before":"#
        func answer(_ key: String, _ title: String, _ body: String) -> String {
            #"{"key":""# + key + #"","screen":"6f","titleKey":""# + title + #"","bodyKey":""# + body + #"","reasons":[],"footKey":"cant.nothingCharged","usesScan":false,"caseReview":false}"#
        }
        func ready(_ before: String, cant: String?) async throws -> QuestionsScreen {
            StubProtocol.reply = (200, base + "\"\(before)\"" + (cant.map { #","cant":"# + $0 } ?? "") + "}")
            let reply: Reply<QuestionsScreen> = try await client().screen("c9", "questions", query: "?cant=1")
            guard case .value(let q) = reply else { throw APIError.failed }
            return q
        }
        let pick = (path: "/scan", label: FastScanText.pickAnother), done = (path: "/", label: FastScanText.doneForNow)
        for (reason, key, title, body, heading, first, buttons) in [
            ("not_cleared", "cant", "cant.title", "cant.body", "We Can\u{2019}t Check This Hospital Yet", "Snap answers only from hospital policies we have read and checked.", [pick, done]),
            ("no_income_rules", "cant", "cant.title", "cant.body.noIncomeRules", "We Can\u{2019}t Check This Hospital Yet", "Aspen Falls Hospital\u{2019}s policy does not set its help by income, so Snap cannot check it.", [pick, done]),
            ("waive_unreachable", "unreachable", "unreachable.title", "unreachable.body", "We Can\u{2019}t Check This Hospital Right Now", "Snap could not read Aspen Falls Hospital\u{2019}s policy just now.", [(path: "/case/c9/ready", label: FastScanText.tryAgain), pick]),
        ] {
            let q = try await ready("pay", cant: #"{"reason":""# + reason + #"","answer":"# + answer(key, title, body) + "}")
            XCTAssertEqual(q.cant?.reason, reason)
            let r = try XCTUnwrap(ReadyView.refusal(q), reason)
            XCTAssertEqual(r.lines.title, heading)
            XCTAssertEqual(r.lines.body.first, first)
            XCTAssertEqual(r.lines.foot, "Nothing was charged.")
            // the web's ScanAnswerBar, in order; W19's Try again is this ready screen (read again in place), primary
            XCTAssertEqual(r.actions.map(\.path), buttons.map(\.path), reason)
            XCTAssertEqual(r.actions.map(\.label), buttons.map(\.label), reason)
            XCTAssertEqual(r.actions.map(\.primary), [true, false])
        }
        // the hospital can be checked, an older server, or not 4b: 4b (or the form) as before
        let checkable = try await ready("pay", cant: "null"), older = try await ready("pay", cant: nil)
        XCTAssertNil(checkable.cant)
        XCTAssertNil(older.cant)
        XCTAssertNil(ReadyView.refusal(checkable))
        XCTAssertNil(ReadyView.refusal(older))
        for before in ["free", "free_first", "paid_unused", "rerun"] {
            let q = try await ready(before, cant: #"{"reason":"not_cleared","answer":"# + answer("cant", "cant.title", "cant.body") + "}")
            XCTAssertNil(ReadyView.refusal(q), before)
        }
        // a key or body the app has no approved words for: never a line with a hole in it, so 4b as before
        let unknown = try await ready("pay", cant: #"{"reason":"later","answer":"# + answer("cant", "cant.title", "cant.body.later") + "}")
        XCTAssertNotNil(unknown.cant)
        XCTAssertNil(ReadyView.refusal(unknown))
    }

    /// Each `before` key draws the web's form: free and rerun the plain 4a, free_first with its line, paid_unused with
    /// no price and its two lines, pay the 4b, no_rerun the stored answer; a key this build does not know, the plain 4a.
    func testEachBeforeFormIsTheWebs() {
        XCTAssertEqual(ReadyForm.of("free"), .free)
        XCTAssertEqual(ReadyForm.of("rerun"), .free)
        XCTAssertEqual(ReadyForm.of(nil), .free)
        XCTAssertEqual(ReadyForm.of("future_form"), .free)
        XCTAssertEqual(ReadyForm.of("free_first"), .firstFree)
        XCTAssertEqual(ReadyForm.of("paid_unused"), .paidUnused)
        XCTAssertEqual(ReadyForm.of("pay"), .pay)
        XCTAssertEqual(ReadyForm.of("no_rerun"), .noRerun)
    }

    // MARK: errors

    func testStatusMapping() async {
        let table: [(Int, APIError)] = [(401, .unauthenticated), (403, .refused), (404, .notFound), (409, .conflict), (413, .tooLarge), (500, .failed), (502, .failed)]
        for (status, error) in table {
            StubProtocol.reply = (status, "<html>Internal Server Error</html>")
            await assertThrows(error) { let _: Reply<AccountScreen> = try await self.client().account() }
        }
    }

    func testBadJSONIsAFailure() async {
        StubProtocol.reply = (200, "<html></html>")
        await assertThrows(.failed) { let _: Reply<AccountScreen> = try await self.client().account() }
    }

    func testOffline() async {
        for code in [URLError.Code.notConnectedToInternet, .cannotConnectToHost, .networkConnectionLost] {
            StubProtocol.failure = URLError(code)
            await assertThrows(.offline) { _ = try await self.client().home() }
        }
        StubProtocol.failure = URLError(.badServerResponse)
        await assertThrows(.failed) { _ = try await self.client().home() }
    }

    func testTooLargeIsRefusedBeforeSending() async {
        let big = Upload(data: Data(count: APIClient.maxBodyBytes + 1), filename: "a.pdf", mimeType: "application/pdf")
        await assertThrows(.tooLarge) { _ = try await self.client().act("c1", "notice", upload: big) }
        XCTAssertNil(StubProtocol.lastRequest)
    }

    // MARK: the session travels as the browser's cookie, and only when there is one

    func testCookieHeader() async throws {
        _ = try? await client().home()
        XCTAssertEqual(StubProtocol.lastRequest?.value(forHTTPHeaderField: "Cookie"), "kindred_session=tok")
        token = nil
        _ = try? await client().home()
        XCTAssertNil(StubProtocol.lastRequest?.value(forHTTPHeaderField: "Cookie"))
    }

    func testCaseIdIsOneSegment() {
        XCTAssertEqual(APIClient.segment("walk-AB12CD"), "walk-AB12CD")
        XCTAssertEqual(APIClient.segment("../account?x"), "%2E%2E%2Faccount%3Fx")
    }

    func testMultipart() {
        let body = String(decoding: APIClient.multipart(fields: ["demo": "main"], upload: Upload(data: Data("PDF".utf8), filename: "b\".pdf", mimeType: "application/pdf"), boundary: "B"), as: UTF8.self)
        XCTAssertTrue(body.contains("Content-Disposition: form-data; name=\"demo\"\r\n\r\nmain\r\n"))
        XCTAssertTrue(body.contains("name=\"document\"; filename=\"b.pdf\"\r\nContent-Type: application/pdf\r\n\r\nPDF\r\n"))
        XCTAssertTrue(body.hasSuffix("--B--\r\n"))
    }

    private func assertThrows(_ expected: APIError, file: StaticString = #filePath, line: UInt = #line, _ run: () async throws -> Void) async {
        do {
            try await run()
            XCTFail("expected \(expected)", file: file, line: line)
        } catch let e as APIError {
            XCTAssertEqual(e, expected, file: file, line: line)
        } catch {
            XCTFail("unexpected \(error)", file: file, line: line)
        }
    }
}

extension URLRequest {
    /// URLProtocol sees the body as a stream.
    func httpBodyStreamData() -> Data {
        if let httpBody { return httpBody }
        guard let stream = httpBodyStream else { return Data() }
        stream.open()
        defer { stream.close() }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        return data
    }
}

/// "Delete my account": the session goes from the Keychain only after the server said the account is deleted.
@MainActor
final class DeleteAccountTests: XCTestCase {
    private var keychain: Keychain!

    override func setUp() {
        StubProtocol.reply = (200, "{}")
        StubProtocol.failure = nil
        StubProtocol.bytes = nil
        StubProtocol.lastRequest = nil
        StubProtocol.queue = []
        StubProtocol.paths = []
        keychain = Keychain(service: "dev.kindred.snap.tests.\(UUID().uuidString)")
        keychain.save(SessionGrant(token: "synthetic-token", expiresAt: Date().addingTimeInterval(3600)))
    }

    override func tearDown() { keychain.delete() }

    private func app() -> AppModel {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let app = AppModel(baseURL: URL(string: "http://127.0.0.1:3102")!, keychain: keychain, configuration: config)
        app.signedIn = true
        app.path = [.account(query: "")]
        return app
    }

    func testDeletedForgetsTheSessionAndGoesToTheSignedOutStart() async {
        StubProtocol.reply = (200, #"{"ok":true}"#)
        let app = app()
        let message = await app.deleteAccount(atIssuer: false)
        XCTAssertNil(message)
        XCTAssertEqual(StubProtocol.lastRequest?.httpMethod, "POST")
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/account/delete"])
        XCTAssertEqual(StubProtocol.lastRequest?.value(forHTTPHeaderField: "Cookie"), "kindred_session=synthetic-token")
        XCTAssertNil(keychain.token())
        XCTAssertFalse(app.signedIn)
        XCTAssertEqual(app.path, [])
    }

    func testAFailedDeleteKeepsTheSessionToTryAgain() async {
        StubProtocol.reply = (500, #"{"error":"failed"}"#)
        let app = app()
        let message = await app.deleteAccount(atIssuer: false)
        XCTAssertEqual(message, "Your account was not deleted. Try again.")
        XCTAssertEqual(keychain.token(), "synthetic-token")
        XCTAssertTrue(app.signedIn)
        XCTAssertEqual(app.path, [.account(query: "")])
    }

    func testOfflineKeepsTheSession() async {
        StubProtocol.failure = URLError(.notConnectedToInternet)
        let app = app()
        let message = await app.deleteAccount(atIssuer: false)
        XCTAssertEqual(message, Copy.offline)
        XCTAssertEqual(keychain.token(), "synthetic-token")
    }

    func testAnEndedSessionIsNotReportedAsAFailedDelete() async {
        StubProtocol.reply = (401, #"{"error":"unauthenticated"}"#)
        let app = app()
        let message = await app.deleteAccount(atIssuer: false)
        XCTAssertEqual(message, "Your account was not deleted. Try again.")
        XCTAssertFalse(app.signedIn)
        XCTAssertEqual(app.path, [.account(query: "")])
    }

    func testTheProfileCarriesTheDeleteStepAndAnOlderServerDoesNot() throws {
        let with = try APIClient.decoder.decode(ProfileScreen.self, from: Data(#"{"screen":"profile","email":"a@example.test","name":null,"message":null,"deleteText":"This deletes your account."}"#.utf8))
        XCTAssertEqual(with.deleteText, "This deletes your account.")
        let without = try APIClient.decoder.decode(ProfileScreen.self, from: Data(#"{"screen":"profile","email":"a@example.test","name":null,"message":null}"#.utf8))
        XCTAssertNil(without.deleteText)
    }
}

/// "Delete this scan": Account with the server's message once the case is deleted; otherwise the case stays, to try again.
@MainActor
final class DeleteScanTests: XCTestCase {
    private var keychain: Keychain!

    override func setUp() {
        StubProtocol.reply = (200, "{}")
        StubProtocol.failure = nil
        StubProtocol.bytes = nil
        StubProtocol.lastRequest = nil
        StubProtocol.queue = []
        StubProtocol.paths = []
        keychain = Keychain(service: "dev.kindred.snap.tests.\(UUID().uuidString)")
        keychain.save(SessionGrant(token: "synthetic-token", expiresAt: Date().addingTimeInterval(3600)))
    }

    override func tearDown() { keychain.delete() }

    private func app() -> AppModel {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let app = AppModel(baseURL: URL(string: "http://127.0.0.1:3102")!, keychain: keychain, configuration: config)
        app.signedIn = true
        app.fastScan = true
        app.path = [.picker(fromBill: false, query: ""), .caseScreen(id: "case-1", name: "questions", query: ""), .caseScreen(id: "case-1", name: "scan", query: "")]
        return app
    }

    func testDeletedOpensAccountAloneWithTheMessage() async {
        StubProtocol.reply = (200, #"{"next":"/account?profile=scan_deleted"}"#)
        let app = app()
        app.scanDrafts["case-1"] = ScanForm()
        let message = await app.deleteScan("case-1")
        XCTAssertNil(message)
        XCTAssertNil(app.scanDrafts["case-1"])
        XCTAssertEqual(StubProtocol.lastRequest?.httpMethod, "POST")
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/cases/case-1/delete"])
        XCTAssertEqual(app.path, [.account(query: "?profile=scan_deleted")])
    }

    func testNotDeletedStaysOnTheCaseToTryAgain() async {
        StubProtocol.reply = (500, #"{"error":"delete_failed"}"#)
        let app = app()
        let before = app.path
        let message = await app.deleteScan("case-1")
        XCTAssertEqual(message, "Your scan was not deleted. Try again.")
        XCTAssertEqual(app.path, before)
        XCTAssertTrue(app.signedIn)
    }

    func testOfflineSaysSo() async {
        StubProtocol.failure = URLError(.notConnectedToInternet)
        let app = app()
        let message = await app.deleteScan("case-1")
        XCTAssertEqual(message, Copy.offline)
    }

    func testTheScreensCarryThePhotoAndAnOlderServerDoesNot() throws {
        let base = #""screen":"questions","id":"c","code":"SNAP-AAAAAA","hospitalName":"Synthetic Test Hospital","household":"","income":"","homeState":null,"insurance":null,"programs":[],"balance":"","errorKey":null,"error":null"#
        let with = try APIClient.decoder.decode(QuestionsScreen.self, from: Data("{\(base),\"photo\":true}".utf8))
        XCTAssertEqual(with.photo, true)
        let without = try APIClient.decoder.decode(QuestionsScreen.self, from: Data("{\(base)}".utf8))
        XCTAssertNil(without.photo)
    }
}
