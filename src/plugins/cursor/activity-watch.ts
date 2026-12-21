import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const START_RE = /agent\.turn\.start (\{.*\})/;
const OUTCOME_RE = /agent\.turn\.outcome (\{.*\})/;

export interface TurnActivity {
  type: "start" | "end";
  sessionId: string;
}

export function defaultMoltenLogPath(): string {
  return join(
    homedir(),
    "Library",
    "Application Support",
    "Cursor",
    "molten",
    "logs",
    "molten.log",
  );
}

export function parseTurnActivity(line: string): TurnActivity | null {
  const start = START_RE.exec(line);
  if (start?.[1]) {
    const sessionId = readConversationId(start[1]);
    return sessionId ? { type: "start", sessionId } : null;
  }
  const outcome = OUTCOME_RE.exec(line);
  if (outcome?.[1]) {
    const sessionId = readConversationId(outcome[1]);
    return sessionId ? { type: "end", sessionId } : null;
  }
  return null;
}

export function runningSessionsFromLog(text: string): string[] {
  const running = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const activity = parseTurnActivity(line);
    if (!activity) continue;
    if (activity.type === "start") running.add(activity.sessionId);
    else running.delete(activity.sessionId);
  }
  return [...running];
}

export class MoltenActivityWatch {
  private readonly logPath: string;
  private readonly onActivity: (activity: TurnActivity) => Promise<void>;
  private offset = 0;
  private remainder = "";
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(options: {
    logPath: string;
    onActivity: (activity: TurnActivity) => Promise<void>;
  }) {
    this.logPath = options.logPath;
    this.onActivity = options.onActivity;
  }

  async start(): Promise<void> {
    await this.seedRunning();
    this.timer = setInterval(() => {
      void this.tick();
    }, 400);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async seedRunning(): Promise<void> {
    try {
      const text = await readFile(this.logPath, "utf8");
      this.offset = Buffer.byteLength(text);
      this.remainder = "";
      for (const sessionId of runningSessionsFromLog(text)) {
        await this.onActivity({ type: "start", sessionId });
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
      this.offset = 0;
    }
  }

  private async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const info = await stat(this.logPath);
      if (info.size < this.offset) {
        this.offset = 0;
        this.remainder = "";
      }
      if (info.size === this.offset) return;
      const handle = await readFile(this.logPath);
      const chunk = handle.subarray(this.offset).toString("utf8");
      this.offset = handle.byteLength;
      const text = this.remainder + chunk;
      const lines = text.split(/\r?\n/);
      this.remainder = lines.pop() ?? "";
      for (const line of lines) {
        const activity = parseTurnActivity(line);
        if (activity) await this.onActivity(activity);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        // Keep watching; a transient read error should not stop monitoring.
      }
    } finally {
      this.ticking = false;
    }
  }
}

function readConversationId(raw: string): string | undefined {
  try {
    const payload = JSON.parse(raw) as { conversation_id?: unknown };
    return typeof payload.conversation_id === "string" && payload.conversation_id
      ? payload.conversation_id
      : undefined;
  } catch {
    return undefined;
  }
}
