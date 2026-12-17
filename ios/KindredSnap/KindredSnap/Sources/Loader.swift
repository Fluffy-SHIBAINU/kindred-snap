import AuthenticationServices
import SwiftUI

enum LoadState<T: Equatable>: Equatable {
    case loading
    case loaded(T)
    case failed(APIError)
}

extension EnvironmentValues {
    /// The route of the screen a view belongs to; nil on Home.
    @Entry var screenRoute: Route? = nil
}

/// Loads one screen's JSON and shows it, or the loading, offline, error, not-found or signed-out state in its place.
/// A `{next}` answer replaces this screen with the one the server names, as the web's redirect does. A screen that is
/// not on top yet (it loads as a swipe back starts to show it) holds the answer until the swipe has landed on it.
struct Loader<T: Equatable, Content: View>: View {
    @Environment(AppModel.self) private var app
    @Environment(\.screenRoute) private var route
    let load: () async throws -> Reply<T>
    @ViewBuilder let content: (T, _ reload: @escaping () async -> Void) -> Content
    @State private var state: LoadState<T> = .loading
    @State private var held: String?

    var body: some View {
        Group {
            switch state {
            case .loading: LoadingView()
            case .loaded(let value): content(value, reload)
            case .failed(.unauthenticated): SignedOutView()
            case .failed(let error): ErrorView(error: error) { state = .loading; await reload() }
            }
        }
        .task(id: app.generation) { await reload() }
        .onChange(of: app.path.last) { _, top in
            guard let next = held, top == route else { return }
            held = nil
            app.open(next, replace: true)
        }
    }

    func reload() async {
        do {
            switch try await load() {
            case .value(let v): state = .loaded(v)
            case .next(let next):
                if route == nil || app.path.last == route { app.open(next, replace: true) } else { held = next }
            }
        } catch let error as APIError {
            if error == .unauthenticated { app.noteSignedOut() }
            state = .failed(error)
        } catch {
            state = .failed(.failed)
        }
    }
}

/// The shape of a screen (steps, a heading, two lines, a card), still, as on the web's loading.tsx. It fades in only
/// after a moment, so a quick load does not flash it; under Reduce Motion it is simply there.
struct LoadingView: View {
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var shown = false

    var body: some View {
        Shell {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 8) { ForEach(0..<3, id: \.self) { _ in Capsule().fill(Palette.paper2).frame(width: 40, height: 32) } }
                block.frame(width: 220, height: 32)
                block.frame(height: 20)
                block.frame(height: 20).padding(.trailing, 80)
                block.frame(height: 112)
            }
            .padding(.horizontal, 24).padding(.bottom, 16)
            .opacity(shown || reduce ? 1 : 0)
            .onAppear { withAnimation(Motion.ease(Motion.base).delay(0.15)) { shown = true } }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Copy.loading)
        }
    }

    private var block: some View { RoundedRectangle(cornerRadius: Radius.card).fill(Palette.paper2) }
}

/// Offline, not available, or anything else. Each offers the one thing that can help.
struct ErrorView: View {
    @Environment(AppModel.self) private var app
    let error: APIError
    let retry: () async -> Void

    var body: some View {
        Shell {
            VStack(alignment: .leading, spacing: 16) {
                switch error {
                case .notFound, .refused:
                    // the web's not-found page, without "Check the address", which an app has none of
                    Text("Not Available").h1()
                    Text("This page is not available. Go back to the start.").snapFont()
                default:
                    Text(error == .offline ? Copy.offline : Copy.failed).snapFont().accessibilityAddTraits(.isStaticText)
                }
            }
            .padding(.horizontal, 24).padding(.bottom, 16)
            .modifier(HapticOnAppear(.error))
        } bar: {
            ActionBar {
                if error == .notFound || error == .refused {
                    Button("Back to the start") { app.goHome() }.buttonStyle(.primary)
                } else {
                    Button("Try again") { Task { await retry() } }.buttonStyle(.primary)
                }
            }
        }
    }
}

/// A screen with no session: as on the web, straight to sign-in (the two buttons) and back to this screen. Closing
/// sign-in goes back to Home; a sign-in that failed says so and offers to try again.
struct SignedOutView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        Group {
            if let e = app.authError {
                Shell {
                    Tray(text: e).padding(.horizontal, 24).padding(.bottom, 16)
                } bar: {
                    ActionBar { Button("Try again") { Task { await signIn() } }.buttonStyle(.primary) }
                }
            } else {
                LoadingView()
            }
        }
        .task { await signIn() }
    }

    private func signIn() async {
        await app.signIn()
        if !app.signedIn, app.authError == nil { app.goHome() }
    }
}

/// Runs a POST from a screen: the control shows its pending words, a `next` moves on, an error shows as a status line.
@MainActor
@Observable
final class ActionRunner {
    var pending: String?
    var message: String?

    func run(_ app: AppModel, pending text: String, reload: (() async -> Void)? = nil, _ call: @escaping () async throws -> String?) {
        guard pending == nil else { return }
        pending = text
        message = nil
        let from = app.path.last
        Task {
            defer { pending = nil }
            do {
                let next = try await call()
                // swiped back while it ran: the answer belongs to a screen the reader has left, so it opens nothing
                guard app.path.last == from else { return }
                if let next { app.open(next) } else { await reload?() }
            } catch APIError.unauthenticated {
                // as the web's server actions do: to sign-in, then back to this screen
                app.noteSignedOut()
                await app.signIn()
            } catch let e as APIError {
                message = e == .offline ? Copy.offline : e == .tooLarge ? Copy.tooLarge : Copy.failed
            } catch {
                message = Copy.failed
            }
        }
    }
}

/// Sign-in's two buttons, of equal size and weight: Apple's own control (ASAuthorizationAppleIDButton: Apple's title, logo
/// and black style, as the Human Interface Guidelines ask) and Google's, in Google's light style. Both run the same
/// ASWebAuthenticationSession sign-in through Kindred ID; the app has no Sign in with Apple entitlement and needs none.
struct SignInChoice: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        VStack(spacing: 12) {
            AppleSignInButton { app.choose(.apple) }
                .frame(maxWidth: .infinity, minHeight: 60, maxHeight: 60)
                .accessibilityIdentifier("sign-in-apple")
            Button { app.choose(.google) } label: {
                HStack(spacing: 8) {
                    // Google's own standard-colour G, cut from its sign-in bundle (80 px, only ever drawn smaller)
                    Image("GoogleG").resizable().interpolation(.high).frame(width: 20, height: 20).accessibilityHidden(true)
                    Text("Sign in with Google")
                        .font(.system(size: 22, weight: .medium))
                        .foregroundStyle(Color(hex: 0x1F1F1F))
                }
                    .frame(maxWidth: .infinity, minHeight: 60)
                    .background(RoundedRectangle(cornerRadius: Radius.input).fill(Color.white))
                    .overlay(RoundedRectangle(cornerRadius: Radius.input).strokeBorder(Color(hex: 0x747775)))
                    .contentShape(Rectangle())
            }
            .buttonStyle(PlainPress())
            .accessibilityIdentifier("sign-in-google")
        }
        .padding(24)
        // 60, not 56: the system draws a sheet at a partial height scaled down (386/402), and 56 must be what a person sees
        .presentationDetents([.height(256)])
        .presentationDragIndicator(.visible)
        .presentationBackground(Palette.paper)
    }
}

/// Apple's system Sign in with Apple button. Only its look is Apple's: the tap runs the app's own web sign-in.
struct AppleSignInButton: UIViewRepresentable {
    let action: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(action: action) }

    func makeUIView(context: Context) -> ASAuthorizationAppleIDButton {
        let button = ASAuthorizationAppleIDButton(authorizationButtonType: .signIn, authorizationButtonStyle: .black)
        button.cornerRadius = Radius.input
        button.addTarget(context.coordinator, action: #selector(Coordinator.tap), for: .touchUpInside)
        return button
    }

    func updateUIView(_ uiView: ASAuthorizationAppleIDButton, context: Context) { context.coordinator.action = action }

    final class Coordinator: NSObject {
        var action: () -> Void
        init(action: @escaping () -> Void) { self.action = action }
        @objc func tap() { action() }
    }
}
