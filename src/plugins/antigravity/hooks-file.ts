import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export const HOOK_MARKER = "agent-collab-desk/hook-client";
export const HOOK_NAME = "agent-collab-desk";

export interface AntigravityHookHandler {
  type?: string;
  command: string;
  timeout?: number;
}

export interface AntigravityNamedHook {
  enabled?: boolean;
  PreInvocation?: AntigravityHookHandler[];
  Stop?: AntigravityHookHandler[];
  [event: string]: unknown;
}

export type AntigravityHooksFile = Record<string, AntigravityNamedHook>;

export async function readHooksFile(path: string): Promise<AntigravityHooksFile> {
  try {
    const raw = await readFile(path, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as AntigravityHooksFile;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

export async function writeHooksFile(path: string, data: AntigravityHooksFile): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export function upsertDeskHooks(
  file: AntigravityHooksFile,
  commands: { start: string; end: string },
): AntigravityHooksFile {
  const next: AntigravityHooksFile = { ...file };
  next[HOOK_NAME] = {
    enabled: true,
    PreInvocation: [{ type: "command", command: commands.start, timeout: 10 }],
    Stop: [{ type: "command", command: commands.end, timeout: 10 }],
  };
  return next;
}

export function removeDeskHooks(file: AntigravityHooksFile): AntigravityHooksFile {
  const next: AntigravityHooksFile = { ...file };
  delete next[HOOK_NAME];
  return next;
}
