import Cocoa
import UserNotifications

final class AppDelegate: NSObject, NSApplicationDelegate {
    var nodeProcess: Process?

    func applicationDidFinishLaunching(_ notification: Notification) {
        if ProcessInfo.processInfo.environment["AGENT_COLLAB_NONINTERACTIVE"] != "1" {
            if Bundle.main.bundlePath.hasPrefix("/Volumes/") {
                let alert = NSAlert()
                alert.messageText = "请先安装到应用程序"
                alert.informativeText = "请把 Agent Collab Desk 拖到「应用程序」文件夹后再打开。打开后会识别 Cursor 和 Antigravity，注入 hook，并申请通知权限。"
                alert.runModal()
                NSApp.terminate(nil)
                return
            }
            requestPermissions()
        }
        startDesk()
    }

    func applicationWillTerminate(_ notification: Notification) {
        nodeProcess?.terminate()
    }

    private func requestPermissions() {
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
        NSAppleEventManager.shared().setEventHandler(
            self,
            andSelector: #selector(handleGetURL(_:withReplyEvent:)),
            forEventClass: AEEventClass(kInternetEventClass),
            andEventID: AEEventID(kAEGetURL)
        )
    }

    @objc private func handleGetURL(_ event: NSAppleEventDescriptor, withReplyEvent reply: NSAppleEventDescriptor) {}

    private func startDesk() {
        let resources = Bundle.main.resourceURL ?? Bundle.main.bundleURL.appendingPathComponent("Contents/Resources")
        let node = resources.appendingPathComponent("node").path
        let app = resources.appendingPathComponent("app.mjs").path
        let overlay = Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS/PetOverlay").path
        let antigravityFocus = Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS/AntigravityFocus").path
        let hookClient = resources.appendingPathComponent("hook-client.mjs").path
        let overlayDir = resources.appendingPathComponent("overlay").path

        let process = Process()
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = [app]
        var env = ProcessInfo.processInfo.environment
        env["AGENT_COLLAB_PACKAGED"] = "1"
        env["AGENT_COLLAB_NODE"] = node
        env["AGENT_COLLAB_HOOK_CLIENT"] = hookClient
        env["AGENT_COLLAB_OVERLAY"] = overlay
        env["AGENT_COLLAB_OVERLAY_DIR"] = overlayDir
        env["AGENT_COLLAB_ANTIGRAVITY_FOCUS"] = antigravityFocus
        process.environment = env
        process.standardOutput = FileHandle.standardOutput
        process.standardError = FileHandle.standardError
        process.terminationHandler = { _ in
            DispatchQueue.main.async {
                NSApp.terminate(nil)
            }
        }
        do {
            try process.run()
            nodeProcess = process
        } catch {
            let alert = NSAlert()
            alert.messageText = "无法启动 Agent Collab Desk"
            alert.informativeText = error.localizedDescription
            alert.runModal()
            NSApp.terminate(nil)
        }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
