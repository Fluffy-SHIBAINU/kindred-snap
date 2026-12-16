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
    var signedIn = false
    var demoOnly = true
    /// The server's Fast Scan switch (home `fastScan`). Off, the app shows no Fast Scan entry anywhere.
    var fastScan = false
    /// Fast Scan answers as typed, by case id, kept in memory only: the web keeps them on the case at "Continue", the API
    /// takes them with the scan itself (POST /api/v1/cases/<id>/scan), so 4a, "Change my answers" and "Try again" read them here.
    var scanDrafts: [String: ScanForm] = [:]
    /// The error key the server gave a case's answers when the scan was asked for, shown on its questions.
    var scanRejections: [String: String] = [:]
    /// The case whose payment page is open in Safari (4b's "Continue to payment" or 5b's "Try again"), until the app is
    /// back. Memory only: it says where to look, never that anything was paid; the server's pay screen decides.
    var payingCase: String?
    /// Bumped after sign-in or sign-out so every loaded screen reads again.
    var generation = 0
    var authError: String?

    let keychain: Keychain
    let api: APIClient
    @ObservationIgnored private lazy var auth = Auth(api: api, keychain: keychain)

    init(baseURL: URL = AppConfig.baseURL, keychain: Keychain = Keychain(), configuration: URLSessionConfiguration = .ephemeral) {
        self.keychain = keychain
        api = APIClient(baseURL: baseURL, token: { keychain.token() }, configuration: configuration)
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

    /// A Fast Scan call answered 404 (or a checkout 403 payments_off): the server's switch went off between two taps.
    /// Home, read again, so its Fast Scan entry goes too; nothing new is said.
    func fastScanGone() {
        fastScan = false
        path = []
        generation += 1
    }

    /// Back from Safari: `kindredsnap://paid`, or the app active again while a payment is open. The address grants
    /// nothing (A12): the case's pay screen is read from the server, which says paid (5a), cancelled (5b) or still
    /// confirming (5c). Both signals may come for one return; the second only reads the screens again. With no payment
    /// open (a cold start from the address), every loaded screen reads again and nothing else happens.
    func paymentReturned() {
        guard let id = payingCase else { generation += 1; return }
        payingCase = nil
        let pay = Route.caseScreen(id: id, name: "pay", query: "")
        if path.last == pay { generation += 1; return }
        // the screen that sent the person to pay (4b or 5b) is replaced, as the web's return page replaces it in history
        if case .caseScreen(id, _, _) = path.last { open("/case/\(id)/pay", replace: true) } else { open("/case/\(id)/pay") }
    }

    /// A step the web keeps behind sign-in (See a case, Read the letter): sign in first when signed out, then the step.
    func gated(_ step: @escaping () async -> Void) async {
        if !signedIn { await signIn() }
        if signedIn { await step() }
    }

    func signIn() async {
        authError = nil
        do {
            try await auth.signIn()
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

    func signOut() async {
        await auth.signOut()
        signedOutHere()
    }

    /// "Delete my account": the server deletes the session's own account; then the app signs out as Sign out does (the
    /// Keychain first, then the Issuer's logout, as the web's delete ends at the Issuer's sign-out) and is at its
    /// signed-out start. Nil when it is done, else the line to show, with the session kept so the next tap can finish
    /// it. A session that already ended marks the app signed out, so Sign in shows. `atIssuer: false` is for unit
    /// tests, which cannot open the logout sheet.
    func deleteAccount(atIssuer: Bool = true) async -> String? {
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
        scanDrafts = [:]
        scanRejections = [:]
        payingCase = nil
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
