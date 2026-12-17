import SwiftUI

extension EnvironmentValues {
    /// The edges of the page where content is scrolled under a bar (Shell sets it; the header and the action bar read it).
    @Entry var contentUnder: Edge.Set = []
}

/// The ground of the header and the action bar: paper frosted over the page that scrolls under it, so a bar floats over
/// the content instead of cutting it off, with a hairline only while something is under that edge. Under Reduce
/// Transparency or Increase Contrast it is solid paper, as it was before.
struct BarGround: View {
    let edge: Edge
    @Environment(\.contentUnder) private var under
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityReduceMotion) private var reduce

    var body: some View {
        let solid = reduceTransparency || contrast == .increased
        let line = under.contains(Edge.Set(edge))
        ZStack {
            if solid {
                Palette.paper
            } else {
                // the paper stays the colour you see; the material only lets what passes beneath show through, blurred
                Rectangle().fill(.ultraThinMaterial)
                Palette.paper.opacity(0.82)
            }
        }
        .ignoresSafeArea(edges: edge == .top ? .top : .bottom)
        .overlay(alignment: edge == .top ? .bottom : .top) {
            Rectangle().fill(Palette.rule).frame(height: 1).opacity(line ? 1 : 0)
                .animation(Motion.animation(Motion.base, reduce: reduce, fade: true), value: line)
        }
    }
}

extension ScrollGeometry {
    /// Which edges have content scrolled under the bars set in with `safeAreaInset`.
    var contentUnder: Edge.Set {
        var edges: Edge.Set = []
        if contentOffset.y > -contentInsets.top + 0.5 { edges.insert(.top) }
        if contentOffset.y + containerSize.height - contentInsets.bottom < contentSize.height - 0.5 { edges.insert(.bottom) }
        return edges
    }
}
