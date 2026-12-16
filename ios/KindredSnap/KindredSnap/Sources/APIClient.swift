import Foundation

/// What a call can end in, besides its value. Each maps to one on-screen state.
enum APIError: Error, Equatable {
    /// 401: no session, or it ended. The app shows the sign-in prompt.
    case unauthenticated
    /// 404: no such case, or not this account's.
    case notFound
    /// 403: the server refused the request.
    case refused
    /// 413: the file is over the upload limit.
    case tooLarge
    /// 409: the server will not run this now (a Fast Scan's payment_needed: the case has no scan to run on, so 4b).
    case conflict
    /// No network.
    case offline
    /// 400 invalid_code from POST /api/v1/session.
    case invalidCode
    /// Any other answer.
    case failed
}

/// A screen loader or an action answers a value, or the path of the screen the web would redirect to.
enum Reply<T: Equatable>: Equatable {
    case value(T)
    case next(String)
}

/// What POST /api/v1/apple/purchase answered: the token to hand Apple and the product to buy, or a refusal (403
/// payments_off, 404, 409 with a Fast Scan's reason or try_again, 429 too_many_checkouts, 400 bad_request).
enum PurchaseStart: Equatable {
    case buy(token: UUID, productId: String)
    case refused(status: Int, code: String?)
}

/// What POST /api/v1/apple/transaction answered. `recorded` and `revoked` let the app finish the transaction; a refusal
/// keeps it unfinished for a later try (409 other_account: it belongs to another Kindred account, and is never finished here).
enum PurchaseRecord: Equatable {
    case recorded(caseId: String?)
    case revoked
    case refused(status: Int, code: String?)
}

/// One upload: the file's bytes, its name and its media type, sent as the form field `field`.
struct Upload: Equatable {
    let data: Data
    let filename: String
    let mimeType: String
    var field = "document"
}

/// The app's side of /api/v1. The session travels as the same cookie a browser sends (kindred_session); URLSession's
/// own cookie store is off, so nothing else the server sets is kept.
final class APIClient {
    /// The server's body limit (MAX_BODY_BYTES in src/lib/server/api.ts). Larger files are refused before sending.
    static let maxBodyBytes = 8 * 1024 * 1024

    let baseURL: URL
    private let session: URLSession
    private let token: () -> String?

    init(baseURL: URL, token: @escaping () -> String?, configuration: URLSessionConfiguration = .ephemeral) {
        self.baseURL = baseURL
        self.token = token
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        // income, notice and a bill upload run the whole investigation inside the request (maxDuration 60 on the server)
        configuration.timeoutIntervalForRequest = 90
        session = URLSession(configuration: configuration)
    }

    // MARK: Calls

    func home() async throws -> HomeData {
        try Self.value(try await get("/api/v1/home"))
    }

    /// A case screen: `/api/v1/cases/<id>/<name><query>`.
    func screen<T: Decodable & Equatable>(_ id: String, _ name: String, query: String = "") async throws -> Reply<T> {
        try Self.decodeReply(try await get("/api/v1/cases/\(Self.segment(id))/\(name)\(query)"))
    }

    func account() async throws -> Reply<AccountScreen> { try Self.decodeReply(try await get("/api/v1/account")) }

    func profile(query: String = "") async throws -> Reply<ProfileScreen> { try Self.decodeReply(try await get("/api/v1/profile\(query)")) }

    /// Saves the name; answers /account with the message to show (saved, too long, failed), as the web redirects.
    func saveProfile(name: String) async throws -> String? {
        try await post("/api/v1/profile", fields: ["name": name], upload: nil)
    }

    /// POST /api/v1/account/delete: deletes the session's own account. Returns on 2xx; any other answer throws, and
    /// nothing was deleted that the next try does not finish.
    func deleteAccount() async throws {
        _ = try await postData("/api/v1/account/delete", fields: [], upload: nil)
    }

    func resume(query: String = "") async throws -> Reply<ResumeScreen> { try Self.decodeReply(try await get("/api/v1/resume\(query)")) }

    /// POST /api/v1/cases/<id>/<action><query>. Answers the next screen's path, or nil when the screen should reload.
    func act(_ id: String, _ action: String, fields: [String: String] = [:], upload: Upload? = nil, query: String = "") async throws -> String? {
        try await post("/api/v1/cases/\(Self.segment(id))/\(action)\(query)", fields: fields, upload: upload)
    }

    // MARK: Fast Scan (each answers 404 while the server's switch is off)

    /// GET /api/v1/hospitals?q=: the picker's search by name or city.
    func hospitals(query: String) async throws -> PickerScreen {
        var c = URLComponents()
        c.path = "/api/v1/hospitals"
        if !query.isEmpty { c.queryItems = [URLQueryItem(name: "q", value: query)] }
        return try Self.value(try await get(c.string ?? "/api/v1/hospitals"))
    }

    /// POST /api/v1/scan (ccn): a new case and its questions, or 6f when Snap may not answer from that hospital.
    func pick(ccn: String) async throws -> PickResult {
        let data = try await postData("/api/v1/scan", fields: [("ccn", ccn)], upload: nil)
        if let n = try? Self.decoder.decode(NextBody.self, from: data) { return .next(n.next) }
        return .refused(try Self.value(data))
    }

    /// POST /api/v1/cases/<id>/scan: the questions' answers, checked again, then the scan. Answers the answer screen's
    /// path, or the questions' with `?error=<key>` when an answer is wrong.
    func runScan(_ id: String, _ form: ScanForm) async throws -> String? {
        try await post("/api/v1/cases/\(Self.segment(id))/scan", fields: form.fields, upload: nil)
    }

    /// POST /api/v1/apple/purchase (kind=fast_scan, caseId): the server's checks (the web checkout's), then the token
    /// Apple carries back in the transaction (appAccountToken) and the product id. 401 and no network throw.
    func startPurchase(caseId: String) async throws -> PurchaseStart {
        let (data, status) = try await sendForm("/api/v1/apple/purchase", fields: [("kind", "fast_scan"), ("caseId", caseId)])
        return try Self.purchaseStart(data, status: status)
    }

    /// POST /api/v1/apple/transaction (signedTransaction): Apple's signed transaction, which the server verifies and
    /// records. The app states nothing else: no price, no product, no status. 401 and no network throw.
    func recordPurchase(signedTransaction: String) async throws -> PurchaseRecord {
        let (data, status) = try await sendForm("/api/v1/apple/transaction", fields: [("signedTransaction", signedTransaction)])
        return try Self.purchaseRecord(data, status: status)
    }

    // MARK: Bill photo (BILL_PHOTO; each answers 404 while the server's switch is off)

    /// POST /api/v1/scan/photo (photo, consent): the four values read, the server's hospital match and the list's search,
    /// or the refusal's code. Asked only after the person agreed on this device.
    func readPhoto(_ jpeg: Data) async throws -> PhotoReadResult {
        let (data, status) = try await sendForm("/api/v1/scan/photo", fields: [("consent", "yes")], upload: PhotoPrep.upload(jpeg))
        return try Self.photoRead(data, status: status)
    }

    /// POST /api/v1/scan with the photo and the values the person confirmed: the same start as a pick, which keeps the
    /// photo with the new case. Answers the questions' path, 6f, or a refusal's code (nothing stored).
    func startFromPhoto(ccn: String, jpeg: Data, amount: String, statementDate: String) async throws -> PhotoStart {
        let fields = [("ccn", ccn), ("consent", "yes"), ("amount", amount), ("statementDate", statementDate)]
        let (data, status) = try await sendForm("/api/v1/scan", fields: fields, upload: PhotoPrep.upload(jpeg))
        return try Self.photoStart(data, status: status)
    }

    private func sendForm(_ path: String, fields: [(String, String)], upload: Upload? = nil) async throws -> (Data, Int) {
        let boundary = "snap-\(UUID().uuidString)"
        var request = URLRequest(url: url(path))
        request.httpMethod = "POST"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        request.httpBody = Self.multipart(fields: fields, upload: upload, boundary: boundary)
        return try await send(request)
    }

    func resumeByCode(_ code: String) async throws -> String? {
        try await post("/api/v1/resume", fields: ["code": code], upload: nil)
    }

    func redeem(code: String, verifier: String) async throws -> SessionGrant {
        var request = URLRequest(url: url("/api/v1/session"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["code": code, "verifier": verifier])
        let (data, status) = try await send(request)
        if status == 400, Self.errorCode(data) == "invalid_code" { throw APIError.invalidCode }
        try Self.check(status)
        return try Self.decoder.decode(SessionGrant.self, from: data)
    }

    // MARK: Transport

    private func url(_ path: String) -> URL {
        URL(string: path, relativeTo: baseURL)!.absoluteURL
    }

    private func get(_ path: String) async throws -> Data {
        let (data, status) = try await send(URLRequest(url: url(path)))
        try Self.check(status)
        return data
    }

    private func post(_ path: String, fields: [String: String], upload: Upload?) async throws -> String? {
        try await post(path, fields: fields.sorted(by: { $0.key < $1.key }).map { ($0.key, $0.value) }, upload: upload)
    }

    private func post(_ path: String, fields: [(String, String)], upload: Upload?) async throws -> String? {
        switch try Self.decodeReply(try await postData(path, fields: fields, upload: upload)) as Reply<Ok> {
        case .next(let next): return next
        case .value: return nil
        }
    }

    private func postData(_ path: String, fields: [(String, String)], upload: Upload?) async throws -> Data {
        if let upload, upload.data.count > Self.maxBodyBytes { throw APIError.tooLarge }
        let boundary = "snap-\(UUID().uuidString)"
        var request = URLRequest(url: url(path))
        request.httpMethod = "POST"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        request.httpBody = Self.multipart(fields: fields, upload: upload, boundary: boundary)
        let (data, status) = try await send(request)
        try Self.check(status)
        return data
    }

    private func send(_ request: URLRequest) async throws -> (Data, Int) {
        var request = request
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token = token() { request.setValue("kindred_session=\(token)", forHTTPHeaderField: "Cookie") }
        do {
            let (data, response) = try await session.data(for: request)
            return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
        } catch let error as URLError {
            throw Self.map(error)
        }
    }

    // MARK: Pure parts (unit-tested)

    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let s = try decoder.singleValueContainer().decode(String.self)
            let f = ISO8601DateFormatter()
            f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let date = f.date(from: s) ?? ISO8601DateFormatter().date(from: s) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "date \(s)"))
        }
        return d
    }()

    static func map(_ error: URLError) -> APIError {
        switch error.code {
        case .notConnectedToInternet, .networkConnectionLost, .cannotConnectToHost, .cannotFindHost, .dataNotAllowed, .internationalRoamingOff, .timedOut:
            .offline
        default:
            .failed
        }
    }

    /// Status to error. A 2xx passes; a 500 may carry Next's HTML page, so no body is read here.
    static func check(_ status: Int) throws {
        switch status {
        case 200..<300: return
        case 401: throw APIError.unauthenticated
        case 403: throw APIError.refused
        case 404: throw APIError.notFound
        case 409: throw APIError.conflict
        case 413: throw APIError.tooLarge
        default: throw APIError.failed
        }
    }

    /// A purchase start's answer: 2xx with a UUID token and a product id; anything else is a refusal with the status and code.
    static func purchaseStart(_ data: Data, status: Int) throws -> PurchaseStart {
        if status == 401 { throw APIError.unauthenticated }
        if (200..<300).contains(status) {
            struct Body: Decodable { let purchaseId: String; let productId: String }
            guard let b = try? decoder.decode(Body.self, from: data), let token = UUID(uuidString: b.purchaseId), !b.productId.isEmpty else {
                return .refused(status: status, code: nil)
            }
            return .buy(token: token, productId: b.productId)
        }
        return .refused(status: status, code: errorCode(data))
    }

    /// A record's answer: 2xx `recorded` (with its case) or `revoked`; anything else, an unknown state included, is a refusal.
    static func purchaseRecord(_ data: Data, status: Int) throws -> PurchaseRecord {
        if status == 401 { throw APIError.unauthenticated }
        if (200..<300).contains(status) {
            struct Body: Decodable { let state: String; let caseId: String? }
            switch try? decoder.decode(Body.self, from: data) {
            case let b? where b.state == "recorded": return .recorded(caseId: b.caseId)
            case let b? where b.state == "revoked": return .revoked
            default: return .refused(status: status, code: nil)
            }
        }
        return .refused(status: status, code: errorCode(data))
    }

    /// A photo read's answer: 2xx the read; 401 and 404 (the switch went off) throw; anything else is its code.
    static func photoRead(_ data: Data, status: Int) throws -> PhotoReadResult {
        if status == 401 { throw APIError.unauthenticated }
        if status == 404 { throw APIError.notFound }
        if (200..<300).contains(status), let r = try? decoder.decode(PhotoRead.self, from: data) { return .read(r) }
        return .refused(errorCode(data) ?? "failed")
    }

    /// A photo start's answer: `{next}`, 6f, or a refusal's code; 401 and 404 throw.
    static func photoStart(_ data: Data, status: Int) throws -> PhotoStart {
        if status == 401 { throw APIError.unauthenticated }
        if status == 404 { throw APIError.notFound }
        if (200..<300).contains(status) {
            if let n = try? decoder.decode(NextBody.self, from: data) { return .next(n.next) }
            if let r = try? decoder.decode(PickerRefusal.self, from: data) { return .refused(r) }
        }
        return .error(errorCode(data) ?? "failed")
    }

    private struct Ok: Decodable, Equatable {}
    private struct NextBody: Decodable { let next: String }
    private struct ScreenTag: Decodable { let screen: String }

    /// A body with `screen` is the screen (working JSON also carries `next`); else `{next}`; else the value itself.
    static func decodeReply<T: Decodable & Equatable>(_ data: Data) throws -> Reply<T> {
        if (try? decoder.decode(ScreenTag.self, from: data)) == nil, let n = try? decoder.decode(NextBody.self, from: data) {
            return .next(n.next)
        }
        return .value(try value(data))
    }

    static func value<T: Decodable>(_ data: Data) throws -> T {
        do { return try decoder.decode(T.self, from: data) } catch { throw APIError.failed }
    }

    static func errorCode(_ data: Data) -> String? {
        (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
    }

    /// One path segment: a case id never adds a slash or a query.
    static func segment(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_"))) ?? s
    }

    static func multipart(fields: [String: String], upload: Upload?, boundary: String) -> Data {
        multipart(fields: fields.sorted(by: { $0.key < $1.key }).map { ($0.key, $0.value) }, upload: upload, boundary: boundary)
    }

    /// Fields in the order given; a name may repeat (the questions' `program` boxes).
    static func multipart(fields: [(String, String)], upload: Upload?, boundary: String) -> Data {
        var body = Data()
        func line(_ s: String) { body.append(Data((s + "\r\n").utf8)) }
        for (name, value) in fields {
            line("--\(boundary)")
            line("Content-Disposition: form-data; name=\"\(name)\"")
            line("")
            line(value)
        }
        if let upload {
            line("--\(boundary)")
            line("Content-Disposition: form-data; name=\"\(upload.field)\"; filename=\"\(upload.filename.replacingOccurrences(of: "\"", with: ""))\"")
            line("Content-Type: \(upload.mimeType)")
            line("")
            body.append(upload.data)
            line("")
        }
        line("--\(boundary)--")
        return body
    }
}
