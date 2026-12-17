import SwiftUI

@main
struct KindredSnapApp: App {
    @State private var app = AppModel()

    init() { Face.registerFonts() }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .preferredColorScheme(.light)
                // kindredsnap://signed-out closes the Issuer's sign-out sheet; the session is already gone here
                .onOpenURL { url in
                    if url.host == "signed-out" { app.generation += 1 }
                }
                #if DEBUG
                // UI tests only: open a screen by its web path (Debug builds; never in Release)
                .task { if let path = ProcessInfo.processInfo.environment["SNAP_OPEN"] { app.open(path, gate: false) } }
                // UI tests only: start a sign-in (the two buttons), as Sign in does when signed out; the test server signs every request in
                .task { if ProcessInfo.processInfo.environment["SNAP_SIGN_IN"] == "1" { await app.signIn() } }
                #endif
        }
    }
}
