import Cocoa
import ApplicationServices

@main
enum AntigravityFocus {
    static func main() {
        let args = CommandLine.arguments
        guard args.count >= 2 else {
            fputs("usage: AntigravityFocus <conversationId> [title]\n", stderr)
            exit(2)
        }

        let conversationId = args[1]
        let title = args.count >= 3 ? args[2] : ""
        let needle = "/c/\(conversationId)"

        guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: "com.google.antigravity").first
                ?? NSWorkspace.shared.runningApplications.first(where: { $0.localizedName == "Antigravity" }) else {
            fputs("Antigravity is not running\n", stderr)
            exit(1)
        }

        app.activate()
        let axApp = AXUIElementCreateApplication(app.processIdentifier)
        guard let link = findConversationLink(axApp, needle: needle, title: title, depth: 0) else {
            fputs("conversation link not found\n", stderr)
            exit(1)
        }

        let pressed = AXUIElementPerformAction(link, kAXPressAction as CFString)
        exit(pressed == .success ? 0 : 1)
    }

    static func findConversationLink(
        _ element: AXUIElement,
        needle: String,
        title: String,
        depth: Int
    ) -> AXUIElement? {
        if depth > 45 { return nil }

        let role = stringAttribute(element, kAXRoleAttribute as String)
        if role == "AXWebArea" {
            let url = stringAttribute(element, "AXURL")
            if !url.isEmpty && !url.contains("127.0.0.1") && !url.contains("localhost") {
                return nil
            }
        }

        if role == "AXLink" {
            let url = stringAttribute(element, "AXURL")
            let description = stringAttribute(element, kAXDescriptionAttribute as String)
            if url.contains(needle) || (!title.isEmpty && description == title) {
                return element
            }
        }

        for child in children(of: element) {
            if let found = findConversationLink(child, needle: needle, title: title, depth: depth + 1) {
                return found
            }
        }
        return nil
    }

    static func children(of element: AXUIElement) -> [AXUIElement] {
        var value: AnyObject?
        let result = AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &value)
        guard result == .success, let array = value as? [AXUIElement] else { return [] }
        return array
    }

    static func stringAttribute(_ element: AXUIElement, _ name: String) -> String {
        var value: AnyObject?
        let result = AXUIElementCopyAttributeValue(element, name as CFString, &value)
        guard result == .success else { return "" }
        if let text = value as? String { return text }
        if let url = value as? URL { return url.absoluteString }
        return ""
    }
}
