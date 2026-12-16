import XCTest
@testable import KindredSnap

/// The App Store as a table: what the next purchase ends in, the unfinished transactions, and what was finished.
final class FakeAppStore: AppStore, @unchecked Sendable {
    private let lock = NSLock()
    private var _next: BuyOutcome = .cancelled
    private var _price: String? = "$0.99"
    private var _unfinished: [SignedPurchase] = []
    private var _finished: [UInt64] = []
    private var _tokens: [UUID] = []
    private var continuation: AsyncStream<SignedPurchase>.Continuation?

    private func locked<T>(_ f: () -> T) -> T { lock.lock(); defer { lock.unlock() }; return f() }
    var next: BuyOutcome { get { locked { _next } } set { locked { _next = newValue } } }
    var price: String? { get { locked { _price } } set { locked { _price = newValue } } }
    var finished: [UInt64] { locked { _finished } }
    var tokens: [UUID] { locked { _tokens } }
    var waiting: [SignedPurchase] { locked { _unfinished } }

    func displayPrice(_ productId: String) async -> String? { productId == FastScanProduct.id ? price : nil }
    func buy(_ productId: String, token: UUID) async -> BuyOutcome {
        locked {
            _tokens.append(token)
            // StoreKit keeps a purchase unfinished until the app finishes it
            if case .purchased(let s) = _next { _unfinished.append(s) }
            return _next
        }
    }
    func unfinished() async -> [SignedPurchase] { waiting }
    func finish(_ id: UInt64) async { locked { _finished.append(id); _unfinished.removeAll { $0.id == id } } }
    func updates() -> AsyncStream<SignedPurchase> {
        let (stream, c) = AsyncStream.makeStream(of: SignedPurchase.self)
        locked { continuation = c }
        return stream
    }
    /// StoreKit delivering a transaction outside a purchase call (Ask to Buy approved, a refund).
    func deliver(_ s: SignedPurchase) {
        let c: AsyncStream<SignedPurchase>.Continuation? = locked {
            if !_unfinished.contains(s) { _unfinished.append(s) }
            return continuation
        }
        c?.yield(s)
    }
}

/// The purchase in the app, with the App Store faked and the server stubbed: buy, cancel, pending, a resend after a
/// failed send, a refund, another account's purchase, and the price Apple gives.
@MainActor
final class PurchasesTests: XCTestCase {
    private let token = "8f1c2a4e-0000-4000-8000-000000000001"
    private let paid = SignedPurchase(id: 7, jws: "eyJ.apple.signed")
    private var store: FakeAppStore!
    private var purchases: Purchases!

    private func client() -> APIClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return APIClient(baseURL: URL(string: "http://127.0.0.1:3102")!, token: { "tok" }, configuration: config)
    }
    private var start: (Int, String) { (200, #"{"purchaseId":"\#(token)","productId":"dev.kindred.snap.fastscan"}"#) }

    override func setUp() async throws {
        StubProtocol.reply = (200, "{}")
        StubProtocol.failure = nil
        StubProtocol.bytes = nil
        StubProtocol.queue = []
        StubProtocol.paths = []
        store = FakeAppStore()
        purchases = Purchases(api: client(), store: store)
    }

    func testABuyIsSentToTheServerFinishedOnlyAfterItRecordedIt_ThenThePayScreen() async {
        store.next = .purchased(paid)
        StubProtocol.queue = [(409, #"{"error":"payment_needed"}"#), start, (200, #"{"state":"recorded","caseId":"c9"}"#)]
        let step = await purchases.buy(caseId: "c9", answers: ScanForm())
        XCTAssertEqual(step, .paid(caseId: "c9"))
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/cases/c9/scan", "/api/v1/apple/purchase", "/api/v1/apple/transaction"])
        XCTAssertEqual(store.tokens, [UUID(uuidString: token)!], "the server's token goes to Apple as the appAccountToken")
        XCTAssertEqual(store.finished, [7])
        XCTAssertTrue(store.waiting.isEmpty)
    }

    func testClosingApplesSheetSendsNothingAndFinishesNothing() async {
        store.next = .cancelled
        StubProtocol.queue = [start]
        let step = await purchases.buy(caseId: "c9", answers: nil)
        XCTAssertEqual(step, .stay)
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/apple/purchase"])
        XCTAssertTrue(store.finished.isEmpty)
    }

    func testAPendingPurchaseSaysItWaitsAndIsSentWhenStoreKitDeliversIt() async {
        store.next = .pending
        StubProtocol.queue = [start]
        let step = await purchases.buy(caseId: "c9", answers: nil)
        XCTAssertEqual(step, .say(BuyText.pending))
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/apple/purchase"])
        // approved later: StoreKit's updates deliver it, the server records it, it is finished and the screens read again
        let recorded = expectation(description: "screens read again")
        purchases.watch(signedIn: { true }, recorded: { recorded.fulfill() })
        StubProtocol.queue = [(200, #"{"state":"recorded","caseId":"c9"}"#)]
        store.deliver(paid)
        await fulfillment(of: [recorded], timeout: 5)
        XCTAssertEqual(store.finished, [7])
    }

    func testAFailedOrUnverifiedPurchaseSaysSoAndSendsNothing() async {
        for outcome in [BuyOutcome.failed, .unverified] {
            store.next = outcome
            StubProtocol.paths = []
            StubProtocol.queue = [start]
            let step = await purchases.buy(caseId: "c9", answers: nil)
            XCTAssertEqual(step, .say(BuyText.failed), "\(outcome)")
            XCTAssertEqual(StubProtocol.paths, ["/api/v1/apple/purchase"])
        }
        XCTAssertTrue(store.finished.isEmpty)
    }

    func testAFailedSendKeepsTheTransactionAndAResendFinishesIt() async {
        store.next = .purchased(paid)
        // the payment went through at Apple, then the server answered an error
        StubProtocol.queue = [start, (500, "<html>Internal Server Error</html>")]
        let step = await purchases.buy(caseId: "c9", answers: nil)
        XCTAssertEqual(step, .say(BuyText.notConfirmed))
        XCTAssertTrue(store.finished.isEmpty, "not finished before the server recorded it")
        XCTAssertEqual(store.waiting, [paid])
        // offline at the next launch: still kept
        StubProtocol.failure = URLError(.notConnectedToInternet)
        let offline = await purchases.resendUnfinished()
        XCTAssertEqual(offline, 0)
        XCTAssertTrue(store.finished.isEmpty)
        // back online: sent again, recorded, finished
        StubProtocol.failure = nil
        StubProtocol.queue = [(200, #"{"state":"recorded","caseId":"c9"}"#)]
        let again = await purchases.resendUnfinished()
        XCTAssertEqual(again, 1)
        XCTAssertEqual(store.finished, [7])
    }

    func testASecondTapAfterAFailedSendSendsItAgainAndRunsThePaidScanWithoutASecondPurchase() async {
        store.next = .purchased(paid)
        StubProtocol.queue = [(409, #"{"error":"payment_needed"}"#), start, (500, "<html>Internal Server Error</html>")]
        let first = await purchases.buy(caseId: "c9", answers: ScanForm())
        XCTAssertEqual(first, .say(BuyText.notConfirmed))
        // the server is back: the unfinished one is recorded first, then the answers run the paid scan
        StubProtocol.paths = []
        StubProtocol.queue = [(200, #"{"state":"recorded","caseId":"c9"}"#), (200, #"{"next":"/case/c9/scan"}"#)]
        let second = await purchases.buy(caseId: "c9", answers: ScanForm())
        XCTAssertEqual(second, .scan(.open("/case/c9/scan")))
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/apple/transaction", "/api/v1/cases/c9/scan"])
        XCTAssertEqual(store.tokens.count, 1, "Apple's sheet opened once")
        XCTAssertEqual(store.finished, [7])
    }

    func testASecondTapWhileTheSendStillFailsOpensNoSecondPurchase() async {
        store.next = .purchased(paid)
        StubProtocol.queue = [(409, #"{"error":"payment_needed"}"#), start, (500, "<html>Internal Server Error</html>")]
        _ = await purchases.buy(caseId: "c9", answers: ScanForm())
        StubProtocol.paths = []
        StubProtocol.queue = [(500, "<html>Internal Server Error</html>"), (409, #"{"error":"payment_needed"}"#)]
        let second = await purchases.buy(caseId: "c9", answers: ScanForm())
        XCTAssertEqual(second, .say(BuyText.notConfirmed))
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/apple/transaction", "/api/v1/cases/c9/scan"], "no purchase is started")
        XCTAssertEqual(store.tokens.count, 1, "Apple's sheet did not open again")
        XCTAssertTrue(store.finished.isEmpty)
    }

    func testAnotherAccountsUnfinishedPurchaseDoesNotBlockThisOne() async {
        let theirs = SignedPurchase(id: 9, jws: "eyJ.other.account")
        store.deliver(theirs)
        store.next = .purchased(paid)
        StubProtocol.queue = [(409, #"{"error":"other_account"}"#), (409, #"{"error":"payment_needed"}"#), start, (200, #"{"state":"recorded","caseId":"c9"}"#)]
        let step = await purchases.buy(caseId: "c9", answers: ScanForm())
        XCTAssertEqual(step, .paid(caseId: "c9"))
        XCTAssertEqual(store.tokens.count, 1)
        XCTAssertEqual(store.finished, [7])
        XCTAssertEqual(store.waiting, [theirs], "theirs is never finished here")
    }

    func testARefundStoreKitDeliversIsSentAndFinishedOnceTheServerSaysRevoked() async {
        let notRecorded = expectation(description: "a refund records no new payment")
        notRecorded.isInverted = true
        purchases.watch(signedIn: { true }, recorded: { notRecorded.fulfill() })
        StubProtocol.reply = (200, #"{"state":"revoked","caseId":"c9"}"#)
        store.deliver(paid)
        await fulfillment(of: [notRecorded], timeout: 1)
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/apple/transaction"])
        XCTAssertEqual(store.finished, [7])
    }

    func testAnotherAccountsPurchaseIsNeverFinishedOrGivenHere() async {
        store.next = .purchased(paid)
        StubProtocol.queue = [start, (409, #"{"error":"other_account"}"#)]
        let step = await purchases.buy(caseId: "c9", answers: nil)
        XCTAssertEqual(step, .say(BuyText.otherAccount))
        StubProtocol.reply = (409, #"{"error":"other_account"}"#)
        let resent = await purchases.resendUnfinished()
        XCTAssertEqual(resent, 0)
        XCTAssertTrue(store.finished.isEmpty)
        XCTAssertEqual(store.waiting, [paid])
    }

    func testSignedOutNothingIsSentUntilSignIn() async {
        let none = expectation(description: "nothing recorded while signed out")
        none.isInverted = true
        purchases.watch(signedIn: { false }, recorded: { none.fulfill() })
        store.deliver(paid)
        await fulfillment(of: [none], timeout: 1)
        XCTAssertTrue(StubProtocol.paths.isEmpty)
        // after sign-in the unfinished one goes
        StubProtocol.reply = (200, #"{"state":"recorded","caseId":"c9"}"#)
        let sent = await purchases.resendUnfinished()
        XCTAssertEqual(sent, 1)
        XCTAssertEqual(store.finished, [7])
        // a session that ended meanwhile keeps it for after the next sign-in
        StubProtocol.reply = (401, #"{"error":"unauthenticated"}"#)
        let ended = await purchases.send(SignedPurchase(id: 8, jws: "x"))
        XCTAssertEqual(ended, .signedOut)
        XCTAssertEqual(store.finished, [7])
    }

    func testTheServerRefusingToStartGoesHomeOrReadsTheScreenAgain() async {
        StubProtocol.queue = [(403, #"{"error":"payments_off"}"#)]
        let off = await purchases.buy(caseId: "c9", answers: nil)
        XCTAssertEqual(off, .gone)
        StubProtocol.queue = [(429, #"{"error":"too_many_checkouts"}"#)]
        let limit = await purchases.buy(caseId: "c9", answers: nil)
        XCTAssertEqual(limit, .fallback)
        XCTAssertTrue(store.tokens.isEmpty, "Apple's sheet never opened")
        // a free scan came back meanwhile: it runs and its answer opens; no purchase starts
        StubProtocol.paths = []
        StubProtocol.queue = [(200, #"{"next":"/case/c9/scan"}"#)]
        let ran = await purchases.buy(caseId: "c9", answers: ScanForm())
        XCTAssertEqual(ran, .scan(.open("/case/c9/scan")))
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/cases/c9/scan"])
    }

    /// The hospital stopped being checkable between 4b and the purchase (PR 6f): no sheet, and the screen is read again,
    /// which then answers 4b's `cant` (ReadyView.refusal).
    func testCantCheckOnThePurchaseOpensNoSheetAndReadsTheScreenAgain() async {
        StubProtocol.queue = [(409, #"{"error":"payment_needed"}"#), (409, #"{"error":"cant_check"}"#)]
        let step = await purchases.buy(caseId: "c9", answers: ScanForm())
        XCTAssertEqual(step, .fallback)
        XCTAssertTrue(store.tokens.isEmpty, "Apple's sheet never opened")
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/cases/c9/scan", "/api/v1/apple/purchase"])
    }

    func testThePriceIsApplesAndAMissingProductOffersNoBuy() async {
        await purchases.loadPrice()
        XCTAssertEqual(purchases.price, "$0.99")
        XCTAssertFalse(purchases.priceFailed)
        let empty = FakeAppStore()
        empty.price = nil
        let none = Purchases(api: client(), store: empty)
        await none.loadPrice()
        XCTAssertNil(none.price)
        XCTAssertTrue(none.priceFailed)
    }
}
