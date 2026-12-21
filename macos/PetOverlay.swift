import Cocoa
import Carbon
import UserNotifications

struct SessionItem: Decodable {
    let pluginId: String
    let sessionId: String
    let title: String
}

struct DeskState: Decodable {
    let running: [SessionItem]
    let ready: [SessionItem]
    let lastReady: SessionItem?
}

let deskURL = ProcessInfo.processInfo.environment["AGENT_COLLAB_DESK_URL"] ?? "http://127.0.0.1:17321"

final class DeskView: NSView {
    var notice = ""
    var running: [SessionItem] = []
    var ready: [SessionItem] = []
    var onFocus: ((SessionItem) -> Void)?
    var onNext: (() -> Void)?

    override var isFlipped: Bool { true }

    override func draw(_ dirtyRect: NSRect) {
        NSColor.clear.setFill()
        dirtyRect.fill()

        let card = NSRect(x: 7, y: 12, width: bounds.width - 14, height: bounds.height - 19)
        let fill = NSColor(calibratedRed: 0.10, green: 0.12, blue: 0.18, alpha: 0.94)
        fill.setFill()
        let cardPath = NSBezierPath(roundedRect: card, xRadius: 12, yRadius: 12)
        cardPath.fill()
        NSColor(calibratedRed: 0.62, green: 0.70, blue: 0.86, alpha: 0.38).setStroke()
        cardPath.lineWidth = 1
        cardPath.stroke()
        drawHotkeyHint(on: card, fill: fill)

        var y: CGFloat = 20
        if !notice.isEmpty {
            drawLabel(notice, at: NSPoint(x: 14, y: y), color: NSColor(calibratedRed: 1, green: 0.83, blue: 0.42, alpha: 1), width: bounds.width - 28)
            y += 22
        }

        drawLabel("运行中  \(running.count)", at: NSPoint(x: 14, y: y), color: NSColor(calibratedWhite: 0.78, alpha: 1), width: bounds.width - 28)
        y += 18
        y = drawItems(running, startY: y, ready: false)

        y += 8
        drawLabel("已结束  \(ready.count)", at: NSPoint(x: 14, y: y), color: NSColor(calibratedWhite: 0.78, alpha: 1), width: bounds.width - 28)
        y += 18
        _ = drawItems(ready, startY: y, ready: true)
    }

    override func mouseDown(with event: NSEvent) {
        let point = convert(event.locationInWindow, from: nil)
        if let item = hitItem(at: point) {
            onFocus?(item)
        }
    }

    private func hitItem(at point: NSPoint) -> SessionItem? {
        var y: CGFloat = notice.isEmpty ? 38 : 60
        for item in running.prefix(5) {
            if NSRect(x: 12, y: y, width: bounds.width - 24, height: 18).contains(point) {
                return item
            }
            y += 18
        }
        if running.isEmpty { y += 18 }
        y += 26
        for item in ready.prefix(5) {
            if NSRect(x: 12, y: y, width: bounds.width - 24, height: 18).contains(point) {
                return item
            }
            y += 18
        }
        return nil
    }

    private func drawItems(_ items: [SessionItem], startY: CGFloat, ready: Bool) -> CGFloat {
        if items.isEmpty {
            drawLabel("无", at: NSPoint(x: 14, y: startY), color: NSColor(calibratedWhite: 0.62, alpha: 1), width: bounds.width - 28)
            return startY + 18
        }
        var y = startY
        for item in items.prefix(5) {
            drawLabel(itemLabel(item), at: NSPoint(x: 14, y: y), color: ready ? NSColor(calibratedRed: 0.24, green: 0.88, blue: 0.63, alpha: 1) : .white, width: bounds.width - 28)
            y += 18
        }
        return y
    }

    private func drawHotkeyHint(on card: NSRect, fill: NSColor) {
        let text = "⌃⌘N"
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.monospacedSystemFont(ofSize: 10, weight: .medium),
            .foregroundColor: NSColor(calibratedRed: 0.86, green: 0.90, blue: 0.98, alpha: 0.92),
            .kern: 0.4,
        ]
        let size = (text as NSString).size(withAttributes: attrs)
        let badge = NSRect(
            x: card.maxX - size.width - 30,
            y: card.minY - 8,
            width: size.width + 14,
            height: 16
        )
        fill.setFill()
        NSBezierPath(roundedRect: badge, xRadius: 8, yRadius: 8).fill()
        (text as NSString).draw(
            at: NSPoint(x: badge.minX + 7, y: badge.minY + 2),
            withAttributes: attrs
        )
    }

    private func itemLabel(_ item: SessionItem) -> String {
        "\(pluginLabel(item.pluginId)) · \(item.title)"
    }

    private func drawLabel(_ text: String, at point: NSPoint, color: NSColor, width: CGFloat) {
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 12),
            .foregroundColor: color,
        ]
        let rect = NSRect(x: point.x, y: point.y, width: width, height: 16)
        (text as NSString).draw(in: rect, withAttributes: attrs)
    }
}

func pluginLabel(_ pluginId: String) -> String {
    switch pluginId {
    case "cursor": return "Cursor"
    case "antigravity": return "Antigravity"
    default: return pluginId
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    var panel: NSPanel!
    var deskView: DeskView!
    var lastReadyKey: String?
    var timer: Timer?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width: CGFloat = 280
        let height: CGFloat = 128
        let rect = NSRect(x: screen.maxX - width - 16, y: screen.minY + 16, width: width, height: height)
        panel = NSPanel(contentRect: rect, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.level = .statusBar
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.hasShadow = true
        panel.isMovableByWindowBackground = true
        panel.hidesOnDeactivate = false

        deskView = DeskView(frame: NSRect(x: 0, y: 0, width: width, height: height))
        deskView.onFocus = { [weak self] item in
            self?.post("/v1/focus", body: ["pluginId": item.pluginId, "sessionId": item.sessionId])
        }
        deskView.onNext = { [weak self] in self?.post("/v1/next") }
        panel.contentView = deskView
        panel.orderFrontRegardless()

        requestNotificationPermission()
        registerHotKey()
        refresh()
        timer = Timer.scheduledTimer(withTimeInterval: 0.6, repeats: true) { [weak self] _ in
            self?.refresh()
        }
    }

    func refresh() {
        guard let url = URL(string: "\(deskURL)/v1/state") else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data, let state = try? JSONDecoder().decode(DeskState.self, from: data) else { return }
            DispatchQueue.main.async {
                self?.apply(state)
            }
        }.resume()
    }

    func apply(_ state: DeskState) {
        deskView.running = state.running
        deskView.ready = state.ready
        if let last = state.lastReady {
            let key = "\(last.pluginId):\(last.sessionId)"
            if key != lastReadyKey {
                lastReadyKey = key
                deskView.notice = "\(pluginLabel(last.pluginId)) · \(last.title) 已完成"
                postReadyNotification(key: key, body: deskView.notice)
            }
        } else {
            lastReadyKey = nil
            deskView.notice = ""
        }
        deskView.needsDisplay = true
        resizeToContent()
    }

    func resizeToContent() {
        let screen = panel.screen?.visibleFrame ?? NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width: CGFloat = 280
        let runningRows = CGFloat(max(deskView.running.count, 1))
        let readyRows = CGFloat(max(deskView.ready.count, 1))
        let noticeHeight: CGFloat = deskView.notice.isEmpty ? 0 : 22
        let height = 38 + noticeHeight + 18 + runningRows * 18 + 8 + 18 + readyRows * 18 + 20
        var rect = panel.frame
        if rect.width != width || rect.height != height {
            rect.origin.x = panel.frame.maxX - width
            rect.origin.y = panel.frame.minY
        }
        rect.size = NSSize(width: width, height: height)
        panel.setFrame(rect, display: true)
        deskView.frame = NSRect(x: 0, y: 0, width: width, height: height)
    }

    func post(_ path: String, body: [String: String]? = nil) {
        guard let url = URL(string: "\(deskURL)\(path)") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "content-type")
            request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        URLSession.shared.dataTask(with: request) { [weak self] _, _, _ in
            self?.refresh()
        }.resume()
    }

    func requestNotificationPermission() {
        guard Bundle.main.bundleIdentifier != nil else { return }
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    func postReadyNotification(key: String, body: String) {
        guard Bundle.main.bundleIdentifier != nil else { return }
        let content = UNMutableNotificationContent()
        content.title = "任务已完成"
        content.body = body
        let request = UNNotificationRequest(identifier: key, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request)
    }

    func registerHotKey() {
        var hotKeyRef: EventHotKeyRef?
        let hotKeyID = EventHotKeyID(signature: OSType(0x4143444B), id: 1)
        RegisterEventHotKey(UInt32(kVK_ANSI_N), UInt32(cmdKey | controlKey), hotKeyID, GetApplicationEventTarget(), 0, &hotKeyRef)
        var eventType = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, userData -> OSStatus in
            let delegate = Unmanaged<AppDelegate>.fromOpaque(userData!).takeUnretainedValue()
            delegate.post("/v1/next")
            return noErr
        }, 1, &eventType, Unmanaged.passUnretained(self).toOpaque(), nil)
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
