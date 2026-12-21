import { startRuntime } from "./runtime.ts";

const runtime = await startRuntime({
  enableCursor: process.env.AGENT_COLLAB_ENABLE_CURSOR !== "0",
  enableAntigravity: process.env.AGENT_COLLAB_ENABLE_ANTIGRAVITY !== "0",
  enableMock: process.env.AGENT_COLLAB_ENABLE_MOCK === "1",
});

console.log(`agent-collab-desk listening on ${runtime.server.url}`);

const shutdown = async () => {
  await runtime.stop();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
