const base = process.env.AGENT_COLLAB_DESK_URL || "http://127.0.0.1:17321";

async function post(path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    throw new Error(`${path} failed: ${response.status}`);
  }
  return response.json();
}

await post("/v1/events", {
  type: "start",
  pluginId: "mock",
  sessionId: "demo-running",
  title: "演示：正在改登录页",
});
await post("/v1/events", {
  type: "start",
  pluginId: "mock",
  sessionId: "demo-ready",
  title: "演示：补测试",
});
await post("/v1/events", {
  type: "end",
  pluginId: "mock",
  sessionId: "demo-ready",
  title: "演示：补测试",
});

console.log("demo events posted");
