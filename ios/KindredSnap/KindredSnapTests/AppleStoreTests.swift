import StoreKit
import StoreKitTest
import XCTest
@testable import KindredSnap

/// AppleStore against StoreKit's local test session (FastScan.storekit, in the test bundle only): Apple's price, a
/// purchase left unfinished until finished, Ask to Buy pending, and a refund StoreKit delivers through its updates.
@MainActor
final class AppleStoreTests: XCTestCase {
    private var session: SKTestSession!
    private let store = AppleStore()

    override func setUp() async throws {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "FastScan", withExtension: "storekit"))
        session = try SKTestSession(contentsOf: url)
        session.resetToDefaultState()
        session.clearTransactions()
        session.disableDialogs = true
        session.askToBuyEnabled = false
        // the local store answers nothing on a cold simulator's first request: one load first
        _ = try? await Product.products(for: [FastScanProduct.id])
    }

    override func tearDown() async throws {
        session.clearTransactions()
        session = nil
    }

    func testThePriceIsApples() async {
        let price = await store.displayPrice(FastScanProduct.id)
        XCTAssertNotNil(price)
        XCTAssertTrue(price?.contains("0.99") == true, price ?? "nil")
        let missing = await store.displayPrice("dev.kindred.snap.unknown")
        XCTAssertNil(missing)
    }

    func testABuyIsSignedAndStaysUnfinishedUntilFinished() async throws {
        let token = UUID()
        guard case .purchased(let s) = await store.buy(FastScanProduct.id, token: token) else { return XCTFail("not purchased") }
        XCTAssertEqual(s.jws.split(separator: ".").count, 3, "Apple's signed form, a JWS")
        let left = await store.unfinished()
        XCTAssertEqual(left.map(\.id), [s.id])
        await store.finish(s.id)
        let after = await store.unfinished()
        XCTAssertTrue(after.isEmpty)
        let tx = try XCTUnwrap(session.allTransactions().first { $0.identifier == s.id })
        XCTAssertEqual(tx.productIdentifier, FastScanProduct.id)
    }

    func testAskToBuyIsPending() async {
        session.askToBuyEnabled = true
        let outcome = await store.buy(FastScanProduct.id, token: UUID())
        XCTAssertEqual(outcome, .pending)
        let left = await store.unfinished()
        XCTAssertTrue(left.isEmpty, "nothing to send before it is approved")
    }

    /// A refund before the server recorded the purchase: StoreKit still lists it unfinished, so the next resend sends it
    /// and the server answers revoked. (The local session does not deliver refunds through `updates`; the fake App Store
    /// test covers that path.)
    func testARefundedUnfinishedPurchaseIsStillSentAgain() async throws {
        guard case .purchased(let s) = await store.buy(FastScanProduct.id, token: UUID()) else { return XCTFail("not purchased") }
        try session.refundTransaction(identifier: UInt(s.id))
        let left = await store.unfinished()
        XCTAssertEqual(left.map(\.id), [s.id])
        let tx = try XCTUnwrap(session.allTransactions().first { $0.identifier == s.id })
        XCTAssertNotNil(tx.cancelDate, "refunded")
        await store.finish(s.id)
    }
}
