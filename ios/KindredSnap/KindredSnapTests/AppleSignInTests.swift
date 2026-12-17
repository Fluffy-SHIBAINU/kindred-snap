import AuthenticationServices
import XCTest
@testable import KindredSnap

/// Sign-in with Apple or Google, and an Apple account's disconnect before its deletion. The sign-in sheet is a fake
/// (`auth.present`): it records the address it was opened at and answers with a callback, or throws as a closed sheet does.
@MainActor
final class AppleSignInTests: XCTestCase {
    private var keychain: Keychain!
    private var opened: [URL] = []

    override func setUp() { reset() }

    private func reset() {
        StubProtocol.reply = (200, "{}")
        StubProtocol.failure = nil
        StubProtocol.bytes = nil
        StubProtocol.lastRequest = nil
        StubProtocol.queue = []
        StubProtocol.paths = []
        opened = []
        keychain = Keychain(service: "dev.kindred.snap.tests.\(UUID().uuidString)")
    }

    override func tearDown() { keychain.delete() }

    private func app(sheet: @escaping (URL) throws -> URL) -> AppModel {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let app = AppModel(baseURL: URL(string: "http://127.0.0.1:3102")!, keychain: keychain, configuration: config)
        app.auth.present = { [unowned self] url in
            opened.append(url)
            return try sheet(url)
        }
        return app
    }

    private func query(_ url: URL) -> [String: String] {
        Dictionary(uniqueKeysWithValues: (URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []).map { ($0.name, $0.value ?? "") })
    }

    private let closed = ASWebAuthenticationSessionError(.canceledLogin)

    // MARK: sign-in

    func testEachButtonSignsInThroughItsOwnProvider() async {
        for provider in [Provider.apple, .google] {
            reset()
            StubProtocol.reply = (200, #"{"token":"synthetic-token","expiresAt":"2030-01-01T00:00:00.000Z"}"#)
            let app = app { _ in URL(string: "kindredsnap://signed-in?code=synthetic-code")! }
            await app.signIn(with: provider)
            XCTAssertEqual(opened.count, 1)
            XCTAssertEqual(opened[0].path, "/app/signed-in")
            XCTAssertEqual(query(opened[0])["provider"], provider.rawValue)
            XCTAssertEqual(query(opened[0])["challenge"]?.count, 43)
            XCTAssertEqual(StubProtocol.paths, ["/api/v1/session"])
            XCTAssertTrue(app.signedIn)
            XCTAssertNil(app.authError)
            XCTAssertEqual(keychain.token(), "synthetic-token")
            keychain.delete()
        }
    }

    func testClosingTheSheetReturnsQuietly() async {
        let app = app { _ in throw self.closed }
        await app.signIn(with: .apple)
        XCTAssertFalse(app.signedIn)
        XCTAssertNil(app.authError)
        XCTAssertEqual(StubProtocol.paths, [])
    }

    func testACallbackWithoutACodeIsASignInThatDidNotFinish() async {
        // the server's answer when the Issuer came back without that provider's session
        let app = app { _ in URL(string: "kindredsnap://signed-in")! }
        await app.signIn(with: .apple)
        XCTAssertFalse(app.signedIn)
        XCTAssertEqual(app.authError, Copy.signInFailed)
    }

    func testSignInWaitsForTheButtonTappedAndClosingTheButtonsEndsQuietly() async {
        StubProtocol.reply = (200, #"{"token":"synthetic-token","expiresAt":"2030-01-01T00:00:00.000Z"}"#)
        let app = app { _ in URL(string: "kindredsnap://signed-in?code=synthetic-code")! }
        let tapped = Task { await app.signIn() }
        while !app.choosingSignIn { await Task.yield() }
        XCTAssertTrue(opened.isEmpty)
        app.choose(.apple)
        XCTAssertFalse(app.choosingSignIn)
        // the sheet opens only once the buttons have left the screen
        await Task.yield()
        XCTAssertTrue(opened.isEmpty)
        app.chooserClosed()
        await tapped.value
        XCTAssertEqual(query(opened[0])["provider"], "apple")
        XCTAssertTrue(app.signedIn)

        app.signedIn = false
        opened = []
        let swiped = Task { await app.signIn() }
        while !app.choosingSignIn { await Task.yield() }
        app.chooserClosed()
        await swiped.value
        XCTAssertTrue(opened.isEmpty)
        XCTAssertFalse(app.signedIn)
        XCTAssertNil(app.authError)
    }

    // MARK: deleting an Apple account

    private func signedIn(_ app: AppModel) -> AppModel {
        keychain.save(SessionGrant(token: "synthetic-token", expiresAt: Date().addingTimeInterval(3600)))
        app.signedIn = true
        app.path = [.account(query: "")]
        return app
    }

    func testAppleConfirmedThenTheAccountIsDeleted() async {
        StubProtocol.reply = (200, #"{"ok":true}"#)
        let app = signedIn(app { _ in URL(string: "kindredsnap://apple-revoked?apple_revoked=1")! })
        let message = await app.deleteAccount(provider: .apple, atIssuer: false)
        XCTAssertNil(message)
        XCTAssertEqual(opened.map(\.path), ["/app/apple-revoke"])
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/account/delete"])
        XCTAssertNil(keychain.token())
        XCTAssertFalse(app.signedIn)
    }

    func testAppleClosedRefusedOrFailedDeletesNothingAndTheNextTapDeletesWithoutApple() async {
        let answers: [(URL) throws -> URL] = [
            { _ in throw self.closed },
            // an Issuer that refused or failed comes back with no flag
            { _ in URL(string: "kindredsnap://apple-revoked")! },
            // a flag on any other callback is not Apple's answer
            { _ in URL(string: "kindredsnap://signed-in?apple_revoked=1")! },
        ]
        for answer in answers {
            reset()
            StubProtocol.reply = (200, #"{"ok":true}"#)
            let app = signedIn(app(sheet: answer))
            let first = await app.deleteAccount(provider: .apple, atIssuer: false)
            XCTAssertEqual(first, "Your account was not deleted. Try again.")
            XCTAssertEqual(StubProtocol.paths, [])
            XCTAssertEqual(keychain.token(), "synthetic-token")
            XCTAssertTrue(app.signedIn)
            let second = await app.deleteAccount(provider: .apple, atIssuer: false)
            XCTAssertNil(second)
            XCTAssertEqual(opened.count, 1, "Apple is asked once")
            XCTAssertEqual(StubProtocol.paths, ["/api/v1/account/delete"])
            XCTAssertFalse(app.signedIn)
        }
    }

    func testAGoogleAccountIsDeletedAsBeforeWithNoSheet() async {
        StubProtocol.reply = (200, #"{"ok":true}"#)
        let app = signedIn(app { _ in XCTFail("no sheet for a Google account"); throw self.closed })
        let message = await app.deleteAccount(provider: .google, atIssuer: false)
        XCTAssertNil(message)
        XCTAssertTrue(opened.isEmpty)
        XCTAssertEqual(StubProtocol.paths, ["/api/v1/account/delete"])
    }

    func testTheRevokeCallbackFromOutsideTheSheetDoesNothing() {
        XCTAssertEqual(Route.parse("kindredsnap://apple-revoked?apple_revoked=1"), .home)
        XCTAssertEqual(Route.parse("kindredsnap://apple-revoked"), .home)
    }

    func testTheProfileNamesTheProviderAndAnOlderServerMeansGoogle() throws {
        let apple = try APIClient.decoder.decode(ProfileScreen.self, from: Data(#"{"screen":"profile","email":"","provider":"apple","name":null,"message":null,"deleteText":"x"}"#.utf8))
        XCTAssertEqual(apple.provider, "apple")
        XCTAssertEqual(apple.email, "")
        let older = try APIClient.decoder.decode(ProfileScreen.self, from: Data(#"{"screen":"profile","email":"a@example.test","name":null,"message":null}"#.utf8))
        XCTAssertNil(older.provider)
        let other = try APIClient.decoder.decode(ProfileScreen.self, from: Data(#"{"screen":"profile","email":"a@example.test","provider":"other","name":null,"message":null}"#.utf8))
        XCTAssertEqual(other.provider, "other")
    }
}
