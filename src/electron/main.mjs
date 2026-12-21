import { app, BrowserWindow, globalShortcut, Notification, screen } from "electron";

const deskUrl = process.env.AGENT_COLLAB_DESK_URL || "http://127.0.0.1:17321";
let lastReadyKey = null;

function createWindow() {
  const display = screen.getPrimaryDisplay().workArea;
  const width = 220;
  const height = 360;
  const win = new BrowserWindow({
    width,
    height,
    x: display.x + display.width - width - 18,
    y: display.y + display.height - height - 18,
    alwaysOnTop: true,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    skipTaskbar: true,
    fullscreenable: false,
    title: "agent-collab-desk",
    webPreferences: {
      sandbox: true,
    },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadURL(deskUrl);
  return win;
}

async function focusNext() {
  await fetch(`${deskUrl}/v1/next`, { method: "POST" });
}

async function pollReadyNotice() {
  try {
    const state = await fetch(`${deskUrl}/v1/state`).then((res) => res.json());
    const key = state.lastReady?.key ?? null;
    if (key && key !== lastReadyKey) {
      lastReadyKey = key;
      if (Notification.isSupported()) {
        new Notification({
          title: "任务已完成",
          body: `${state.lastReady.title} 已完成，等待处理`,
        }).show();
      }
    }
    if (!key) {
      lastReadyKey = null;
    }
  } catch {
    // Desk may be shutting down.
  }
}

app.whenReady().then(() => {
  createWindow();
  globalShortcut.register("Control+Command+N", () => {
    void focusNext();
  });
  setInterval(() => {
    void pollReadyNotice();
  }, 800);
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  app.quit();
});
