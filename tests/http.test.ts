import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MockPlugin } from "../src/plugins/mock-plugin.ts";
import { startRuntime, type DeskRuntime } from "../src/runtime.ts";

const runtimes: DeskRuntime[] = [];

afterEach(async () => {
  while (runtimes.length) {
    await runtimes.pop()?.stop();
  }
});

async function boot() {
  const dir = await mkdtemp(join(tmpdir(), "agent-collab-desk-"));
  const runtime = await startRuntime({
    port: 0,
    enableCursor: true,
    enableAntigravity: true,
    enableMock: true,
    cursorHooksPath: join(dir, "cursor-hooks.json"),
    antigravityHooksPath: join(dir, "antigravity-hooks.json"),
    antigravitySummariesDbPath: null,
  });
  runtimes.push(runtime);
  return runtime;
}

describe("desk HTTP API", () => {
  it("ingests start/end events and exposes in-memory state", async () => {
    const runtime = await boot();
    const start = await fetch(`${runtime.server.url}/v1/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "start",
        pluginId: "mock",
        sessionId: "http-1",
        title: "接口任务",
      }),
    });
    expect(start.ok).toBe(true);

    await fetch(`${runtime.server.url}/v1/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "end",
        pluginId: "mock",
        sessionId: "http-1",
      }),
    });

    const state = await fetch(`${runtime.server.url}/v1/state`).then((res) => res.json());
    expect(state.running).toHaveLength(0);
    expect(state.ready).toHaveLength(1);
    expect(state.ready[0].title).toBe("接口任务");
  });

  it("switches and dequeues through /v1/next", async () => {
    const runtime = await boot();
    await fetch(`${runtime.server.url}/v1/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "end",
        pluginId: "mock",
        sessionId: "http-2",
        title: "下一个任务",
      }),
    });

    const next = await fetch(`${runtime.server.url}/v1/next`, { method: "POST" }).then((res) => res.json());
    expect(next.session.sessionId).toBe("http-2");

    const mock = runtime.desk.getPlugin("mock");
    expect(mock).toBeInstanceOf(MockPlugin);
    expect((mock as MockPlugin).switched).toEqual(["http-2"]);

    const state = await fetch(`${runtime.server.url}/v1/state`).then((res) => res.json());
    expect(state.ready).toHaveLength(0);
  });

  it("serves the overlay page", async () => {
    const runtime = await boot();
    const html = await fetch(`${runtime.server.url}/`).then((res) => res.text());
    expect(html).toContain("运行中");
    expect(html).toContain("已结束");
  });
});
