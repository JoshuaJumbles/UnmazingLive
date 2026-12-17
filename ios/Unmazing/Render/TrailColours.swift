import UIKit

/// How colour follows the dots in one animation style; see
/// shared/src/animation.ts. Every colour a trail can have is in `palette`,
/// and a place's shade is its number there counting from 1, or 0 while
/// nothing has walked it.
struct TrailColours {
    let palette: [UIColor]
    let dots: [UIColor]
    /// The whole palette lies between the start of the walk and the dot, and
    /// stretches as it goes. Otherwise each dot lays down a colour of its own.
    let isGradient: Bool

    /// Enough that a step between two cannot be seen.
    private static let steps = 128

    init(animationId: String, scheme: ColorScheme) {
        isGradient = animationId == "gradient"
        if isGradient {
            palette = UIColor.gradient(through: scheme.gradient, steps: Self.steps)
            // The dot that goes with the end of the gradient, as the third
            // goes with the last trail colour.
            dots = [scheme.dots[scheme.dots.count - 1]]
        } else {
            palette = scheme.trail
            dots = scheme.dots
        }
    }

    /// The shade of a place that counts as walked once a dot reaches `end`,
    /// and lies around `middle`.
    func shade(_ walkers: [Double], end: Double, middle: Double) -> Int {
        if isGradient {
            guard let head = walkers.first, head > 0, head >= end else { return 0 }
            return step(middle, head)
        }
        return min(palette.count, walkers.filter { $0 > 0 && $0 >= end }.count)
    }

    /// The shade dot `k`, now at `s`, gives a place it is part-way along,
    /// having come in at `from`.
    func shade(ofDot k: Int, from: Double, at s: Double) -> Int {
        isGradient ? step((from + s) / 2, s) : min(k, palette.count - 1) + 1
    }

    /// Whether the trail is due new colours, having last had them when the
    /// dots were at `before`. A gradient moves on by too little to see in any
    /// one frame, but touching a few stretches in every frame, all over the
    /// maze, would have the whole picture redrawn each time. So it waits
    /// until the change is worth half a step: every frame at first, and a
    /// few times a second once the trail is long.
    func due(_ walkers: [Double], since before: [Double]) -> Bool {
        guard isGradient, let head = walkers.first, let last = before.first, head >= last else { return true }
        return head - last >= head / Double(Self.steps * 2)
    }

    /// The longest stretch that can be one colour at `s`, in tube widths.
    /// The gradient is at its steepest when the dot has only just passed,
    /// and even then this is no more than a step of it. Further along, the
    /// trail is longer and the gradient gentler, so stretches can be too.
    func stretchTubes(at s: Double) -> Double {
        isGradient ? max(2, s / Double(Self.steps)) : 40
    }

    private func step(_ s: Double, _ head: Double) -> Int {
        1 + Int((min(1, max(0, s / head)) * Double(palette.count - 1)).rounded())
    }
}

extension UIColor {
    /// An even gradient through these colours, blended in OKLab so that
    /// halfway looks halfway. A port of shared/src/gradient.ts.
    static func gradient(through stops: [UIColor], steps: Int) -> [UIColor] {
        let labs = stops.map(\.oklab)
        guard labs.count > 1 else { return Array(repeating: stops.first ?? .white, count: steps) }
        return (0..<steps).map { i in
            let t = Double(i) / Double(steps - 1) * Double(labs.count - 1)
            let k = min(labs.count - 2, Int(t))
            return UIColor(oklab: labs[k] + (labs[k + 1] - labs[k]) * (t - Double(k)))
        }
    }

    private var oklab: SIMD3<Double> {
        var (r, g, b, a) = (CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0))
        getRed(&r, green: &g, blue: &b, alpha: &a)
        let linear = [r, g, b].map { c in c <= 0.04045 ? Double(c) / 12.92 : pow((Double(c) + 0.055) / 1.055, 2.4) }
        let l = cbrt(0.4122214708 * linear[0] + 0.5363325363 * linear[1] + 0.0514459929 * linear[2])
        let m = cbrt(0.2119034982 * linear[0] + 0.6806995451 * linear[1] + 0.1073969566 * linear[2])
        let s = cbrt(0.0883024619 * linear[0] + 0.2817188376 * linear[1] + 0.6299787005 * linear[2])
        return SIMD3(
            0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
        )
    }

    private convenience init(oklab lab: SIMD3<Double>) {
        let l = pow(lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z, 3)
        let m = pow(lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z, 3)
        let s = pow(lab.x - 0.0894841775 * lab.y - 1.291485548 * lab.z, 3)
        let shown = { (c: Double) -> CGFloat in
            CGFloat(min(1, max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * pow(c, 1 / 2.4) - 0.055)))
        }
        self.init(
            red: shown(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
            green: shown(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
            blue: shown(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
            alpha: 1
        )
    }
}
