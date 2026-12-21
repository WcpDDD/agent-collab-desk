import {
  defaultSummariesDbPath,
  runningConversations,
  type ConversationSummary,
} from "./summaries.ts";

export interface ConversationActivity {
  type: "start" | "end";
  sessionId: string;
  title?: string;
}

export class AntigravityActivityWatch {
  private readonly dbPath: string;
  private readonly onActivity: (activity: ConversationActivity) => Promise<void>;
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private running = new Map<string, string>();

  constructor(options: {
    dbPath?: string;
    intervalMs?: number;
    onActivity: (activity: ConversationActivity) => Promise<void>;
  }) {
    this.dbPath = options.dbPath ?? defaultSummariesDbPath();
    this.intervalMs = options.intervalMs ?? 400;
    this.onActivity = options.onActivity;
  }

  async start(): Promise<void> {
    await this.tick(true);
    this.timer = setInterval(() => {
      void this.tick(false);
    }, this.intervalMs);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(seed: boolean): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const current = new Map<string, ConversationSummary>();
      for (const summary of runningConversations(this.dbPath)) {
        current.set(summary.conversationId, summary);
      }

      for (const [sessionId, summary] of current) {
        if (!this.running.has(sessionId) || seed) {
          await this.onActivity({
            type: "start",
            sessionId,
            title: summary.title.trim() || undefined,
          });
        }
        this.running.set(sessionId, summary.title);
      }

      for (const sessionId of [...this.running.keys()]) {
        if (current.has(sessionId)) continue;
        const title = this.running.get(sessionId);
        this.running.delete(sessionId);
        if (!seed) {
          await this.onActivity({
            type: "end",
            sessionId,
            title: title?.trim() || undefined,
          });
        }
      }
    } finally {
      this.ticking = false;
    }
  }
}
