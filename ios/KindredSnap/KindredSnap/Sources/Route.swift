import Foundation

/// A screen of the app, named by the web path the server answers in `next` and `href`. The query string is kept as
/// it came: it carries the walk hints a cold server instance needs to rebuild the case, and goes back on every call.
enum Route: Hashable {
    case home
    case snap(unreadable: String?)
    case account(query: String)
    case resume(query: String)
    /// `/scan`: Fast Scan's hospital picker (mock 2). `fromBill` is `?from=bill`, a real bill case the investigation lock
    /// stopped (W36); `query` is the search the page opens with (`?q=`).
    case picker(fromBill: Bool, query: String)
    /// `/case/<id>` (name "case": the server answers which screen) or `/case/<id>/<name>`.
    case caseScreen(id: String, name: String, query: String)
    /// `/sign-in?…`: the session ended.
    case signIn

    /// The case screens the app draws. Fast Scan's are the questions (mock 3), 4a or 4b before running (`ready`), the pay
    /// screen after Stripe's page (`pay`, 5a to 5c) and the answer (`scan`, 6a to 6g). A name the app does not know goes
    /// Home, so an older build never breaks on a newer server (A11).
    static let caseScreens: Set<String> = ["income", "working", "result", "done", "resolved", "questions", "ready", "pay", "scan"]

    /// One of Fast Scan's screens: the picker, or a case's questions, 4a or 4b, pay screen or answer.
    var isFastScan: Bool {
        switch self {
        case .picker: true
        case .caseScreen(_, let name, _): ["questions", "ready", "pay", "scan"].contains(name)
        default: false
        }
    }

    static func parse(_ path: String) -> Route {
        guard let c = URLComponents(string: path), !path.hasPrefix("//"), c.host == nil else { return .home }
        let query = c.percentEncodedQuery.map { "?\($0)" } ?? ""
        let parts = c.path.split(separator: "/", omittingEmptySubsequences: true).map(String.init)
        switch parts.first {
        case nil: return .home
        case "snap":
            return .snap(unreadable: c.queryItems?.first(where: { $0.name == "unreadable" })?.value)
        case "account": return .account(query: query)
        case "resume": return .resume(query: query)
        case "scan" where parts.count == 1:
            let items = c.queryItems ?? []
            return .picker(fromBill: items.contains { $0.name == "from" && $0.value == "bill" }, query: items.first { $0.name == "q" }?.value ?? "")
        case "sign-in": return .signIn
        case "case" where parts.count == 2:
            return .caseScreen(id: parts[1], name: "case", query: query)
        case "case" where parts.count == 3 && caseScreens.contains(parts[2]):
            return .caseScreen(id: parts[1], name: parts[2], query: query)
        default: return .home
        }
    }
}
