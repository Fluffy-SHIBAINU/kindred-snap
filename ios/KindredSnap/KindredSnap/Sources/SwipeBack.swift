import SwiftUI
import UIKit

/// The swipe from the left edge back one screen, which iOS turns off when a screen hides its navigation bar (every screen
/// here does). One screen back is the screen the web's Back button shows: `AppModel.open` keeps the same history the
/// browser does. Under Reduce Motion the screen does not slide with the finger: the same swipe goes back at once.
/// Put once inside the NavigationStack (RootView); it finds the stack's navigation controller.
struct SwipeBack: UIViewControllerRepresentable {
    /// AppModel.canGoBack: the header's Back shows by the same rule.
    let canGoBack: () -> Bool
    /// Goes back one screen without the slide (Reduce Motion).
    let back: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(canGoBack: canGoBack, back: back) }
    func makeUIViewController(context: Context) -> Probe { Probe(coordinator: context.coordinator) }
    func updateUIViewController(_ probe: Probe, context: Context) {
        context.coordinator.canGoBack = canGoBack
        context.coordinator.back = back
    }

    final class Probe: UIViewController {
        let coordinator: Coordinator
        init(coordinator: Coordinator) {
            self.coordinator = coordinator
            super.init(nibName: nil, bundle: nil)
        }
        required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
        // the stack's controller is reachable once Home is on screen, not when this probe is first added
        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            if let nav = navigationController { coordinator.attach(nav) }
        }
    }

    @MainActor
    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var canGoBack: () -> Bool
        var back: () -> Void
        private weak var nav: UINavigationController?
        private let still = UIScreenEdgePanGestureRecognizer()

        init(canGoBack: @escaping () -> Bool, back: @escaping () -> Void) {
            self.canGoBack = canGoBack
            self.back = back
        }

        func attach(_ nav: UINavigationController) {
            guard self.nav !== nav else { return }
            self.nav = nav
            nav.interactivePopGestureRecognizer?.delegate = self
            still.edges = .left
            still.delegate = self
            still.addTarget(self, action: #selector(swiped(_:)))
            nav.view.addGestureRecognizer(still)
        }

        /// The system's sliding swipe when motion is allowed, the still one under Reduce Motion; never on Home or mid-move.
        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            guard canGoBack(), let nav, nav.viewControllers.count > 1, nav.transitionCoordinator == nil else { return false }
            let reduce = UIAccessibility.isReduceMotionEnabled
            return g === still ? reduce : !reduce
        }

        @objc private func swiped(_ g: UIScreenEdgePanGestureRecognizer) {
            guard g.state == .ended, let view = g.view else { return }
            if g.translation(in: view).x > view.bounds.width / 3 || g.velocity(in: view).x > 500 { back() }
        }
    }
}
