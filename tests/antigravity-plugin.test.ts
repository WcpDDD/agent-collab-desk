import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { CollabDesk } from "../src/core/desk.ts";
import { startDeskServer, type DeskServer } from "../src/server/http.ts";
import { AntigravityPlugin } from "../src/plugins/antigravity/plugin.ts";
import { MockPlugin } from "../src/plugins/mock-plugin.ts";
import { runningConversations } from "../src/plugins/antigravity/summaries.ts";
import { AntigravityActivityWatch } from "../src/plugins/antigravity/activity-watch.ts";

const servers: DeskServer[] = [];

afterEach(async () => {
  while (servers.length) {
    await servers.pop()?.close();
  }
});

describe("Antigravity plugin", () => {
  it("injects named PreInvocation/Stop hooks without dropping existing hooks", async () => {
    const dir = await mkdtemp(join(tmpdir(), "antigravity-hooks-"));
    const hooksPath = join(dir, "hooks.json");
    await writeFile(
      hooksPath,
      JSON.stringify({
        "keep-me": {
          Stop: [{ type: "command", command: "echo keep-me" }],
        },
      }),
    );

    const plugin = new AntigravityPlugin({
      hooksPath,
      summariesDbPath: null,
      openApp: async () => {},
      focusConversation: async () => {},
    });

    await plugin.injectHooks({ ingestUrl: "http://127.0.0.1:17321" });
    const first = JSON.parse(await readFile(hooksPath, "utf8"));
    expect(first["keep-me"].Stop[0].command).toBe("echo keep-me");
    expect(first["agent-collab-desk"].PreInvocation[0].command).toContain("agent-collab-desk.sh");
    expect(first["agent-collab-desk"].Stop[0].command).toContain("agent-collab-desk/hook-client");
    const wrapper = await readFile(join(dir, "hooks", "agent-collab-desk.sh"), "utf8");
    expect(wrapper).toContain("AGENT_COLLAB_PLUGIN_ID=antigravity");
    expect(wrapper).toContain("http://127.0.0.1:17321");

    await plugin.retractHooks({ ingestUrl: "http://127.0.0.1:17321" });
    const second = JSON.parse(await readFile(hooksPath, "utf8"));
    expect(second["agent-collab-desk"]).toBeUndefined();
    expect(second["keep-me"].Stop[0].command).toBe("echo keep-me");
  });

  it("reads running conversations from the summaries database", async () => {
    const dir = await mkdtemp(join(tmpdir(), "antigravity-db-"));
    const dbPath = join(dir, "conversation_summaries.db");
    writeSummaries(dbPath, [
      ["run-1", "正在改登录", "CASCADE_RUN_STATUS_RUNNING", 1, 0, "", 0],
      ["idle-1", "已经结束", "CASCADE_RUN_STATUS_IDLE", 0, 0, "", 0],
      ["child-1", "子代理", "CASCADE_RUN_STATUS_RUNNING", 1, 0, "run-1", 1],
    ]);

    expect(runningConversations(dbPath).map((row) => row.conversationId)).toEqual(["run-1"]);
  });

  it("seeds running conversations and emits end when they become idle", async () => {
    const dir = await mkdtemp(join(tmpdir(), "antigravity-watch-"));
    const dbPath = join(dir, "conversation_summaries.db");
    writeSummaries(dbPath, [
      ["run-2", "并行任务", "CASCADE_RUN_STATUS_RUNNING", 1, 0, "", 0],
    ]);

    const events: Array<{ type: string; sessionId: string }> = [];
    const watch = new AntigravityActivityWatch({
      dbPath,
      intervalMs: 50,
      onActivity: async (activity) => {
        events.push({ type: activity.type, sessionId: activity.sessionId });
      },
    });
    await watch.start();
    expect(events).toEqual([{ type: "start", sessionId: "run-2" }]);

    writeSummaries(dbPath, [
      ["run-2", "并行任务", "CASCADE_RUN_STATUS_IDLE", 0, 0, "", 0],
    ]);
    await waitFor(() => events.some((event) => event.type === "end"));
    await watch.stop();
    expect(events).toContainEqual({ type: "end", sessionId: "run-2" });
  });

  it("activates Antigravity and asks to focus the conversation", async () => {
    const opened: string[] = [];
    const focused: Array<{ sessionId: string; title?: string }> = [];
    const plugin = new AntigravityPlugin({
      summariesDbPath: null,
      openApp: async () => {
        opened.push("antigravity");
      },
      focusConversation: async (sessionId, title) => {
        focused.push({ sessionId, title });
      },
    });
    await plugin.switchSession("conv-1");
    expect(opened).toEqual(["antigravity"]);
    expect(focused).toEqual([{ sessionId: "conv-1", title: undefined }]);
  });

  it("forwards Antigravity hook payloads into the desk", async () => {
    const desk = new CollabDesk();
    desk.registerPlugin(new MockPlugin("antigravity", "Antigravity"));
    const server = await startDeskServer(desk, 0);
    servers.push(server);

    const startOut = await runHookClient(server.url, "start", {
      conversationId: "agy-9",
      rootConversationId: "agy-9",
      invocationNum: 0,
      lastUserInput: "修测试",
    });
    expect(startOut).toBe("{}");
    expect(desk.snapshot().running[0]?.sessionId).toBe("agy-9");

    await runHookClient(server.url, "start", {
      conversationId: "agy-9",
      rootConversationId: "agy-9",
      invocationNum: 2,
    });
    expect(desk.snapshot().running).toHaveLength(1);

    const endOut = await runHookClient(server.url, "end", {
      conversationId: "agy-9",
      rootConversationId: "agy-9",
      fullyIdle: true,
      terminationReason: "NO_TOOL_CALL",
    });
    expect(endOut).toBe("{}");
    expect(desk.snapshot().ready[0]?.sessionId).toBe("agy-9");
  });
});

function writeSummaries(
  dbPath: string,
  rows: Array<[string, string, string, number, number, string, number]>,
): void {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversation_summaries (
      conversation_id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT "",
      status TEXT NOT NULL DEFAULT "",
      not_fully_idle NUMERIC NOT NULL DEFAULT false,
      killed NUMERIC NOT NULL DEFAULT false,
      parent_conversation_id TEXT NOT NULL DEFAULT "",
      nesting_depth INTEGER NOT NULL DEFAULT 0
    );
    DELETE FROM conversation_summaries;
  `);
  const insert = db.prepare(
    `INSERT INTO conversation_summaries
      (conversation_id, title, status, not_fully_idle, killed, parent_conversation_id, nesting_depth)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const row of rows) insert.run(...row);
  db.close();
}

function runHookClient(baseUrl: string, event: "start" | "end", payload: unknown): Promise<string> {
  const client = fileURLToPath(new URL("../src/plugins/cursor/hook-client.mjs", import.meta.url));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [client, event], {
      env: {
        ...process.env,
        AGENT_COLLAB_DESK_URL: baseUrl,
        AGENT_COLLAB_PLUGIN_ID: "antigravity",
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

async function waitFor(predicate: () => boolean, timeoutMs = 1500): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("timed out waiting for activity");
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}
