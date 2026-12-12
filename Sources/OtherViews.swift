import SwiftUI

struct HistoryView: View {
    @EnvironmentObject private var history: History

    var body: some View {
        Heading(title: "History", detail: "Past extractions")
        if history.items.isEmpty {
            Card { Text("Exported SRT files will show up here.").foregroundStyle(.secondary) }
        }
        ForEach(history.items) { item in
            Card {
                Text(item.title).font(.headline)
                Text("\(item.subtitleCount) subtitles · \(date(item.date))")
                    .foregroundStyle(.secondary)
                Text(item.outputPath)
                    .font(.callout.monospaced())
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
                HStack {
                    Button("Open file") { NSWorkspace.shared.open(URL(fileURLWithPath: item.outputPath)) }
                        .disabled(!FileManager.default.fileExists(atPath: item.outputPath))
                    if let url = URL(string: item.url), url.scheme == "https" {
                        Button("Open video") { NSWorkspace.shared.open(url) }
                    }
                    Spacer()
                    Button("Remove", role: .destructive) { history.remove(item) }
                        .accessibilityLabel("Remove \(item.title) from history")
                }
            }
        }
    }

    private func date(_ iso: String) -> String {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime]
        var parsed = parser.date(from: iso)
        if parsed == nil { // the old app wrote milliseconds
            parser.formatOptions.insert(.withFractionalSeconds)
            parsed = parser.date(from: iso)
        }
        return parsed?.formatted(date: .abbreviated, time: .shortened) ?? iso
    }
}

struct SettingsView: View {
    @AppStorage(Key.fps) private var fps = 2
    @AppStorage(Key.language) private var language = "en-US"
    @AppStorage(Key.browser) private var browser = "chrome"
    @State private var toolPath = YouTube.toolPath

    var body: some View {
        Heading(title: "Settings", detail: "Saved automatically")

        Card {
            Text("Sampling frequency").font(.headline)
            Text("Frames read per second. Higher gives sharper timing but runs slower.").foregroundStyle(.secondary)
            HStack {
                Slider(value: Binding(get: { Double(fps) }, set: { fps = Int($0) }), in: 1...10, step: 1)
                    .accessibilityLabel("Frames per second")
                Text("\(fps) fps").monospacedDigit()
            }
        }

        Card {
            Text("Subtitle language").font(.headline)
            Chips(options: OCR.languages.map { ($0, Locale.current.localizedString(forIdentifier: $0) ?? $0) },
                  selection: $language)
        }

        Card {
            Text("YouTube sign-in").font(.headline)
            Text("YouTube blocks anonymous downloads with a \"confirm you're not a bot\" check. The app borrows the sign-in from this browser, on your Mac only. Chrome may ask for your Mac password the first time.")
                .foregroundStyle(.secondary)
            Chips(options: YouTube.browsers.map { ($0, $0.capitalized) } + [("", "None")], selection: $browser)
        }

        Card {
            Text("yt-dlp").font(.headline)
            if let toolPath {
                Label("Installed at \(toolPath)", systemImage: "checkmark.circle")
            } else {
                Label("Not installed. In Terminal, run: brew install yt-dlp", systemImage: "exclamationmark.circle")
                    .textSelection(.enabled)
            }
            Button("Check again") { toolPath = YouTube.toolPath }
        }
    }
}
