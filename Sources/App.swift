import SwiftUI

@main
enum Main {
    static func main() {
        let args = Array(CommandLine.arguments.dropFirst())
        if args.first == "cli" { CLI.run(Array(args.dropFirst())) }
        SubtitleApp.main()
    }
}

extension Color {
    static let amber = Color(red: 0xF5 / 255, green: 0xB8 / 255, blue: 0x3D / 255)
    static let card = Color.white.opacity(0.05)
    static let hairline = Color.white.opacity(0.1)
}

struct SubtitleApp: App {
    @NSApplicationDelegateAdaptor(Delegate.self) private var delegate
    @StateObject private var model = Model()
    @StateObject private var history = History()

    var body: some Scene {
        Window("Subtitle Extractor", id: "main") {
            RootView()
                .environmentObject(model)
                .environmentObject(history)
                .tint(.amber)
                .preferredColorScheme(.dark)
                .frame(minWidth: 780, minHeight: 560)
        }
        .defaultSize(width: 1000, height: 720)
    }

    final class Delegate: NSObject, NSApplicationDelegate {
        func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    }
}

private enum Page: String, CaseIterable, Identifiable {
    case extract = "Extract", history = "History", settings = "Settings"
    var id: Self { self }
    var icon: String {
        switch self {
        case .extract: "captions.bubble"
        case .history: "clock"
        case .settings: "gearshape"
        }
    }
}

struct RootView: View {
    @State private var page = Page.extract

    var body: some View {
        NavigationSplitView {
            List(Page.allCases, selection: Binding(get: { page }, set: { page = $0 ?? page })) { item in
                Label(item.rawValue, systemImage: item.icon).tag(item)
            }
            .navigationSplitViewColumnWidth(200)
        } detail: {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    switch page {
                    case .extract: ExtractView()
                    case .history: HistoryView()
                    case .settings: SettingsView()
                    }
                }
                .frame(maxWidth: 820, alignment: .leading)
                .padding(28)
                .frame(maxWidth: .infinity)
            }
        }
    }
}

// MARK: - Shared pieces

struct Card<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 12) { content }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.card, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Color.hairline))
    }
}

struct Heading: View {
    let title: String
    let detail: String
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.title.weight(.semibold))
            Text(detail).foregroundStyle(.secondary)
        }
    }
}

struct PrimaryButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .fontWeight(.semibold)
            .foregroundStyle(Color(red: 0.1, green: 0.08, blue: 0.03))
            .padding(.horizontal, 16)
            .padding(.vertical, 7)
            .background(Color.amber.opacity(configuration.isPressed ? 0.8 : 1), in: RoundedRectangle(cornerRadius: 8))
            .opacity(enabled ? 1 : 0.4)
    }
}

/// A row of choices. Used instead of a dropdown.
struct Chips: View {
    let options: [(value: String, label: String)]
    @Binding var selection: String

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 120), spacing: 8)], alignment: .leading, spacing: 8) {
            ForEach(options, id: \.value) { option in
                let selected = option.value == selection
                Button { selection = option.value } label: {
                    Text(option.label)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                        .background(selected ? Color.amber.opacity(0.16) : Color.card, in: RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(selected ? Color.amber : Color.hairline))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
    }
}

struct Notice: View {
    let text: String
    var good = false
    var body: some View {
        Card {
            Label {
                Text(text).textSelection(.enabled)
            } icon: {
                Image(systemName: good ? "checkmark.circle" : "exclamationmark.circle")
                    .foregroundStyle(good ? .green : .red)
            }
        }
    }
}
