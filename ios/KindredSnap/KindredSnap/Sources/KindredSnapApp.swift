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
                #endif
        }
    }
}
