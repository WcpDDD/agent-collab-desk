import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { CollabDesk } from "../src/core/desk.ts";
import { startDeskServer, type DeskServer } from "../src/server/http.ts";
import { CursorPlugin } from "../src/plugins/cursor/plugin.ts";
import { MockPlugin } from "../src/plugins/mock-plugin.ts";

const servers: DeskServer[] = [];

afterEach(async () => {
  while (servers.length) {
    await servers.pop()?.close();
  }
});

describe("Cursor plugin", () => {
  it("injects start/end hooks without dropping existing hooks", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cursor-hooks-"));
    const hooksPath = join(dir, "hooks.json");
    const plugin = new CursorPlugin({
      hooksPath,
      openUrl: async () => {},
    });

    await plugin.injectHooks({ ingestUrl: "http://127.0.0.1:17321", hooksPath });
    const first = JSON.parse(await readFile(hooksPath, "utf8"));
    expect(first.hooks.beforeSubmitPrompt).toHaveLength(1);
    expect(first.hooks.stop).toHaveLength(1);
    expect(first.hooks.beforeSubmitPrompt[0].command).toContain("agent-collab-desk/hook-client");
    expect(first.hooks.beforeSubmitPrompt[0].command).not.toContain("://");
    const wrapper = await readFile(join(dir, "hooks", "agent-collab-desk.sh"), "utf8");
    expect(wrapper).toContain("http://127.0.0.1:17321");

    first.hooks.beforeSubmitPrompt.unshift({ command: "echo keep-me" });
    await writeJson(hooksPath, first);

    await plugin.injectHooks({ ingestUrl: "http://127.0.0.1:17321", hooksPath });
    const second = JSON.parse(await readFile(hooksPath, "utf8"));
    expect(second.hooks.beforeSubmitPrompt.map((item: { command: string }) => item.command)).toEqual([
      "echo keep-me",
      expect.stringContaining("agent-collab-desk.sh"),
    ]);

    await plugin.retractHooks({ ingestUrl: "http://127.0.0.1:17321", hooksPath });
    const third = JSON.parse(await readFile(hooksPath, "utf8"));
    expect(third.hooks.beforeSubmitPrompt).toEqual([{ command: "echo keep-me" }]);
    expect(third.hooks.stop).toBeUndefined();
  });

  it("reads currently running turns from the molten activity log", async () => {
    const { runningSessionsFromLog } = await import("../src/plugins/cursor/activity-watch.ts");
    const log = [
      'agent.turn.start {"conversation_id":"run-1"}',
      'agent.turn.start {"conversation_id":"run-2"}',
      'agent.turn.outcome {"conversation_id":"run-1","outcome":"success"}',
    ].join("\n");
    expect(runningSessionsFromLog(log)).toEqual(["run-2"]);
  });

  it("opens the Cursor session deeplink", async () => {
    const opened: string[] = [];
    const plugin = new CursorPlugin({
      openUrl: async (url) => {
        opened.push(url);
      },
    });
    await plugin.switchSession("abc-123");
    expect(opened).toEqual(["cursor://anysphere.cursor-deeplink/agent?id=abc-123"]);
  });

  it("forwards hook client start/end events into the desk", async () => {
    const desk = new CollabDesk();
    desk.registerPlugin(new MockPlugin("cursor", "Cursor"));
    const server = await startDeskServer(desk, 0);
    servers.push(server);

    await runHookClient(server.url, "start", {
      conversation_id: "conv-9",
    });
    expect(desk.snapshot().running[0]?.sessionId).toBe("conv-9");

    await runHookClient(server.url, "end", {
      conversation_id: "conv-9",
      status: "completed",
    });
    expect(desk.snapshot().ready[0]?.sessionId).toBe("conv-9");
  });
});

async function writeJson(path: string, data: unknown) {
  const { writeFile } = await import("node:fs/promises");
  await writeFile(path, JSON.stringify(data, null, 2));
}

function runHookClient(baseUrl: string, event: "start" | "end", payload: unknown): Promise<string> {
  const client = fileURLToPath(new URL("../src/plugins/cursor/hook-client.mjs", import.meta.url));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [client, event], {
      env: {
        ...process.env,
        AGENT_COLLAB_DESK_URL: baseUrl,
        AGENT_COLLAB_PLUGIN_ID: "cursor",
      },
    });
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`hook client exited ${code}`));
    });
    child.stdin.end(JSON.stringify(payload));
  });
}
