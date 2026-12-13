// `window.api`: the calls the React UI was written against (they were Electron IPC handlers before).
import AppKit
import UniformTypeIdentifiers
import WebKit

struct HistoryItem: Codable {
    var id: String
    var title: String
    var url: String
    var date: String
    var outputPath: String
    var subtitleCount: Int
}

@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    weak var web: WKWebView?

    static let script = """
    (() => {
      const call = (method, ...args) => webkit.messageHandlers.api.postMessage({ method, args });
      const listeners = {};
      window.__emit = (channel, data) => (listeners[channel] || []).forEach((f) => f(data));
      const onProgress = (channel, callback) => {
        (listeners[channel] ||= []).push(callback);
        return () => { listeners[channel] = listeners[channel].filter((f) => f !== callback); };
      };
      window.api = new Proxy({ onProgress }, { get: (own, name) => own[name] ?? ((...args) => call(name, ...args)) });
      navigator.clipboard.readText = () => call('readClipboard');
      navigator.clipboard.writeText = (text) => call('writeClipboard', text);
    })();
    """

    /// The UI's language codes are Tesseract's; Apple's recogniser wants these.
    static let languages = [
        "eng": "en-US", "spa": "es-ES", "fra": "fr-FR", "deu": "de-DE", "ita": "it-IT", "por": "pt-BR", "nld": "nl-NL",
        "rus": "ru-RU", "jpn": "ja-JP", "kor": "ko-KR", "chi_sim": "zh-Hans", "chi_tra": "zh-Hant", "ara": "ar-SA",
    ]

    private let folder = FileManager.default.temporaryDirectory
        .appendingPathComponent("SubtitleExtractor-\(ProcessInfo.processInfo.processIdentifier)")
    private var cancelRunning: () -> Void = {}
    private var area = (region: Region.bottom, whiteText: true)
    private let defaults = UserDefaults.standard

    override init() {
        super.init()
        NotificationCenter.default.addObserver(forName: NSApplication.willTerminateNotification, object: nil, queue: nil) { [folder, weak self] _ in
            MainActor.assumeIsolated { self?.cancelRunning() }
            try? FileManager.default.removeItem(at: folder)
        }
    }

    // Only the bundled UI may be shown in (and so call into) this window.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url?.scheme == "app" ? .allow : .cancel
    }

    func userContentController(_ controller: WKUserContentController,
                               didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.frameInfo.securityOrigin.protocol == "app",
              let body = message.body as? [String: Any], let method = body["method"] as? String
        else { return (nil, "Bad request") }
        do {
            return (try await handle(method, body["args"] as? [Any] ?? []), nil)
        } catch {
            let message = error is CancellationError ? "Canceled." : error.localizedDescription
            return (["success": false, "error": message], nil)
        }
    }

    private func handle(_ method: String, _ args: [Any]) async throws -> Any? {
        func text(_ i: Int) -> String { i < args.count ? args[i] as? String ?? "" : "" }
        let ok: [String: Any] = ["success": true]

        switch method {
        case "checkDependencies":
            let path = YouTube.toolPath
            let version = await Task.detached { path.flatMap(Self.version) }.value
            return ["isMac": true, "allInstalled": path != nil, "dependencies": [[
                "name": "yt-dlp", "command": "yt-dlp", "installed": path != nil, "version": version ?? NSNull(),
                "path": path ?? NSNull(), "installInstructions": "brew install yt-dlp",
            ] as [String: Any]]]

        case "getVideoInfo":
            let url = text(0), browser = browser
            let info = try await cancellable { try await YouTube.info(url, browser: browser) }
            return ["success": true, "info": try json(info)]

        case "downloadVideo":
            let url = text(0), browser = browser, folder = folder, progress = progress("download-progress")
            let file = try await cancellable {
                try await YouTube.download(url, browser: browser, into: folder, progress: progress)
            }
            return ["success": true, "videoPath": file.path]

        case "cancelDownload": // stops whichever step is running
            cancelRunning()
            return ok

        case "getPreviewFrame":
            let video = URL(fileURLWithPath: text(0))
            let jpeg = try await cancellable {
                NSBitmapImageRep(cgImage: try await OCR.preview(video))
                    .representation(using: .jpeg, properties: [.compressionFactor: 0.85])
            }
            guard let jpeg else { throw Failure("Couldn't encode the frame.") }
            return ["success": true, "dataUrl": "data:image/jpeg;base64,\(jpeg.base64EncodedString())"]

        // Frames are read one at a time during OCR, so this step only remembers the chosen area.
        case "extractFrames":
            guard args.count > 3, let r = args[2] as? [String: Any],
                  let x = r["x"] as? Double, let y = r["y"] as? Double,
                  let width = r["width"] as? Double, let height = r["height"] as? Double
            else { throw Failure("Missing subtitle area.") }
            area = (Region(x: x, y: y, width: width, height: height), args[3] as? Bool ?? true)
            return ["success": true, "framesDir": text(0)]

        case "runOcr":
            let video = URL(fileURLWithPath: text(0)), area = area, progress = progress("ocr-progress")
            guard let language = Self.languages[text(2)] else { throw Failure("That language isn't supported.") }
            let fps = args.count > 3 ? args[3] as? Int ?? 2 : 2
            let entries = try await cancellable {
                try await OCR.extract(video, region: area.region, language: language, fps: fps,
                                      whiteText: area.whiteText, progress: progress)
            }
            return ["success": true, "subtitles": entries.enumerated().map { i, e in
                ["id": e.id.uuidString, "index": i + 1, "start": e.start, "end": e.end,
                 "text": e.text, "confidence": e.confidence] as [String: Any]
            }]

        case "generateSrt", "generateTxt":
            guard let list = args.first as? [[String: Any]] else { throw Failure("No subtitles to save.") }
            let entries = list.map {
                Entry(start: $0["start"] as? Double ?? 0, end: $0["end"] as? Double ?? 0,
                      text: $0["text"] as? String ?? "", confidence: 0)
            }
            let output = method == "generateSrt" ? Subtitles.srt(entries) : Subtitles.txt(entries)
            try output.write(toFile: text(1), atomically: true, encoding: .utf8)
            return ok

        case "saveFileDialog":
            let panel = NSSavePanel()
            panel.nameFieldStringValue = text(0)
            if let type = UTType(filenameExtension: (text(0) as NSString).pathExtension) { panel.allowedContentTypes = [type] }
            // Not runModal(): that would block the main thread from inside an async call.
            guard await panel.begin() == .OK, let file = panel.url else { return ["success": false, "error": "Save canceled"] }
            return ["success": true, "path": file.path]

        case "openPath":
            return ["success": NSWorkspace.shared.open(URL(fileURLWithPath: text(0)))]

        case "openExternal":
            if let url = URL(string: text(0)), ["http", "https"].contains(url.scheme) { NSWorkspace.shared.open(url) }
            return nil

        case "getHistory":
            return try json(history)

        case "saveHistoryEntry":
            guard let object = args.first as? [String: Any] else { throw Failure("Missing history entry.") }
            let item = try JSONDecoder().decode(HistoryItem.self, from: JSONSerialization.data(withJSONObject: object))
            history = Array(([item] + history.filter { $0.id != item.id }).prefix(100))
            return ok

        case "deleteHistoryEntry":
            history = history.filter { $0.id != text(0) }
            return ok

        case "getSettings":
            return defaults.dictionary(forKey: text(0))

        case "setSettings":
            guard args.count > 1, let value = args[1] as? [String: Any] else { return false }
            defaults.set(value, forKey: text(0))
            return true

        case "readClipboard":
            return NSPasteboard.general.string(forType: .string) ?? ""

        case "writeClipboard":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(text(0), forType: .string)
            return nil

        default:
            throw Failure("Unknown call: \(method)")
        }
    }

    private var browser: String {
        defaults.dictionary(forKey: "app-settings")?["youtubeBrowser"] as? String ?? "chrome"
    }

    private var history: [HistoryItem] {
        get { defaults.data(forKey: "history").flatMap { try? JSONDecoder().decode([HistoryItem].self, from: $0) } ?? [] }
        set { defaults.set(try? JSONEncoder().encode(newValue), forKey: "history") }
    }

    private func json(_ value: some Encodable) throws -> Any {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(value))
    }

    /// Runs one long step off the main thread so Cancel can stop it.
    private func cancellable<T: Sendable>(_ work: @escaping @Sendable () async throws -> T) async throws -> T {
        let task = Task.detached(operation: work)
        cancelRunning = { task.cancel() }
        return try await task.value
    }

    private func progress(_ channel: String) -> Progress {
        { [weak self] percent, message in
            Task { @MainActor in
                self?.web?.callAsyncJavaScript("window.__emit(channel, data)",
                    arguments: ["channel": channel, "data": ["percent": percent, "message": message]],
                    in: nil, in: .page, completionHandler: nil)
            }
        }
    }

    nonisolated private static func version(_ path: String) -> String? {
        let process = Process(), pipe = Pipe()
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = ["--version"]
        process.standardOutput = pipe
        guard (try? process.run()) != nil else { return nil }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
