// Small-caps subtitles read as ALL CAPS, but the real capitals are drawn taller.
// Measuring that keeps the video's own capitals instead of guessing them.
import CoreGraphics

/// A frame's pixels as brightness values, top row first.
struct Bitmap {
    let width, height: Int
    var pixels: [UInt8]

    init?(_ image: CGImage) {
        width = image.width
        height = image.height
        pixels = [UInt8](repeating: 0, count: width * height)
        let (w, h) = (width, height)
        let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8,
                                          bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(),
                                          bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        if !drawn { return nil }
    }
}

enum Capitals {
    private struct Glyph {
        var left, right, top, bottom: Int
        var height: Int { bottom - top + 1 }
    }

    /// For each word of `text`: is its first letter one of the tall ones? nil when it can't be told.
    /// `box` is the line's position and `words` each word's, as Vision gives them (fractions, from the bottom-left).
    static func tallInitials(_ text: String, in image: Bitmap, box: CGRect, words boxes: [CGRect]) -> [Bool?] {
        let unknown = [Bool?](repeating: nil, count: text.matches(of: Subtitles.word).count)
        let w = image.width, h = image.height
        let left = max(0, Int(box.minX * Double(w)) - 4), right = min(w, Int(box.maxX * Double(w)) + 4)
        let top = max(0, Int((1 - box.maxY) * Double(h)) - 4), bottom = min(h, Int((1 - box.minY) * Double(h)) + 4)
        guard left < right, top < bottom else { return unknown }

        var low = 255, high = 0
        for y in top..<bottom {
            for x in left..<right {
                let value = Int(image.pixels[y * w + x])
                low = min(low, value)
                high = max(high, value)
            }
        }
        guard high - low > 60 else { return unknown }
        let middle = (low + high) / 2
        var bright = 0
        for y in top..<bottom {
            for x in left..<right where Int(image.pixels[y * w + x]) > middle { bright += 1 }
        }
        let inkIsBright = bright * 2 < (right - left) * (bottom - top) // the letters cover less than the background
        // Count a pixel as ink a little before halfway, or the thin strokes of round letters break apart.
        let cut = low + (high - low) * (inkIsBright ? 2 : 3) / 5

        // Each run of columns with ink in it is one letter or mark.
        var glyphs: [Glyph] = [], open = false
        for x in left..<right {
            var first = -1, last = -1
            for y in top..<bottom where (Int(image.pixels[y * w + x]) > cut) == inkIsBright {
                if first < 0 { first = y }
                last = y
            }
            if first < 0 { open = false; continue }
            if open {
                glyphs[glyphs.count - 1].right = x
                glyphs[glyphs.count - 1].top = min(glyphs[glyphs.count - 1].top, first)
                glyphs[glyphs.count - 1].bottom = max(glyphs[glyphs.count - 1].bottom, last)
            } else {
                glyphs.append(Glyph(left: x, right: x, top: first, bottom: last))
                open = true
            }
        }
        let words = text.split(separator: " ")
        guard !glyphs.isEmpty, words.count == boxes.count else { return unknown }

        let baseline = glyphs.map(\.bottom).sorted()[glyphs.count / 2]
        let slack = max(2, (bottom - top) / 12)
        let heights = glyphs.filter { abs($0.bottom - baseline) <= slack }.map(\.height).sorted()
        guard !heights.isEmpty else { return unknown }
        let usual = Double(heights[heights.count / 2]) // small capitals outnumber tall ones

        var result: [Bool?] = []
        for (index, word) in words.enumerated() {
            let matches = word.matches(of: Subtitles.word)
            if matches.isEmpty { continue }
            // A letter belongs to the word whose box its middle falls in, split halfway between neighbours.
            let from = index == 0 ? 0 : (boxes[index - 1].maxX + boxes[index].minX) / 2
            let to = index == words.count - 1 ? 1 : (boxes[index].maxX + boxes[index + 1].minX) / 2
            let group = glyphs.filter {
                let x = Double($0.left + $0.right) / 2 / Double(w)
                return x >= from && x < to
            }
            for (part, match) in matches.enumerated() {
                // The part after a hyphen starts that far along the word (the hyphen is often too thin to see).
                var from = 0.0
                if part > 0 {
                    let offset = word.distance(from: word.startIndex, to: match.range.lowerBound)
                    from = (boxes[index].minX + boxes[index].width * (Double(offset) - 0.5) / Double(word.count)) * Double(w)
                }
                // Letters sit on the baseline. Brackets hang below it and quote marks float above.
                let initial = group.first {
                    Double($0.left) >= from && abs($0.bottom - baseline) <= slack && Double($0.height) >= usual * 0.6
                }
                // "13th": the digits are tall, the letters after them say nothing.
                // At 720p a capital is only 2-3 pixels taller; rounded small letters overshoot by one.
                result.append(word.prefix { !$0.isLetter }.contains(where: \.isNumber) ? nil
                              : initial.map { Double($0.height) >= max(usual + 2, usual * 1.07) })
            }
        }
        return result.count == unknown.count ? result : unknown
    }

    /// What most frames showing the same wording agreed on.
    static func majority(_ samples: [[Bool?]]) -> [Bool?] {
        guard let count = samples.first?.count else { return [] }
        return (0..<count).map { i in
            let votes = samples.compactMap { $0[i] }
            return votes.isEmpty ? nil : votes.filter { $0 }.count * 2 > votes.count
        }
    }

    /// Plain all-caps lettering has no taller initials; small-caps has them on names and sentence starts.
    static func isSmallCaps(_ words: [Bool?]) -> Bool {
        let known = words.compactMap { $0 }
        return !known.isEmpty && known.filter { $0 }.count * 100 >= known.count * 8
    }
}
