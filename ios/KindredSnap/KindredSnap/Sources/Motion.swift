import SwiftUI

/// The app's one motion language, the same values as the web's src/lib/springs.ts and tokens.css. Interactive motion
/// moves on springs: a press, a disclosure, a step's check, the current-step pill, a screen and a result arriving. A
/// SwiftUI spring keeps its speed when a new change interrupts it, so a second tap carries on from where the first is.
/// Bounce stays at 0.15 or under (owner, 2026-12-11): a settle of under 1%, never a wobble. Fades and loops keep the
/// exponential-out curve. With Reduce Motion on, a change is instant, or a short plain fade where something appears.
enum Motion {
    /// A spring as the web defines it: how long the move looks (`duration`, Motion's visualDuration) and its bounce.
    struct Spring: Equatable {
        let duration: Double
        let bounce: Double
    }

    static let press = Spring(duration: 0.12, bounce: 0.1)    // a press going in
    static let release = Spring(duration: 0.24, bounce: 0.15) // a press letting go
    static let settle = Spring(duration: 0.32, bounce: 0.12)  // a disclosure, a check, the step pill, a screen arriving
    static let reveal = Spring(duration: 0.5, bounce: 0.1)    // a result arriving
    static let springs = [press, release, settle, reveal]

    static let base = 0.24    // a status line fading in, a colour changing
    static let stagger = 0.06 // between the items of a list
    static let fade = 0.15    // the plain fade used in place of movement under Reduce Motion
    /// The flagged line pulses this many times, then stays still.
    static let pulses = 3

    static func spring(_ s: Spring) -> Animation { .spring(duration: s.duration, bounce: s.bounce) }
    /// Exponential out, cubic-bezier(.16, 1, .3, 1), as on the web: fades and the waiting loops.
    static func ease(_ duration: Double) -> Animation { .timingCurve(0.16, 1, 0.3, 1, duration: duration) }
    /// The slow drift behind Home, cubic-bezier(.65, 0, .35, 1).
    static func ambient(_ duration: Double) -> Animation { .timingCurve(0.65, 0, 0.35, 1, duration: duration) }

    /// The spring for a change, or nil (instant) under Reduce Motion; `fade` keeps a short plain fade there instead.
    static func animation(_ s: Spring, reduce: Bool, fade: Bool = false) -> Animation? {
        reduce ? (fade ? .easeOut(duration: Self.fade) : nil) : spring(s)
    }

    /// A fade over `duration`, or nil under Reduce Motion unless `fade` keeps the short plain one.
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
