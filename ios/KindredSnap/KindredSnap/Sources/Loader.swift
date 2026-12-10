import SwiftUI

enum LoadState<T: Equatable>: Equatable {
    case loading
    case loaded(T)
    case failed(APIError)
}

/// Loads one screen's JSON and shows it, or the loading, offline, error, not-found or signed-out state in its place.
/// A `{next}` answer replaces this screen with the one the server names, as the web's redirect does.
struct Loader<T: Equatable, Content: View>: View {
    @Environment(AppModel.self) private var app
    let load: () async throws -> Reply<T>
    @ViewBuilder let content: (T, _ reload: @escaping () async -> Void) -> Content
    @State private var state: LoadState<T> = .loading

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
    }

    func reload() async {
        do {
            switch try await load() {
            case .value(let v): state = .loaded(v)
            case .next(let next): app.open(next, replace: true)
            }
        } catch let error as APIError {
            if error == .unauthenticated { app.noteSignedOut() }
            state = .failed(error)
        } catch {
            state = .failed(.failed)
        }
    }
}

struct LoadingView: View {
    var body: some View {
        Shell {
            ProgressView()
                .tint(Palette.gold)
                .controlSize(.large)
                .frame(maxWidth: .infinity, minHeight: 240)
                .accessibilityLabel(Copy.loading)
        }
    }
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

/// A case screen when there is no session: the web sends the reader to Google sign-in and back.
struct SignedOutView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        Shell {
            VStack(alignment: .leading, spacing: 16) {
                Text("Sign In").h1()
                Text("Sign in with Google to start a case or open one of yours.").snapFont()
                if let e = app.authError { Tray(text: e) }
            }
            .padding(.horizontal, 24).padding(.bottom, 16)
        } bar: {
            ActionBar {
                Button("Sign in with Google") { Task { await app.signIn() } }.buttonStyle(.primary)
            }
        }
    }
}

/// Runs a POST from a screen: the control shows its pending words, a `next` moves on, an error shows as a status line.
@MainActor
@Observable
final class ActionRunner {
    var pending: String?
    var message: String?

    func run(_ app: AppModel, pending text: String, replace: Bool = false, reload: (() async -> Void)? = nil, _ call: @escaping () async throws -> String?) {
        guard pending == nil else { return }
        pending = text
        message = nil
        Task {
            defer { pending = nil }
            do {
                if let next = try await call() { app.open(next, replace: replace) } else { await reload?() }
            } catch APIError.unauthenticated {
                app.noteSignedOut()
                app.generation += 1
            } catch let e as APIError {
                message = e == .offline ? Copy.offline : e == .tooLarge ? Copy.tooLarge : Copy.failed
            } catch {
                message = Copy.failed
            }
        }
    }
}
