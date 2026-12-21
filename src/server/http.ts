import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CollabDesk } from "../core/desk.ts";
import type { TaskEvent } from "../core/types.ts";

const OVERLAY_DIR = process.env.AGENT_COLLAB_OVERLAY_DIR
  ?? fileURLToPath(new URL("../../overlay", import.meta.url));

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

export interface DeskServer {
  server: Server;
  port: number;
  url: string;
  close: () => Promise<void>;
}

export async function startDeskServer(desk: CollabDesk, port = 17321): Promise<DeskServer> {
  const clients = new Set<ServerResponse>();

  const broadcast = () => {
    const payload = `data: ${JSON.stringify(desk.snapshot())}\n\n`;
    for (const client of clients) {
      client.write(payload);
    }
  };

  desk.onChange(() => broadcast());
  desk.onReady((notice) => {
    const payload = `event: ready\ndata: ${JSON.stringify(notice)}\n\n`;
    for (const client of clients) {
      client.write(payload);
    }
  });

  const server = createServer(async (req, res) => {
    try {
      await handle(req, res, desk, clients);
    } catch (error) {
      sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });

  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  return {
    server,
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    close: () =>
      new Promise((resolve, reject) => {
        for (const client of clients) {
          client.end();
        }
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  desk: CollabDesk,
  clients: Set<ServerResponse>,
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");

  if (req.method === "GET" && url.pathname === "/v1/state") {
    sendJson(res, 200, desk.snapshot());
    return;
  }

  if (req.method === "GET" && url.pathname === "/v1/stream") {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.write(`data: ${JSON.stringify(desk.snapshot())}\n\n`);
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/events") {
    const body = (await readJson(req)) as TaskEvent;
    const session = desk.ingest(body);
    sendJson(res, 200, { ok: true, session });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/next") {
    const session = await desk.nextReady();
    sendJson(res, 200, { ok: true, session });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/focus") {
    const body = (await readJson(req)) as { pluginId?: string; sessionId?: string };
    if (!body.pluginId || !body.sessionId) {
      sendJson(res, 400, { error: "pluginId and sessionId are required" });
      return;
    }
    const session = await desk.focus(body.pluginId, body.sessionId);
    sendJson(res, 200, { ok: true, session });
    return;
  }

  if (req.method === "GET") {
    const relative = url.pathname === "/" ? "/index.html" : url.pathname;
    const filePath = join(OVERLAY_DIR, relative);
    if (!filePath.startsWith(OVERLAY_DIR)) {
      sendJson(res, 403, { error: "forbidden" });
      return;
    }
    try {
      const content = await readFile(filePath);
      res.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
      res.end(content);
      return;
    } catch {
      sendJson(res, 404, { error: "not found" });
      return;
    }
  }

  sendJson(res, 405, { error: "method not allowed" });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}
