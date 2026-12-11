import SwiftUI
import XCTest
@testable import KindredSnap

final class MotionTests: XCTestCase {
    /// With Reduce Motion on, a change is instant, or a short plain fade where something appears; never a movement.
    func testReduceMotionIsInstantOrAPlainFade() {
        for spring in Motion.springs {
            XCTAssertNil(Motion.animation(spring, reduce: true))
            XCTAssertEqual(Motion.animation(spring, reduce: true, fade: true), .easeOut(duration: Motion.fade))
            XCTAssertEqual(Motion.animation(spring, reduce: false), Motion.spring(spring))
        }
        XCTAssertNil(Motion.animation(Motion.base, reduce: true))
        XCTAssertEqual(Motion.animation(Motion.base, reduce: false), Motion.ease(Motion.base))
    }

    /// The web's src/lib/springs.ts, pair for pair: a slight settle (bounce 0.15 at most), quick, a result a little slower.
    func testSpringsMatchTheWebAndBounceOnlySlightly() {
        XCTAssertEqual(Motion.press, .init(duration: 0.12, bounce: 0.1))
        XCTAssertEqual(Motion.release, .init(duration: 0.24, bounce: 0.15))
        XCTAssertEqual(Motion.settle, .init(duration: 0.32, bounce: 0.12))
        XCTAssertEqual(Motion.reveal, .init(duration: 0.5, bounce: 0.1))
        for spring in Motion.springs {
            XCTAssertTrue((0...0.15).contains(spring.bounce), "\(spring)")
            XCTAssertLessThanOrEqual(spring.duration, spring == Motion.reveal ? 0.6 : 0.4)
        }
    }

    func testAListStopsStaggeringAfterTheFourthItem() {
        XCTAssertEqual(Motion.delay(0), 0)
        XCTAssertEqual(Motion.delay(1), Motion.stagger, accuracy: 1e-9)
        XCTAssertEqual(Motion.delay(3), Motion.delay(12), accuracy: 1e-9)
        XCTAssertEqual(Motion.delay(-1), 0)
    }
}
