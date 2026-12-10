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
    /// Bumped after sign-in or sign-out so every loaded screen reads again.
    var generation = 0
    var authError: String?

    let keychain: Keychain
    let api: APIClient
    @ObservationIgnored private lazy var auth = Auth(api: api, keychain: keychain)

    init(baseURL: URL = AppConfig.baseURL, keychain: Keychain = Keychain()) {
        self.keychain = keychain
        api = APIClient(baseURL: baseURL, token: { keychain.token() })
    }

    func goHome() { path = [] }

    /// Opens a web path the server answered. `replace` swaps the current screen, as a redirect does on the web.
    func open(_ webPath: String, replace: Bool = false) {
        let route = Route.parse(webPath)
        switch route {
        case .home: path = []
        case .signIn: signedIn = false; generation += 1
        default:
            if replace, !path.isEmpty { path[path.count - 1] = route } else { path.append(route) }
        }
    }

    func noteSignedOut() { signedIn = false }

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
        signedIn = false
        path = []
        generation += 1
    }
}

/// Words the web does not have, listed in the PR for the owner's approval.
enum Copy {
    static let offline = "You're offline. Check the connection and try again."
    static let failed = "Something went wrong. Try again."
    static let tooLarge = "This file is too large. Take a photo of the page instead."
    static let signInFailed = "Sign-in didn't finish. Try again."
    static let loading = "Loading"
}
