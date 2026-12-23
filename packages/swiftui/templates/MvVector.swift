import SwiftUI

/// What a shape is filled or outlined with.
enum MvInk {
    case color(Color)
    /// A color written as text and read as the app runs. Nothing is drawn with `none`.
    case text(String)
    case linear(x1: CGFloat, y1: CGFloat, x2: CGFloat, y2: CGFloat, stops: [MvStop], inShape: Bool)
    case radial(cx: CGFloat, cy: CGFloat, r: CGFloat, stops: [MvStop], inShape: Bool)

    fileprivate var color: Color? {
        switch self {
        case .color(let color): return color
        case .text(let text): return MvColorText.color(text)
        default: return nil
        }
    }
}

struct MvStop {
    var offset: CGFloat
    var color: MvInk
    var opacity: Double = 1
}

struct MvPaint {
    var fill: MvInk?
    var stroke: MvInk?
    var width: CGFloat = 1
    var cap: CGLineCap = .butt
    var join: CGLineJoin = .miter
    var dash: [CGFloat] = []
    var evenOdd = false
    var opacity: Double = 1
    var fillOpacity: Double = 1
    var strokeOpacity: Double = 1
}

enum MvVectorFit {
    case meet, slice, stretch
}

/// A drawing of shapes written in the units of `box`, which is laid in the middle of the size
/// the view has and scaled to it.
struct MvVector: View {
    var box: CGRect?
    var fit: MvVectorFit = .meet
    let shapes: (MvPen) -> Void

    var body: some View {
        Canvas { context, size in
            let box = self.box ?? CGRect(origin: .zero, size: size)
            guard box.width > 0, box.height > 0, size.width > 0, size.height > 0 else { return }
            var across = size.width / box.width
            var down = size.height / box.height
            if fit == .meet {
                across = min(across, down)
                down = across
            } else if fit == .slice {
                across = max(across, down)
                down = across
            }
            var scaled = context
            scaled.translateBy(
                x: (size.width - box.width * across) / 2,
                y: (size.height - box.height * down) / 2
            )
            scaled.scaleBy(x: across, y: down)
            scaled.translateBy(x: -box.minX, y: -box.minY)
            shapes(MvPen(context: scaled, box: box))
        }
        .allowsHitTesting(false)
    }
}

/// What draws the shapes of a drawing, in the units of its box.
struct MvPen {
    fileprivate let context: GraphicsContext
    let box: CGRect

    func path(_ data: String, _ paint: MvPaint) {
        draw(MvPathData.path(data), paint)
    }

    func rect(x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat, rx: CGFloat? = nil, ry: CGFloat? = nil, _ paint: MvPaint) {
        guard width > 0, height > 0 else { return }
        let frame = CGRect(x: x, y: y, width: width, height: height)
        let across = min(max(0, rx ?? ry ?? 0), width / 2)
        let down = min(max(0, ry ?? rx ?? 0), height / 2)
        if across > 0, down > 0 {
            draw(Path(roundedRect: frame, cornerSize: CGSize(width: across, height: down), style: .circular), paint)
        } else {
            draw(Path(frame), paint)
        }
    }

    func circle(cx: CGFloat, cy: CGFloat, r: CGFloat, _ paint: MvPaint) {
        ellipse(cx: cx, cy: cy, rx: r, ry: r, paint)
    }

    func ellipse(cx: CGFloat, cy: CGFloat, rx: CGFloat, ry: CGFloat, _ paint: MvPaint) {
        guard rx > 0, ry > 0 else { return }
        draw(Path(ellipseIn: CGRect(x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2)), paint)
    }

    func line(x1: CGFloat, y1: CGFloat, x2: CGFloat, y2: CGFloat, _ paint: MvPaint) {
        var path = Path()
        path.move(to: CGPoint(x: x1, y: y1))
        path.addLine(to: CGPoint(x: x2, y: y2))
        var outlined = paint
        outlined.fill = nil
        draw(path, outlined)
    }

    /// Shapes that are moved, turned around `origin`, scaled and made faint as one.
    func group(
        opacity: Double = 1,
        x: CGFloat = 0,
        y: CGFloat = 0,
        scale: CGFloat = 1,
        rotation: Double = 0,
        originX: CGFloat = 0,
        originY: CGFloat = 0,
        _ shapes: (MvPen) -> Void
    ) {
        var outer = context
        outer.opacity = context.opacity * min(max(opacity, 0), 1)
        outer.drawLayer { layer in
            layer.translateBy(x: x + originX, y: y + originY)
            layer.rotate(by: .degrees(rotation))
            layer.scaleBy(x: scale, y: scale)
            layer.translateBy(x: -originX, y: -originY)
            shapes(MvPen(context: layer, box: box))
        }
    }

    private func draw(_ path: Path, _ paint: MvPaint) {
        var own = context
        own.opacity = context.opacity * min(max(paint.opacity, 0), 1)
        let bounds = path.boundingRect
        if let fill = paint.fill {
            shade(path, with: fill, opacity: paint.fillOpacity, bounds: bounds, evenOdd: paint.evenOdd, in: own)
        }
        if let stroke = paint.stroke, paint.width > 0 {
            let style = StrokeStyle(lineWidth: paint.width, lineCap: paint.cap, lineJoin: paint.join, miterLimit: 4, dash: paint.dash)
            shade(path.strokedPath(style), with: stroke, opacity: paint.strokeOpacity, bounds: bounds, evenOdd: false, in: own)
        }
    }

    private func shade(_ path: Path, with ink: MvInk, opacity: Double, bounds: CGRect, evenOdd: Bool, in context: GraphicsContext) {
        let style = FillStyle(eoFill: evenOdd)
        let seen = min(max(opacity, 0), 1)
        let gradient = { (stops: [MvStop]) in
            Gradient(stops: stops.compactMap { stop in
                stop.color.color.map {
                    Gradient.Stop(color: $0.opacity(min(max(stop.opacity, 0), 1) * seen), location: min(max(stop.offset, 0), 1))
                }
            })
        }
        /// A gradient written in fractions of the shape is drawn where the shape is one unit wide and tall.
        let within = { (inShape: Bool, fill: (GraphicsContext, Path) -> Void) in
            guard inShape else { return fill(context, path) }
            guard bounds.width > 0, bounds.height > 0 else { return }
            var unit = context
            unit.translateBy(x: bounds.minX, y: bounds.minY)
            unit.scaleBy(x: bounds.width, y: bounds.height)
            let toUnit = CGAffineTransform(translationX: -bounds.minX, y: -bounds.minY)
                .concatenating(CGAffineTransform(scaleX: 1 / bounds.width, y: 1 / bounds.height))
            fill(unit, path.applying(toUnit))
        }
        switch ink {
        case .color, .text:
            guard let color = ink.color else { return }
            context.fill(path, with: .color(color.opacity(seen)), style: style)
        case .linear(let x1, let y1, let x2, let y2, let stops, let inShape):
            within(inShape) { space, shape in
                space.fill(shape, with: .linearGradient(gradient(stops), startPoint: CGPoint(x: x1, y: y1), endPoint: CGPoint(x: x2, y: y2)), style: style)
            }
        case .radial(let cx, let cy, let r, let stops, let inShape):
            within(inShape) { space, shape in
                space.fill(shape, with: .radialGradient(gradient(stops), center: CGPoint(x: cx, y: cy), startRadius: 0, endRadius: r), style: style)
            }
        }
    }
}

/// A color written as CSS writes it: in hexadecimal, as `rgb()` or `rgba()`, or by a name.
enum MvColorText {
    private static let named: [String: String] = [/* named colors */]

    static func color(_ written: String) -> Color? {
        let text = written.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let value = named[text] ?? text
        if value.hasPrefix("#") {
            var digits = Array(value.dropFirst())
            guard [3, 4, 6, 8].contains(digits.count), digits.allSatisfy(\.isHexDigit) else { return nil }
            if digits.count < 6 { digits = digits.flatMap { [$0, $0] } }
            let channel = { (at: Int) in Double(Int(String(digits[at...(at + 1)]), radix: 16) ?? 0) / 255 }
            return Color(.sRGB, red: channel(0), green: channel(2), blue: channel(4), opacity: digits.count == 8 ? channel(6) : 1)
        }
        guard value.hasPrefix("rgb"), let open = value.firstIndex(of: "("), value.hasSuffix(")") else { return nil }
        let parts = value[value.index(after: open)..<value.index(before: value.endIndex)]
            .split(separator: ",")
            .map { Double($0.trimmingCharacters(in: .whitespaces)) }
        guard parts.count == 3 || parts.count == 4, !parts.contains(nil) else { return nil }
        let channels = parts.compactMap { $0 }
        guard channels[0...2].allSatisfy({ (0...255).contains($0) }) else { return nil }
        let alpha = channels.count == 4 ? channels[3] : 1
        guard (0...1).contains(alpha) else { return nil }
        return Color(.sRGB, red: channels[0] / 255, green: channels[1] / 255, blue: channels[2] / 255, opacity: alpha)
    }
}

/// The outline that the path data of an SVG writes.
enum MvPathData {
    private static let lock = NSLock()
    private static var read: [String: Path] = [:]

    static func path(_ data: String) -> Path {
        lock.lock()
        defer { lock.unlock() }
        if let known = read[data] { return known }
        let path = parsed(data)
        if read.count >= 512 { read.removeAll(keepingCapacity: true) }
        read[data] = path
        return path
    }

    private static func parsed(_ data: String) -> Path {
        var path = Path()
        let text = Array(data.unicodeScalars)
        var at = 0
        var command: Unicode.Scalar = " "
        var current = CGPoint.zero
        var start = CGPoint.zero
        /// The last control point, which a smooth curve mirrors.
        var cubic: CGPoint?
        var quadratic: CGPoint?

        func skip() {
            while at < text.count, text[at] == "," || text[at].properties.isWhitespace { at += 1 }
        }
        func number() -> CGFloat? {
            skip()
            let from = at
            if at < text.count, text[at] == "-" || text[at] == "+" { at += 1 }
            var digits = false
            while at < text.count, ("0"..."9").contains(text[at]) { at += 1; digits = true }
            if at < text.count, text[at] == "." {
                at += 1
                while at < text.count, ("0"..."9").contains(text[at]) { at += 1; digits = true }
            }
            guard digits else { at = from; return nil }
            if at < text.count, text[at] == "e" || text[at] == "E" {
                let mark = at
                at += 1
                if at < text.count, text[at] == "-" || text[at] == "+" { at += 1 }
                if at < text.count, ("0"..."9").contains(text[at]) {
                    while at < text.count, ("0"..."9").contains(text[at]) { at += 1 }
                } else {
                    at = mark
                }
            }
            var written = String.UnicodeScalarView()
            written.append(contentsOf: text[from..<at])
            return Double(String(written)).map { CGFloat($0) }
        }
        func flag() -> Bool? {
            skip()
            guard at < text.count, text[at] == "0" || text[at] == "1" else { return nil }
            at += 1
            return text[at - 1] == "1"
        }
        func point(_ relative: Bool) -> CGPoint? {
            guard let x = number(), let y = number() else { return nil }
            return relative ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
        }

        while true {
            skip()
            guard at < text.count else { break }
            if text[at].properties.isAlphabetic {
                command = text[at]
                at += 1
            } else if command == " " || command == "Z" || command == "z" {
                break
            }
            let relative = command.properties.isLowercase
            switch command {
            case "M", "m":
                guard let to = point(relative) else { return path }
                path.move(to: to)
                current = to
                start = to
                command = relative ? "l" : "L"
                cubic = nil
                quadratic = nil
            case "L", "l":
                guard let to = point(relative) else { return path }
                path.addLine(to: to)
                current = to
                cubic = nil
                quadratic = nil
            case "H", "h":
                guard let x = number() else { return path }
                current = CGPoint(x: relative ? current.x + x : x, y: current.y)
                path.addLine(to: current)
                cubic = nil
                quadratic = nil
            case "V", "v":
                guard let y = number() else { return path }
                current = CGPoint(x: current.x, y: relative ? current.y + y : y)
                path.addLine(to: current)
                cubic = nil
                quadratic = nil
            case "C", "c":
                guard let first = point(relative), let second = point(relative), let to = point(relative) else { return path }
                path.addCurve(to: to, control1: first, control2: second)
                cubic = second
                quadratic = nil
                current = to
            case "S", "s":
                guard let second = point(relative), let to = point(relative) else { return path }
                let first = cubic.map { CGPoint(x: 2 * current.x - $0.x, y: 2 * current.y - $0.y) } ?? current
                path.addCurve(to: to, control1: first, control2: second)
                cubic = second
                quadratic = nil
                current = to
            case "Q", "q":
                guard let control = point(relative), let to = point(relative) else { return path }
                path.addQuadCurve(to: to, control: control)
                quadratic = control
                cubic = nil
                current = to
            case "T", "t":
                guard let to = point(relative) else { return path }
                let control = quadratic.map { CGPoint(x: 2 * current.x - $0.x, y: 2 * current.y - $0.y) } ?? current
                path.addQuadCurve(to: to, control: control)
                quadratic = control
                cubic = nil
                current = to
            case "A", "a":
                guard let rx = number(), let ry = number(), let turn = number(), let large = flag(), let sweep = flag(), let to = point(relative) else { return path }
                arc(&path, from: current, to: to, rx: abs(rx), ry: abs(ry), turn: turn, large: large, sweep: sweep)
                current = to
                cubic = nil
                quadratic = nil
            case "Z", "z":
                path.closeSubpath()
                current = start
                cubic = nil
                quadratic = nil
            default:
                return path
            }
        }
        return path
    }

    /// An arc of an ellipse between two points, as SVG says which of the four there are.
    private static func arc(_ path: inout Path, from: CGPoint, to: CGPoint, rx: CGFloat, ry: CGFloat, turn: CGFloat, large: Bool, sweep: Bool) {
        guard from != to else { return }
        guard rx > 0, ry > 0 else { return path.addLine(to: to) }
        let angle = turn * .pi / 180
        let cosine = cos(angle)
        let sine = sin(angle)
        let halfX = (from.x - to.x) / 2
        let halfY = (from.y - to.y) / 2
        let x = cosine * halfX + sine * halfY
        let y = -sine * halfX + cosine * halfY
        var across = rx
        var down = ry
        let reach = (x * x) / (across * across) + (y * y) / (down * down)
        if reach > 1 {
            across *= reach.squareRoot()
            down *= reach.squareRoot()
        }
        let over = across * across * down * down - across * across * y * y - down * down * x * x
        let under = across * across * y * y + down * down * x * x
        let side: CGFloat = large == sweep ? -1 : 1
        let factor = under == 0 ? 0 : side * max(0, over / under).squareRoot()
        let centerX = factor * across * y / down
        let centerY = -factor * down * x / across
        let center = CGPoint(
            x: cosine * centerX - sine * centerY + (from.x + to.x) / 2,
            y: sine * centerX + cosine * centerY + (from.y + to.y) / 2
        )
        let startAngle = atan2((y - centerY) / down, (x - centerX) / across)
        let endAngle = atan2((-y - centerY) / down, (-x - centerX) / across)
        var swept = endAngle - startAngle
        if sweep, swept < 0 { swept += 2 * .pi }
        if !sweep, swept > 0 { swept -= 2 * .pi }
        let pieces = max(1, Int((abs(swept) / (.pi / 2)).rounded(.up)))
        let step = swept / CGFloat(pieces)
        let handle = 4 / 3 * tan(step / 4)
        let onArc = { (theta: CGFloat) in
            CGPoint(
                x: center.x + across * cos(theta) * cosine - down * sin(theta) * sine,
                y: center.y + across * cos(theta) * sine + down * sin(theta) * cosine
            )
        }
        let along = { (theta: CGFloat) in
            CGPoint(
                x: -across * sin(theta) * cosine - down * cos(theta) * sine,
                y: -across * sin(theta) * sine + down * cos(theta) * cosine
            )
        }
        for piece in 0..<pieces {
            let first = startAngle + CGFloat(piece) * step
            let second = first + step
            let begin = onArc(first)
            let end = piece == pieces - 1 ? to : onArc(second)
            let leaving = along(first)
            let arriving = along(second)
            path.addCurve(
                to: end,
                control1: CGPoint(x: begin.x + handle * leaving.x, y: begin.y + handle * leaving.y),
                control2: CGPoint(x: end.x - handle * arriving.x, y: end.y - handle * arriving.y)
            )
        }
    }
}
