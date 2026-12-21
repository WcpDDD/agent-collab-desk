import { describe, expect, it } from "vitest";
import { CollabDesk } from "../src/core/desk.ts";
import { MockPlugin } from "../src/plugins/mock-plugin.ts";

function createDesk() {
  const desk = new CollabDesk();
  const plugin = new MockPlugin();
  desk.registerPlugin(plugin);
  return { desk, plugin };
}

describe("CollabDesk dual queues", () => {
  it("puts started sessions into the running queue", () => {
    const { desk } = createDesk();
    desk.ingest({
      type: "start",
      pluginId: "mock",
      sessionId: "s1",
      title: "写登录页",
    });

    const snapshot = desk.snapshot();
    expect(snapshot.running).toHaveLength(1);
    expect(snapshot.ready).toHaveLength(0);
    expect(snapshot.running[0]?.title).toBe("写登录页");
  });

  it("moves a finished session to the ready queue and emits a notice", () => {
    const { desk } = createDesk();
    const notices: string[] = [];
    desk.onReady((notice) => notices.push(notice.message));

    desk.ingest({ type: "start", pluginId: "mock", sessionId: "s1", title: "写登录页" });
    desk.ingest({ type: "end", pluginId: "mock", sessionId: "s1" });

    const snapshot = desk.snapshot();
    expect(snapshot.running).toHaveLength(0);
    expect(snapshot.ready).toHaveLength(1);
    expect(snapshot.ready[0]?.sessionId).toBe("s1");
    expect(notices).toEqual(["写登录页 已完成，等待处理"]);
  });

  it("does not emit a second notice when the same session ends twice", () => {
    const { desk } = createDesk();
    const notices: string[] = [];
    desk.onReady((notice) => notices.push(notice.message));

    desk.ingest({ type: "start", pluginId: "mock", sessionId: "s1", title: "写登录页" });
    desk.ingest({ type: "end", pluginId: "mock", sessionId: "s1" });
    desk.ingest({ type: "end", pluginId: "mock", sessionId: "s1" });

    expect(desk.snapshot().ready).toHaveLength(1);
    expect(notices).toEqual(["写登录页 已完成，等待处理"]);
  });

  it("switches to the next ready session and dequeues it", async () => {
    const { desk, plugin } = createDesk();
    desk.ingest({ type: "start", pluginId: "mock", sessionId: "s1", title: "任务A" });
    desk.ingest({ type: "end", pluginId: "mock", sessionId: "s1" });
    desk.ingest({ type: "start", pluginId: "mock", sessionId: "s2", title: "任务B" });
    desk.ingest({ type: "end", pluginId: "mock", sessionId: "s2" });

    const first = await desk.nextReady();
    expect(first?.sessionId).toBe("s1");
    expect(plugin.switched).toEqual(["s1"]);
    expect(desk.snapshot().ready.map((item) => item.sessionId)).toEqual(["s2"]);

    const second = await desk.nextReady();
    expect(second?.sessionId).toBe("s2");
    expect(plugin.switched).toEqual(["s1", "s2"]);
    expect(desk.snapshot().ready).toHaveLength(0);
  });

  it("returns null when the ready queue is empty", async () => {
    const { desk, plugin } = createDesk();
    await expect(desk.nextReady()).resolves.toBeNull();
    expect(plugin.switched).toEqual([]);
  });

  it("moves a restarted ready session back to running", () => {
    const { desk } = createDesk();
    desk.ingest({ type: "start", pluginId: "mock", sessionId: "s1", title: "任务A" });
    desk.ingest({ type: "end", pluginId: "mock", sessionId: "s1" });
    desk.ingest({ type: "start", pluginId: "mock", sessionId: "s1" });

    const snapshot = desk.snapshot();
    expect(snapshot.running.map((item) => item.sessionId)).toEqual(["s1"]);
    expect(snapshot.ready).toHaveLength(0);
  });

  it("keeps a ready session queued if switching fails", async () => {
    const desk = new CollabDesk();
    desk.registerPlugin({
      id: "mock",
      displayName: "Mock",
      injectHooks: async () => {},
      switchSession: async () => {
        throw new Error("switch failed");
      },
    });
    desk.ingest({ type: "end", pluginId: "mock", sessionId: "s1", title: "任务A" });

    await expect(desk.nextReady()).rejects.toThrow("switch failed");
    expect(desk.snapshot().ready).toHaveLength(1);
  });
});
