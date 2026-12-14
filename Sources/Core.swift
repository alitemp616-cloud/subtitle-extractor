// Everything that isn't UI: yt-dlp download, frame reading, OCR, subtitle grouping and export.
// Shared by the app window and the `cli` mode that the agent (MCP) server calls.
import AVFoundation
import CoreImage.CIFilterBuiltins
import Vision

struct Entry: Identifiable, Equatable, Codable {
    var id = UUID()
    var start: Double
    var end: Double
    var text: String
    var confidence: Int
}

/// Fractions of the frame (0-1), measured from the top-left.
struct Region: Equatable {
    var x, y, width, height: Double
    static let bottom = Region(x: 0, y: 0.7, width: 1, height: 0.3)
    var isValid: Bool {
        x >= 0 && y >= 0 && width >= 0.03 && height >= 0.03 && x + width <= 1.0001 && y + height <= 1.0001
    }
}

struct Failure: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

struct VideoInfo: Codable {
    var title: String
    var duration: Double
    var uploader: String
    var thumbnail: String
    var url: String
}

typealias Progress = @Sendable (_ percent: Double, _ message: String) -> Void

// MARK: - yt-dlp

enum YouTube {
    static let browsers = ["chrome", "safari", "firefox", "brave", "edge"]

    // Apps opened from Finder don't get the shell's PATH, so Homebrew and pip installs would be invisible.
    static let searchPath = [
        "/opt/homebrew/bin", "/usr/local/bin",
        "/Library/Frameworks/Python.framework/Versions/Current/bin",
        NSHomeDirectory() + "/.local/bin", "/usr/bin", "/bin",
    ]

    static var toolPath: String? {
        searchPath.map { $0 + "/yt-dlp" }.first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    static func isValid(_ url: String) -> Bool {
        url.range(of: #"^https?://((www\.|m\.)?youtube\.com/(watch\?([\w=&-]*&)?v=|embed/|shorts/)|youtu\.be/)[\w-]+"#,
                  options: .regularExpression) != nil
    }

    static func info(_ url: String, browser: String) async throws -> VideoInfo {
        guard isValid(url) else {
            throw Failure("Invalid YouTube URL. Use a link like https://www.youtube.com/watch?v=...")
        }
        var json = ""
        try await run(["--dump-json", "--no-warnings", "--no-playlist"] + cookies(browser) + [url], browser: browser) {
            if $0.hasPrefix("{") { json = $0 }
        }
        guard let data = json.data(using: .utf8),
              let o = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { throw Failure("Couldn't read the video details.") }
        return VideoInfo(
            title: o["title"] as? String ?? "Unknown title",
            duration: (o["duration"] as? NSNumber)?.doubleValue ?? 0,
            uploader: o["uploader"] as? String ?? o["channel"] as? String ?? "Unknown",
            thumbnail: o["thumbnail"] as? String ?? "",
            url: url)
    }

    /// H.264 only: macOS can decode it without ffmpeg, and video-only needs no merging.
    static func download(_ url: String, browser: String, into folder: URL, progress: @escaping Progress) async throws -> URL {
        guard isValid(url) else { throw Failure("Invalid YouTube URL.") }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent("source_video.mp4")
        let args = ["--no-playlist", "--no-warnings", "--newline", "--progress", "--force-overwrites",
                    "-f", "bv*[height<=720][vcodec^=avc1]/b[height<=720][vcodec^=avc1]/b[height<=720][ext=mp4]",
                    "-o", file.path] + cookies(browser) + [url]
        for attempt in 0... {
            do {
                try await run(args, browser: browser) { line in
                    if let r = line.range(of: #"\d+(\.\d+)?%"#, options: .regularExpression),
                       let percent = Double(line[r].dropLast()) {
                        progress(percent, "Downloading video")
                    }
                }
                break
            } catch let error as Failure where attempt < 2 && error.localizedDescription.contains("403") {
                // YouTube sometimes hands out links that 403; a fresh attempt usually gets a good one.
                progress(0, "YouTube refused the download (403). Retrying (\(attempt + 1)/2)...")
                try await Task.sleep(for: .seconds(3))
            }
        }
        guard FileManager.default.fileExists(atPath: file.path) else {
            throw Failure("Download finished but the video file is missing.")
        }
        return file
    }

    private static func cookies(_ browser: String) -> [String] {
        browsers.contains(browser) ? ["--cookies-from-browser", browser] : []
    }

    static func message(for log: String, browser: String) -> String {
        func has(_ pattern: String) -> Bool {
            log.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
        }
        if has("not a bot") {
            return "YouTube is asking for a sign-in to confirm this app isn't a bot. Sign in to YouTube in the browser chosen under Settings > YouTube sign-in, then try again."
        }
        if has("private video|video unavailable") { return "This video is private or unavailable." }
        if !browser.isEmpty && has("cookies|keychain") {
            return "Couldn't read the YouTube sign-in from \(browser). Make sure it is installed and signed in to YouTube, or pick another browser in Settings."
        }
        if has("confirm your age|age[- ]restricted|inappropriate for some users") {
            return "This video is age-restricted and needs a signed-in account to download."
        }
        if has("HTTP Error 429") { return "YouTube is rate-limiting downloads. Try again later." }
        let last = log.split(separator: "\n").last { $0.hasPrefix("ERROR") } ?? log.split(separator: "\n").last
        return "yt-dlp failed: \(last.map(String.init) ?? "no details")"
    }

    private static func run(_ args: [String], browser: String, line: (String) -> Void) async throws {
        guard let tool = toolPath else {
            throw Failure("yt-dlp isn't installed. In Terminal, run: brew install yt-dlp")
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = args
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = searchPath.joined(separator: ":")
        process.environment = env

        // Errors go to a file so a chatty stderr can never fill a pipe and stall the download.
        let logURL = FileManager.default.temporaryDirectory.appendingPathComponent("yt-dlp-\(UUID().uuidString).log")
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        defer { try? FileManager.default.removeItem(at: logURL) }
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = try FileHandle(forWritingTo: logURL)

        try Task.checkCancellation()
        try process.run()
        try await withTaskCancellationHandler {
            for try await text in pipe.fileHandleForReading.bytes.lines { line(text) }
            process.waitUntilExit()
        } onCancel: {
            process.terminate()
        }
        try Task.checkCancellation()
        if process.terminationStatus != 0 {
            let log = (try? String(contentsOf: logURL, encoding: .utf8)) ?? ""
            throw Failure(message(for: log, browser: browser))
        }
    }
}

// MARK: - Frames and OCR

enum OCR {
    static var languages: [String] {
        (try? VNRecognizeTextRequest().supportedRecognitionLanguages()) ?? ["en-US"]
    }

    private static func generator(_ video: URL) async throws -> (AVAssetImageGenerator, Double) {
        let asset = AVURLAsset(url: video)
        guard var seconds = try? await asset.load(.duration).seconds, seconds > 0,
              let track = try? await asset.loadTracks(withMediaType: .video).first
        else { throw Failure("Couldn't read this video. Use an MP4 or MOV file (H.264 or HEVC).") }
        // YouTube's MP4s can report twice their real length, so trust the last frame's own time when it's earlier.
        if let cursor = track.makeSampleCursorAtLastSampleInDecodeOrder() {
            let end = (cursor.presentationTimeStamp + cursor.currentSampleDuration).seconds
            if end > 0 { seconds = min(seconds, end) }
        }
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.requestedTimeToleranceBefore = .zero
        generator.requestedTimeToleranceAfter = .zero
        return (generator, seconds)
    }

    /// One frame from the middle of the video, for picking the subtitle area.
    static func preview(_ video: URL) async throws -> CGImage {
        let (generator, seconds) = try await generator(video)
        return try await generator.image(at: CMTime(seconds: seconds / 2, preferredTimescale: 600)).image
    }

    private static let context = CIContext(options: [.workingColorSpace: NSNull()])

    /// Crop and upscale 2x; `whiteOnly` also keeps just the near-white pixels (as black text on white).
    private static func prepare(_ frame: CGImage, region: Region, whiteOnly: Bool) -> CGImage? {
        let w = Double(frame.width), h = Double(frame.height)
        let rect = CGRect(x: region.x * w, y: region.y * h, width: region.width * w, height: region.height * h)
        guard let crop = frame.cropping(to: rect.integral) else { return nil }
        let scale = CIFilter.lanczosScaleTransform()
        scale.inputImage = CIImage(cgImage: crop)
        scale.scale = 2
        guard var image = scale.outputImage else { return nil }
        if whiteOnly {
            // Removes busy backgrounds and stray logos.
            let gray = CIFilter.colorControls()
            gray.inputImage = image
            gray.saturation = 0
            let threshold = CIFilter.colorThreshold()
            threshold.inputImage = gray.outputImage
            threshold.threshold = 215.0 / 255.0
            let invert = CIFilter.colorInvert()
            invert.inputImage = threshold.outputImage
            image = invert.outputImage ?? image
        }
        return context.createCGImage(image, from: image.extent)
    }

    private static func read(_ image: CGImage, language: String) throws -> [Line] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = [language]
        request.usesLanguageCorrection = true
        if language.hasPrefix("en") { request.customWords = Subtitles.names }
        try VNImageRequestHandler(cgImage: image).perform([request])
        let english = language.hasPrefix("en")
        var bitmap: Bitmap?
        return (request.results ?? []).compactMap { result in
            guard let best = result.topCandidates(1).first, best.confidence >= 0.3 else { return nil }
            let box = result.boundingBox
            var line = Line(text: english ? Subtitles.fixEnglish(best.string) : best.string,
                            confidence: Double(best.confidence), x: box.midX, y: box.midY, h: box.height)
            if english && Subtitles.isMostlyCaps([line.text]) {
                bitmap = bitmap ?? Bitmap(image)
                let words = best.string.split(separator: " ").compactMap {
                    try? best.boundingBox(for: $0.startIndex..<$0.endIndex)?.boundingBox
                }
                if let bitmap { line.tall = Capitals.tallInitials(line.text, in: bitmap, box: box, words: words) }
            }
            return line
        }
    }

    /// Every line of text in the searched area of one frame.
    private static func lines(in frame: CGImage, region: Region, language: String, whiteText: Bool) throws -> [Line] {
        try autoreleasepool {
            let centre = (0.5 - region.x) / region.width
            func hasCentred(_ lines: [Line]) -> Bool { lines.contains { abs($0.x - centre) < 0.15 } }
            guard let image = prepare(frame, region: region, whiteOnly: false) else { return [] }
            let plain = try read(image, language: language)
            // The plain picture reads best; the white-only filter rescues lines lost in a busy background.
            guard whiteText, !hasCentred(plain),
                  let filtered = prepare(frame, region: region, whiteOnly: true) else { return plain }
            let white = try read(filtered, language: language)
            return hasCentred(white) || plain.isEmpty ? white : plain
        }
    }

    /// The lines of one frame as a single subtitle, top line first.
    private static func join(_ lines: [Line]) -> (text: String, confidence: Int, tall: [Bool?]) {
        let ordered = lines.sorted { $0.y > $1.y } // Vision's origin is bottom-left
        let text = ordered.map(\.text).joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
        let tall = ordered.flatMap { line in
            line.tall.isEmpty ? [Bool?](repeating: nil, count: line.text.matches(of: Subtitles.word).count) : line.tall
        }
        let confidence = lines.isEmpty ? 0 : lines.map(\.confidence).reduce(0, +) / Double(lines.count)
        // shortcut: 4 letters minimum drops stray glyphs but also very short lines; revisit for CJK.
        let real = text.filter { $0.isLetter || $0.isNumber }.count >= 4
        return (real ? text : "", Int((confidence * 100).rounded()), tall)
    }

    static func extract(_ video: URL, region: Region, language: String, fps: Int, whiteText: Bool,
                        progress: @escaping Progress) async throws -> [Entry] {
        guard region.isValid else { throw Failure("The subtitle area must stay inside the frame.") }
        guard languages.contains(language) else {
            throw Failure("OCR language \"\(language)\" isn't supported. Choose one of: \(languages.joined(separator: ", "))")
        }
        let fps = min(max(fps, 1), 10)
        let step = 1.0 / Double(fps)
        let (generator, seconds) = try await generator(video)
        let times = stride(from: 0.0, to: seconds, by: step)
            .map { CMTime(seconds: $0, preferredTimescale: 600) }
        var frames: [(time: Double, lines: [Line])] = []
        frames.reserveCapacity(times.count)

        for await result in generator.images(for: times) {
            if Task.isCancelled {
                generator.cancelAllCGImageGeneration()
                throw CancellationError()
            }
            var found: [Line] = []
            if let frame = try? result.image {
                found = try lines(in: frame, region: region, language: language, whiteText: whiteText)
            }
            frames.append((result.requestedTime.seconds, found))
            progress(Double(frames.count) / Double(times.count) * 85,
                     "Reading frame \(frames.count) of \(times.count)")
        }
        try Task.checkCancellation()

        let keep = Subtitles.subtitleFilter(frames.map(\.lines), centre: (0.5 - region.x) / region.width)
        var lettering: [String: [[Bool?]]] = [:] // wording -> which words had a tall initial, per frame
        var entries = Subtitles.group(frames.map {
            let (text, confidence, tall) = join(keep($0.lines))
            lettering[text.lowercased(), default: []].append(tall)
            return Reading(time: $0.time, text: text, confidence: confidence)
        }, fps: fps)
        if entries.isEmpty {
            throw Failure("No subtitle text was found. Check the subtitle area, the language, and the white-text option.")
        }

        // A sample can be up to one step late (or early), so look in between to find where each line really changes.
        func shows(_ text: String, at time: Double) async throws -> Bool {
            try Task.checkCancellation()
            guard let frame = try? await generator.image(at: CMTime(seconds: time, preferredTimescale: 600)).image
            else { return false }
            let found = keep(try lines(in: frame, region: region, language: language, whiteText: whiteText))
            return Subtitles.similarity(join(found).text.lowercased(), text.lowercased()) >= 0.7
        }
        func edge(of text: String, seen: Double, notSeen: Double) async throws -> Double {
            var seen = seen, notSeen = notSeen
            for _ in 0..<2 {
                let middle = (seen + notSeen) / 2
                if try await shows(text, at: middle) { seen = middle } else { notSeen = middle }
            }
            return (seen + notSeen) / 2
        }
        for i in entries.indices {
            let entry = entries[i]
            if entry.start >= step {
                entries[i].start = try await edge(of: entry.text, seen: entry.start, notSeen: entry.start - step)
            }
            if entry.end < seconds {
                entries[i].end = try await edge(of: entry.text, seen: entry.end - step, notSeen: entry.end)
            }
            progress(85 + Double(i + 1) / Double(entries.count) * 15, "Fine-tuning timings")
        }
        for i in entries.indices.dropFirst() where entries[i].start < entries[i - 1].end {
            entries[i].start = entries[i - 1].end
        }

        if Subtitles.isMostlyCaps(entries.map(\.text)) {
            let tall = entries.map { Capitals.majority(lettering[$0.text.lowercased()] ?? []) }
            let smallCaps = Capitals.isSmallCaps(tall.flatMap { $0 })
            for i in entries.indices {
                entries[i].text = Subtitles.sentenceCase(entries[i].text, tall: smallCaps ? tall[i] : [])
            }
        }
        return entries
    }
}

// MARK: - Grouping and export

struct Reading {
    var time: Double
    var text: String
    var confidence: Int
}

enum Subtitles {
    static func group(_ readings: [Reading], fps: Int) -> [Entry] {
        let frame = 1.0 / Double(fps)
        var entries: [Entry] = []
        var run: [Reading] = [] // consecutive readings of the same subtitle
        var best = ""

        func close(at end: Double) {
            guard let first = run.first else { return }
            let average = run.map(\.confidence).reduce(0, +) / run.count
            entries.append(Entry(start: first.time, end: end, text: best, confidence: average))
            run = []
        }

        for reading in readings {
            if reading.text.isEmpty {
                if let last = run.last, reading.time - last.time > 2 { close(at: last.time + frame) }
                continue
            }
            // Noise makes the same subtitle read a little differently from frame to frame, but two verses
            // can be three quarters identical, so only near-identical readings count as one line.
            if !run.isEmpty && similarity(normalize(best), normalize(reading.text)) < 0.8 {
                close(at: reading.time)
            }
            run.append(reading)
            // Keep the reading seen most often; ties go to the most confident, then the longest.
            // Every tie needs a winner, or the same video gives different subtitles each run.
            let votes = Dictionary(grouping: run, by: \.text)
            best = votes.max {
                ($0.value.count, $0.value.map(\.confidence).max() ?? 0, $0.key.count, $0.key)
                    < ($1.value.count, $1.value.map(\.confidence).max() ?? 0, $1.key.count, $1.key)
            }?.key ?? reading.text
        }
        if let last = run.last { close(at: last.time + frame) }

        // Lines fading in or out read as half-words for a frame or two; real subtitles stay up longer.
        entries.removeAll { $0.end - $0.start < 0.6 }
        entries = entries.reduce(into: []) { merged, next in
            // A garbled moment between two readings of one line belongs to that line.
            if merged.count > 1, let junk = merged.last, junk.end - junk.start <= 1, next.start - junk.end <= 1,
               similarity(normalize(merged[merged.count - 2].text), normalize(next.text)) >= 0.85 {
                merged.removeLast()
                merged[merged.count - 1].end = next.end
                return
            }
            guard let last = merged.last, next.start - last.end <= 1, isSameLine(last, next) else {
                merged.append(next)
                return
            }
            if next.text.count > last.text.count { merged[merged.count - 1].text = next.text }
            merged[merged.count - 1].end = next.end
        }
        for i in entries.indices.dropFirst() where entries[i].start < entries[i - 1].end {
            entries[i].start = entries[i - 1].end
        }
        return entries
    }

    /// The same subtitle split in two, or a short half-faded piece of its neighbour.
    private static func isSameLine(_ a: Entry, _ b: Entry) -> Bool {
        let x = normalize(a.text), y = normalize(b.text)
        if similarity(x, y) >= 0.85 { return true }
        let (short, long) = x.count < y.count ? (a, y) : (b, x)
        return short.end - short.start <= 1.5 && long.contains(normalize(short.text))
    }

    private static func normalize(_ text: String) -> String {
        text.lowercased().filter { $0.isLetter || $0.isNumber || $0.isWhitespace }
    }

    static func similarity(_ a: String, _ b: String) -> Double {
        let a = Array(a), b = Array(b)
        if a == b { return 1 }
        if a.isEmpty || b.isEmpty { return 0 }
        var row = Array(0...b.count)
        for i in 1...a.count {
            var diagonal = row[0]
            row[0] = i
            for j in 1...b.count {
                let above = row[j]
                row[j] = a[i - 1] == b[j - 1] ? diagonal : min(diagonal, above, row[j - 1]) + 1
                diagonal = above
            }
        }
        return 1 - Double(row[b.count]) / Double(max(a.count, b.count))
    }

    static func timestamp(_ seconds: Double) -> String {
        let ms = Int((max(seconds, 0) * 1000).rounded())
        return String(format: "%02d:%02d:%02d,%03d", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
    }

    static func seconds(fromTimestamp text: String) -> Double? {
        guard let m = text.trimmingCharacters(in: .whitespaces)
            .wholeMatch(of: #/(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/#),
              let h = Double(m.1), let min = Double(m.2), let s = Double(m.3),
              let ms = Double(String(m.4).padding(toLength: 3, withPad: "0", startingAt: 0))
        else { return nil }
        return h * 3600 + min * 60 + s + ms / 1000
    }

    static func srt(_ entries: [Entry]) -> String {
        entries.enumerated()
            .map { "\($0 + 1)\n\(timestamp($1.start)) --> \(timestamp($1.end))\n\($1.text)" }
            .joined(separator: "\n\n") + "\n"
    }

    static func txt(_ entries: [Entry]) -> String {
        entries.map(\.text).joined(separator: "\n") + "\n"
    }

    static func filename(_ title: String) -> String {
        let cleaned = title.replacing(#/[<>:"\/\\|?*]/#, with: "_").replacing(#/\s+/#, with: "_")
        return cleaned.isEmpty ? "subtitles" : String(cleaned.prefix(100))
    }
}
