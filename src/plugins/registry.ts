import type { AgentPlugin, PluginRuntime } from "./types.ts";

export class PluginRegistry {
  private readonly plugins = new Map<string, AgentPlugin>();

  register(plugin: AgentPlugin): void {
    this.plugins.set(plugin.id, plugin);
  }

  get(pluginId: string): AgentPlugin | undefined {
    return this.plugins.get(pluginId);
  }

  list(): AgentPlugin[] {
    return [...this.plugins.values()];
  }

  async injectAll(runtime: PluginRuntime): Promise<void> {
    for (const plugin of this.plugins.values()) {
      await plugin.injectHooks(runtime);
    }
  }

  async retractAll(runtime: PluginRuntime): Promise<void> {
    for (const plugin of this.plugins.values()) {
      await plugin.retractHooks?.(runtime);
    }
  }
}
