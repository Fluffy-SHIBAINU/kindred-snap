import SwiftUI

@main
struct KindredSnapApp: App {
    @State private var app = AppModel()
    @Environment(\.scenePhase) private var phase
    /// Whether the app went to the background since a payment page was opened (Safari in front).
    @State private var away = false

    init() { Face.registerFonts() }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .preferredColorScheme(.light)
                // kindredsnap://signed-out closes the Issuer's sign-out sheet; the session is already gone here
                .onOpenURL { url in
                    if url.host == "signed-out" { app.generation += 1 }
                    // kindredsnap://paid: Safari hands back after the payment page; the address carries and grants nothing
                    if url.host == "paid" { away = false; app.paymentReturned() }
                }
                // back in front while a payment page is open (the person switched back without the hand-back): read the case again
                .onChange(of: phase) { _, now in
                    if now == .background, app.payingCase != nil { away = true }
                    if now == .active, away { away = false; app.paymentReturned() }
                }
                #if DEBUG
                // UI tests only: open a screen by its web path (Debug builds; never in Release)
                .task { if let path = ProcessInfo.processInfo.environment["SNAP_OPEN"] { app.open(path, gate: false) } }
                #endif
        }
    }
}
