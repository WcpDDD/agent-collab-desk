import { chmod, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import type { AgentPlugin, PluginRuntime } from "../types.ts";
import { AntigravityActivityWatch } from "./activity-watch.ts";
import {
  HOOK_MARKER,
  readHooksFile,
  removeDeskHooks,
  upsertDeskHooks,
  writeHooksFile,
} from "./hooks-file.ts";
import {
  conversationTitle,
  defaultSummariesDbPath,
} from "./summaries.ts";

const DEFAULT_HOOKS_PATH = join(homedir(), ".gemini", "config", "hooks.json");

function hookClientPath(): string {
  return process.env.AGENT_COLLAB_HOOK_CLIENT
    ?? fileURLToPath(new URL("../cursor/hook-client.mjs", import.meta.url));
}

function hookNodePath(): string {
  return process.env.AGENT_COLLAB_NODE ?? process.execPath;
}

export interface AntigravityPluginOptions {
  hooksPath?: string;
  summariesDbPath?: string | null;
  openApp?: () => Promise<void>;
  focusConversation?: (sessionId: string, title?: string) => Promise<void>;
}

export class AntigravityPlugin implements AgentPlugin {
  readonly id = "antigravity";
  readonly displayName = "Antigravity";
  private readonly hooksPath: string;
  private readonly summariesDbPath: string | null;
  private readonly openApp: () => Promise<void>;
  private readonly focusConversation: (sessionId: string, title?: string) => Promise<void>;
  private activityWatch: AntigravityActivityWatch | null = null;

  constructor(options: AntigravityPluginOptions = {}) {
    this.hooksPath = options.hooksPath ?? DEFAULT_HOOKS_PATH;
    this.summariesDbPath =
      options.summariesDbPath === undefined
        ? this.hooksPath === DEFAULT_HOOKS_PATH
          ? defaultSummariesDbPath()
          : null
        : options.summariesDbPath;
    this.openApp = options.openApp ?? openAntigravityApp;
    this.focusConversation = options.focusConversation ?? focusAntigravityConversation;
  }

  async injectHooks(runtime: PluginRuntime): Promise<void> {
    const wrapperPath = hookWrapperPath(this.hooksPath);
    await writeHookWrapper(wrapperPath, runtime.ingestUrl);
    const file = await readHooksFile(this.hooksPath);
    await writeHooksFile(
      this.hooksPath,
      upsertDeskHooks(file, {
        start: hookCommand(wrapperPath, "start"),
        end: hookCommand(wrapperPath, "end"),
      }),
    );
    await this.startActivityWatch(runtime.ingestUrl);
  }

  async retractHooks(_runtime: PluginRuntime): Promise<void> {
    await this.stopActivityWatch();
    const file = await readHooksFile(this.hooksPath);
    await writeHooksFile(this.hooksPath, removeDeskHooks(file));
    await removeHookWrapper(hookWrapperPath(this.hooksPath));
  }

  async switchSession(sessionId: string): Promise<void> {
    const title = this.summariesDbPath
      ? conversationTitle(this.summariesDbPath, sessionId)
      : undefined;
    await this.openApp();
    await this.focusConversation(sessionId, title);
  }

  private async startActivityWatch(ingestUrl: string): Promise<void> {
    await this.stopActivityWatch();
    if (!this.summariesDbPath) return;
    this.activityWatch = new AntigravityActivityWatch({
      dbPath: this.summariesDbPath,
      onActivity: async (activity) => {
        await postDeskEvent(ingestUrl, {
          type: activity.type,
          pluginId: this.id,
          sessionId: activity.sessionId,
          title: activity.title,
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
export AGENT_COLLAB_PLUGIN_ID=antigravity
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

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

async function openAntigravityApp(): Promise<void> {
  await run("open", ["-b", "com.google.antigravity"]);
}

async function focusAntigravityConversation(sessionId: string, title?: string): Promise<void> {
  const helper = resolveFocusHelper();
  if (!helper) return;
  try {
    await run(helper, title ? [sessionId, title] : [sessionId]);
  } catch {
    // Focusing needs Accessibility; bringing the app forward is enough fallback.
  }
}

function resolveFocusHelper(): string | null {
  const packaged = process.env.AGENT_COLLAB_ANTIGRAVITY_FOCUS;
  if (packaged && existsSync(packaged)) return packaged;

  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const binary = join(root, "dist", "AntigravityFocus");
  if (existsSync(binary)) return binary;

  const source = join(root, "macos", "AntigravityFocus.swift");
  if (!existsSync(source)) return null;
  mkdirSync(dirname(binary), { recursive: true });
  const compiled = spawnSync(
    "swiftc",
    ["-O", "-parse-as-library", "-o", binary, source, "-framework", "Cocoa", "-framework", "ApplicationServices"],
    { stdio: "ignore" },
  );
  return compiled.status === 0 ? binary : null;
}

async function run(command: string, args: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: "ignore" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`failed to run ${command}`));
    });
  });
}
