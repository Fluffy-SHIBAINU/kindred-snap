import Foundation

// The JSON of /api/v1, one type per loader in src/lib/server/screens.ts. Every figure on screen comes from these.

/// One row of a progress feed (Fast Scan's "We're On It").
struct Step: Decodable, Equatable, Identifiable {
    enum Status: String, Decodable { case done, active, waiting, needs_you }
    let key: String
    let title: String
    let status: Status
    let summary: String
    var id: String { key }
}

/// GET /api/v1/home (src/app/api/v1/home/route.ts): whether a session is present, the server's Fast Scan switch by the
/// web Home's own rule, and Home's words, the web page's own (src/lib/home.ts). Nothing here comes from a case.
struct HomeData: Decodable, Equatable {
    struct Words: Decodable, Equatable {
        struct Step: Decodable, Equatable { let title: String; let text: String }
        let title: String
        let titleAccent: String
        let lead: String
        let guarantee: String
        /// The button to the hospital picker, shown while `fastScan` is true.
        let entry: String
        /// The line in its place while `fastScan` is false: never a dead button.
        let closed: String
        let stepsLabel: String
        let steps: [Step]
    }
    let signedIn: Bool
    let fastScan: Bool
    /// The picker offers a photo of the bill beside the list (BILL_PHOTO on, with a key). Absent from an older server: off.
    var billPhoto: Bool? = nil
    let home: Words
}

/// Where a new case starts (screens.ts startEntry): Fast Scan's picker, or nil when Snap offers no start.
struct StartEntry: Decodable, Equatable {
    let href: String
    let label: String
    /// Only a start the app draws: the bill flow's /snap is not one, so it is left out, as Home leaves it out.
    var drawn: StartEntry? { Route.parse(href) == .home ? nil : self }
}

struct CaseTileData: Decodable, Equatable, Identifiable {
    let code: String
    let firstName: String?
    let balanceCents: Int?
    let dueShort: String?
    /// Where the case stands, one line ("Ready for you"); nil from a server that does not send it.
    let status: String?
    let href: String
    var id: String { code }
}

struct AccountScreen: Decodable, Equatable {
    let latest: CaseTileData?
    /// Nil from a server that does not send it: no start button.
    let start: StartEntry?
}

/// GET /api/v1/profile: the session's email, the saved name (nil when unset) and the message a save left.
struct ProfileScreen: Decodable, Equatable {
    let email: String
    let name: String?
    let message: String?
    /// What "Delete my account" removes and keeps (DELETE_ACCOUNT_TEXT on the server). Absent from an older server: no delete step then.
    var deleteText: String? = nil
}

struct ResumeScreen: Decodable, Equatable {
    let notFound: Bool
    let cases: [CaseTileData]
    let start: StartEntry?
}

/// POST /api/v1/session.
struct SessionGrant: Decodable, Equatable {
    let token: String
    let expiresAt: Date
}

// MARK: Fast Scan (src/lib/server/screens.ts: pickerScreen, questionsScreen, scanScreen; /api/v1/scan)

struct Hospital: Decodable, Equatable, Identifiable {
    let ccn: String
    let name: String
    let city: String
    let state: String
    var id: String { ccn }
}

/// GET /api/v1/hospitals?q=: mock 2, the hospital file searched by name or city.
struct PickerScreen: Decodable, Equatable {
    let query: String
    let hospitals: [Hospital]
}

/// An answer by key (src/lib/fastScan/answer.ts). The words are the app's own (FastScanLines), never the server's.
/// `caseReview` is decoded and never offered: Case review is not built (A9).
struct ScanAnswer: Decodable, Equatable {
    let key: String
    let screen: String?
    let titleKey: String
    let bodyKey: String
    let reasons: [String]
    let footKey: String?
    let usesScan: Bool?
    let caseReview: Bool?
}

/// POST /api/v1/scan when Snap may not answer from that hospital: 6f at the picker, and no case.
struct PickerRefusal: Decodable, Equatable {
    let hospitalName: String
    let answer: ScanAnswer?
}

/// What a hospital pick ends in: the new case's questions, or 6f.
enum PickResult: Equatable {
    case next(String)
    case refused(PickerRefusal)
}

/// GET /api/v1/cases/<id>/questions: mock 3, with the answers the case keeps (none on a new case).
struct QuestionsScreen: Decodable, Equatable {
    let id: String
    let code: String
    let hospitalName: String
    let household: String
    let income: String
    let homeState: String?
    let insurance: String?
    let programs: [String]
    let balance: String
    let errorKey: String?
    let error: String?
    /// The "before running" form the next scan shows (scan.ts beforeRun): free, free_first, pay, paid_unused, rerun or
    /// no_rerun. An older server sends none: the free form.
    var before: String? = nil
    /// Asked by 4b (cant=1): why the hospital cannot be checked now, the picker's answer (6f, W19, W18). None: 4b as before.
    var cant: CheckRefusal? = nil
    /// The case keeps a photo of the bill ("Delete this scan" says it goes too). An older server sends none: no photo.
    var photo: Bool? = nil
}

/// The server's reason a hospital cannot be checked now (scan.ts whyCantCheck), with its answer.
struct CheckRefusal: Decodable, Equatable {
    let answer: ScanAnswer
    let reason: String
}

/// GET /api/v1/cases/<id>/pay (screens.ts payScreen), after the purchase: 5a paid (the scan ran; `next` is its answer),
/// 5b cancelled, 5c still confirming.
struct PayScreen: Decodable, Equatable {
    let id: String
    let code: String
    let hospitalName: String
    let amountCents: Int?
    let step: String
    let next: String?
}

/// A percent from the sheet as the server sends it: a number, or the sheet's own string.
struct SheetFigure: Decodable, Equatable, CustomStringConvertible {
    let description: String
    init(_ s: String) { description = s }
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let d = try? c.decode(Double.self) { description = FastScanLines.js(d) } else { description = try c.decode(String.self) }
    }
}

/// The blanks an answer's lines name. Percents and levels are in hundredths (23534 is 235.34%).
struct ScanBlanks: Decodable, Equatable {
    struct Band: Decodable, Equatable { let min: SheetFigure; let max: SheetFigure; let terms: String }
    struct Uninsured: Decodable, Equatable { let discountPercent: Double; let care: String }
    var incomeCents: Int? = nil
    var people: Int? = nil
    var homeState: String? = nil
    var pct: Int? = nil
    var discountPercent: Double? = nil
    var condition: String? = nil
    var levelPassed: Int? = nil
    var upperLimit: Int? = nil
    var namedBand: Band? = nil
    var gapBelow: Int? = nil
    var gapAbove: Int? = nil
    var uninsured: [Uninsured] = []
    var hardshipBillsPercent: Double? = nil
    var freeCareLevel: Int? = nil
    var ceilingLevel: Int? = nil
    var residencyStates: [String] = []

    static let empty = ScanBlanks()
}

/// GET /api/v1/cases/<id>/scan: mocks 6a to 6g, the stored answer by key with its blanks and the policy's quoted words.
struct ScanScreen: Decodable, Equatable {
    struct Evidence: Decodable, Equatable { let path: String; let quote: String? }
    let id: String
    let code: String
    let hospitalName: String
    let answer: ScanAnswer
    let blanks: ScanBlanks
    let evidence: [Evidence]
    /// The case keeps a photo of the bill ("Delete this scan" says it goes too). An older server sends none: no photo.
    var photo: Bool? = nil

    /// The policy's own words, each once, in order.
    var quotes: [String] {
        var seen = Set<String>()
        return evidence.compactMap(\.quote).filter { !$0.isEmpty && seen.insert($0).inserted }
    }
}
