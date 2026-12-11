import XCTest
@testable import KindredSnap

/// Answers every request from a table, and records what was sent.
final class StubProtocol: URLProtocol {
    nonisolated(unsafe) static var reply: (Int, String) = (200, "{}")
    nonisolated(unsafe) static var failure: URLError?
    nonisolated(unsafe) static var bytes: Data?
    nonisolated(unsafe) static var lastRequest: URLRequest?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        Self.lastRequest = request
        if let failure = Self.failure { client?.urlProtocol(self, didFailWithError: failure); return }
        let response = HTTPURLResponse(url: request.url!, statusCode: Self.reply.0, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Self.bytes ?? Data(Self.reply.1.utf8))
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
    }

    // MARK: decoding

    func testWorkingScreenDecodesEvenWithNext() async throws {
        StubProtocol.reply = (200, """
        {"screen":"working","id":"c1","code":"SNAP-AAAAAA","state":"reading_bill","variant":"working",
         "steps":[{"key":"bill","title":"Reading the bill","status":"active","summary":""}],
         "current":{"key":"bill","title":"Reading the bill","status":"active","summary":""},
         "next":"/case/c1/result","poll":true,"readingBill":true,"hospitalName":"Riverbend","balanceCents":46600,
         "due":{"balanceCents":46600,"dueShort":"Nov 30","daysLeftText":"21 days left"},"error":null,"review":[],
         "caseHref":"/case/c1","resultHref":null}
        """)
        let reply: Reply<WorkingScreen> = try await client().screen("c1", "working")
        guard case .value(let w) = reply else { return XCTFail("expected the screen, got \(reply)") }
        XCTAssertEqual(w.next, "/case/c1/result")
        XCTAssertEqual(w.steps.first?.status, .active)
        XCTAssertEqual(w.due?.balanceCents, 46600)
    }

    func testNextAnswerIsARedirect() async throws {
        StubProtocol.reply = (200, #"{"next":"/case/c1/income"}"#)
        let reply: Reply<IncomeScreen> = try await client().screen("c1", "income")
        XCTAssertEqual(reply, .next("/case/c1/income"))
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

    func testHomeDecodes() async throws {
        StubProtocol.reply = (200, """
        {"signedIn":true,"demoOnly":true,"preview":{"firstName":"Dorothy","hospital":"Riverbend","percent":75,
        "billLine":{"n":3,"code":"Q9967","description":"Contrast","serviceDate":"2026-09-14","chargeCents":24000,"source":{"documentId":"d","page":1,"line":3}},
        "msnLine":{"n":3,"code":"Q9967","service":"Q9967 Contrast (2026-09-14)","youMayBeBilledCents":0,"note":"x"},
        "owesCents":46600,"allowedCents":22600,"estimate":{"cents":40950,"parts":[]},"correctedCents":22600,
        "statementDate":"2026-10-20","dueDate":"2026-11-30","policyMatched":true}}
        """)
        let home = try await client().home()
        XCTAssertTrue(home.signedIn)
        XCTAssertEqual(home.preview.estimate.cents, 40950)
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

    // MARK: errors

    func testStatusMapping() async {
        let table: [(Int, APIError)] = [(401, .unauthenticated), (403, .refused), (404, .notFound), (413, .tooLarge), (500, .failed), (502, .failed)]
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
        await assertThrows(.tooLarge) { _ = try await self.client().createCase(big) }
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

    func testPracticeBillIsAPNGSentWithoutASession() async throws {
        token = nil
        StubProtocol.bytes = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3])
        let url = try await client().practiceBill()
        XCTAssertEqual(url.lastPathComponent, "kindred-snap-practice-bill.png")
        XCTAssertEqual(try Data(contentsOf: url), StubProtocol.bytes)
        XCTAssertNil(StubProtocol.lastRequest?.value(forHTTPHeaderField: "Cookie"))
        StubProtocol.bytes = Data("%PDF-1.7".utf8)
        do { _ = try await client().practiceBill(); XCTFail("a PDF is not the practice bill") } catch { XCTAssertEqual(error as? APIError, .failed) }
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
