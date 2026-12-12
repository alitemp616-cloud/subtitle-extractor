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
}
