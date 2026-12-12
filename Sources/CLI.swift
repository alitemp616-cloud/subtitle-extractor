// `SubtitleExtractor cli <command> <json>`: the same pipeline without a window, for the agent (MCP) server.
// Prints one JSON object per line: {"progress":..,"message":..} then {"result":..} or {"error":".."}.
import AppKit
import UniformTypeIdentifiers

enum CLI {
    struct Args: Decodable {
        var url: String?
        var video: String?
        var out: String?
        var folder: String?
        var browser: String?
        var language: String?
        var fps: Int?
        var region: [Double]? // x, y, width, height
        var whiteText: Bool?
    }

    private static func emit(_ object: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
        FileHandle.standardOutput.write(data + Data("\n".utf8))
    }

    static func run(_ arguments: [String]) -> Never {
        let task = Task {
            do {
                guard let command = arguments.first else { throw Failure("Missing command.") }
                let args = try JSONDecoder().decode(Args.self, from: Data((arguments.dropFirst().first ?? "{}").utf8))
                let result = try await perform(command, args)
                emit(["result": result])
                exit(0)
            } catch {
                emit(["error": error is CancellationError ? "Canceled." : error.localizedDescription])
                exit(1)
            }
        }
        // A killed job must take its yt-dlp child with it.
        let signals = [SIGTERM, SIGINT].map { number in
            signal(number, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: number)
            source.setEventHandler { task.cancel() }
            source.resume()
            return source
        }
        withExtendedLifetime(signals) { dispatchMain() }
    }

    private static func perform(_ command: String, _ args: Args) async throws -> Any {
        func video() throws -> URL {
            guard let path = args.video, FileManager.default.fileExists(atPath: path) else {
                throw Failure("Video file not found.")
            }
            return URL(fileURLWithPath: path)
        }
        let progress: Progress = { emit(["progress": $0, "message": $1]) }

        switch command {
        case "info":
            let info = try await YouTube.info(args.url ?? "", browser: args.browser ?? "")
            return try JSONSerialization.jsonObject(with: JSONEncoder().encode(info))
        case "download":
            guard let folder = args.folder else { throw Failure("Missing folder.") }
            return try await YouTube.download(args.url ?? "", browser: args.browser ?? "",
                                              into: URL(fileURLWithPath: folder), progress: progress).path
        case "preview":
            guard let out = args.out else { throw Failure("Missing output path.") }
            let frame = try await OCR.preview(video())
            guard let jpeg = NSBitmapImageRep(cgImage: frame).representation(using: .jpeg, properties: [.compressionFactor: 0.85])
            else { throw Failure("Couldn't encode the frame.") }
            try jpeg.write(to: URL(fileURLWithPath: out))
            return out
        case "extract":
            var region = Region.bottom
            if let r = args.region {
                guard r.count == 4 else { throw Failure("region needs x, y, width, height.") }
                region = Region(x: r[0], y: r[1], width: r[2], height: r[3])
            }
            let entries = try await OCR.extract(video(), region: region, language: args.language ?? "en-US",
                                                fps: args.fps ?? 2, whiteText: args.whiteText ?? true, progress: progress)
            return [
                "entries": entries.count,
                "low_confidence_entries": entries.indices.filter { entries[$0].confidence < 50 }.map { $0 + 1 },
                "srt": Subtitles.srt(entries),
                "txt": Subtitles.txt(entries),
            ] as [String: Any]
        case "languages":
            return OCR.languages
        default:
            throw Failure("Unknown command: \(command)")
        }
    }
}
