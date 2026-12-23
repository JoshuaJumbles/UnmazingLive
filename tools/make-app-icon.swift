// Draws the Unmazing app icon: a trefoil knot walked once round by a dot,
// which trails a sunrise gradient from purple to yellow. Background,
// colours and cream accent match the Bookshelf Poster and Sheet Slicer
// icons, so the three sit together as a set.
//
// Usage: swift tools/make-app-icon.swift ios/Unmazing/Assets.xcassets/AppIcon.appiconset/AppIcon.png

import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let size: CGFloat = 1024
let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!

typealias RGB = (r: CGFloat, g: CGFloat, b: CGFloat)

func rgb(_ hex: UInt32) -> RGB {
    (CGFloat((hex >> 16) & 0xFF) / 255, CGFloat((hex >> 8) & 0xFF) / 255, CGFloat(hex & 0xFF) / 255)
}

func mix(_ a: RGB, _ b: RGB, _ t: CGFloat) -> RGB {
    (a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t)
}

func color(_ c: RGB) -> CGColor {
    CGColor(colorSpace: colorSpace, components: [c.r, c.g, c.b, 1])!
}

let backgroundTop = rgb(0x3A1F5C)
let backgroundBottom = rgb(0x1E1438)
let sunrise = [0x6B2D8F, 0xC0358A, 0xF0555E, 0xF98A4B, 0xF9C74F].map { rgb($0) }
let cream = rgb(0xFDF3D8)

/// The background's colour at a height, for cutting gaps into the knot.
func background(at y: CGFloat) -> RGB {
    mix(backgroundTop, backgroundBottom, min(max(y / size, 0), 1))
}

/// The trail's colour a fraction of the way round, 0 at the start.
func trail(at fraction: CGFloat) -> RGB {
    let scaled = min(max(fraction, 0), 1) * CGFloat(sunrise.count - 1)
    let step = min(Int(scaled), sunrise.count - 2)
    return mix(sunrise[step], sunrise[step + 1], scaled - CGFloat(step))
}

// The look, in pixels of the 1024 icon.
let knotSize: CGFloat = 640
let centre = CGPoint(x: 512, y: 500)
let lineWidth: CGFloat = 88
/// Clear background each side of a strand where it passes over another.
let gap: CGFloat = 18
let dotRadius: CGFloat = 56
let dotClearance: CGFloat = 18

// A trefoil, starting at the tip of its bottom lobe so the dot sits there,
// where the yellow end of the trail meets its purple start.
let roughCount = 4000
var rough: [CGPoint] = (0..<roughCount).map { i in
    let t = Double.pi + 2 * Double.pi * Double(i) / Double(roughCount)
    return CGPoint(x: sin(t) + 2 * sin(2 * t), y: -(cos(t) - 2 * cos(2 * t)))
}
let xs = rough.map(\.x), ys = rough.map(\.y)
let scale = knotSize / max(xs.max()! - xs.min()!, ys.max()! - ys.min()!)
let middle = CGPoint(x: (xs.max()! + xs.min()!) / 2, y: (ys.max()! + ys.min()!) / 2)
rough = rough.map { CGPoint(x: (($0.x - middle.x) * scale) + centre.x, y: (($0.y - middle.y) * scale) + centre.y) }

/// The same closed curve as points one pixel apart, so that a distance
/// along it is a count of points.
func evenlySpaced(_ points: [CGPoint]) -> [CGPoint] {
    let closed = points + [points[0]]
    var along: [CGFloat] = [0]
    for i in 1..<closed.count {
        along.append(along[i - 1] + hypot(closed[i].x - closed[i - 1].x, closed[i].y - closed[i - 1].y))
    }
    let count = Int(along.last!)
    var result: [CGPoint] = []
    var k = 0
    for i in 0..<count {
        let target = along.last! * CGFloat(i) / CGFloat(count)
        while k < along.count - 2 && along[k + 1] < target { k += 1 }
        let f = (target - along[k]) / max(along[k + 1] - along[k], 0.0001)
        result.append(CGPoint(x: closed[k].x + (closed[k + 1].x - closed[k].x) * f, y: closed[k].y + (closed[k + 1].y - closed[k].y) * f))
    }
    return result
}

let knot = evenlySpaced(rough)
let count = knot.count

/// Every place the curve crosses itself, as the two points that meet there.
func crossings() -> [(Int, Int)] {
    let apart = Int(lineWidth * 2.2)
    var found: [(Int, Int)] = []
    var i = 0
    while i < count {
        var nearest: CGFloat = .greatestFiniteMagnitude
        var partner = -1
        var j = i + apart
        while j < count && count - (j - i) >= apart {
            let d = hypot(knot[j].x - knot[i].x, knot[j].y - knot[i].y)
            if d < nearest { nearest = d; partner = j }
            j += 1
        }
        if nearest < 1.2 {
            found.append((i, partner))
            i += Int(lineWidth)
        } else {
            i += 1
        }
    }
    return found
}

let context = CGContext(
    data: nil, width: Int(size), height: Int(size),
    bitsPerComponent: 8, bytesPerRow: 0, space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
)!

// Work in top-left coordinates.
context.translateBy(x: 0, y: size)
context.scaleBy(x: 1, y: -1)

// Background: deep purple, slightly darker towards the bottom.
let gradient = CGGradient(
    colorsSpace: colorSpace,
    colors: [color(backgroundTop), color(backgroundBottom)] as CFArray,
    locations: [0, 1]
)!
context.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: 0, y: size), options: [])

/// Strokes the curve between two points, a pixel at a time so that each
/// piece can have its own colour. Pieces overlap the ones after them, or
/// hairlines of whatever is underneath show between them. Indexes wrap
/// round the closed curve.
func stroke(from start: Int, to end: Int, width: CGFloat, cap: CGLineCap, colour: (Int) -> RGB) {
    context.setLineWidth(width)
    context.setLineCap(cap)
    for i in start..<end {
        let a = ((i % count) + count) % count
        context.setStrokeColor(color(colour(a)))
        context.move(to: knot[a])
        for step in 1...min(4, end - i) { context.addLine(to: knot[(a + step) % count]) }
        context.strokePath()
    }
}

let trailColour: (Int) -> RGB = { trail(at: CGFloat($0) / CGFloat(count)) }

stroke(from: 0, to: count, width: lineWidth, cap: .round, colour: trailColour)

// Weave it: going round the curve, pass over at every other crossing. Over
// means cutting a gap in what is already drawn and laying the strand again.
let visits = crossings().flatMap { [$0.0, $0.1] }.sorted()
for (order, at) in visits.enumerated() where order % 2 == 0 {
    let cut = Int(lineWidth * 0.75)
    let relaid = Int(lineWidth * 1.6)
    stroke(from: at - cut, to: at + cut, width: lineWidth + gap * 2, cap: .butt) { background(at: knot[$0].y) }
    stroke(from: at - relaid, to: at + relaid, width: lineWidth, cap: .butt, colour: trailColour)
}

// The dot, with a ring of background round it to lift it off the trail.
let dot = knot[0]
func disc(_ radius: CGFloat, _ fill: RGB) {
    context.setFillColor(color(fill))
    context.fillEllipse(in: CGRect(x: dot.x - radius, y: dot.y - radius, width: radius * 2, height: radius * 2))
}
disc(dotRadius + dotClearance, background(at: dot.y))
disc(dotRadius, cream)

let output = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon.png")
let destination = CGImageDestinationCreateWithURL(output as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(destination, context.makeImage()!, nil)
guard CGImageDestinationFinalize(destination) else { fatalError("Could not write \(output.path)") }
print("Wrote \(output.path), \(visits.count / 2) crossings")
