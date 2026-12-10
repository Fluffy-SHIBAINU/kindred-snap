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
                .onOpenURL { url in if url.host == "signed-out" { app.generation += 1 } }
        }
    }
}
