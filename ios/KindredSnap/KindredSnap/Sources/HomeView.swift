import SwiftUI

/// The start page (src/app/page.tsx): what Snap does today, Fast Scan, in the words the server's home reply carries
/// (src/lib/home.ts), and the three steps in place of the old result preview. No figure from a case and no promise. With
/// the server's Fast Scan switch off, the line `closed` stands in place of the button: never a dead one.
struct HomeView: View {
    @Environment(AppModel.self) private var app
    @State private var state: LoadState<HomeData> = .loading

    var body: some View {
        Group {
            switch state {
            case .loading: LoadingView()
            case .failed(let e): ErrorView(error: e) { await load() }
            case .loaded(let home): page(home)
            }
        }
        .task(id: app.generation) { await load() }
    }

    private func load() async {
        do {
            let home = try await app.api.home()
            app.signedIn = home.signedIn
            app.fastScan = home.fastScan
            app.billPhoto = home.billPhoto ?? false
            state = .loaded(home)
        } catch let e as APIError {
            state = .failed(e)
        } catch {
            state = .failed(.failed)
        }
    }

    private func page(_ home: HomeData) -> some View {
        let w = home.home
        return ScrollView {
            // the ground is the page's height and scrolls with it, as .home-ground is inset 0 over the web page
            VStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 12) {
                        SnapMark()
                        Spacer()
                        AccountLink()
                        AccountButton()
                    }
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    .padding(.top, 20)

                    VStack(alignment: .leading, spacing: 20) {
                        RichText(rich: .text(w.title + " ") + .accent(w.titleAccent), base: .display, size: .xxxl, weight: 500)
                            .tracking(-0.02 * TextSize.xxxl.points)
                            .accessibilityAddTraits(.isHeader)
                        Text(w.lead).snapFont(.body, .lg)
                        Text(w.guarantee).snapFont().foregroundStyle(Palette.ink2)
                        if home.fastScan {
                            Button(w.entry) { app.open("/scan") }.buttonStyle(.primary)
                        } else {
                            Text(w.closed).snapFont(.body, .md, weight: 600).frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .padding(.vertical, 32)
                    .modifier(RiseOnce())

                    HomeSteps(label: w.stepsLabel, steps: w.steps)
                        .modifier(RiseOnce())
                        .padding(.bottom, 64)
                }
                .padding(.horizontal, 16)
                SiteFooter().padding(.horizontal, 16)
            }
            .background(HomeGround())
        }
        .background(Palette.paper.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
    }
}

/// The three steps on the glass card, numbered 01 to 03 in the figure face (the web's ordered list beside the hero).
struct HomeSteps: View {
    let label: String
    let steps: [HomeData.Words.Step]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(steps.enumerated()), id: \.offset) { i, s in
                if i > 0 { Rectangle().fill(Palette.rule).frame(height: 1) }
                HStack(alignment: .firstTextBaseline, spacing: 16) {
                    Text(String(format: "%02d", i + 1)).snapFont(.display, .xxl).monospacedDigit().foregroundStyle(Palette.gold).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 8) {
                        Text(s.title).h3()
                        Text(s.text).snapFont().foregroundStyle(Palette.ink2)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(24)
                .accessibilityElement(children: .combine)
            }
        }
        .background(RoundedRectangle(cornerRadius: Radius.card).fill(Palette.glass).shadow(color: Color(hex: 0x8C5A14, opacity: 0.12), radius: 15, y: 12))
        .overlay(RoundedRectangle(cornerRadius: Radius.card).strokeBorder(Palette.rule))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(label)
    }
}

/// The faint sun and three clouds behind the start page (HomeGround, motion.css). Still with Reduce Motion.
struct HomeGround: View {
    @Environment(\.accessibilityReduceMotion) private var reduce
    @State private var on = false

    var body: some View {
        GeometryReader { g in
            let w = g.size.width
            let sun = min(880, w * 1.5)
            ZStack(alignment: .topLeading) {
                Circle()
                    .fill(RadialGradient(stops: [
                        .init(color: Palette.sun.opacity(0.16), location: 0),
                        .init(color: Palette.sun.opacity(0.05), location: 0.42),
                        .init(color: Palette.paper.opacity(0), location: 0.70),
                    ], center: .center, startRadius: 0, endRadius: sun / 2))
                    .frame(width: sun, height: sun)
                    .position(x: w / 2, y: -0.18 * g.size.height + sun / 2)
                    .opacity(reduce ? 0.8 : (on ? 1 : 0.72))
                    .animation(reduce ? nil : Motion.ambient(7).repeatForever(autoreverses: true), value: on)
                cloud(width: w * 0.34, height: 46, x: w * 0.04, y: g.size.height * 0.08, drift: w * 0.28, seconds: 70)
                cloud(width: w * 0.42, height: 54, x: w * 0.42, y: g.size.height * 0.34, drift: -w * 0.22, seconds: 85)
                cloud(width: w * 0.30, height: 42, x: w * 0.08, y: g.size.height * 0.62, drift: w * 0.34, seconds: 95)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onAppear { on = true }
    }

    private func cloud(width: CGFloat, height: CGFloat, x: CGFloat, y: CGFloat, drift: CGFloat, seconds: Double) -> some View {
        // .home-cloud: the two box-shadows are painted only outside the cloud itself (CSS clips an outer shadow under its
        // box), so they are masked out under the main capsule here; stacked, the three whites read as a solid shape
        ZStack {
            ZStack {
                Capsule().fill(.white.opacity(0.42)).frame(width: width + 4, height: height + 4).offset(x: -26, y: 10)
                Capsule().fill(.white.opacity(0.48)).frame(width: width + 12, height: height + 12).offset(x: 28, y: 8)
            }
            .frame(width: width + 80, height: height + 48)
            .mask {
                ZStack {
                    Rectangle()
                    Capsule().frame(width: width, height: height).blendMode(.destinationOut)
                }
                .compositingGroup()
            }
            Capsule().fill(.white.opacity(0.62)).frame(width: width, height: height)
        }
        // the larger mask frame (80 by 48 over the cloud, was 12 by 12) is taken back, so each cloud stays where it was
        .offset(x: x - 34 + (on && !reduce ? drift : 0), y: y - 18)
        .animation(reduce ? nil : Motion.ambient(seconds).repeatForever(autoreverses: true), value: on)
    }
}
