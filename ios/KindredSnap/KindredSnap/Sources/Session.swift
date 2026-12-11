import AuthenticationServices
import CryptoKit
import Foundation
import Security

/// The Kindred ID session (the kindred_session value) in the Keychain, readable only on this device after first unlock.
struct Keychain {
    let service: String

    init(service: String = "dev.kindred.snap.session") { self.service = service }

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "kindred_session"]
    }

    func save(_ grant: SessionGrant) {
        delete()
        guard let data = try? JSONEncoder().encode(Stored(token: grant.token, expiresAt: grant.expiresAt)) else { return }
        var add = query
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }

    /// The token while it has not expired. An expired one is removed.
    func token(now: Date = Date()) -> String? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data,
              let stored = try? JSONDecoder().decode(Stored.self, from: data) else { return nil }
        if stored.expiresAt <= now {
            delete()
            return nil
        }
        return stored.token
    }

    func delete() { SecItemDelete(query as CFDictionary) }

    private struct Stored: Codable { let token: String; let expiresAt: Date }
}

/// RFC 7636 S256: a 43-character verifier and its challenge.
enum PKCE {
    static func verifier() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return base64url(Data(bytes))
    }

    static func challenge(for verifier: String) -> String {
        base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
    }

    static func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}

/// Google sign-in through Kindred ID, in ASWebAuthenticationSession, and sign-out through the Issuer's logout page.
/// The browser session is shared with Safari (not ephemeral), so signing out here also signs Safari out of Kindred.
@MainActor
final class Auth: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let scheme = "kindredsnap"
    static let issuer = URL(string: "https://id.kindred-ai.dev")!

    let api: APIClient
    let keychain: Keychain
    private var running: ASWebAuthenticationSession?

    init(api: APIClient, keychain: Keychain) {
        self.api = api
        self.keychain = keychain
    }

    /// /app/signed-in sends a one-time code to kindredsnap://signed-in; the code and the verifier buy the session.
    func signIn() async throws {
        let verifier = PKCE.verifier()
        var start = URLComponents(url: api.baseURL.appendingPathComponent("app/signed-in"), resolvingAgainstBaseURL: false)!
        start.queryItems = [URLQueryItem(name: "challenge", value: PKCE.challenge(for: verifier))]
        let callback = try await open(start.url!)
        guard callback.host == "signed-in",
              let code = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value
        else { throw APIError.failed }
        keychain.save(try await api.redeem(code: code, verifier: verifier))
    }

    /// Forgets the session here, then ends it at the Issuer (which comes back to /app/signed-out and then to the app).
    /// Without a stored session (the local test server signs every request in) there is nothing to end at the Issuer.
    func signOut() async {
        let had = keychain.token() != nil
        keychain.delete()
        guard had else { return }
        var logout = URLComponents(url: Self.issuer.appendingPathComponent("logout"), resolvingAgainstBaseURL: false)!
        logout.queryItems = [URLQueryItem(name: "return_to", value: api.baseURL.appendingPathComponent("app/signed-out").absoluteString)]
        _ = try? await open(logout.url!)
    }

    private func open(_ url: URL) async throws -> URL {
        try await withCheckedThrowingContinuation { cont in
            let session = ASWebAuthenticationSession(url: url, callback: .customScheme(Self.scheme)) { callback, error in
                if let callback { cont.resume(returning: callback) } else { cont.resume(throwing: error ?? APIError.failed) }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            running = session
            session.start()
        }
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
        }
    }
}
