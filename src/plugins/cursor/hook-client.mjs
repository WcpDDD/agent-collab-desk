#!/usr/bin/env node
// agent-collab-desk/hook-client
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const event = process.argv[2] === "end" ? "end" : "start";
const pluginId = process.env.AGENT_COLLAB_PLUGIN_ID || "cursor";
const baseUrl = process.env.AGENT_COLLAB_DESK_URL || "http://127.0.0.1:17321";

const chunks = [];
for await (const chunk of process.stdin) {
  chunks.push(chunk);
}
const raw = Buffer.concat(chunks).toString("utf8").trim();

let payload = {};
if (raw) {
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = {};
  }
}

const sessionId = resolveSessionId(payload);
if (sessionId && shouldForward(payload)) {
  const title = payload.title || payload.lastUserInput || (await readSessionTitle(sessionId));
  try {
    await fetch(`${baseUrl}/v1/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: event,
        pluginId,
        sessionId,
        title: typeof title === "string" ? title.trim() : undefined,
        status: payload.status || payload.terminationReason,
      }),
    });
  } catch {
    // Fail open so agent execution is never blocked by the desk.
  }
}

if (pluginId === "antigravity") {
  process.stdout.write("{}");
} else if (event === "start") {
  process.stdout.write(JSON.stringify({ continue: true }));
} else {
  process.stdout.write("{}");
}

function resolveSessionId(input) {
  if (pluginId === "antigravity") {
    return input.rootConversationId || input.conversationId || input.conversation_id || input.session_id;
  }
  return input.conversation_id || input.session_id || input.conversationId;
}

function shouldForward(input) {
  if (pluginId !== "antigravity") return true;
  if (
    input.conversationId &&
    input.rootConversationId &&
    input.conversationId !== input.rootConversationId
  ) {
    return false;
  }
  if (event === "start" && Number.isInteger(input.invocationNum) && input.invocationNum > 0) {
    return false;
  }
  if (event === "end" && input.fullyIdle === false) {
    return false;
  }
  return true;
}

async function readSessionTitle(sessionId) {
  if (pluginId === "antigravity") {
    const title = readAntigravityTitle(sessionId);
    if (title) return title;
  }
  const candidates = [
    join(homedir(), ".grok", "agent-host-daemon", "sessions", sessionId, "meta.json"),
    join(homedir(), ".cursor", "agent-host-daemon", "sessions", sessionId, "meta.json"),
  ];
  for (const path of candidates) {
    try {
      const meta = JSON.parse(await readFile(path, "utf8"));
      if (typeof meta.title === "string" && meta.title.trim()) {
        return meta.title.trim();
      }
    } catch {
      // Try the next known session metadata location.
    }
  }
  return undefined;
}

function readAntigravityTitle(sessionId) {
  const dbPath = join(homedir(), ".gemini", "antigravity", "conversation_summaries.db");
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const row = db.prepare(
      "SELECT title FROM conversation_summaries WHERE conversation_id = ?",
    ).get(sessionId);
    return typeof row?.title === "string" && row.title.trim() ? row.title.trim() : undefined;
  } catch {
    return undefined;
  } finally {
    db?.close();
  }
}
