import Foundation

/// A screen of the app, named by the web path the server answers in `next` and `href`. The query string is kept as
/// it came: it carries the walk hints a cold server instance needs to rebuild the case, and goes back on every call.
enum Route: Hashable {
    case home
    case snap(unreadable: String?)
    case account(query: String)
    case resume(query: String)
    /// `/case/<id>` (name "case": the server answers which screen) or `/case/<id>/<name>`.
    case caseScreen(id: String, name: String, query: String)
    /// `/sign-in?…`: the session ended.
    case signIn

    static let caseScreens: Set<String> = ["income", "working", "result", "done", "resolved"]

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
        case "sign-in": return .signIn
        case "case" where parts.count == 2:
            return .caseScreen(id: parts[1], name: "case", query: query)
        case "case" where parts.count == 3 && caseScreens.contains(parts[2]):
            return .caseScreen(id: parts[1], name: parts[2], query: query)
        default: return .home
        }
    }
}
