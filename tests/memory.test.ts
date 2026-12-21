import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CollabDesk } from "../src/core/desk.ts";
import { MockPlugin } from "../src/plugins/mock-plugin.ts";

describe("in-memory state", () => {
  it("does not write queue state to disk", async () => {
    const dir = await mkdtemp(join(tmpdir(), "desk-memory-"));
    const before = await readdir(dir);

    const desk = new CollabDesk();
    desk.registerPlugin(new MockPlugin());
    desk.ingest({ type: "start", pluginId: "mock", sessionId: "m1", title: "内存任务" });
    desk.ingest({ type: "end", pluginId: "mock", sessionId: "m1" });
    await desk.nextReady();

    const after = await readdir(dir);
    expect(after).toEqual(before);
    expect(desk.snapshot().running).toHaveLength(0);
    expect(desk.snapshot().ready).toHaveLength(0);
  });
});
