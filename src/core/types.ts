export type TaskEventType = "start" | "end";

export interface TaskEvent {
  type: TaskEventType;
  pluginId: string;
  sessionId: string;
  title?: string;
  status?: string;
  timestamp?: number;
}

export interface SessionRecord {
  key: string;
  pluginId: string;
  sessionId: string;
  title: string;
  startedAt: number;
  endedAt?: number;
  status: "running" | "ready";
}

export interface DeskSnapshot {
  running: SessionRecord[];
  ready: SessionRecord[];
  lastReady: SessionRecord | null;
}

export interface ReadyNotice {
  session: SessionRecord;
  message: string;
}

export function sessionKey(pluginId: string, sessionId: string): string {
  return `${pluginId}:${sessionId}`;
}
