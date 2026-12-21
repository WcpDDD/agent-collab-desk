export interface PluginRuntime {
  ingestUrl: string;
  hooksPath?: string;
}

export interface AgentPlugin {
  id: string;
  displayName: string;
  injectHooks(runtime: PluginRuntime): Promise<void>;
  retractHooks?(runtime: PluginRuntime): Promise<void>;
  switchSession(sessionId: string): Promise<void>;
}
