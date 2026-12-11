import SwiftUI
import XCTest
@testable import KindredSnap

final class MotionTests: XCTestCase {
    /// With Reduce Motion on, a change is instant, or a short plain fade where something appears; never a movement.
    func testReduceMotionIsInstantOrAPlainFade() {
        for duration in [Motion.press, Motion.quick, Motion.base, Motion.enter, Motion.reveal] {
            XCTAssertNil(Motion.animation(duration, reduce: true))
            XCTAssertEqual(Motion.animation(duration, reduce: true, fade: true), .easeOut(duration: Motion.fade))
            XCTAssertEqual(Motion.animation(duration, reduce: false), Motion.ease(duration))
        }
    }

    func testInteractiveMotionStaysShortAndARevealUnderSixHundredMilliseconds() {
        for duration in [Motion.press, Motion.quick, Motion.base, Motion.enter] {
            XCTAssertTrue((0.09...0.4).contains(duration), "\(duration)")
        }
        XCTAssertLessThanOrEqual(Motion.reveal, 0.6)
    }

    func testAListStopsStaggeringAfterTheFourthItem() {
        XCTAssertEqual(Motion.delay(0), 0)
        XCTAssertEqual(Motion.delay(1), Motion.stagger, accuracy: 1e-9)
        XCTAssertEqual(Motion.delay(3), Motion.delay(12), accuracy: 1e-9)
        XCTAssertEqual(Motion.delay(-1), 0)
    }
}
