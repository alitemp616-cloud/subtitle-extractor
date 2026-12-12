import SwiftUI

struct ExtractView: View {
    @EnvironmentObject private var model: Model
    @EnvironmentObject private var history: History

    var body: some View {
        Heading(title: "Extract subtitles",
                detail: "Read the subtitles burned into a video and save them as SRT or TXT")

        if YouTube.toolPath == nil {
            Notice(text: "YouTube links need yt-dlp. In Terminal, run: brew install yt-dlp")
        }

        Card {
            Text("YouTube URL").font(.headline)
            HStack {
                TextField("https://www.youtube.com/watch?v=...", text: $model.url)
                    .textFieldStyle(.roundedBorder)
                    .onSubmit(model.analyze)
                    .accessibilityLabel("YouTube URL")
                Button("Paste") {
                    model.url = NSPasteboard.general.string(forType: .string)?
                        .trimmingCharacters(in: .whitespacesAndNewlines) ?? model.url
                }
                Button("Analyze", action: model.analyze)
                    .buttonStyle(PrimaryButton())
                    .disabled(model.url.isEmpty)
            }
            .disabled(model.busy)
            Button("Open a video file instead…", action: model.openFile)
                .buttonStyle(.link)
                .disabled(model.busy)

            if let info = model.info {
                Divider()
                HStack(alignment: .top, spacing: 14) {
                    AsyncImage(url: URL(string: info.thumbnail)) { $0.resizable().scaledToFill() } placeholder: { Color.card }
                        .frame(width: 160, height: 90)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(info.title).font(.headline)
                        Text("\(length(info.duration)) · \(info.uploader)")
                            .foregroundStyle(.secondary)
                        Button("Start extraction", action: model.download)
                            .buttonStyle(PrimaryButton())
                            .disabled(model.busy || model.stage == .selecting)
                    }
                }
            }
        }

        if model.busy {
            Card {
                Text(model.stage == .checking ? "Checking the video" : model.stage == .downloading ? "Downloading" : "Reading subtitles")
                    .font(.headline)
                if model.stage == .checking {
                    ProgressView().controlSize(.small)
                } else {
                    ProgressView(value: min(max(model.percent, 0), 100), total: 100)
                    HStack {
                        Text(model.message)
                        Spacer()
                        Text("\(Int(model.percent))%")
                    }
                    .font(.callout.monospacedDigit())
                    .foregroundStyle(.secondary)
                }
                Button("Cancel", action: model.cancel).keyboardShortcut(.cancelAction)
            }
        }

        if !model.error.isEmpty { Notice(text: model.error) }
        if !model.success.isEmpty { Notice(text: model.success, good: true) }

        if model.stage == .selecting, let frame = model.frame {
            AreaPicker(frame: frame)
        }
        if model.stage == .editing {
            EditorView()
            Button("New extraction", action: model.reset)
        }
    }
}

private func length(_ seconds: Double) -> String {
    let time = Duration.seconds(seconds)
    return seconds < 3600 ? time.formatted(.time(pattern: .minuteSecond)) : time.formatted(.time(pattern: .hourMinuteSecond))
}

struct AreaPicker: View {
    let frame: CGImage
    @EnvironmentObject private var model: Model
    @AppStorage(Key.whiteText) private var whiteText = true

    var body: some View {
        Card {
            Text("Select the subtitle area").font(.headline)
            Text("This is a frame from the middle of the video. Drag on the picture to draw a box around the subtitles. Only that area is read.")
                .foregroundStyle(.secondary)

            Image(decorative: frame, scale: 1)
                .resizable()
                .aspectRatio(CGFloat(frame.width) / CGFloat(frame.height), contentMode: .fit)
                .overlay {
                    GeometryReader { geo in
                        let r = model.region
                        Rectangle()
                            .fill(Color.amber.opacity(0.14))
                            .overlay(Rectangle().strokeBorder(Color.amber, lineWidth: 2))
                            .frame(width: r.width * geo.size.width, height: r.height * geo.size.height)
                            .offset(x: r.x * geo.size.width, y: r.y * geo.size.height)
                        Color.clear
                            .contentShape(Rectangle())
                            .gesture(DragGesture(minimumDistance: 4).onChanged { drag in
                                draw(drag.startLocation, drag.location, in: geo.size)
                            })
                    }
                }
                .accessibilityLabel("Video frame with the selected subtitle area")

            // Sliders do the same job as dragging, for keyboard and VoiceOver users.
            Grid(alignment: .leading) {
                slider("Left", value: model.region.x) { model.region.x = min($0, 0.97); model.region.width = min(model.region.width, 1 - model.region.x) }
                slider("Width", value: model.region.width) { model.region.width = min(max($0, 0.03), 1 - model.region.x) }
                slider("Top", value: model.region.y) { model.region.y = min($0, 0.97); model.region.height = min(model.region.height, 1 - model.region.y) }
                slider("Height", value: model.region.height) { model.region.height = min(max($0, 0.03), 1 - model.region.y) }
            }

            Toggle(isOn: $whiteText) {
                Text("Subtitles are white")
                Text("Also tries a white-only filter on frames where nothing is found, to catch lines lost in busy backgrounds.")
                    .foregroundStyle(.secondary)
            }
            .toggleStyle(.checkbox)

            HStack {
                Button("Use this area", action: model.read)
                    .buttonStyle(PrimaryButton())
                    .keyboardShortcut(.defaultAction)
                Button("Reset to bottom 30%") { model.region = .bottom }
                Button("Cancel", action: model.cancel).keyboardShortcut(.cancelAction)
            }
        }
    }

    private func draw(_ from: CGPoint, _ to: CGPoint, in size: CGSize) {
        func unit(_ value: CGFloat, _ length: CGFloat) -> Double { min(max(value / length, 0), 1) }
        let x1 = unit(from.x, size.width), x2 = unit(to.x, size.width)
        let y1 = unit(from.y, size.height), y2 = unit(to.y, size.height)
        let region = Region(x: min(x1, x2), y: min(y1, y2), width: abs(x2 - x1), height: abs(y2 - y1))
        if region.isValid { model.region = region }
    }

    private func slider(_ label: String, value: Double, set: @escaping (Double) -> Void) -> some View {
        GridRow {
            Text(label).foregroundStyle(.secondary)
            Slider(value: Binding(get: { value }, set: set), in: 0...1)
                .accessibilityLabel("\(label) of subtitle area")
        }
    }
}

struct EditorView: View {
    @EnvironmentObject private var model: Model
    @EnvironmentObject private var history: History

    var body: some View {
        Card {
            HStack {
                VStack(alignment: .leading) {
                    Text("Review subtitles").font(.headline)
                    let low = model.entries.filter { $0.confidence < 50 }.count
                    Text("\(model.entries.count) entries" + (low > 0 ? " · \(low) low confidence" : ""))
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Button("Add entry", action: model.addEntry)
                Button("Export TXT") { model.export("txt", history: history) }
                Button("Export SRT") { model.export("srt", history: history) }
                    .buttonStyle(PrimaryButton())
            }
            .disabled(false)
        }
        LazyVStack(spacing: 8) {
            ForEach($model.entries) { $entry in
                EntryRow(entry: $entry, number: (model.entries.firstIndex { $0.id == entry.id } ?? 0) + 1)
            }
        }
    }
}

struct EntryRow: View {
    @Binding var entry: Entry
    let number: Int
    @EnvironmentObject private var model: Model

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text("\(number)")
                .foregroundStyle(.secondary)
                .frame(width: 34, alignment: .trailing)
            VStack(alignment: .leading, spacing: 4) {
                TimeField(label: "Start of subtitle \(number)", seconds: $entry.start)
                TimeField(label: "End of subtitle \(number)", seconds: $entry.end)
            }
            TextField("Subtitle text", text: $entry.text, axis: .vertical)
                .textFieldStyle(.roundedBorder)
                .accessibilityLabel("Text of subtitle \(number)")
            Button { model.split(entry.id) } label: { Image(systemName: "scissors") }
                .help("Split").accessibilityLabel("Split subtitle \(number)")
            Button { model.merge(entry.id) } label: { Image(systemName: "arrow.down.to.line") }
                .help("Merge with next").accessibilityLabel("Merge subtitle \(number) with the next")
            Button { model.delete(entry.id) } label: { Image(systemName: "trash") }
                .help("Delete").accessibilityLabel("Delete subtitle \(number)")
        }
        .font(.body.monospacedDigit())
        .padding(10)
        .background(Color.card, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(entry.confidence < 50 ? Color.orange.opacity(0.7) : Color.hairline))
    }
}

/// Edits a time as SRT text; applies it once it parses, so half-typed values don't become zero.
struct TimeField: View {
    let label: String
    @Binding var seconds: Double
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        TextField(label, text: $text)
            .textFieldStyle(.roundedBorder)
            .frame(width: 130)
            .focused($focused)
            .accessibilityLabel(label)
            .onAppear { text = Subtitles.timestamp(seconds) }
            .onChange(of: seconds) { if !focused { text = Subtitles.timestamp(seconds) } }
            .onChange(of: text) { if let value = Subtitles.seconds(fromTimestamp: text) { if focused { seconds = value } } }
            .onChange(of: focused) { if !focused { text = Subtitles.timestamp(seconds) } }
    }
}
