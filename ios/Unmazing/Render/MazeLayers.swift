import UIKit

/// Draws one maze in one path style, animation style and colour scheme, at
/// one size.
///
/// The walk is cut into short stretches, each its own shape layer. A
/// stretch that dots have fully passed just changes colour; only the
/// stretch a dot is inside is drawn part-way, by one extra layer per dot.
/// So a frame touches a handful of small layers, however large the maze.
/// That holds for the gradient too: its colours are always moving, but so
/// slowly that most frames can leave them be (see TrailColours.due).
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
        /// Where the layer's line begins: a hair before `from`, over the end
        /// of the stretch before, when a gap could show between the two.
        let drawnFrom: Double
        let layer: CAShapeLayer
        let light: CAShapeLayer?
        /// The shade last set; see TrailColours.
        var shade = -1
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
        /// The shade last set; see TrailColours.
        var shade = -1
        /// The part-way trail of each dot now on it.
        var partials: [Int: CAShapeLayer] = [:]
    }

    private let prepared: PreparedMaze
    private let scheme: ColorScheme
    private let colours: TrailColours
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
    private var rooms: [(room: Maze.Room, fill: CAShapeLayer, light: CAShapeLayer?, shade: Int)] = []
    private let ringRooms: Bool
    /// Where the dots were when the trail was last given new colours.
    private var coloured: [Double] = []
    private var dots: [CALayer] = []
    private let under = CALayer()
    private let dotsUnder = CALayer()
    private let over = CALayer()
    private let dotsOver = CALayer()
    private let place: CGAffineTransform

    /// Fraction of the shorter side kept clear around the maze.
    private static let margin = 0.04

    init(prepared: PreparedMaze, scheme: ColorScheme, style: MazeStyle, animationId: String, in rect: CGRect, dotCount: Int) {
        self.prepared = prepared
        self.scheme = scheme
        colours = TrailColours(animationId: animationId, scheme: scheme)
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
        var s = 0.0
        while s < maze.length {
            cuts.insert(s)
            s += colours.stretchTubes(at: s / maze.tubeWidth) * maze.tubeWidth
        }
        let edges = cuts.sorted()
        // Round ends would show where one colour meets the next, so in a
        // gradient only the true ends of an open path have them, and the
        // rest overlap by a pixel or two instead.
        let overlap = colours.isGradient ? 1.5 / (UIScreen.main.scale * scale) : 0
        for (from, to) in zip(edges, edges.dropFirst()) where to - from > 0.001 {
            let middle = (from + to) / 2
            let isOver = spans.contains { $0.contains(middle) }
            let loop = prepared.loop(at: middle)
            let drawnFrom = max(loop.span.lowerBound, from - overlap)
            let path = CGMutablePath()
            prepared.trace(path, from: drawnFrom, to: to, using: place)
            let isLast = to == loop.span.upperBound
            if overlap > 0, loop.closed, isLast {
                // Join the end of a closed loop to its start.
                prepared.trace(path, from: loop.span.lowerBound, to: loop.span.lowerBound + overlap, using: place)
            }
            let isEnd = !loop.closed && (isLast || from == loop.span.lowerBound)
            let cap: CAShapeLayerLineCap = isOver || (colours.isGradient && !isEnd) ? .butt : .round
            let layer = stroke(path, scheme.path, lineWidth, cap: cap)
            (isOver ? over : under).addSublayer(layer)
            let light = glowWidth.map { stroke(path, .clear, $0, cap: colours.isGradient ? cap : .round) }
            if let light { glow?.addSublayer(light) }
            stretches.append(Stretch(from: from, to: to, over: isOver, drawnFrom: drawnFrom, layer: layer, light: light))
        }

        for k in 0..<dotCount {
            let colour = colours.palette[min(k, colours.palette.count - 1)]
            let partial = stroke(CGMutablePath(), colour, lineWidth, cap: .round)
            // Above the stretches, and a later dot's colour above an earlier one's.
            partial.zPosition = CGFloat(1 + k)
            partial.isHidden = true
            partials.append(partial)
            if let glowWidth {
                let light = stroke(CGMutablePath(), colour, glowWidth, cap: .round)
                light.zPosition = CGFloat(1 + k)
                light.isHidden = true
                glow?.addSublayer(light)
                partialLights.append(light)
            }
            partialStretch.append(-1)

            let dotColour = colours.dots[min(k, colours.dots.count - 1)].cgColor
            let radius = style.dotRadius(maze) * scale
            let dot = CALayer()
            dot.bounds = CGRect(x: 0, y: 0, width: radius * 2, height: radius * 2)
            dot.cornerRadius = radius
            dot.backgroundColor = dotColour
            dot.shadowColor = dotColour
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
        // Arriving always counts: nothing changes after it.
        let due = colours.due(walkers, since: coloured) || (walkers != coloured && walkers.allSatisfy { $0 >= length })
        if due { coloured = walkers }

        // What a dot has only just passed cannot wait: it has no colour yet.
        for i in stretches.indices where due || stretches[i].shade <= 0 {
            let shade = colours.shade(walkers, end: stretches[i].to, middle: (stretches[i].from + stretches[i].to) / 2)
            guard shade != stretches[i].shade else { continue }
            stretches[i].shade = shade
            stretches[i].layer.strokeColor = colour(shade).cgColor
            stretches[i].light?.strokeColor = colour(shade, unwalked: .clear).cgColor
        }

        updatePieces(walkers, due: due)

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
                if let light, colours.isGradient { light.lineCap = stretch.layer.lineCap }
                (stretch.over ? over : under).addSublayer(partial)
                if pieces.isEmpty { (stretch.over ? dotsOver : dotsUnder).addSublayer(dot) }
            }
            partial.strokeEnd = CGFloat((s - stretch.drawnFrom) / (stretch.to - stretch.drawnFrom))
            if colours.isGradient {
                let colour = self.colour(colours.shade(ofDot: k, from: stretch.from, at: s)).cgColor
                partial.strokeColor = colour
                light?.strokeColor = colour
            }
            partial.isHidden = false
            light?.strokeEnd = partial.strokeEnd
            light?.isHidden = false
            dot.position = prepared.point(at: s).applying(place)
            dot.isHidden = false
            if !pieces.isEmpty { coverDot(k, at: s) }
        }

        for i in rooms.indices where due || rooms[i].shade <= 0 {
            guard let at = rooms[i].room.s else { continue }
            let shade = colours.shade(walkers, end: at, middle: at)
            guard shade != rooms[i].shade else { continue }
            rooms[i].shade = shade
            if ringRooms {
                rooms[i].fill.strokeColor = colour(shade).cgColor
            } else {
                rooms[i].fill.fillColor = colour(shade).cgColor
            }
            rooms[i].light?.strokeColor = colour(shade, unwalked: .clear).cgColor
        }
    }

    /// The colour of a shade, or of the path (or `unwalked`) for shade 0.
    private func colour(_ shade: Int, unwalked: UIColor? = nil) -> UIColor {
        shade > 0 ? colours.palette[shade - 1] : unwalked ?? scheme.path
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
    private func updatePieces(_ walkers: [Double], due: Bool) {
        for i in pieces.indices {
            guard let first = pieces[i].over.first, let last = pieces[i].over.last else { continue }
            // One that straddles a loop's seam is walked end first, so it is
            // not behind a dot until the dot has come all the way round.
            let end = max(first.upperBound, last.upperBound)
            let shade = colours.shade(walkers, end: end, middle: (first.lowerBound + first.upperBound) / 2)
            if shade != pieces[i].shade, due || pieces[i].shade <= 0 {
                pieces[i].shade = shade
                pieces[i].line.fillColor = colour(shade).cgColor
            }
            let start = min(first.lowerBound, last.lowerBound)
            for (k, s) in walkers.enumerated() {
                guard s > start, s < end else {
                    if let partial = pieces[i].partials.removeValue(forKey: k) { partial.removeFromSuperlayer() }
                    continue
                }
                let partial = pieces[i].partials[k] ?? {
                    let layer = stroke(CGMutablePath(), scheme.path, lineWidth, cap: .butt)
                    layer.strokeColor = colour(colours.shade(ofDot: k, from: start, at: s)).cgColor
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
                if colours.isGradient { partial.strokeColor = colour(colours.shade(ofDot: k, from: start, at: s)).cgColor }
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
