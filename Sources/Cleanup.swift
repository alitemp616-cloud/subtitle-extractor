// The corrections that used to be done by hand after exporting: drop text that isn't the subtitle,
// repair common misreads, and turn ALL CAPS into normal sentences.
import Foundation

/// One line of text found in a frame. `x`/`y` are its centre and `h` its height, as fractions of
/// the searched area; `y` counts from the bottom.
struct Line {
    var text: String
    var confidence: Double
    var x, y, h: Double
    var tall: [Bool?] = [] // per word, for small-caps lettering
}

extension Subtitles {
    /// Subtitles are centred and stay at one height; credits, logos and watermarks don't.
    /// Learns that position from the whole video and returns a filter that keeps only those lines.
    /// `centre` is where the middle of the picture falls inside the searched area.
    static func subtitleFilter(_ frames: [[Line]], centre: Double) -> ([Line]) -> [Line] {
        func centred(_ line: Line) -> Bool { abs(line.x - centre) < 0.15 }
        // The subtitle's height is where the wording keeps changing (a logo says the same thing all video).
        var wordings: [Int: Set<String>] = [:], found: [Int: [Line]] = [:]
        for line in frames.joined() where centred(line) {
            let row = Int(line.y * 20)
            wordings[row, default: []].insert(line.text)
            found[row, default: []].append(line)
        }
        func score(_ row: Int) -> Int { (row - 1...row + 1).reduce(0) { $0 + (wordings[$1]?.count ?? 0) } }
        guard let row = found.keys.max(by: { (score($0), found[$0]!.count, $0) < (score($1), found[$1]!.count, $1) })
        else { return { $0 } }
        let samples = found[row]!
        let y = samples.map(\.y).sorted()[samples.count / 2], h = samples.map(\.h).sorted()[samples.count / 2]

        func keep(_ lines: [Line]) -> [Line] {
            var rest = lines.filter(centred)
            var kept = rest.filter { abs($0.y - y) < 0.75 * h }
            rest.removeAll { abs($0.y - y) < 0.75 * h }
            // A second line of the same subtitle sits right above or below the first.
            while let next = rest.firstIndex(where: { line in
                line.confidence >= 0.5 && kept.contains { abs($0.y - line.y) < 1.5 * h }
            }) {
                kept.append(rest.remove(at: next))
            }
            return kept
        }
        // Text that moves around the screen (animated lyrics, left-aligned captions) has no one position.
        let withText = frames.filter { !$0.isEmpty }.count
        let matching = frames.filter { !keep($0).isEmpty }.count
        return matching * 2 >= withText ? keep : { $0 }
    }

    /// Misreads that came up again and again when checking English exports against the video.
    static func fixEnglish(_ text: String) -> String {
        text.replacing("|", with: "I")
            .replacing("{", with: "(").replacing("}", with: ")")
            .replacing(#/\(([^()\[\]]*)\]/#) { "(\($0.1))" }
            .replacing(#/\(4[Ss]\)/#, with: "(as)")
            .replacing(#/\b0(?=,? [A-Z(])/#, with: "O") // "0 Ali"
            .replacing(#/\b(?:AL!|ALl|Alt\b)/#, with: "Ali")
            .replacing(#/\b(O,? )(?:All|ALL)\b(?=[!,.'’]|$)/#) { "\($0.1)Ali" }
            .replacing(#/\b(?:ls|ts|1s)\b/#, with: "is")
    }

    /// Spellings that need a capital; also given to the OCR so it prefers them over lookalikes.
    static let names: [String] = """
        Abbas Abraham Abuzar Adam Akbar Ali Allah Almighty Arafat Asghar Badr Batool Fadak Fatima Fatimah \
        Gabriel Ghadeer Ghadir God Haider Hamza Hasan Hassan Hayder Heydar Hurr Husain Husayn Hussain \
        Hussein Ibrahim Isa Islam Jafar Jesus Jibrail Judgement Judgment Kaaba Kabaa Karbala Khadija \
        Khaibar Khyber Kufa Kumayl Lord Madina Mahdi Makkah Marhab Maytham Mecca Medina Mehdi Moses \
        Muhammad Muharram Murtaza Musa Muslim Mustafa Najaf Noah Paradise Prophet Qambar Qasim Qibla \
        Quran Rajab Ramadan Sakina Salman Shaban Shia Siffin Uhud Yazid Zahra Zainab Zulfiqar
        """.split(separator: " ").map(String.init)
    private static let byLowercase = Dictionary(uniqueKeysWithValues: names.map { ($0.lowercased(), $0) })

    static func isMostlyCaps(_ texts: [String]) -> Bool {
        let letters = texts.joined().filter(\.isCased)
        return !letters.isEmpty && letters.filter(\.isUppercase).count * 5 > letters.count * 4
    }

    static let word = try! Regex(#"\p{L}+(?:['’]\p{L}+)*"#)

    /// `tall` says, word by word, what the video's own lettering showed; unknown words follow the usual rules.
    static func sentenceCase(_ text: String, tall: [Bool?] = []) -> String {
        let lower = text.lowercased()
        var result = "", copied = lower.startIndex
        for (index, match) in lower.matches(of: word).enumerated() {
            let preceding = lower[..<match.range.lowerBound]
            let before = preceding.reversed().drop { " \"'“”‘’([".contains($0) }.first
            let word = String(lower[match.range])
            let parts = word.split(separator: "'", maxSplits: 1).flatMap { $0.split(separator: "’", maxSplits: 1) }
            var cased = byLowercase[String(parts[0])].map { $0 + word.dropFirst(parts[0].count) } ?? word
            // A dot with nothing after it is an abbreviation ("a.s"), not the end of a sentence.
            let starts = before == nil || (".!?".contains(before!) && preceding.last != ".")
            if (index < tall.count ? tall[index] : nil) ?? starts || parts[0] == "i" {
                cased = cased.prefix(1).uppercased() + cased.dropFirst()
            }
            result += lower[copied..<match.range.lowerBound] + cased
            copied = match.range.upperBound
        }
        return (result + lower[copied...]).replacing(#/(Judge?ment) day/#) { "\($0.1) Day" }
    }
}
