import AVFoundation
import AppKit
import SwiftUI
import WebKit

@main
struct YakiQuizMacApp: App {
    var body: some Scene {
        WindowGroup("YakiQuiz") {
            MacStudyWindow()
                .frame(minWidth: 880, minHeight: 600)
        }
        .defaultSize(width: 1280, height: 860)
        .commands {
            CommandMenu("学习") {
                Button("今日") { MacStudyCommands.navigate(to: "/home") }
                    .keyboardShortcut("1", modifiers: .command)
                Button("五十音") { MacStudyCommands.navigate(to: "/learn") }
                    .keyboardShortcut("2", modifiers: .command)
                Button("词库") { MacStudyCommands.navigate(to: "/learn/words") }
                    .keyboardShortcut("3", modifiers: .command)
                Button("复习") { MacStudyCommands.navigate(to: "/review") }
                    .keyboardShortcut("4", modifiers: .command)
                Divider()
                Button("返回") { MacStudyCommands.goBack() }
                    .keyboardShortcut("[", modifiers: .command)
                Button("重新加载") { MacStudyCommands.reload() }
                    .keyboardShortcut("r", modifiers: .command)
            }
        }
    }
}

private struct MacStudyWindow: View {
    var body: some View {
        MacStudyWebView()
            .background(Color(nsColor: .windowBackgroundColor))
    }
}

private struct MacStudyWebView: NSViewRepresentable {
    func makeNSView(context: Context) -> WKWebView {
        let contentController = WKUserContentController()
        let bridge = MacWebBridge()
        contentController.add(bridge, name: "yqBridge")
        contentController.addUserScript(
            WKUserScript(
                source: bridge.bootstrapScript,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )

        let configuration = WKWebViewConfiguration()
        configuration.userContentController = contentController
        configuration.allowsAirPlayForMediaPlayback = false
        guard let assetsRoot = Bundle.main.resourceURL?.appendingPathComponent("assets", isDirectory: true) else {
            return WKWebView(frame: .zero, configuration: configuration)
        }
        configuration.setURLSchemeHandler(MacAssetSchemeHandler(assetsRoot: assetsRoot), forURLScheme: "yakiquiz")

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = bridge
        webView.allowsBackForwardNavigationGestures = false
        webView.underPageBackgroundColor = NSColor(calibratedRed: 0x11 / 255, green: 0x11 / 255, blue: 0x13 / 255, alpha: 1)
        bridge.webView = webView

        if let url = URL(string: "yakiquiz://app/index.html") {
            webView.load(URLRequest(url: url))
        }
        return webView
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}
}

private enum MacStudyCommands {
    static func navigate(to path: String) {
        evaluate("window.YQ && window.YQ.go('\(path)')")
    }

    static func goBack() {
        evaluate("window.__onBack && window.__onBack()")
    }

    static func reload() {
        activeWebView()?.reload()
    }

    private static func evaluate(_ script: String) {
        activeWebView()?.evaluateJavaScript(script, completionHandler: nil)
    }

    private static func activeWebView() -> WKWebView? {
        guard let root = NSApp.keyWindow?.contentView else { return nil }
        return findWebView(in: root)
    }

    private static func findWebView(in view: NSView) -> WKWebView? {
        if let webView = view as? WKWebView { return webView }
        for child in view.subviews {
            if let webView = findWebView(in: child) { return webView }
        }
        return nil
    }
}

private final class MacWebBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate, AVSpeechSynthesizerDelegate {
    weak var webView: WKWebView?

    private let synthesizer = AVSpeechSynthesizer()
    private var utteranceIDs: [ObjectIdentifier: String] = [:]
    private var japaneseVoice: AVSpeechSynthesisVoice? {
        AVSpeechSynthesisVoice(language: "ja-JP") ??
            AVSpeechSynthesisVoice.speechVoices().first { $0.language.lowercased().hasPrefix("ja") }
    }

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    var bootstrapScript: String {
        let systemDark = NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        let capabilities = capabilitiesJSON
        return """
        (function() {
          document.documentElement.setAttribute('data-platform', 'macos');
          window.__yqSysDark = \(systemDark ? "true" : "false");
          window.__yqCaps = \(capabilities);
          window.Android = {
            isSystemDark: function() { return !!window.__yqSysDark; },
            setThemeMode: function() {},
            setTheme: function() {},
            ttsCaps: function() { return JSON.stringify(window.__yqCaps); },
            ttsAvailable: function() { return !!window.__yqCaps.sysJa; },
            speakJa: function(text, rate, isKana, id) {
              try { window.webkit.messageHandlers.yqBridge.postMessage({ act: 'speakJa', text: String(text || ''), rate: Number(rate || 1), id: String(id || '') }); } catch (e) {}
            },
            stopSpeak: function() {
              try { window.webkit.messageHandlers.yqBridge.postMessage({ act: 'stopSpeak' }); } catch (e) {}
            },
            vibrate: function() {}
          };
          var themeQuery = window.matchMedia('(prefers-color-scheme: dark)');
          var onThemeChange = function(event) {
            window.__yqSysDark = !!event.matches;
            if (window.__onSystemThemeChanged) window.__onSystemThemeChanged(window.__yqSysDark);
          };
          if (themeQuery.addEventListener) themeQuery.addEventListener('change', onThemeChange);
          else if (themeQuery.addListener) themeQuery.addListener(onThemeChange);
        })();
        """
    }

    private var capabilitiesJSON: String {
        let available = japaneseVoice != nil
        let state = available ? "ready" : "unavailable"
        let status = available ? "system_ja" : "ja_voice_missing"
        return "{\"local\":false,\"loading\":false,\"sysJa\":\(available),\"state\":\"\(state)\",\"status\":\"\(status)\",\"waitMs\":0}"
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["act"] as? String else { return }

        switch action {
        case "speakJa":
            speak(
                text: body["text"] as? String ?? "",
                rate: body["rate"] as? Double ?? 1,
                id: body["id"] as? String ?? UUID().uuidString
            )
        case "stopSpeak":
            if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
        default:
            break
        }
    }

    private func speak(text: String, rate: Double, id: String) {
        guard let voice = japaneseVoice, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            notifyDone(id: id, succeeded: false)
            return
        }

        if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice
        utterance.rate = min(max(AVSpeechUtteranceDefaultSpeechRate * Float(rate), 0.1), 0.7)
        utteranceIDs[ObjectIdentifier(utterance)] = id
        synthesizer.speak(utterance)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in
            self?.finish(utterance, succeeded: true)
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in
            self?.finish(utterance, succeeded: false)
        }
    }

    private func finish(_ utterance: AVSpeechUtterance, succeeded: Bool) {
        guard let id = utteranceIDs.removeValue(forKey: ObjectIdentifier(utterance)) else { return }
        notifyDone(id: id, succeeded: succeeded)
    }

    private func notifyDone(id: String, succeeded: Bool) {
        guard let idData = try? JSONSerialization.data(withJSONObject: [id], options: .fragmentsAllowed),
              let idArray = String(data: idData, encoding: .utf8) else { return }
        let jsID = String(idArray.dropFirst().dropLast())
        let result = succeeded ? "true" : "false"
        webView?.evaluateJavaScript("window.__onNativeTtsDone && window.__onNativeTtsDone(\(jsID), \(result))", completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let capabilities = capabilitiesJSON
        let ready = japaneseVoice == nil ? "" : "window.__ttsReady && window.__ttsReady();"
        webView.evaluateJavaScript("window.__yqCaps=\(capabilities);window.__ttsCaps && window.__ttsCaps(\(capabilities));\(ready)", completionHandler: nil)
    }
}

private final class MacAssetSchemeHandler: NSObject, WKURLSchemeHandler {
    private let assetsRoot: URL

    init(assetsRoot: URL) {
        self.assetsRoot = assetsRoot.standardizedFileURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let requestURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "YakiQuiz", code: 400))
            return
        }

        var relativePath = requestURL.path
        if relativePath.isEmpty || relativePath == "/" { relativePath = "/index.html" }
        while relativePath.hasPrefix("/") { relativePath.removeFirst() }

        let target = assetsRoot.appendingPathComponent(relativePath).standardizedFileURL
        let rootPath = assetsRoot.path
        guard (target.path == rootPath || target.path.hasPrefix(rootPath + "/")),
              let data = try? Data(contentsOf: target) else {
            let response = HTTPURLResponse(url: requestURL, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didFinish()
            return
        }

        let headers = [
            "Content-Type": Self.mimeType(for: target.pathExtension.lowercased()),
            "Content-Length": String(data.count),
            "Cache-Control": "no-cache"
        ]
        let response = HTTPURLResponse(url: requestURL, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private static func mimeType(for ext: String) -> String {
        switch ext {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "mp3": return "audio/mpeg"
        case "woff2": return "font/woff2"
        default: return "application/octet-stream"
        }
    }
}
