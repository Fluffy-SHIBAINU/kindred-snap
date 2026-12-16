import Foundation

// Fast Scan's words in the app: the same lines the web draws, by the same keys (src/lib/fastScan/lines.ts, the questions
// form, the picker, 4a and 5a). Every sentence is approved, word for word: STRINGS.md or the approved PR 3 wording list
// (W numbers beside each). Fast Scan names the patient "the patient". KindredSnapTests/FastScanLines.json holds both sides
// to the same words (A16): FastScanLinesTests.swift checks this file, tests/fastScanAppLines.test.ts checks the web.

/// The screen words that are not an answer line, by the key FastScanLines.json gives each.
enum FastScanText {
    static let homeEntry = "Check a hospital bill" // W28
    static let pickerTitle = "Which Hospital Sent the Bill?"
    static let pickerSearch = "Search by hospital name or city"
    static let pickerNoMatch = "No hospital by that name or city."
    static let pickerFromBill = "To check this bill, choose the hospital that sent it." // W36
    static let pickAnother = "Pick another hospital"
    static let doneForNow = "Done for now"
    static let tryAgain = "Try again"
    static let questionsTitle = "A Few Questions"
    static let questionsContinue = "Continue"
    static let household = "People in the patient\u{2019}s home"
    static let income = "The patient\u{2019}s yearly household income, about"
    static let incomeHelp = "Social Security plus pension. A close guess is fine."
    static let state = "The patient\u{2019}s home state"
    static let insurance = "Did insurance or Medicare pay part of this bill?"
    static let insuranceYes = "Yes"
    static let insuranceNo = "No"
    static let insuranceNotSure = "Not sure"
    static let programs = "Does the patient get any of these?" // W27
    static let programMedicaid = "Medicaid"
    static let programQMB = "A Medicare Savings Program (QMB)"
    static let programSNAP = "SNAP (food help)"
    static let programNone = "None of these"
    static let balance = "What the bill asks the patient to pay (optional)"
    static let balanceHelp = "Optional. With it, Case review can show an estimate."
    static let readyTitle = "Ready to Check"
    static let readyProduct = "Fast Scan"
    static let readyFree = "Free"
    static func readyBody(_ hospital: String) -> String { "Snap reads \(hospital)\u{2019}s financial assistance policy and checks it against your answers." }
    static let readyRun = "Run Fast Scan"
    static let readyChange = "Change my answers"
    static let runningTitle = "We\u{2019}re On It"
    static func runningReading(_ hospital: String) -> String { "Reading \(hospital)\u{2019}s policy" }
    static let runningIncome = "Finding the patient\u{2019}s income level"
    static let runningWriting = "Writing the answer"
    static let runningNote = "Nothing for you to do yet. This page updates on its own."
    static let restsOn = "What This Rests On"
    static func policy(_ hospital: String) -> String { "\(hospital) Financial Assistance Policy" }
    static func quoteCaption(_ hospital: String) -> String { "\(hospital) policy, financial assistance section" }
    static let notAGuarantee = "This is not a guarantee. The hospital decides."
    static let askCounselling = "The policy doesn\u{2019}t say. Ask the hospital\u{2019}s financial counselling office."
    // The pay step (4a, 4b, 5a, 5b, 5c): PAY_LINES in src/lib/fastScan/payLines.ts, word for word
    static let firstFree = "Your first scan is free."
    static let alreadyPaid = "You already paid for a scan."
    static let thisOneUsesIt = "This one uses it."
    static let price = "$0.99"
    static let payOnProvider = "You pay on the payment provider\u{2019}s page, then come back here."
    static let continueToPayment = "Continue to payment"
    /// The web's 4b line when the payment page did not open (approved by Shawn, 2026-12-16). Held here only so the shared
    /// lines stay equal (FastScanLines.json); the app does not draw it: its payment moves to Apple in-app purchase.
    static let notOpened = "The payment page did not open."
    static let paid = "Paid"
    static let next = "Next"
    static let cancelledTitle = "Payment Cancelled"
    static let nothingCharged = "Nothing was charged."
    static let confirmingTitle = "Confirming Your Payment"
    static let takesSeconds = "This takes a few seconds."
    static let movesOnItself = "This page moves on by itself."

    /// Every string above by its key in FastScanLines.json; a template's hospital is the web's own placeholder.
    static let all: [String: String] = [
        "home.entry": homeEntry, "picker.title": pickerTitle, "picker.search": pickerSearch, "picker.noMatch": pickerNoMatch,
        "picker.fromBill": pickerFromBill, "action.pickAnother": pickAnother, "action.doneForNow": doneForNow, "action.tryAgain": tryAgain,
        "questions.title": questionsTitle, "questions.continue": questionsContinue, "questions.household": household, "questions.income": income,
        "questions.incomeHelp": incomeHelp, "questions.state": state, "questions.insurance": insurance, "questions.insurance.yes": insuranceYes,
        "questions.insurance.no": insuranceNo, "questions.insurance.notSure": insuranceNotSure, "questions.programs": programs,
        "questions.programs.medicaid": programMedicaid, "questions.programs.qmb": programQMB, "questions.programs.snap": programSNAP,
        "questions.programs.none": programNone, "questions.balance": balance, "questions.balanceHelp": balanceHelp, "ready.title": readyTitle,
        "ready.product": readyProduct, "ready.free": readyFree, "ready.body": readyBody("{hospitalName}"), "ready.run": readyRun,
        "ready.change": readyChange, "running.title": runningTitle, "running.reading": runningReading("${hospitalName}"),
        "running.income": runningIncome, "running.writing": runningWriting, "running.note": runningNote, "answer.restsOn": restsOn,
        "answer.policy": policy("{hospitalName}"), "answer.quoteCaption": quoteCaption("{hospitalName}"), "answer.notAGuarantee": notAGuarantee,
        "answer.askCounselling": askCounselling, "pay.firstFree": firstFree, "pay.alreadyPaid": alreadyPaid, "pay.thisOneUsesIt": thisOneUsesIt,
        "pay.price": price, "pay.payOnProvider": payOnProvider, "pay.continueToPayment": continueToPayment, "pay.notOpened": notOpened, "pay.paid": paid, "pay.next": next,
        "pay.cancelledTitle": cancelledTitle, "pay.nothingCharged": nothingCharged, "pay.tryAgain": tryAgain, "pay.confirmingTitle": confirmingTitle,
        "pay.takesSeconds": takesSeconds, "pay.movesOnItself": movesOnItself,
    ]

    /// The questions' error lines, one per question (W30 to W35), as QUESTION_ERRORS in src/lib/server/screens.ts.
    static let questionErrors: [String: String] = [
        "income": "Enter the yearly income as a number, like 37,560.", // W30
        "household": "Enter how many people live in the home, from 1 to 20.", // W31
        "state": "Choose the patient\u{2019}s home state.", // W32
        "insurance": "Choose one answer.", // W33
        "balance": "Enter the balance as a number, like 1,250, or leave it empty.", // W34
        "answers": "Check your answers and try again.", // W35
    ]

    /// The line for an error key; an unknown key reads as W35, as on the web.
    static func questionError(_ key: String) -> String { questionErrors[key] ?? questionErrors["answers"]! }
}

/// The states the questions offer, as STATE_NAMES in src/lib/states.ts: the 50 states and DC.
enum USStates {
    static let names: [String: String] = [
        "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado", "CT": "Connecticut",
        "DE": "Delaware", "DC": "District of Columbia", "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois",
        "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland",
        "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi", "MO": "Missouri", "MT": "Montana",
        "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York",
        "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania",
        "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah",
        "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming",
    ]
    /// Sorted by name, as the web's select lists them.
    static let sorted: [(code: String, name: String)] = names.map { ($0.key, $0.value) }.sorted { $0.name < $1.name }
}

/// One answer screen's words (linesFor in lines.ts). `body` is the answer's first line, then each reason in the order given,
/// one sentence per entry as the web's Lines.body, and each entry shows on its own line as the web's <p>.
struct FastScanLines: Equatable {
    struct Law: Equatable { let citation: String; let label: String; let next: String }
    let title: String
    let body: [String]
    let action: String?
    let law: Law?
    let foot: String?
    let fromPolicy: Bool

    /// A blank a line names is missing, or a key has no approved line: the screen does not show, never with a hole in it.
    struct Missing: Error, Equatable { let what: String }

    private static let titles: [String: String] = [
        "likely.title": "A Reduction Looks Likely",
        "possible.title": "A Reduction Is Possible",
        "none.title": "No Reduction Found",
        "silent.title": "The Policy Doesn\u{2019}t Say What Happens at Your Income",
        "cant.title": "We Can\u{2019}t Check This Hospital Yet",
        "unreachable.title": "We Can\u{2019}t Check This Hospital Right Now", // W19
        "qmb.title": "You May Not Owe This at All",
        "qmb.title.medicaid": "Medicaid May Cover This Bill", // W22
    ]

    private static let feet: [String: String] = [
        "cant.nothingCharged": "Nothing was charged.",
        "cant.afterPayment": "Your scan was not used. It stays on your account for later.", // W21
    ]

    /// Every line of one answer screen. 6d ("more") is not built in version 1 and has no lines.
    static func lines(_ a: ScanAnswer, hospital: String, blanks b: ScanBlanks) throws -> FastScanLines {
        if a.key == "more" { throw Missing(what: "6d is not built") }
        guard let title = titles[a.titleKey] else { throw Missing(what: "a title for \(a.titleKey)") }
        let H = "\(hospital)\u{2019}s"
        var body = try line(a.bodyKey, hospital, b)
        for r in a.reasons { body += try line(r, hospital, b) }
        let law: Law? = a.key != "qmb" ? nil
            : a.bodyKey == "qmb.body.medicaid"
            ? Law(citation: "42 C.F.R. §447.15", label: "Federal rule", next: "Tell \(H) billing office that the patient had Medicaid on the day of care, and ask them to bill Medicaid.") // W25, W23, W26
            : Law(citation: "Social Security Act §1902(n)(3)(B), 42 U.S.C. §1396a(n)(3)(B)", label: "Federal law", next: "Tell \(H) billing office that the patient is in QMB, and ask for a corrected bill.")
        return FastScanLines(
            title: title,
            body: body,
            action: a.key == "silent" ? FastScanText.askCounselling : nil,
            law: law,
            foot: a.footKey.flatMap { feet[$0] },
            fromPolicy: ["likely", "possible", "none", "silent"].contains(a.key)
        )
    }

    // MARK: Blanks (the wording list's section 0)

    private static let words = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]

    /// {people}: "one person", "two people" up to ten, then digits.
    static func people(_ n: Int) -> String {
        "\(n >= 1 && n <= 10 ? words[n] : String(n)) \(n == 1 ? "person" : "people")"
    }

    /// A number as JavaScript writes it: 400, 250.5, never 400.0.
    static func js(_ d: Double) -> String {
        d == d.rounded() && abs(d) < 1e15 ? String(Int(d)) : String(d)
    }

    /// {level}: a percent the policy prints, as the sheet gives it ("400%", "250.5%"). Levels come in hundredths.
    static func level(_ h: Int) -> String { "\(js(Double(h) / 100))%" }

    /// {pct}: rounded to a whole percent, or one decimal when rounding would equal a level named in the same line.
    static func pct(_ h: Int, levels: [Int?] = []) -> String {
        let whole = (Double(h) / 100).rounded(.toNearestOrAwayFromZero)
        let clash = levels.contains { l in l.map { Double($0) == whole * 100 && h != $0 } ?? false }
        return clash ? String(format: "%.1f", (Double(h) / 10).rounded(.toNearestOrAwayFromZero) / 10) : js(whole)
    }

    /// {income}: whole dollars ("$62,000").
    static func income(_ cents: Int) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "en_US")
        f.numberStyle = .decimal
        f.maximumFractionDigits = 0
        return "$" + (f.string(from: NSNumber(value: (Double(cents) / 100).rounded(.toNearestOrAwayFromZero))) ?? "")
    }

    /// Full state names joined with "and" ("Washington and Oregon"; three or more: "A, B and C").
    static func joinAnd(_ items: [String]) -> String {
        items.count <= 1 ? (items.first ?? "") : "\(items.dropLast().joined(separator: ", ")) and \(items.last!)"
    }

    private static func need<T>(_ v: T?, _ what: String) throws -> T {
        guard let v else { throw Missing(what: what) }
        return v
    }

    private static func care(_ c: String) -> String {
        switch c {
        case "inpatient": " hospital stays"
        case "outpatient": " outpatient visits"
        default: ""
        }
    }

    /// One body line by key, as sentences.
    private static func line(_ key: String, _ hospital: String, _ b: ScanBlanks) throws -> [String] {
        let H = "\(hospital)\u{2019}s"
        func p(_ levels: [Int?] = []) throws -> String { pct(try need(b.pct, "the income percent"), levels: levels) }
        func at(_ levels: [Int?]) throws -> String {
            "At \(income(try need(b.incomeCents, "the income"))) for \(people(try need(b.people, "the household size"))), the patient\u{2019}s income is about \(try p(levels))% of the federal poverty guideline"
        }
        switch key {
        case "likely.body":
            return ["The patient\u{2019}s household income, about \(try p())% of the federal poverty guideline, falls in \(H) \(js(try need(b.discountPercent, "the discount")))% tier."]
        case "likely.body.freeCare": // W1
            return ["The patient\u{2019}s household income, about \(try p([b.freeCareLevel]))% of the federal poverty guideline, is within \(H) free-care level, which goes up to \(level(try need(b.freeCareLevel, "the free-care level")))."]
        case "likely.body.assistance": // W2
            return [
                "The patient\u{2019}s household income, about \(try p([b.ceilingLevel]))% of the federal poverty guideline, is within the \(level(try need(b.ceilingLevel, "the upper limit"))) limit in \(H) policy.",
                "The policy does not say how much help; the hospital decides.",
            ]
        case "likely.body.program": // W3
            return ["You said the patient gets SNAP.", "\(H) policy says people on SNAP qualify for its help without an income check."]
        case "likely.body.programAssistance": // W4
            return try line("likely.body.program", hospital, b) + ["The policy does not say how much help; the hospital decides."]
        case "possible.body.otherHelp": // the W10 to W13 opener
            return ["\(try at([b.levelPassed])), above \(H) \(level(try need(b.levelPassed, "the level passed"))) level."]
        case "possible.body.insuredShare": // W5
            return ["You said insurance paid part of this bill.", "The policy takes this discount off full charges, so it may not lower the part left to the patient."]
        case "possible.body.bandLimit.fullCharges": // W6
            return ["The policy takes this discount off full charges, before any insurance payment."]
        case "possible.body.bandLimit.condition": // W7; with no wording from the sheet, no sentence
            guard let c = b.condition, !c.isEmpty else { return [] }
            return ["The policy adds a condition for this tier: \u{201C}\(c)\u{201D}"]
        case "possible.body.insuredExcluded": // W8
            return ["The policy says it does not cover patients with insurance, and you said insurance paid part of this bill."]
        case "possible.body.assets": // W9
            return ["The policy also looks at savings and other assets.", "Snap does not ask about those."]
        case "possible.body.otherHelp.upperLimit": // W10
            return ["But the policy offers some help up to \(level(try need(b.upperLimit, "the upper limit")))."]
        case "possible.body.otherHelp.namedBand": // W11
            let band = try need(b.namedBand, "the named band")
            return ["For incomes from \(band.min)% to \(band.max)%, the policy says: \u{201C}\(band.terms)\u{201D}"]
        case "possible.body.otherHelp.hardship": // W12
            return ["The policy also offers help when medical bills are more than \(js(try need(b.hardshipBillsPercent, "the hardship share")))% of yearly household income."]
        case "possible.body.uninsured": // W13: one line for each discount the policy prints
            return ["You said insurance paid nothing."] + b.uninsured.map { "The policy gives patients without insurance \(js($0.discountPercent))% off\(care($0.care))." }
        case "none.body.aboveLevels": // W14
            return ["\(try at([b.levelPassed])).", "\(H) policy lists help up to \(level(try need(b.levelPassed, "the level passed")))."]
        case "none.body.residency": // W15
            return ["\(H) policy covers residents of \(joinAnd(b.residencyStates)) only.", "You said the patient lives in \(try need(b.homeState, "the home state"))."]
        case "silent.body.gap.between": // W16
            let lower = try need(b.gapBelow, "the level below")
            let upper = try need(b.gapAbove, "the level above")
            return ["\(try at([lower, upper])).", "\(H) policy lists help up to \(level(lower)) and above \(level(upper)).", "It says nothing about incomes in between."]
        case "silent.body.gap.below": // W17: {lower} is the lowest level the policy prints
            let lower = try need(b.gapAbove, "the lowest level")
            return ["\(try at([lower])).", "\(H) policy lists help only above \(level(lower)).", "It says nothing about lower incomes."]
        case "cant.body":
            return ["Snap answers only from hospital policies we have read and checked.", "\(hospital) is not one yet."]
        case "cant.body.noIncomeRules": // W18
            return ["\(H) policy does not set its help by income, so Snap cannot check it.", "Ask the hospital\u{2019}s financial counselling office."]
        case "unreachable.body": // W20
            return ["Snap could not read \(H) policy just now.", "Try again in a few minutes."]
        case "qmb.body":
            return ["You said the patient is in a Medicare Savings Program (QMB).", "Federal law says a hospital may not bill a person in QMB for Medicare deductibles, coinsurance or copays."]
        case "qmb.body.medicaid": // W24
            return [
                "You said the patient has Medicaid.",
                "Under federal rules, a hospital that takes the patient\u{2019}s Medicaid must accept what Medicaid pays, plus any copay Medicaid sets, as payment in full for the care Medicaid covers.",
            ]
        default:
            throw Missing(what: "an approved line for \(key)")
        }
    }
}

/// What the questions screen holds: the answers as typed, before the server checks them.
struct ScanForm: Equatable {
    var household = "1"
    var income = ""
    var state = ""
    var insurance = ""
    var programs: Set<String> = []
    var balance = ""

    /// Medicaid or QMB: federal law answers at once, with no sheet and no 4a (plan §1.4), as the web's Continue does.
    var federal: Bool { programs.contains("medicaid") || programs.contains("qmb") }

    /// The form the server reads (readAnswers in src/lib/server/scan.ts); `program` repeats, one part per box.
    var fields: [(String, String)] {
        [("income", income), ("household", household), ("state", state), ("insurance", insurance)]
            + programs.sorted().map { ("program", $0) } + [("balance", balance)]
    }

    /// The same checks as readAnswers, in its order, so a wrong answer stays on the questions as the web's Continue does.
    /// The server checks again when the scan runs and has the last word. Answers the error key, or nil.
    func problem() -> String? {
        if Self.cents(income) == nil { return "income" }
        let h = household.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let n = Double(h), n == n.rounded(), n >= 1, n <= 20 else { return "household" }
        if USStates.names[state.uppercased()] == nil { return "state" }
        if !["yes", "no", "not_sure"].contains(insurance) { return "insurance" }
        if !programs.subtracting(["medicaid", "qmb", "snap", "none"]).isEmpty { return "answers" }
        let b = balance.trimmingCharacters(in: .whitespacesAndNewlines)
        if !b.isEmpty, Self.cents(b) == nil { return "balance" }
        return nil
    }

    /// parseIncome (toCents in src/lib/money.ts): "$37,560", "37560.5"; nil when it is not an amount or is below zero.
    static func cents(_ input: String) -> Int? {
        var s = String(input.filter { $0 != "$" && $0 != "," && !$0.isWhitespace })
        var negative = false
        if s.count >= 2, s.hasPrefix("("), s.hasSuffix(")") { negative = true; s = String(s.dropFirst().dropLast()) }
        if s.hasPrefix("-") { negative.toggle(); s = String(s.dropFirst()) }
        guard !s.isEmpty, s != ".", s.range(of: #"^[0-9]*(\.[0-9]{0,2})?$"#, options: .regularExpression) != nil else { return nil }
        let parts = s.split(separator: ".", omittingEmptySubsequences: false)
        guard let whole = Int(parts[0].isEmpty ? "0" : String(parts[0])) else { return nil }
        let frac = Int(String(((parts.count > 1 ? String(parts[1]) : "") + "00").prefix(2))) ?? 0
        let cents = whole * 100 + frac
        return negative && cents != 0 ? nil : cents
    }
}
