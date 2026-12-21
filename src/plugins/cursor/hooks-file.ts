import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export const HOOK_MARKER = "agent-collab-desk/hook-client";

export interface CursorHookEntry {
  command: string;
  [key: string]: unknown;
}

export interface CursorHooksFile {
  version: number;
  hooks: Record<string, CursorHookEntry[]>;
}

export function defaultHooksFile(): CursorHooksFile {
  return { version: 1, hooks: {} };
}

export async function readHooksFile(path: string): Promise<CursorHooksFile> {
  try {
    const raw = await readFile(path, "utf8");
    const parsed = JSON.parse(raw) as Partial<CursorHooksFile>;
    return {
      version: parsed.version ?? 1,
      hooks: parsed.hooks ?? {},
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return defaultHooksFile();
    }
    throw error;
  }
}

export async function writeHooksFile(path: string, data: CursorHooksFile): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export function isDeskHook(entry: CursorHookEntry): boolean {
  return typeof entry.command === "string" && entry.command.includes(HOOK_MARKER);
}

export function upsertDeskHooks(
  file: CursorHooksFile,
  commands: { start: string; end: string },
): CursorHooksFile {
  const next: CursorHooksFile = {
    version: file.version || 1,
    hooks: { ...file.hooks },
  };
  next.hooks.beforeSubmitPrompt = replaceDeskHook(next.hooks.beforeSubmitPrompt, commands.start);
  next.hooks.stop = replaceDeskHook(next.hooks.stop, commands.end);
  return next;
}

export function removeDeskHooks(file: CursorHooksFile): CursorHooksFile {
  const next: CursorHooksFile = {
    version: file.version || 1,
    hooks: { ...file.hooks },
  };
  for (const eventName of ["beforeSubmitPrompt", "stop"] as const) {
    const current = next.hooks[eventName] ?? [];
    const kept = current.filter((entry) => !isDeskHook(entry));
    if (kept.length === 0) {
      delete next.hooks[eventName];
    } else {
      next.hooks[eventName] = kept;
    }
  }
  return next;
}

function replaceDeskHook(entries: CursorHookEntry[] | undefined, command: string): CursorHookEntry[] {
  const kept = (entries ?? []).filter((entry) => !isDeskHook(entry));
  kept.push({ command });
  return kept;
}
