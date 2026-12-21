import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";

export interface ConversationSummary {
  conversationId: string;
  title: string;
  status: string;
  notFullyIdle: boolean;
  killed: boolean;
  parentConversationId: string;
  nestingDepth: number;
}

export function defaultSummariesDbPath(home = homedir()): string {
  return join(home, ".gemini", "antigravity", "conversation_summaries.db");
}

export function readConversationSummaries(dbPath: string): ConversationSummary[] {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db.prepare(
      `SELECT conversation_id, title, status, not_fully_idle, killed,
              parent_conversation_id, nesting_depth
       FROM conversation_summaries`,
    ).all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      conversationId: String(row.conversation_id ?? ""),
      title: String(row.title ?? ""),
      status: String(row.status ?? ""),
      notFullyIdle: Boolean(row.not_fully_idle),
      killed: Boolean(row.killed),
      parentConversationId: String(row.parent_conversation_id ?? ""),
      nestingDepth: Number(row.nesting_depth ?? 0),
    })).filter((row) => row.conversationId);
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

export function isRunningSummary(summary: ConversationSummary): boolean {
  if (summary.killed || summary.nestingDepth > 0) return false;
  return summary.notFullyIdle || /RUNNING/i.test(summary.status);
}

export function runningConversations(dbPath: string): ConversationSummary[] {
  return readConversationSummaries(dbPath).filter(isRunningSummary);
}

export function conversationTitle(dbPath: string, conversationId: string): string | undefined {
  const match = readConversationSummaries(dbPath).find((row) => row.conversationId === conversationId);
  const title = match?.title.trim();
  return title || undefined;
}
