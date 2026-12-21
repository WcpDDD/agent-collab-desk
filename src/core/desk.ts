import type { AgentPlugin } from "../plugins/types.ts";
import {
  sessionKey,
  type DeskSnapshot,
  type ReadyNotice,
  type SessionRecord,
  type TaskEvent,
} from "./types.ts";

export type DeskListener = (snapshot: DeskSnapshot) => void;
export type ReadyListener = (notice: ReadyNotice) => void;

export class CollabDesk {
  private readonly running = new Map<string, SessionRecord>();
  private readonly ready = new Map<string, SessionRecord>();
  private readonly plugins = new Map<string, AgentPlugin>();
  private lastReady: SessionRecord | null = null;
  private readonly deskListeners = new Set<DeskListener>();
  private readonly readyListeners = new Set<ReadyListener>();

  registerPlugin(plugin: AgentPlugin): void {
    this.plugins.set(plugin.id, plugin);
  }

  getPlugin(pluginId: string): AgentPlugin | undefined {
    return this.plugins.get(pluginId);
  }

  listPlugins(): AgentPlugin[] {
    return [...this.plugins.values()];
  }

  onChange(listener: DeskListener): () => void {
    this.deskListeners.add(listener);
    return () => this.deskListeners.delete(listener);
  }

  onReady(listener: ReadyListener): () => void {
    this.readyListeners.add(listener);
    return () => this.readyListeners.delete(listener);
  }

  ingest(event: TaskEvent): SessionRecord {
    if (!event.pluginId || !event.sessionId) {
      throw new Error("pluginId and sessionId are required");
    }
    if (event.type === "start") {
      return this.markStart(event);
    }
    if (event.type === "end") {
      const key = sessionKey(event.pluginId, event.sessionId);
      if (!this.running.has(key) && this.ready.has(key)) {
        return this.ready.get(key)!;
      }
      return this.markEnd(event);
    }
    throw new Error(`unsupported event type: ${String(event.type)}`);
  }

  snapshot(): DeskSnapshot {
    return {
      running: [...this.running.values()],
      ready: [...this.ready.values()],
      lastReady: this.lastReady,
    };
  }

  async focus(pluginId: string, sessionId: string): Promise<SessionRecord> {
    const key = sessionKey(pluginId, sessionId);
    const session = this.ready.get(key) ?? this.running.get(key);
    if (!session) {
      throw new Error(`session not found: ${key}`);
    }
    await this.switchTo(session);
    if (session.status === "ready") {
      this.ready.delete(key);
      if (this.lastReady?.key === key) {
        this.lastReady = this.ready.values().next().value ?? null;
      }
      this.emitChange();
    }
    return session;
  }

  async nextReady(): Promise<SessionRecord | null> {
    const next = this.ready.values().next().value;
    if (!next) {
      return null;
    }
    await this.switchTo(next);
    this.ready.delete(next.key);
    if (this.lastReady?.key === next.key) {
      this.lastReady = this.ready.values().next().value ?? null;
    }
    this.emitChange();
    return next;
  }

  private markStart(event: TaskEvent): SessionRecord {
    const key = sessionKey(event.pluginId, event.sessionId);
    const previous = this.running.get(key) ?? this.ready.get(key);
    this.ready.delete(key);
    const record: SessionRecord = {
      key,
      pluginId: event.pluginId,
      sessionId: event.sessionId,
      title: event.title?.trim() || previous?.title || event.sessionId,
      startedAt: event.timestamp ?? Date.now(),
      status: "running",
    };
    this.running.set(key, record);
    if (this.lastReady?.key === key) {
      this.lastReady = this.ready.values().next().value ?? null;
    }
    this.emitChange();
    return record;
  }

  private markEnd(event: TaskEvent): SessionRecord {
    const key = sessionKey(event.pluginId, event.sessionId);
    const previous = this.running.get(key) ?? this.ready.get(key);
    this.running.delete(key);
    const record: SessionRecord = {
      key,
      pluginId: event.pluginId,
      sessionId: event.sessionId,
      title: event.title?.trim() || previous?.title || event.sessionId,
      startedAt: previous?.startedAt ?? event.timestamp ?? Date.now(),
      endedAt: event.timestamp ?? Date.now(),
      status: "ready",
    };
    this.ready.delete(key);
    this.ready.set(key, record);
    this.lastReady = record;
    this.emitChange();
    const notice: ReadyNotice = {
      session: record,
      message: `${record.title} 已完成，等待处理`,
    };
    for (const listener of this.readyListeners) {
      listener(notice);
    }
    return record;
  }

  private async switchTo(session: SessionRecord): Promise<void> {
    const plugin = this.plugins.get(session.pluginId);
    if (!plugin) {
      throw new Error(`plugin not registered: ${session.pluginId}`);
    }
    await plugin.switchSession(session.sessionId);
  }

  private emitChange(): void {
    const snapshot = this.snapshot();
    for (const listener of this.deskListeners) {
      listener(snapshot);
    }
  }
}
