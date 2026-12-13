// The window: the React UI in src/ (built by Vite into Resources/web), shown in a system web view.
import SwiftUI
import UniformTypeIdentifiers
import WebKit

@main
enum Main {
    static func main() {
        let args = Array(CommandLine.arguments.dropFirst())
        if args.first == "cli" { CLI.run(Array(args.dropFirst())) }
        SubtitleApp.main()
    }
}

struct SubtitleApp: App {
    var body: some Scene {
        Window("Subtitle Extractor", id: "main") {
            WebUI()
                // The UI leaves a 28 pt strip for the window buttons; this makes it drag the window.
                .overlay(alignment: .top) { DragStrip().frame(height: 28) }
                .ignoresSafeArea()
                .frame(minWidth: 900, minHeight: 600)
                .preferredColorScheme(.dark)
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1100, height: 750)
    }
}

private struct WebUI: NSViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }

    func makeNSView(context: Context) -> WKWebView {
        let bridge = context.coordinator
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(WebFiles(), forURLScheme: "app")
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "api")
        config.userContentController.addUserScript(
            WKUserScript(source: Bridge.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = bridge
        web.underPageBackgroundColor = NSColor(white: 0.12, alpha: 1)
        bridge.web = web
        web.load(URLRequest(url: URL(string: "app://ui/index.html")!))
        return web
    }

    func updateNSView(_ web: WKWebView, context: Context) {}
}

/// Serves the bundled web files; a custom scheme because module scripts don't load from file://.
private final class WebFiles: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.resourceURL!.appendingPathComponent("web").standardizedFileURL

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            return task.didFailWithError(URLError(.fileDoesNotExist))
        }
        let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": type])!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

private struct DragStrip: NSViewRepresentable {
    final class Strip: NSView {
        override func mouseDown(with event: NSEvent) {
            if event.clickCount == 2 { window?.performZoom(nil) } else { window?.performDrag(with: event) }
        }
    }
    func makeNSView(context: Context) -> Strip { Strip() }
    func updateNSView(_ view: Strip, context: Context) {}
}
