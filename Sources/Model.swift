import AppKit
import SwiftUI
import UniformTypeIdentifiers

enum Key {
    static let fps = "fps", language = "language", browser = "browser", region = "region", whiteText = "whiteText", history = "history"
}

struct HistoryItem: Codable, Identifiable {
    var id: String
    var title: String
    var url: String
    var date: String
    var outputPath: String
    var subtitleCount: Int
}

@MainActor
final class History: ObservableObject {
    @Published private(set) var items: [HistoryItem] = []

    init() {
        if let data = UserDefaults.standard.data(forKey: Key.history) {
            items = (try? JSONDecoder().decode([HistoryItem].self, from: data)) ?? []
        } else {
            items = Self.fromElectronApp()
            save()
        }
    }

    /// The previous (Electron) version kept its history here; bring it over once.
    private static func fromElectronApp() -> [HistoryItem] {
        struct Old: Decodable {
            let history: [HistoryItem]?
            enum CodingKeys: String, CodingKey { case history = "extraction-history" }
        }
        let file = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("subtitle-extractor/config.json")
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode(Old.self, from: data))?.history ?? []
    }

    func add(_ item: HistoryItem) {
        items = Array(([item] + items).prefix(100))
        save()
    }

    func remove(_ item: HistoryItem) {
        items.removeAll { $0.id == item.id }
        save()
    }

    private func save() {
        UserDefaults.standard.set(try? JSONEncoder().encode(items), forKey: Key.history)
    }
}

@MainActor
final class Model: ObservableObject {
    enum Stage: Equatable { case idle, checking, downloading, selecting, reading, editing }

    @Published var url = ""
    @Published var info: VideoInfo?
    @Published var stage = Stage.idle
    @Published var percent = 0.0
    @Published var message = ""
    @Published var error = ""
    @Published var success = ""
    @Published var entries: [Entry] = []
    @Published var frame: CGImage?
    @Published var region = Region.bottom

    private var video: URL?
    private var sourceTitle = ""
    private var sourceLink = ""
    private var task: Task<Void, Never>?
    private let folder = FileManager.default.temporaryDirectory
        .appendingPathComponent("SubtitleExtractor-\(ProcessInfo.processInfo.processIdentifier)")

    var busy: Bool { stage == .checking || stage == .downloading || stage == .reading }
    private var browser: String { UserDefaults.standard.string(forKey: Key.browser) ?? "chrome" }

    init() {
        if let saved = UserDefaults.standard.array(forKey: Key.region) as? [Double], saved.count == 4 {
            let r = Region(x: saved[0], y: saved[1], width: saved[2], height: saved[3])
            if r.isValid { region = r }
        }
        NotificationCenter.default.addObserver(forName: NSApplication.willTerminateNotification, object: nil, queue: nil) { [folder, weak self] _ in
            MainActor.assumeIsolated { self?.task?.cancel() }
            try? FileManager.default.removeItem(at: folder)
        }
    }

    /// Runs one step, showing its error and returning to `fallback` if it fails.
    private func step(_ stage: Stage, fallback: Stage = .idle, _ work: @escaping () async throws -> Void) {
        task?.cancel()
        self.stage = stage
        percent = 0
        message = ""
        error = ""
        success = ""
        task = Task {
            do {
                try await work()
            } catch {
                if Task.isCancelled { return } // cancel() already reset the screen
                self.error = error.localizedDescription
                self.stage = fallback
            }
        }
    }

    private var progress: Progress {
        { [weak self] percent, message in
            Task { @MainActor in
                guard let self, self.busy else { return }
                self.percent = percent
                self.message = message
            }
        }
    }

    func analyze() {
        guard !url.isEmpty, !busy else { return }
        let link = url.trimmingCharacters(in: .whitespacesAndNewlines)
        info = nil
        entries = []
        step(.checking) {
            let info = try await YouTube.info(link, browser: self.browser)
            try Task.checkCancellation()
            self.info = info
            self.stage = .idle
        }
    }

    func download() {
        guard let info else { return }
        sourceTitle = info.title
        sourceLink = info.url
        entries = []
        step(.downloading) {
            let file = try await YouTube.download(info.url, browser: self.browser, into: self.folder, progress: self.progress)
            try await self.pickArea(file)
        }
    }

    func openFile() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.movie]
        guard panel.runModal() == .OK, let file = panel.url else { return }
        info = nil
        entries = []
        sourceTitle = file.deletingPathExtension().lastPathComponent
        sourceLink = file.absoluteString
        step(.checking) { try await self.pickArea(file) }
    }

    private func pickArea(_ file: URL) async throws {
        let image = try await OCR.preview(file)
        try Task.checkCancellation()
        video = file
        frame = image
        stage = .selecting
    }

    func read() {
        guard let video else { return }
        let region = region
        let defaults = UserDefaults.standard
        defaults.set([region.x, region.y, region.width, region.height], forKey: Key.region)
        step(.reading, fallback: .selecting) {
            let fps = defaults.integer(forKey: Key.fps)
            let language = defaults.string(forKey: Key.language) ?? "en-US"
            let whiteText = defaults.object(forKey: Key.whiteText) as? Bool ?? true
            let progress = self.progress
            // Off the main actor, or OCR would freeze the window.
            let work = Task.detached {
                try await OCR.extract(video, region: region, language: language, fps: fps == 0 ? 2 : fps,
                                      whiteText: whiteText, progress: progress)
            }
            let entries = try await withTaskCancellationHandler { try await work.value } onCancel: { work.cancel() }
            try Task.checkCancellation()
            self.entries = entries
            self.stage = .editing
        }
    }

    func cancel() {
        task?.cancel()
        stage = .idle
        frame = nil
        error = ""
    }

    func reset() {
        cancel()
        url = ""
        info = nil
        entries = []
        success = ""
        video = nil
        try? FileManager.default.removeItem(at: folder)
    }

    func export(_ kind: String, history: History) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "\(Subtitles.filename(sourceTitle)).\(kind)"
        if let type = UTType(filenameExtension: kind) { panel.allowedContentTypes = [type] }
        guard panel.runModal() == .OK, let file = panel.url else { return }
        do {
            let text = kind == "srt" ? Subtitles.srt(entries) : Subtitles.txt(entries)
            try text.write(to: file, atomically: true, encoding: .utf8)
            error = ""
            success = "Exported \(kind.uppercased()) to \(file.path)"
            if kind == "srt" {
                history.add(HistoryItem(id: UUID().uuidString, title: sourceTitle, url: sourceLink,
                                        date: ISO8601DateFormatter().string(from: Date()),
                                        outputPath: file.path, subtitleCount: entries.count))
            }
        } catch {
            self.error = "Couldn't save the file: \(error.localizedDescription)"
        }
    }

    // MARK: editing

    func delete(_ id: Entry.ID) { entries.removeAll { $0.id == id } }

    func addEntry() {
        let start = entries.last?.end ?? 0
        entries.append(Entry(start: start, end: start + 2, text: "", confidence: 100))
    }

    func merge(_ id: Entry.ID) {
        guard let i = entries.firstIndex(where: { $0.id == id }), i + 1 < entries.count else { return }
        entries[i].end = entries[i + 1].end
        entries[i].text = "\(entries[i].text) \(entries[i + 1].text)".trimmingCharacters(in: .whitespaces)
        entries.remove(at: i + 1)
    }

    func split(_ id: Entry.ID) {
        guard let i = entries.firstIndex(where: { $0.id == id }) else { return }
        let entry = entries[i]
        let middle = (entry.start + entry.end) / 2
        let words = entry.text.split(separator: " ")
        let half = (words.count + 1) / 2
        entries[i].end = middle
        entries[i].text = words.prefix(half).joined(separator: " ")
        entries.insert(Entry(start: middle, end: entry.end, text: words.dropFirst(half).joined(separator: " "),
                             confidence: entry.confidence), at: i + 1)
    }
}
