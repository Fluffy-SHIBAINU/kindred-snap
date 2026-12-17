import AuthenticationServices
import Observation
import SwiftUI

/// The base URL is one build setting, SNAP_BASE_URL (Info.plist SnapBaseURL): the local test server in Debug, Snap in Release.
enum AppConfig {
    static var baseURL: URL {
        let raw = Bundle.main.object(forInfoDictionaryKey: "SnapBaseURL") as? String ?? ""
        return URL(string: raw) ?? URL(string: "https://snap.kindred-ai.dev")!
    }
}

/// Navigation and the session. Whether the app is signed in is the server's answer (home `signedIn`, or a 401), not the
/// Keychain's: the local test server signs every request in without a stored session.
@MainActor
@Observable
final class AppModel {
    var path: [Route] = []
    /// Signed in (again): any Apple purchase left unfinished is sent to the server now, as at launch.
    var signedIn = false {
        didSet { if signedIn, !oldValue { Task { if await purchases.resendUnfinished() > 0 { generation += 1 } } } }
    }
    var demoOnly = true
    /// The server's Fast Scan switch (home `fastScan`). Off, the app shows no Fast Scan entry anywhere.
    var fastScan = false
    /// Fast Scan answers as typed, by case id, kept in memory only: the web keeps them on the case at "Continue", the API
    /// takes them with the scan itself (POST /api/v1/cases/<id>/scan), so 4a, "Change my answers" and "Try again" read them here.
    var scanDrafts: [String: ScanForm] = [:]
    /// The error key the server gave a case's answers when the scan was asked for, shown on its questions.
    var scanRejections: [String: String] = [:]
    /// Bumped after sign-in or sign-out so every loaded screen reads again.
    var generation = 0
    var authError: String?

    let keychain: Keychain
    let api: APIClient
    /// Apple in-app purchase (4b). StoreKit's updates are listened to from launch.
    let purchases: Purchases
    /// The sign-in sheet's opener (`auth.present`) is replaced in unit tests.
    @ObservationIgnored lazy var auth = Auth(api: api, keychain: keychain)
    /// The two sign-in buttons (SignInChoice) are up; the sign-in that asked waits for a tap or a close.
    var choosingSignIn = false
    @ObservationIgnored private var chosen: CheckedContinuation<Provider?, Never>?
    @ObservationIgnored private var tapped: Provider?
    /// This Apple account's delete already went through Apple's disconnect once: the next tap deletes without it.
    @ObservationIgnored private var appleStepOffered = false

    init(baseURL: URL = AppConfig.baseURL, keychain: Keychain = Keychain(), configuration: URLSessionConfiguration = .ephemeral, store: AppStore = AppleStore()) {
        self.keychain = keychain
        api = APIClient(baseURL: baseURL, token: { keychain.token() }, configuration: configuration)
        purchases = Purchases(api: api, store: store)
        // a purchase approved later (Ask to Buy), a refund or another device's purchase: sent when signed in, else after sign-in
        purchases.watch(signedIn: { [weak self] in self?.signedIn ?? false }, recorded: { [weak self] in self?.generation += 1 })
    }

    func goHome() { path = [] }

    /// Whether there is a screen to go back to: the one rule for the header's Back and the edge swipe.
    var canGoBack: Bool { !path.isEmpty }

    /// One screen back, as the web's Back button goes, without the slide (the swipe back under Reduce Motion).
    func back() {
        guard !path.isEmpty else { return }
        var still = Transaction()
        still.disablesAnimations = true
        withTransaction(still) { _ = path.removeLast() }
    }

    /// Opens a web path as a new screen, as a link or an action's answer adds one to the web's history, so a swipe back
    /// lands where the browser's Back does. `replace` swaps the current screen, as a redirect does on the web. Signed out, every path but
    /// Home goes through sign-in first and opens after it, as src/proxy.ts does; closing sign-in leaves the reader where
    /// they were. `gate: false` is for the Debug SNAP_OPEN hook only.
    func open(_ webPath: String, replace: Bool = false, gate: Bool = true) {
        // Fast Scan's screens exist only while the server's switch says so, as the web's pages 404 otherwise (a scan
        // case's tile, a resume code or a redirect may still name one); the Debug hook (`gate: false`) is left to the server
        let parsed = Route.parse(webPath)
        let route = gate && !fastScan && parsed.isFastScan ? Route.home : parsed
        if gate, !signedIn, route != .home, route != .signIn {
            Task { await gated { self.open(webPath, replace: replace, gate: false) } }
            return
        }
        switch route {
        case .home: path = []
        case .signIn: signedIn = false; generation += 1
        default:
            if replace, !path.isEmpty { path[path.count - 1] = route } else { path.append(route) }
        }
    }

    func noteSignedOut() { signedIn = false }

    /// A Fast Scan call answered 404 (or a purchase start 403 payments_off): the server's switch went off between two taps.
    /// Home, read again, so its Fast Scan entry goes too; nothing new is said.
    func fastScanGone() {
        fastScan = false
        path = []
        generation += 1
    }

    /// A step the web keeps behind sign-in (See a case, Read the letter): sign in first when signed out, then the step.
    func gated(_ step: @escaping () async -> Void) async {
        if !signedIn { await signIn() }
        if signedIn { await step() }
    }

    /// Sign-in starts on the two buttons, Apple and Google (SignInChoice); closing them is a quiet cancel, as closing the
    /// sign-in sheet is. Every caller (Sign in, a gated step, a screen with no session) goes through here.
    func signIn() async {
        authError = nil
        guard let provider = await chooseProvider() else { return }
        await signIn(with: provider)
    }

    func signIn(with provider: Provider) async {
        authError = nil
        do {
            try await auth.signIn(with: provider)
            signedIn = true
            generation += 1
        } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {
            // the reader closed the sheet: nothing to say
        } catch APIError.offline {
            authError = Copy.offline
        } catch {
            authError = Copy.signInFailed
        }
    }

    /// Shows the two buttons and waits: the provider tapped, or nil when they were closed. A second ask closes the first.
    private func chooseProvider() async -> Provider? {
        chosen?.resume(returning: nil)
        return await withCheckedContinuation { c in
            chosen = c
            tapped = nil
            choosingSignIn = true
        }
    }

    /// A button tapped: the choice is closed, and the sign-in goes on once it is gone (chooserClosed), so the sign-in sheet
    /// never opens over it.
    func choose(_ provider: Provider) {
        tapped = provider
        choosingSignIn = false
    }

    /// The choice has left the screen (a tap, a swipe down or VoiceOver's escape): the waiting sign-in goes on, or ends quietly.
    func chooserClosed() {
        choosingSignIn = false
        chosen?.resume(returning: tapped)
        chosen = nil
        tapped = nil
    }

    func signOut() async {
        await auth.signOut()
        signedOutHere()
    }

    /// "Delete my account": the server deletes the session's own account; then the app signs out as Sign out does (the
    /// Keychain first, then the Issuer's logout, as the web's delete ends at the Issuer's sign-out) and is at its
    /// signed-out start. Nil when it is done, else the line to show, with the session kept so the next tap can finish
    /// it. A session that already ended marks the app signed out, so Sign in shows. `atIssuer: false` is for unit
    /// tests, which cannot open the logout sheet.
    ///
    /// An Apple account (`provider` .apple) first goes through Apple's disconnect (Auth.revokeApple, App Store guideline
    /// 5.1.1(v)): confirmed, the deletion goes on; closed, refused or failed, nothing is deleted and the line says so, and
    /// the next tap deletes without Apple, so the disconnect never blocks a deletion. A Google account is deleted as before.
    func deleteAccount(provider: Provider = .google, atIssuer: Bool = true) async -> String? {
        if provider == .apple, !appleStepOffered {
            appleStepOffered = true
            guard await auth.revokeApple() else { return Copy.deleteFailed }
        }
        do {
            try await api.deleteAccount()
        } catch APIError.unauthenticated {
            // the session ended: nothing was deleted; the header now offers Sign in, and after it the next tap deletes
            noteSignedOut()
            return Copy.deleteFailed
        } catch APIError.offline {
            return Copy.offline
        } catch {
            return Copy.deleteFailed
        }
        if atIssuer { await auth.signOut() } else { keychain.delete() }
        signedOutHere()
        return nil
    }

    private func signedOutHere() {
        signedIn = false
        appleStepOffered = false
        scanDrafts = [:]
        scanRejections = [:]
        path = []
        generation += 1
    }
}

/// Words the web does not have, approved by the owner on 2026-12-10 (PR #38).
enum Copy {
    static let offline = "You're offline. Check the connection and try again."
    static let failed = "Something went wrong. Try again."
    static let tooLarge = "This file is too large. Take a photo of the page instead."
    static let signInFailed = "Sign-in didn't finish. Try again."
    /// The web's PROFILE_MESSAGES.delete_failed (src/lib/server/screens.ts), proposed 2026-12-16.
    static let deleteFailed = "Your account was not deleted. Try again."
    static let loading = "Loading"
}
