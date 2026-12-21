import { chmod, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import type { AgentPlugin, PluginRuntime } from "../types.ts";
import {
  defaultMoltenLogPath,
  MoltenActivityWatch,
} from "./activity-watch.ts";
import {
  HOOK_MARKER,
  readHooksFile,
  removeDeskHooks,
  upsertDeskHooks,
  writeHooksFile,
} from "./hooks-file.ts";

const DEFAULT_HOOKS_PATH = join(homedir(), ".cursor", "hooks.json");

function hookClientPath(): string {
  return process.env.AGENT_COLLAB_HOOK_CLIENT
    ?? fileURLToPath(new URL("./hook-client.mjs", import.meta.url));
}

function hookNodePath(): string {
  return process.env.AGENT_COLLAB_NODE ?? process.execPath;
}

export interface CursorPluginOptions {
  hooksPath?: string;
  activityLogPath?: string | null;
  openUrl?: (url: string) => Promise<void>;
}

export class CursorPlugin implements AgentPlugin {
  readonly id = "cursor";
  readonly displayName = "Cursor";
  private readonly hooksPath: string;
  private readonly activityLogPath: string | null;
  private readonly openUrl: (url: string) => Promise<void>;
  private activityWatch: MoltenActivityWatch | null = null;

  constructor(options: CursorPluginOptions = {}) {
    this.hooksPath = options.hooksPath ?? DEFAULT_HOOKS_PATH;
    this.activityLogPath =
      options.activityLogPath === undefined
        ? this.hooksPath === DEFAULT_HOOKS_PATH
          ? defaultMoltenLogPath()
          : null
        : options.activityLogPath;
    this.openUrl = options.openUrl ?? openExternalUrl;
  }

  async injectHooks(runtime: PluginRuntime): Promise<void> {
    const hooksPath = runtime.hooksPath ?? this.hooksPath;
    const wrapperPath = hookWrapperPath(hooksPath);
    await writeHookWrapper(wrapperPath, runtime.ingestUrl);
    const file = await readHooksFile(hooksPath);
    const start = hookCommand(wrapperPath, "start");
    const end = hookCommand(wrapperPath, "end");
    await writeHooksFile(hooksPath, upsertDeskHooks(file, { start, end }));
    await this.startActivityWatch(runtime.ingestUrl);
  }

  async retractHooks(runtime: PluginRuntime): Promise<void> {
    await this.stopActivityWatch();
    const hooksPath = runtime.hooksPath ?? this.hooksPath;
    const file = await readHooksFile(hooksPath);
    await writeHooksFile(hooksPath, removeDeskHooks(file));
    await removeHookWrapper(hookWrapperPath(hooksPath));
  }

  async switchSession(sessionId: string): Promise<void> {
    const url = `cursor://anysphere.cursor-deeplink/agent?id=${encodeURIComponent(sessionId)}`;
    await this.openUrl(url);
  }

  private async startActivityWatch(ingestUrl: string): Promise<void> {
    await this.stopActivityWatch();
    if (!this.activityLogPath) return;
    this.activityWatch = new MoltenActivityWatch({
      logPath: this.activityLogPath,
      onActivity: async (activity) => {
        await postDeskEvent(ingestUrl, {
          type: activity.type,
          pluginId: this.id,
          sessionId: activity.sessionId,
          title: await readSessionTitle(activity.sessionId),
        });
      },
    });
    await this.activityWatch.start();
  }

  private async stopActivityWatch(): Promise<void> {
    await this.activityWatch?.stop();
    this.activityWatch = null;
  }
}

function hookWrapperPath(hooksPath: string): string {
  return join(dirname(hooksPath), "hooks", "agent-collab-desk.sh");
}

function hookCommand(wrapperPath: string, event: "start" | "end"): string {
  return `${shellQuote(wrapperPath)} ${event} # ${HOOK_MARKER}`;
}

async function writeHookWrapper(wrapperPath: string, ingestUrl: string): Promise<void> {
  await mkdir(dirname(wrapperPath), { recursive: true });
  const script = `#!/bin/sh
# ${HOOK_MARKER}
export AGENT_COLLAB_DESK_URL=${shellQuote(ingestUrl)}
export AGENT_COLLAB_PLUGIN_ID=cursor
exec ${shellQuote(hookNodePath())} ${shellQuote(hookClientPath())} "$1"
`;
  await writeFile(wrapperPath, script, "utf8");
  await chmod(wrapperPath, 0o755);
}

async function removeHookWrapper(wrapperPath: string): Promise<void> {
  try {
    const current = await readFile(wrapperPath, "utf8");
    if (current.includes(HOOK_MARKER)) {
      await unlink(wrapperPath);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
}

async function postDeskEvent(
  ingestUrl: string,
  event: { type: "start" | "end"; pluginId: string; sessionId: string; title?: string },
): Promise<void> {
  try {
    await fetch(`${ingestUrl}/v1/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
    });
  } catch {
    // Keep watching even if the desk is briefly unavailable.
  }
}

async function readSessionTitle(sessionId: string): Promise<string | undefined> {
  const candidates = [
    join(homedir(), ".grok", "agent-host-daemon", "sessions", sessionId, "meta.json"),
    join(homedir(), ".cursor", "agent-host-daemon", "sessions", sessionId, "meta.json"),
  ];
  for (const path of candidates) {
    try {
      const meta = JSON.parse(await readFile(path, "utf8")) as { title?: unknown };
      if (typeof meta.title === "string" && meta.title.trim()) {
        return meta.title.trim();
      }
    } catch {
      // Try the next known session metadata location.
    }
  }
  return undefined;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

async function openExternalUrl(url: string): Promise<void> {
  const platform = process.platform;
  const command = platform === "darwin" ? "open" : platform === "win32" ? "cmd" : "xdg-open";
  const args = platform === "win32" ? ["/c", "start", "", url] : [url];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: "ignore" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`failed to open ${url}`));
    });
  });
}
