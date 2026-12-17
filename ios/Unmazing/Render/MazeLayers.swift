import UIKit

/// Draws one maze in one style and colour scheme, at one size.
///
/// The walk is cut into short stretches, each its own shape layer. A
/// stretch that dots have fully passed just changes colour; only the
/// stretch a dot is inside is drawn part-way, by one extra layer per dot.
/// So a frame touches a handful of small layers, however large the maze.
///
/// Four groups stack to make the weave read, bottom to top:
///
///     under      the path where it runs beneath (or nowhere near) a crossing
///     dotsUnder  dots on those stretches
///     over       the strands that pass over another part of the path
///     dotsOver   dots on those strands
///
/// Newer mazes say which strand each crossing passes over, and their over
/// strands are cut to it (see Maze.unders). There the whole path is drawn in
/// `under`, and `over` holds one small piece per crossing: a strand can be on
/// top at one while still beneath at the next.
///
/// The same picture as web/src/render/drawMaze.ts, which paints trails
/// onto canvases instead.
final class MazeLayers {
    let root = CALayer()
    /// The light the trails give off, in styles that glow: drawn solid here,
    /// then blurred and added on top by whoever hosts it. Nil otherwise.
    let glow: CALayer?
    /// How much to blur `glow` by, in points.
    let glowBlur: CGFloat

    private struct Stretch {
        let from: Double
        let to: Double
        let over: Bool
        let layer: CAShapeLayer
        let light: CAShapeLayer?
        /// How many dots had fully passed when the colour was last set.
        var passed = -1
    }

    /// One crossing's redrawn piece, in a maze that says what it is cut to.
    private struct Piece {
        let over: [ClosedRange<Double>]
        let under: [ClosedRange<Double>]
        /// Holds everything below, so a piece stays in its place in the order.
        let group: CALayer
        /// The area it covers, walls and all.
        let area: CGPath
        /// The area its line may be drawn in.
        let cut: CGPath
        let line: CAShapeLayer
        /// How many dots had fully passed when the colour was last set.
        var passed = -1
        /// The part-way trail of each dot now on it.
        var partials: [Int: CAShapeLayer] = [:]
    }

    private let prepared: PreparedMaze
    private let scheme: ColorScheme
    private let lineWidth: CGFloat
    private var stretches: [Stretch] = []
    private var pieces: [Piece] = []
    /// What each dot sits in when there are pieces, to be cut away by them.
    private var holders: [CALayer] = []
    /// The pieces each dot is currently cut away by.
    private var covered: [[Int]] = []
    private var partials: [CAShapeLayer] = []
    private var partialLights: [CAShapeLayer] = []
    /// Which stretch each dot's part-way layer currently traces.
    private var partialStretch: [Int] = []
    private var rooms: [(room: Maze.Room, fill: CAShapeLayer, light: CAShapeLayer?, reached: Int)] = []
    private let ringRooms: Bool
    private var dots: [CALayer] = []
    private let under = CALayer()
    private let dotsUnder = CALayer()
    private let over = CALayer()
    private let dotsOver = CALayer()
    private let place: CGAffineTransform

    /// Fraction of the shorter side kept clear around the maze.
    private static let margin = 0.04
    /// Length of a stretch, in tube widths.
    private static let stretchTubes = 40.0

    init(prepared: PreparedMaze, scheme: ColorScheme, style: MazeStyle, in rect: CGRect, dotCount: Int) {
        self.prepared = prepared
        self.scheme = scheme
        let maze = prepared.maze

        // Centred and fitted, with a margin.
        let margin = min(rect.width, rect.height) * Self.margin
        let scale = min((rect.width - margin * 2) / maze.width, (rect.height - margin * 2) / maze.height)
        place = CGAffineTransform(
            translationX: rect.midX - maze.width * scale / 2, y: rect.midY - maze.height * scale / 2
        ).scaledBy(x: scale, y: scale)
        lineWidth = style.lineWidth(maze) * scale
        ringRooms = style.ringRooms
        let glowWidth = style.glowWidth.map { $0(maze) * scale }
        glow = glowWidth == nil ? nil : CALayer()
        glowBlur = (glowWidth ?? 0) * 0.7

        for group in [under, dotsUnder, over, dotsOver] { root.addSublayer(group) }

        if style.tiling { addTiling(scale: scale) }

        let full = CGMutablePath()
        prepared.trace(full, from: 0, to: maze.length, using: place)
        if style.walled {
            under.addSublayer(stroke(full, scheme.wall, maze.wallWidth * scale, cap: .round))
        }

        // Where a maze says what its crossings are cut to, they are drawn as
        // pieces over an uncut path.
        let spans = maze.unders == nil ? Self.overSpans(prepared) : []
        if let unders = maze.unders { addPieces(unders, style: style, scale: scale) }
        let backing = CGMutablePath()
        // Stop the backing a hair short of the strand's ends, so its edge
        // never shows as a line across the tube where over meets under.
        let hair = 1 / scale
        for span in spans where span.upperBound - span.lowerBound > hair * 2 {
            prepared.trace(backing, from: span.lowerBound + hair, to: span.upperBound - hair, using: place)
        }
        let backingLayer = stroke(backing, style.backing(scheme), style.backingWidth(maze) * scale, cap: .butt)
        backingLayer.zPosition = -1
        over.addSublayer(backingLayer)

        // Cut where each loop begins, at every crossing edge, and often
        // enough in between.
        var cuts: Set<Double> = [0, maze.length]
        for loop in prepared.loops { cuts.insert(loop.s) }
        for span in spans { cuts.insert(span.lowerBound); cuts.insert(span.upperBound) }
        let step = Self.stretchTubes * maze.tubeWidth
        var s = step
        while s < maze.length { cuts.insert(s); s += step }
        let edges = cuts.sorted()
        for (from, to) in zip(edges, edges.dropFirst()) where to - from > 0.001 {
            let middle = (from + to) / 2
            let isOver = spans.contains { $0.contains(middle) }
            let path = CGMutablePath()
            prepared.trace(path, from: from, to: to, using: place)
            let layer = stroke(path, scheme.path, lineWidth, cap: isOver ? .butt : .round)
            (isOver ? over : under).addSublayer(layer)
            let light = glowWidth.map { stroke(path, .clear, $0, cap: .round) }
            if let light { glow?.addSublayer(light) }
            stretches.append(Stretch(from: from, to: to, over: isOver, layer: layer, light: light))
        }

        for k in 0..<dotCount {
            let partial = stroke(CGMutablePath(), scheme.trail[min(k, scheme.trail.count - 1)], lineWidth, cap: .round)
            // Above the stretches, and a later dot's colour above an earlier one's.
            partial.zPosition = CGFloat(1 + k)
            partial.isHidden = true
            partials.append(partial)
            if let glowWidth {
                let light = stroke(CGMutablePath(), scheme.trail[min(k, scheme.trail.count - 1)], glowWidth, cap: .round)
                light.zPosition = CGFloat(1 + k)
                light.isHidden = true
                glow?.addSublayer(light)
                partialLights.append(light)
            }
            partialStretch.append(-1)

            let colour = scheme.dots[min(k, scheme.dots.count - 1)].cgColor
            let radius = style.dotRadius(maze) * scale
            let dot = CALayer()
            dot.bounds = CGRect(x: 0, y: 0, width: radius * 2, height: radius * 2)
            dot.cornerRadius = radius
            dot.backgroundColor = colour
            dot.shadowColor = colour
            dot.shadowOpacity = 1
            dot.shadowOffset = .zero
            dot.shadowRadius = maze.tubeWidth * 0.8 * scale
            dot.shadowPath = CGPath(ellipseIn: dot.bounds, transform: nil)
            dot.isHidden = true
            dots.append(dot)
            covered.append([])
            let holder = CALayer()
            holders.append(holder)
            if !pieces.isEmpty { holder.addSublayer(dot) }
        }

        // Rooms sit on top of the path, which runs through them.
        for room in maze.rooms {
            let centre = CGPoint(x: room.x, y: room.y).applying(place)
            let fill = disc(centre, room.r * scale, scheme.path)
            fill.zPosition = 11
            if style.ringRooms {
                fill.fillColor = style.room(scheme).cgColor
                fill.strokeColor = scheme.path.cgColor
                fill.lineWidth = lineWidth
            } else {
                let rim = disc(centre, room.rOuter * scale, scheme.wall)
                rim.zPosition = 10
                under.addSublayer(rim)
            }
            under.addSublayer(fill)
            var light: CAShapeLayer?
            if let glowWidth, style.ringRooms {
                light = stroke(fill.path!, .clear, glowWidth, cap: .butt)
                light!.zPosition = 20
                glow?.addSublayer(light!)
            }
            rooms.append((room, fill, light, 0))
        }

        // The path ends at a ring's centre; its light stops at the ring.
        if let glow, style.ringRooms, !maze.rooms.isEmpty {
            let outside = CGMutablePath()
            outside.addRect(rect.insetBy(dx: -rect.width, dy: -rect.height))
            for room in rooms { outside.addPath(room.fill.path!) }
            let mask = CAShapeLayer()
            mask.path = outside
            mask.fillRule = .evenOdd
            glow.mask = mask
        }
    }

    /// Moves the picture to where each dot now is. `walkers` is how far
    /// along the walk each dot has got: 0 = not set off, length = arrived.
    func update(walkers: [Double]) {
        let length = prepared.maze.length

        for i in stretches.indices {
            let passed = walkers.filter { $0 > 0 && $0 >= stretches[i].to }.count
            guard passed != stretches[i].passed else { continue }
            stretches[i].passed = passed
            let trail = passed > 0 ? scheme.trail[min(passed, scheme.trail.count) - 1] : nil
            stretches[i].layer.strokeColor = (trail ?? scheme.path).cgColor
            stretches[i].light?.strokeColor = (trail ?? .clear).cgColor
        }

        updatePieces(walkers)

        for (k, s) in walkers.enumerated() where k < partials.count {
            let partial = partials[k]
            let light = k < partialLights.count ? partialLights[k] : nil
            let dot = dots[k]
            guard s > 0, s < length, let i = stretches.firstIndex(where: { s < $0.to }) else {
                partial.isHidden = true
                light?.isHidden = true
                dot.isHidden = true
                partialStretch[k] = -1
                continue
            }
            let stretch = stretches[i]
            if partialStretch[k] != i {
                partialStretch[k] = i
                partial.path = stretch.layer.path
                light?.path = stretch.layer.path
                partial.lineCap = stretch.layer.lineCap
                (stretch.over ? over : under).addSublayer(partial)
                if pieces.isEmpty { (stretch.over ? dotsOver : dotsUnder).addSublayer(dot) }
            }
            partial.strokeEnd = CGFloat((s - stretch.from) / (stretch.to - stretch.from))
            partial.isHidden = false
            light?.strokeEnd = partial.strokeEnd
            light?.isHidden = false
            dot.position = prepared.point(at: s).applying(place)
            dot.isHidden = false
            if !pieces.isEmpty { coverDot(k, at: s) }
        }

        for i in rooms.indices {
            guard let at = rooms[i].room.s else { continue }
            let reached = walkers.filter { $0 > 0 && $0 >= at }.count
            guard reached != rooms[i].reached else { continue }
            rooms[i].reached = reached
            let trail = reached > 0 ? scheme.trail[min(reached, scheme.trail.count) - 1] : nil
            if ringRooms {
                rooms[i].fill.strokeColor = (trail ?? scheme.path).cgColor
            } else {
                rooms[i].fill.fillColor = (trail ?? scheme.path).cgColor
            }
            rooms[i].light?.strokeColor = (trail ?? .clear).cgColor
        }
    }

    private func addPieces(_ unders: [[Double]], style: MazeStyle, scale: CGFloat) {
        let maze = prepared.maze
        let pixel = 1 / UIScreen.main.scale
        func band(_ stretches: [ClosedRange<Double>], _ width: CGFloat) -> CGPath {
            let path = CGMutablePath()
            for stretch in stretches { prepared.trace(path, from: stretch.lowerBound, to: stretch.upperBound, using: place) }
            return path.copy(strokingWithWidth: width, lineCap: .butt, lineJoin: .round, miterLimit: 10)
        }
        for (crossing, under) in zip(maze.crossings, unders) {
            let over = prepared.pieces(of: crossing)
            let beneath = prepared.pieces(of: under)
            // A cut has a soft edge, which would leave a hairline of wall
            // across the strand on top. So the backing covers the strand
            // beneath with half a pixel to spare, and the line runs on a
            // pixel past that.
            let area = band(over, style.backingWidth(maze) * scale)
                .intersection(band(beneath, maze.wallWidth * scale + pixel))
            let cut = band(beneath, maze.wallWidth * scale + pixel * 3)
            let group = CALayer()
            let backing = CAShapeLayer()
            backing.path = area
            backing.fillColor = style.backing(scheme).cgColor
            let line = CAShapeLayer()
            line.path = band(over, lineWidth).intersection(cut)
            line.fillColor = scheme.path.cgColor
            for layer in [backing, line] {
                layer.contentsScale = UIScreen.main.scale
                group.addSublayer(layer)
            }
            self.over.addSublayer(group)
            pieces.append(Piece(over: over, under: beneath, group: group, area: area, cut: cut, line: line))
        }
    }

    /// Colours the pieces dots have passed, and grows the trail of any dot
    /// that is part-way over one.
    private func updatePieces(_ walkers: [Double]) {
        for i in pieces.indices {
            guard let first = pieces[i].over.first, let last = pieces[i].over.last else { continue }
            // One that straddles a loop's seam is walked end first, so it is
            // not behind a dot until the dot has come all the way round.
            let end = max(first.upperBound, last.upperBound)
            let passed = walkers.filter { $0 > 0 && $0 >= end }.count
            if passed != pieces[i].passed {
                pieces[i].passed = passed
                pieces[i].line.fillColor = (passed > 0 ? scheme.trail[min(passed, scheme.trail.count) - 1] : scheme.path).cgColor
            }
            let start = min(first.lowerBound, last.lowerBound)
            for (k, s) in walkers.enumerated() {
                guard s > start, s < end else {
                    if let partial = pieces[i].partials.removeValue(forKey: k) { partial.removeFromSuperlayer() }
                    continue
                }
                let partial = pieces[i].partials[k] ?? {
                    let layer = stroke(CGMutablePath(), scheme.trail[min(k, scheme.trail.count - 1)], lineWidth, cap: .butt)
                    layer.zPosition = CGFloat(1 + k)
                    let mask = CAShapeLayer()
                    mask.path = pieces[i].cut
                    mask.contentsScale = UIScreen.main.scale
                    layer.mask = mask
                    pieces[i].group.addSublayer(layer)
                    pieces[i].partials[k] = layer
                    return layer
                }()
                let walked = CGMutablePath()
                for stretch in pieces[i].over where s > stretch.lowerBound {
                    prepared.trace(walked, from: stretch.lowerBound, to: min(s, stretch.upperBound), using: place)
                }
                partial.path = walked
            }
        }
    }

    /// Puts dot `k` above the pieces if its strand is on top where it is,
    /// cut away wherever another strand covers it.
    private func coverDot(_ k: Int, at s: Double) {
        let holder = holders[k]
        let onTop = pieces.contains { $0.over.contains { $0.contains(s) } }
        let group = onTop ? dotsOver : dotsUnder
        if holder.superlayer !== group { group.addSublayer(holder) }

        let reach = prepared.maze.tubeWidth * 2
        let covering = !onTop ? [] : pieces.indices.filter { i in
            pieces[i].under.contains { s > $0.lowerBound - reach && s < $0.upperBound + reach }
        }
        guard covering != covered[k] else { return }
        covered[k] = covering
        guard !covering.isEmpty else { return holder.mask = nil }
        let maze = prepared.maze
        var open = CGPath(rect: CGRect(x: 0, y: 0, width: maze.width, height: maze.height).applying(place), transform: nil)
        for i in covering { open = open.subtracting(pieces[i].area) }
        let mask = CAShapeLayer()
        mask.path = open
        mask.contentsScale = UIScreen.main.scale
        holder.mask = mask
    }

    /// Each over-strand as a span of the walk, merged where they touch. A
    /// closed loop's strand that straddles the seam becomes two.
    private static func overSpans(_ prepared: PreparedMaze) -> [ClosedRange<Double>] {
        var pieces: [ClosedRange<Double>] = []
        for crossing in prepared.maze.crossings { pieces += prepared.pieces(of: crossing) }
        var merged: [ClosedRange<Double>] = []
        for piece in pieces.sorted(by: { $0.lowerBound < $1.lowerBound }) {
            if let last = merged.last, piece.lowerBound <= last.upperBound {
                merged[merged.count - 1] = last.lowerBound...max(last.upperBound, piece.upperBound)
            } else {
                merged.append(piece)
            }
        }
        return merged
    }

    private func addTiling(scale: CGFloat) {
        let maze = prepared.maze
        let cells = CGMutablePath()
        for cell in maze.cells where cell.count >= 4 {
            cells.move(to: CGPoint(x: cell[0], y: cell[1]), transform: place)
            for i in stride(from: 2, to: cell.count - 1, by: 2) {
                cells.addLine(to: CGPoint(x: cell[i], y: cell[i + 1]), transform: place)
            }
            cells.closeSubpath()
        }
        let tiling = stroke(cells, scheme.cell, max(scale, 0.5), cap: .butt)
        under.addSublayer(tiling)

        guard let bounds = maze.bounds else { return }
        let frame = CGRect(x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height).applying(place)
        let clip = CAShapeLayer()
        clip.path = CGPath(rect: frame, transform: nil)
        tiling.mask = clip
        if bounds.drawn {
            under.addSublayer(stroke(CGPath(rect: frame, transform: nil), scheme.wall, bounds.strokeWidth * scale, cap: .butt))
        }
    }

    private func stroke(_ path: CGPath, _ colour: UIColor, _ width: CGFloat, cap: CAShapeLayerLineCap) -> CAShapeLayer {
        let layer = CAShapeLayer()
        layer.path = path
        layer.fillColor = nil
        layer.strokeColor = colour.cgColor
        layer.lineWidth = width
        layer.lineCap = cap
        layer.lineJoin = .round
        layer.contentsScale = UIScreen.main.scale
        return layer
    }

    private func disc(_ centre: CGPoint, _ radius: CGFloat, _ colour: UIColor) -> CAShapeLayer {
        let layer = CAShapeLayer()
        layer.path = CGPath(ellipseIn: CGRect(x: centre.x - radius, y: centre.y - radius, width: radius * 2, height: radius * 2), transform: nil)
        layer.fillColor = colour.cgColor
        return layer
    }
}
