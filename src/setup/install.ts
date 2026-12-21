import { spawnSync } from "node:child_process";
import { locateAntigravity, type AntigravityInstall } from "../plugins/antigravity/locate.ts";
import { locateCursor, type CursorInstall } from "../plugins/cursor/locate.ts";

export interface InstallSetupResult {
  cursor: CursorInstall | null;
  antigravity: AntigravityInstall | null;
}

export async function runInstallSetup(): Promise<InstallSetupResult> {
  const interactive = process.env.AGENT_COLLAB_NONINTERACTIVE !== "1";
  let cursor = process.env.AGENT_COLLAB_ENABLE_CURSOR === "0" ? null : await locateCursor();
  let antigravity =
    process.env.AGENT_COLLAB_ENABLE_ANTIGRAVITY === "0" ? null : await locateAntigravity();

  if (!cursor && interactive && process.env.AGENT_COLLAB_ENABLE_CURSOR !== "0") {
    const chosen = chooseApp("请选择 Cursor.app");
    if (chosen) {
      process.env.AGENT_COLLAB_CURSOR_APP = chosen;
      cursor = await locateCursor({ appCandidates: [chosen], searchSpotlight: false });
    }
  }

  if (!antigravity && interactive && process.env.AGENT_COLLAB_ENABLE_ANTIGRAVITY !== "0") {
    const chosen = chooseApp("请选择 Antigravity.app");
    if (chosen) {
      process.env.AGENT_COLLAB_ANTIGRAVITY_APP = chosen;
      antigravity = await locateAntigravity({ appCandidates: [chosen], searchSpotlight: false });
    }
  }

  if (!cursor && !antigravity) {
    if (interactive) {
      showDialog("没有找到 Cursor 或 Antigravity。请先安装其中至少一个，或在下次启动时手动选择应用。");
    }
    throw new Error("未找到 Cursor 或 Antigravity，无法注入 hook");
  }

  if (interactive && process.env.AGENT_COLLAB_PACKAGED === "1") {
    const confirmed = confirmInstall(cursor, antigravity);
    if (!confirmed) {
      throw new Error("已取消安装配置");
    }
  }

  return { cursor, antigravity };
}

function confirmInstall(cursor: CursorInstall | null, antigravity: AntigravityInstall | null): boolean {
  const lines = ["已识别本机 Agent："];
  if (cursor) {
    lines.push(`Cursor：${cursor.appPath}`, `hook：${cursor.hooksPath}`);
  }
  if (antigravity) {
    lines.push(`Antigravity：${antigravity.appPath}`, `hook：${antigravity.hooksPath}`);
  }
  lines.push("", "将注入任务监控 hook，并申请通知权限。");
  const script = `button returned of (display dialog "${escapeDialog(lines.join("\n"))}" buttons {"取消", "继续"} default button "继续" with title "Agent Collab Desk")`;
  const result = spawnSync("osascript", ["-e", script], { encoding: "utf8" });
  return result.status === 0 && result.stdout.includes("继续");
}

function chooseApp(prompt: string): string | null {
  const script = `POSIX path of (choose file with prompt "${escapeDialog(prompt)}" of type {"com.apple.application-bundle"})`;
  const result = spawnSync("osascript", ["-e", script], { encoding: "utf8" });
  if (result.status !== 0) return null;
  const path = result.stdout.trim().replace(/\/$/, "");
  return path.endsWith(".app") ? path : null;
}

function showDialog(message: string): void {
  spawnSync("osascript", ["-e", `display dialog "${escapeDialog(message)}" buttons {"好"} default button "好" with title "Agent Collab Desk"`], {
    encoding: "utf8",
  });
}

function escapeDialog(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"");
}
