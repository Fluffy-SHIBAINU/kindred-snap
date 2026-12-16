import XCTest
@testable import KindredSnap

final class RouteTests: XCTestCase {
    func testPaths() {
        XCTAssertEqual(Route.parse("/"), .home)
        // the bill flow (the practice flow, simulated) has no screen in the app: Home
        XCTAssertEqual(Route.parse("/snap"), .home)
        XCTAssertEqual(Route.parse("/snap?unreadable=Too%20dark"), .home)
        for name in ["income", "working", "result", "done", "resolved"] {
            XCTAssertEqual(Route.parse("/case/c1/\(name)"), .home, name)
            XCTAssertFalse(Route.caseScreens.contains(name), name)
        }
        XCTAssertEqual(Route.parse("/resume?notfound=1"), .resume(query: "?notfound=1"))
        XCTAssertEqual(Route.parse("/account"), .account(query: ""))
        XCTAssertEqual(Route.parse("/account?profile=saved"), .account(query: "?profile=saved"))
        XCTAssertEqual(Route.parse("/case/c1"), .caseScreen(id: "c1", name: "case", query: ""))
        XCTAssertEqual(Route.parse("/case/c9/scan?a=1&b=2"), .caseScreen(id: "c9", name: "scan", query: "?a=1&b=2"))
        XCTAssertEqual(Route.parse("/sign-in?next=%2Fsnap"), .signIn)
    }

    /// Fast Scan's screens (PR 4): the picker, and the questions, 4a and the answer of a case.
    func testFastScanPaths() {
        XCTAssertEqual(Route.parse("/scan"), .picker(fromBill: false, query: ""))
        XCTAssertEqual(Route.parse("/scan?from=bill"), .picker(fromBill: true, query: ""))
        XCTAssertEqual(Route.parse("/scan?q=lark%20tacoma"), .picker(fromBill: false, query: "lark tacoma"))
        XCTAssertEqual(Route.parse("/case/c9/questions"), .caseScreen(id: "c9", name: "questions", query: ""))
        XCTAssertEqual(Route.parse("/case/c9/questions?error=state"), .caseScreen(id: "c9", name: "questions", query: "?error=state"))
        XCTAssertEqual(Route.parse("/case/c9/ready"), .caseScreen(id: "c9", name: "ready", query: ""))
        XCTAssertEqual(Route.parse("/case/c9/scan"), .caseScreen(id: "c9", name: "scan", query: ""))
        XCTAssertEqual(Route.parse("/case/c9/pay"), .caseScreen(id: "c9", name: "pay", query: ""))
        for name in ["questions", "ready", "pay", "scan"] {
            XCTAssertTrue(Route.caseScreens.contains(name), name)
            XCTAssertTrue(Route.caseScreen(id: "c9", name: name, query: "").isFastScan, name)
        }
    }

    /// A11: a screen name this build does not know (a newer server's) goes Home, never a blank screen or a crash.
    func testAnUnknownScreenNameGoesHome() {
        XCTAssertEqual(Route.parse("/case/c9/review"), .home)
        XCTAssertEqual(Route.parse("/case/c9/receipt"), .home)
        XCTAssertEqual(Route.parse("/case/c9/scan/extra"), .home)
        XCTAssertEqual(Route.parse("/case/c9/pay/extra"), .home)
        XCTAssertEqual(Route.parse("/scan/c9"), .home)
        XCTAssertEqual(Route.parse("/pay/return?session_id=x"), .home)
    }

    /// The hand-back address from Safari names no screen and grants nothing (A12): parsed, it is Home.
    func testThePaidAddressParsesAndGrantsNothing() {
        XCTAssertEqual(Route.parse("kindredsnap://paid"), .home)
        XCTAssertEqual(Route.parse("kindredsnap://paid?session_id=cs_test_fake_1"), .home)
        XCTAssertEqual(Route.parse("kindredsnap://paid/case/c9/pay"), .home)
        XCTAssertEqual(URL(string: "kindredsnap://paid")?.host, "paid", "the app's onOpenURL reads the host")
    }

    func testAnythingElseIsHome() {
        XCTAssertEqual(Route.parse("//evil.example/case/c1/result"), .home)
        XCTAssertEqual(Route.parse("https://evil.example/snap"), .home)
        XCTAssertEqual(Route.parse("/case/c1/staff"), .home)
        XCTAssertEqual(Route.parse("/private/x"), .home)
    }
}

final class SessionTests: XCTestCase {
    /// RFC 7636 Appendix B.
    func testChallengeVector() {
        XCTAssertEqual(PKCE.challenge(for: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
    }

    func testVerifierShape() {
        let v = PKCE.verifier()
        XCTAssertEqual(v.count, 43)
        XCTAssertEqual(PKCE.challenge(for: v).count, 43)
        XCTAssertNil(v.rangeOfCharacter(from: CharacterSet(charactersIn: "+/=")))
        XCTAssertNotEqual(v, PKCE.verifier())
    }

    /// Runs in the app host, so this is the real Keychain of the simulator.
    func testKeychainRoundTripAndExpiry() {
        let k = Keychain(service: "dev.kindred.snap.tests.\(UUID().uuidString)")
        defer { k.delete() }
        XCTAssertNil(k.token())
        k.save(SessionGrant(token: "abc", expiresAt: Date().addingTimeInterval(3600)))
        XCTAssertEqual(k.token(), "abc")
        XCTAssertNil(k.token(now: Date().addingTimeInterval(7200)), "an expired session is not used")
        XCTAssertNil(k.token(), "and is removed")
        k.save(SessionGrant(token: "def", expiresAt: Date().addingTimeInterval(3600)))
        k.delete()
        XCTAssertNil(k.token())
    }

    func testMoney() {
        XCTAssertEqual(Money.usd(40950), "$409.50")
        XCTAssertEqual(Money.usd(123456789), "$1,234,567.89")
        XCTAssertEqual(Money.usd(0), "$0.00")
    }
}
