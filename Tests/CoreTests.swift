import XCTest
@testable import SubtitleExtractor

final class CoreTests: XCTestCase {
    func testTimestampsRoundTrip() {
        XCTAssertEqual(Subtitles.timestamp(3725.9996), "01:02:06,000")
        XCTAssertEqual(Subtitles.seconds(fromTimestamp: "01:02:05,5"), 3725.5)
        XCTAssertNil(Subtitles.seconds(fromTimestamp: "01:02"))
    }

    func testGroupingMergesNoisyReadingsAndDropsFlickers() {
        let texts = ["Hello there friend", "Hello there fnend", "Hello there friend", "Hel", "Second line here", "Second line here"]
        let readings = texts.enumerated().map { Reading(time: Double($0) * 0.5, text: $1, confidence: 90) }
        let entries = Subtitles.group(readings, fps: 2)
        XCTAssertEqual(entries.map(\.text), ["Hello there friend", "Second line here"])
        XCTAssertEqual(entries[0].end, 1.5)
        XCTAssertEqual(entries[1].start, 2.0)
    }

    func testAdjacentPiecesOfOneLineMerge() {
        let texts = ["WHAT HUSSAIN IS", "WHAT HUSSAIN IS", "DO NOT ASK WHAT HUSSAIN IS", "DO NOT ASK WHAT HUSSAIN IS", "DO NOT ASK WHAT HUSSAIN IS", "DO NOT ASK WHAT HUSSAIN IS"]
        let readings = texts.enumerated().map { Reading(time: Double($0) * 0.5, text: $1, confidence: 100) }
        XCTAssertEqual(Subtitles.group(readings, fps: 2).map(\.text), ["DO NOT ASK WHAT HUSSAIN IS"])
    }

    func testArabicLinesStayDistinct() {
        XCTAssertLessThan(Subtitles.similarity("ربنا لا تزغ قلوبنا", "يا حسين يا مظلوم"), 0.7)
    }

    func testYouTubeLinks() {
        XCTAssertTrue(YouTube.isValid("https://youtu.be/MCpr59vqsCU"))
        XCTAssertTrue(YouTube.isValid("https://www.youtube.com/watch?v=51UWpxsX8fk&t=3"))
        XCTAssertFalse(YouTube.isValid("https://example.com/watch?v=abc"))
        XCTAssertFalse(YouTube.isValid("--exec rm"))
    }

    func testErrorMessageDoesNotCallEverythingAgeRestricted() {
        XCTAssertFalse(YouTube.message(for: "ERROR: odd message about language", browser: "").contains("age-restricted"))
    }

    func testOnlyTheSubtitleLineSurvives() {
        let logo = Line(text: "CHANNEL", confidence: 1, x: 0.9, y: 0.6, h: 0.1)
        let banner = Line(text: "WWW.EXAMPLE.COM", confidence: 1, x: 0.5, y: 0.55, h: 0.1)
        func subtitle(_ text: String, y: Double = 0.15) -> Line { Line(text: text, confidence: 1, x: 0.5, y: y, h: 0.12) }
        let frames = [[subtitle("first line"), logo], [subtitle("second line"), banner, logo],
                      [subtitle("third"), subtitle("two rows", y: 0.3)], [logo]]
        let keep = Subtitles.subtitleFilter(frames, centre: 0.5)
        XCTAssertEqual(frames.map { keep($0).map(\.text) },
                       [["first line"], ["second line"], ["third", "two rows"], []])
    }

    func testCapsAndMisreadsAreCleaned() {
        XCTAssertEqual(Subtitles.sentenceCase(Subtitles.fixEnglish("0 ALI, ALI'S FRIEND! I AM (HERE) FOR HUSSAIN")),
                       "O Ali, Ali's friend! I am (here) for Hussain")
        XCTAssertEqual(Subtitles.fixEnglish("| know God ts great, O All!"), "I know God is great, O Ali!")
        XCTAssertEqual(Subtitles.fixEnglish("All of them"), "All of them")
        XCTAssertFalse(Subtitles.isMostlyCaps(["Normal sentence with a WWW"]))
    }

    func testLookalikeVersesStaySeparate() {
        let texts = ["The rescuer of prophets from adversities, is Murtaza", "The rescuer of prophets from adversities, is Murtaza",
                     "The rescuer of Murtaza from adversities, is Fatima", "The rescuer of Murtaza from adversities, is Fatima"]
        let readings = texts.enumerated().map { Reading(time: Double($0), text: $1, confidence: 100) }
        XCTAssertEqual(Subtitles.group(readings, fps: 1).count, 2)
        XCTAssertEqual(Subtitles.sentenceCase("HUSSAIN (A.S) ON JUDGEMENT DAY"), "Hussain (a.s) on Judgement Day")
    }

    func testTallInitialsAreRead() {
        // Stand-in letters on a shared baseline: "Ab cd", where only A is a full-height capital.
        let context = CGContext(data: nil, width: 100, height: 40, bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
        context.setFillColor(gray: 1, alpha: 1)
        for (x, height) in [(5, 24), (15, 18), (35, 18), (45, 18)] {
            context.fill(CGRect(x: x, y: 8, width: 8, height: height))
        }
        let tall = Capitals.tallInitials("AB CD", in: Bitmap(context.makeImage()!)!,
                                         box: CGRect(x: 0, y: 0, width: 1, height: 1),
                                         words: [CGRect(x: 0.05, y: 0, width: 0.18, height: 1),
                                                 CGRect(x: 0.35, y: 0, width: 0.18, height: 1)])
        XCTAssertEqual(tall, [true, false])
        XCTAssertEqual(Subtitles.sentenceCase("LISTEN TO ALI (O MY)", tall: [false, false, true, true, true]),
                       "listen to Ali (O My)")
    }

    func testTiedReadingsAlwaysPickTheSameOne() {
        let readings = ["What Hussain is", "What Hussatn is"].enumerated()
            .map { Reading(time: Double($0), text: $1, confidence: 50) }
        let results = Set((0..<20).map { _ in Subtitles.group(readings, fps: 1)[0].text })
        XCTAssertEqual(results, ["What Hussatn is"])
    }
}
