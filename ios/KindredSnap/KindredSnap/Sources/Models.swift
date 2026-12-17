import Foundation

// The JSON of /api/v1, one type per loader in src/lib/server/screens.ts. Every figure on screen comes from these.

struct Step: Decodable, Equatable, Identifiable {
    enum Status: String, Decodable { case done, active, waiting, needs_you }
    let key: String
    let title: String
    let status: Status
    let summary: String
    var id: String { key }
}

struct SourceRef: Decodable, Equatable { let page: Int }

struct BillLine: Decodable, Equatable {
    let n: Int
    let code: String
    let description: String
    let chargeCents: Int
    let source: SourceRef
}

struct MsnLine: Decodable, Equatable {
    let n: Int
    let code: String
    let service: String
    let youMayBeBilledCents: Int
    let note: String?
}

struct Estimate: Decodable, Equatable { let cents: Int }

/// GET /api/v1/home: the landing preview, drawn from the synthetic practice case.
struct HomeData: Decodable, Equatable {
    struct Preview: Decodable, Equatable {
        let firstName: String
        let hospital: String
        let percent: Int
        let billLine: BillLine
        let msnLine: MsnLine
        let owesCents: Int
        let allowedCents: Int
        let estimate: Estimate
        let correctedCents: Int
        let statementDate: String
        let dueDate: String
        let policyMatched: Bool
    }
    let signedIn: Bool
    let demoOnly: Bool
    /// The server's Fast Scan switch, by the web Home's own rule (FAST_SCAN on, no pay step asked for). Nil from a server
    /// that does not send it: off, and Home is as it was.
    let fastScan: Bool?
    let preview: Preview
}

struct IncomeScreen: Decodable, Equatable {
    let id: String
    let code: String
    let firstName: String
    let income: String
    let household: String
    let error: String?
}

struct Due: Decodable, Equatable {
    let balanceCents: Int
    let dueShort: String
    let daysLeftText: String
}

struct WorkingScreen: Decodable, Equatable {
    struct Review: Decodable, Equatable, Identifiable {
        struct Evidence: Decodable, Equatable { let quote: String; let source: String }
        let id: String
        let explanation: String
        let evidence: [Evidence]
    }
    enum Variant: String, Decodable { case working, needs_notice, connector_unavailable, needs_review }
    let id: String
    let code: String
    let state: String
    let variant: Variant
    let steps: [Step]
    let current: Step?
    let next: String?
    let poll: Bool
    let readingBill: Bool
    let hospitalName: String
    let balanceCents: Int?
    let due: Due?
    let error: String?
    let review: [Review]
    let caseHref: String
    let resultHref: String?
}

struct Marks: Decodable, Equatable { let pulse: Bool; let connect: Bool }

struct ResultScreen: Decodable, Equatable {
    struct Eligibility: Decodable, Equatable { let status: String; let discountPercent: Int? }
    struct Side: Decodable, Equatable { let line: String; let amountCents: Int; let source: String }
    struct Discrepancy: Decodable, Equatable { let bill: Side; let msn: Side }
    struct Match: Decodable, Equatable { let n: Int; let line: String; let billedCents: Int; let approvedCents: Int; let shareCents: Int }
    struct Totals: Decodable, Equatable { let maxYouMayBeBilledCents: Int; let patientOwesCents: Int }
    struct NoDiscrepancy: Decodable, Equatable { let matched: Int; let lines: Int; let matches: [Match]; let totals: Totals? }
    struct Note: Decodable, Equatable { let cents: Int; let note: String }
    struct Letter: Decodable, Equatable, Identifiable { let id: String; let title: String; let draft: String }
    let id: String
    let code: String
    let firstName: String
    let hospitalName: String
    let eligibility: Eligibility?
    let gapCents: Int
    let discrepancy: Discrepancy?
    let noDiscrepancy: NoDiscrepancy?
    let estimate: Note?
    let marks: Marks
    let ready: Bool
    let letters: [Letter]
    /// Whether one of the letters is the help-program application; nil from a server that does not send it.
    let helpProgramLetter: Bool?
    let dueShort: String?
}

struct DoneScreen: Decodable, Equatable {
    struct Sent: Decodable, Equatable, Identifiable { let id: String; let title: String; let summary: String }
    let id: String
    let code: String
    let answered: Bool
    let hospitalName: String
    let sent: [Sent]
    let letterReceived: String?
    let estimate: ResultScreen.Note?
    let dueShort: String?
    let resolvedHref: String
    let caseHref: String
}

struct ResolvedScreen: Decodable, Equatable {
    struct Letter: Decodable, Equatable { let firstName: String; let newBalanceCents: Int; let line: String; let source: String }
    struct Confirmed: Decodable, Equatable { let cents: Int; let label: String; let badge: String }
    struct MoneyData: Decodable, Equatable { let estimatedCents: Int; let confirmed: Confirmed?; let actualCents: Int? }
    let id: String
    let code: String
    let title: String
    let deleted: Bool
    let deletedText: String
    let deleteText: String
    let canDelete: Bool
    let hospitalName: String
    let letter: Letter?
    let money: MoneyData?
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

struct AccountScreen: Decodable, Equatable { let latest: CaseTileData? }

/// GET /api/v1/profile: the session's email, the saved name (nil when unset) and the message a save left.
struct ProfileScreen: Decodable, Equatable {
    let email: String
    let name: String?
    let message: String?
    /// What "Delete my account" removes and keeps (DELETE_ACCOUNT_TEXT on the server). Absent from an older server: no delete step then.
    var deleteText: String? = nil
    /// "apple" or "google": an Apple account's delete runs Apple's disconnect first. Absent or anything else: Google's path.
    var provider: String? = nil
}

struct ResumeScreen: Decodable, Equatable {
    let notFound: Bool
    let cases: [CaseTileData]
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

    /// The policy's own words, each once, in order.
    var quotes: [String] {
        var seen = Set<String>()
        return evidence.compactMap(\.quote).filter { !$0.isEmpty && seen.insert($0).inserted }
    }
}
