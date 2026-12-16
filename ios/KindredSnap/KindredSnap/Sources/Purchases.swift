import Foundation
import Observation
import StoreKit

/// The $0.99 Fast Scan, a consumable. The server accepts only this id (APPLE_FAST_SCAN_PRODUCT in src/lib/adapters/apple).
enum FastScanProduct {
    static let id = "dev.kindred.snap.fastscan"
}

/// A transaction StoreKit verified: Apple's signed form, which the server verifies again, and the id finishing needs.
struct SignedPurchase: Equatable, Sendable {
    let id: UInt64
    let jws: String
}

/// How one purchase ended at Apple.
enum BuyOutcome: Equatable, Sendable {
    case purchased(SignedPurchase)
    /// Ask to Buy, or a bank's extra step: the transaction comes later through `updates`
    case pending
    case cancelled
    /// StoreKit could not verify Apple's signature: nothing is sent and nothing is finished
    case unverified
    case failed
}

/// The App Store as the app uses it. AppleStore is StoreKit 2; the unit tests pass a fake.
protocol AppStore: Sendable {
    /// The price Apple shows for this storefront (Product.displayPrice), or nil when the product cannot be loaded.
    func displayPrice(_ productId: String) async -> String?
    func buy(_ productId: String, token: UUID) async -> BuyOutcome
    /// Verified transactions of the product not finished yet.
    func unfinished() async -> [SignedPurchase]
    func finish(_ id: UInt64) async
    /// Verified transactions as they arrive outside a purchase call: Ask to Buy approved, a refund, another device.
    func updates() -> AsyncStream<SignedPurchase>
}

/// StoreKit 2. Only the Fast Scan product's transactions are read; an unverified one is never sent or finished.
struct AppleStore: AppStore {
    private static func signed(_ r: VerificationResult<Transaction>) -> SignedPurchase? {
        guard case .verified(let t) = r, t.productID == FastScanProduct.id else { return nil }
        return SignedPurchase(id: t.id, jws: r.jwsRepresentation)
    }

    func displayPrice(_ productId: String) async -> String? {
        try? await Product.products(for: [productId]).first?.displayPrice
    }

    func buy(_ productId: String, token: UUID) async -> BuyOutcome {
        guard let product = try? await Product.products(for: [productId]).first else { return .failed }
        do {
            switch try await product.purchase(options: [.appAccountToken(token)]) {
            case .success(let r): return Self.signed(r).map(BuyOutcome.purchased) ?? .unverified
            case .pending: return .pending
            case .userCancelled: return .cancelled
            @unknown default: return .failed
            }
        } catch StoreKitError.userCancelled {
            return .cancelled
        } catch {
            return .failed
        }
    }

    func unfinished() async -> [SignedPurchase] {
        var out: [SignedPurchase] = []
        for await r in Transaction.unfinished { if let s = Self.signed(r) { out.append(s) } }
        return out
    }

    func finish(_ id: UInt64) async {
        for await r in Transaction.unfinished {
            if case .verified(let t) = r, t.id == id { await t.finish() }
        }
    }

    func updates() -> AsyncStream<SignedPurchase> {
        AsyncStream { continuation in
            let task = Task {
                for await r in Transaction.updates { if let s = Self.signed(r) { continuation.yield(s) } }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}

/// Words the web does not have: the App Store's purchase in the app. Proposed in the Apple purchase PR, for the owner's approval.
enum BuyText {
    static let payThroughApple = "You pay through the App Store, then the scan runs."
    static let unavailable = "Buying in the app isn't available right now. Try again later."
    static let pending = "This purchase is waiting for approval. Once it's approved, open this case again."
    static let failed = "The purchase didn't finish. Try again."
    static let notConfirmed = "Your payment went through. Snap will confirm it the next time the app opens."
    static let otherAccount = "This purchase was made while signed in to another Kindred account. Sign in to that account to use it."
}

/// The app's side of an Apple purchase. A transaction is finished only after the server recorded it (or said Apple
/// revoked it): a crash, a lost connection or a purchase waiting for approval leaves it unfinished, and it is sent again
/// at launch, after sign-in and when StoreKit delivers it. One the server says belongs to another account is never
/// finished here.
@MainActor
@Observable
final class Purchases {
    /// What sending one transaction came to.
    enum Sent: Equatable {
        case recorded(caseId: String?)
        case revoked
        /// the server did not record it (no network, a refusal, a server error): it stays unfinished for a later try
        case kept
        case otherAccount
        case signedOut
    }

    /// Product.displayPrice once loaded; nil while loading or when the product cannot be loaded (`priceFailed`).
    var price: String?
    var priceFailed = false

    @ObservationIgnored let store: AppStore
    @ObservationIgnored private let api: APIClient
    @ObservationIgnored private var watching: Task<Void, Never>?

    init(api: APIClient, store: AppStore) {
        self.api = api
        self.store = store
    }

    func loadPrice() async {
        if price != nil { return }
        price = await store.displayPrice(FastScanProduct.id)
        priceFailed = price == nil
    }

    /// Sends one verified transaction and finishes it only when the server answers recorded or revoked.
    func send(_ s: SignedPurchase) async -> Sent {
        do {
            switch try await api.recordPurchase(signedTransaction: s.jws) {
            case .recorded(let caseId):
                await store.finish(s.id)
                return .recorded(caseId: caseId)
            case .revoked:
                await store.finish(s.id)
                return .revoked
            case .refused(_, "other_account"):
                return .otherAccount
            case .refused:
                return .kept
            }
        } catch APIError.unauthenticated {
            return .signedOut
        } catch {
            return .kept
        }
    }

    /// Every unfinished transaction, sent again (at launch once signed in, and after sign-in). Answers how many the server recorded.
    @discardableResult
    func resendUnfinished() async -> Int {
        await sendUnfinished().recorded.count
    }

    /// What sending every unfinished transaction came to: the cases of those recorded, whether one of this account was
    /// kept (not recorded yet), and whether the session ended. Another account's is left alone and blocks nothing.
    private func sendUnfinished() async -> (recorded: [String?], kept: Bool, signedOut: Bool) {
        var out: (recorded: [String?], kept: Bool, signedOut: Bool) = ([], false, false)
        for s in await store.unfinished() {
            switch await send(s) {
            case .recorded(let caseId): out.recorded.append(caseId)
            case .kept: out.kept = true
            case .signedOut: out.signedOut = true
            case .revoked, .otherAccount: break
            }
        }
        return out
    }

    /// Listens to StoreKit's updates from launch. `signedIn` says whether to send now (else after sign-in);
    /// `recorded` runs after the server recorded one, so the screens can read again.
    func watch(signedIn: @escaping @MainActor () -> Bool, recorded: @escaping @MainActor () -> Void) {
        guard watching == nil else { return }
        let updates = store.updates()
        watching = Task { [weak self] in
            for await s in updates {
                guard let self, signedIn() else { continue }
                if case .recorded = await self.send(s) { recorded() }
            }
        }
    }

    /// Where a tap on 4b's "Continue to payment" leads (unit-tested without a screen).
    enum Step: Equatable {
        /// the server recorded the payment: the case's pay screen runs the scan
        case paid(caseId: String)
        case scan(ScanStep)
        /// the switch is off (403 payments_off, 404): Home
        case gone
        /// the server will not start a purchase now: the screen is read again
        case fallback
        /// the sheet was closed: nothing to say
        case stay
        case say(String)
        case signedOut
    }

    /// 4b: first any unfinished purchase is sent again, so a payment Apple took but the server has not recorded is never
    /// bought twice: once recorded, the answers' call runs the paid scan; still not recorded, Apple's sheet does not open.
    /// Then the answers (kept on the case for the paid scan: 409 payment_needed is the expected answer, and a scan that
    /// runs after all opens its answer), then the server's checks and token, then Apple's sheet, then the server.
    func buy(caseId: String, answers: ScanForm?) async -> Step {
        let earlier = await sendUnfinished()
        if earlier.signedOut { return .signedOut }
        if answers == nil, !earlier.recorded.isEmpty {
            return earlier.recorded.contains(caseId) ? .paid(caseId: caseId) : .fallback
        }
        if let answers {
            do {
                return .scan(ScanStep.of(next: try await api.runScan(caseId, answers), caseId: caseId))
            } catch APIError.conflict {
                // payment_needed: on to the purchase
            } catch {
                return .scan(ScanStep.of(error: error))
            }
        }
        if earlier.kept { return .say(BuyText.notConfirmed) }
        let start: PurchaseStart
        do {
            start = try await api.startPurchase(caseId: caseId)
        } catch {
            return .scan(ScanStep.of(error: error))
        }
        guard case .buy(let token, let productId) = start else {
            if case .refused(let status, _) = start, status == 403 || status == 404 { return .gone }
            return .fallback
        }
        switch await store.buy(productId, token: token) {
        case .cancelled: return .stay
        case .pending: return .say(BuyText.pending)
        case .unverified, .failed: return .say(BuyText.failed)
        case .purchased(let s):
            switch await send(s) {
            case .recorded(let id): return .paid(caseId: id ?? caseId)
            case .revoked: return .say(BuyText.failed)
            case .kept: return .say(BuyText.notConfirmed)
            case .otherAccount: return .say(BuyText.otherAccount)
            case .signedOut: return .signedOut
            }
        }
    }
}
