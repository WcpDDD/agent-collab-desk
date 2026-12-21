import { CollabDesk } from "./core/desk.ts";
import { AntigravityPlugin } from "./plugins/antigravity/plugin.ts";
import { CursorPlugin } from "./plugins/cursor/plugin.ts";
import { MockPlugin } from "./plugins/mock-plugin.ts";
import { PluginRegistry } from "./plugins/registry.ts";
import { startDeskServer, type DeskServer } from "./server/http.ts";

export interface RuntimeOptions {
  port?: number;
  enableCursor?: boolean;
  enableAntigravity?: boolean;
  enableMock?: boolean;
  cursorHooksPath?: string;
  antigravityHooksPath?: string;
  antigravitySummariesDbPath?: string | null;
  keepHooksOnStop?: boolean;
}

export interface DeskRuntime {
  desk: CollabDesk;
  registry: PluginRegistry;
  server: DeskServer;
  stop: () => Promise<void>;
}

export async function startRuntime(options: RuntimeOptions = {}): Promise<DeskRuntime> {
  const desk = new CollabDesk();
  const registry = new PluginRegistry();
  const enableCursor = options.enableCursor ?? true;
  const enableAntigravity = options.enableAntigravity ?? true;
  const enableMock = options.enableMock ?? false;

  if (enableMock) {
    const mock = new MockPlugin();
    registry.register(mock);
    desk.registerPlugin(mock);
  }
  if (enableCursor) {
    const cursor = new CursorPlugin({ hooksPath: options.cursorHooksPath });
    registry.register(cursor);
    desk.registerPlugin(cursor);
  }
  if (enableAntigravity) {
    const antigravity = new AntigravityPlugin({
      hooksPath: options.antigravityHooksPath,
      summariesDbPath: options.antigravitySummariesDbPath,
    });
    registry.register(antigravity);
    desk.registerPlugin(antigravity);
  }

  const port = options.port ?? Number(process.env.AGENT_COLLAB_DESK_PORT ?? 17321);
  const server = await startDeskServer(desk, port);
  await registry.injectAll({
    ingestUrl: server.url,
    hooksPath: options.cursorHooksPath,
  });

  return {
    desk,
    registry,
    server,
    stop: async () => {
      if (!options.keepHooksOnStop) {
        await registry.retractAll({
          ingestUrl: server.url,
          hooksPath: options.cursorHooksPath,
        });
      }
      await server.close();
    },
  };
}
