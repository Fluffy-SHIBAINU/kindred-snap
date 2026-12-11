import SwiftUI

/// The app's one motion language, the same values as the web's tokens.css (--motion-*). Interactive motion is 0.09 to
/// 0.32 s; only a result or a letter arriving takes longer. One curve, exponential out, with no overshoot anywhere.
/// With Reduce Motion on, a change is instant, or a short plain fade where something appears.
enum Motion {
    static let press = 0.09   // a press going in
    static let quick = 0.16   // a press letting go
    static let base = 0.24    // a step changing, a disclosure opening, a mark arriving
    static let enter = 0.32   // a screen arriving
    static let reveal = 0.56  // a result arriving
    static let stagger = 0.06 // between the items of a list
    static let fade = 0.15    // the plain fade used in place of movement under Reduce Motion
    /// The flagged line pulses this many times, then stays still.
    static let pulses = 3

    /// Exponential out, cubic-bezier(.16, 1, .3, 1), as on the web.
    static func ease(_ duration: Double) -> Animation { .timingCurve(0.16, 1, 0.3, 1, duration: duration) }
    /// The slow drift behind Home, cubic-bezier(.65, 0, .35, 1).
    static func ambient(_ duration: Double) -> Animation { .timingCurve(0.65, 0, 0.35, 1, duration: duration) }

    /// The animation for a change, or nil (instant) under Reduce Motion; `fade` keeps a short plain fade there instead.
    static func animation(_ duration: Double, reduce: Bool, fade: Bool = false) -> Animation? {
        reduce ? (fade ? .easeOut(duration: Self.fade) : nil) : ease(duration)
    }

    /// The delay of the nth item of a list; from the fourth on, items arrive together so a long list never makes anyone wait.
    static func delay(_ index: Int) -> Double { Double(min(max(index, 0), 3)) * stagger }

    /// How something appears: a fade with a small rise, or the plain fade under Reduce Motion.
    static func appear(reduce: Bool) -> AnyTransition {
        reduce ? .opacity : .opacity.combined(with: .offset(y: -4))
    }
}
