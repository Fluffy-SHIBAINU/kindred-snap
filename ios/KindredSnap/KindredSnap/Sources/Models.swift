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
