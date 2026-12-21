import type { AgentPlugin, PluginRuntime } from "./types.ts";

export class MockPlugin implements AgentPlugin {
  readonly id: string;
  readonly displayName: string;
  readonly switched: string[] = [];
  injected = false;

  constructor(id = "mock", displayName = "Mock Agent") {
    this.id = id;
    this.displayName = displayName;
  }

  async injectHooks(_runtime: PluginRuntime): Promise<void> {
    this.injected = true;
  }

  async retractHooks(_runtime: PluginRuntime): Promise<void> {
    this.injected = false;
  }

  async switchSession(sessionId: string): Promise<void> {
    this.switched.push(sessionId);
  }
}
