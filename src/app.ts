import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startRuntime } from "./runtime.ts";
import { runInstallSetup } from "./setup/install.ts";
import { locateAntigravity } from "./plugins/antigravity/locate.ts";
import { locateCursor } from "./plugins/cursor/locate.ts";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const packaged = process.env.AGENT_COLLAB_PACKAGED === "1";
const overlayBin = process.env.AGENT_COLLAB_OVERLAY
  ?? (packaged ? join(root, "dist", "PetOverlay") : join(root, "dist", "PetOverlay.app", "Contents", "MacOS", "PetOverlay"));
const overlaySrc = join(root, "macos", "PetOverlay.swift");

let cursorHooksPath: string | undefined;
let antigravityHooksPath: string | undefined;
let enableCursor = process.env.AGENT_COLLAB_ENABLE_CURSOR !== "0";
let enableAntigravity = process.env.AGENT_COLLAB_ENABLE_ANTIGRAVITY !== "0";

if (packaged) {
  const setup = await runInstallSetup();
  enableCursor = Boolean(setup.cursor) && enableCursor;
  enableAntigravity = Boolean(setup.antigravity) && enableAntigravity;
  if (setup.cursor) {
    cursorHooksPath = setup.cursor.hooksPath;
    process.env.AGENT_COLLAB_CURSOR_APP = setup.cursor.appPath;
    console.log(`已识别 Cursor：${setup.cursor.appPath}`);
    console.log(`已准备 hook 目录：${setup.cursor.hooksPath}`);
  }
  if (setup.antigravity) {
    antigravityHooksPath = setup.antigravity.hooksPath;
    process.env.AGENT_COLLAB_ANTIGRAVITY_APP = setup.antigravity.appPath;
    console.log(`已识别 Antigravity：${setup.antigravity.appPath}`);
    console.log(`已准备 hook 目录：${setup.antigravity.hooksPath}`);
  }
} else {
  if (enableCursor) {
    const cursor = await locateCursor();
    if (cursor) {
      console.log(`已识别 Cursor：${cursor.appPath}`);
    }
  }
  if (enableAntigravity) {
    const antigravity = await locateAntigravity();
    enableAntigravity = Boolean(antigravity);
    if (antigravity) {
      antigravityHooksPath = antigravity.hooksPath;
      console.log(`已识别 Antigravity：${antigravity.appPath}`);
      console.log(`已准备 hook 目录：${antigravity.hooksPath}`);
    }
  }
}

const runtime = await startRuntime({
  enableCursor,
  enableAntigravity,
  enableMock: process.env.AGENT_COLLAB_ENABLE_MOCK === "1",
  cursorHooksPath,
  antigravityHooksPath,
  keepHooksOnStop: packaged,
});

console.log(`agent-collab-desk listening on ${runtime.server.url}`);

const child = launchOverlay(runtime.server.url);

const shutdown = async () => {
  child?.kill();
  await runtime.stop();
  process.exit(0);
};

child?.on("exit", () => void shutdown());
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

function launchOverlay(deskUrl: string) {
  if (process.platform === "darwin") {
    if (!packaged) compileMacOverlay();
    return spawn(overlayBin, [], {
      stdio: "inherit",
      env: { ...process.env, AGENT_COLLAB_DESK_URL: deskUrl },
    });
  }

  try {
    const electronPath = require("electron") as string;
    const electronMain = fileURLToPath(new URL("./electron/main.mjs", import.meta.url));
    return spawn(electronPath, [electronMain], {
      stdio: "inherit",
      env: { ...process.env, AGENT_COLLAB_DESK_URL: deskUrl },
    });
  } catch (error) {
    console.error("overlay failed to start", error);
    return null;
  }
}

function compileMacOverlay() {
  const appDir = join(root, "dist", "PetOverlay.app");
  const macOsDir = join(appDir, "Contents", "MacOS");
  mkdirSync(macOsDir, { recursive: true });
  const result = spawnSync("swiftc", ["-O", "-o", overlayBin, overlaySrc, "-framework", "Cocoa", "-framework", "Carbon", "-framework", "UserNotifications"], {
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error("failed to compile macOS pet overlay");
  }
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key>
  <string>com.agentcollab.desk.overlay</string>
  <key>CFBundleName</key>
  <string>PetOverlay</string>
  <key>CFBundleExecutable</key>
  <string>PetOverlay</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSUserNotificationsUsageDescription</key>
  <string>用于在 Agent 任务完成后提醒你处理已结束会话。</string>
</dict>
</plist>
`;
  writeFileSync(join(appDir, "Contents", "Info.plist"), plist);
}
