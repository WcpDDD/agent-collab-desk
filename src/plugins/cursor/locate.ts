import { access, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

export const CURSOR_BUNDLE_IDS = [
  "com.todesktop.230313mzl4w4u92",
  "com.cursor.Cursor",
];

export interface CursorInstall {
  appPath: string;
  userDir: string;
  hooksPath: string;
  supportDir: string;
}

export interface LocateCursorOptions {
  home?: string;
  appCandidates?: string[];
  searchSpotlight?: boolean;
}

export async function locateCursor(options: LocateCursorOptions = {}): Promise<CursorInstall | null> {
  const home = options.home ?? homedir();
  const candidates = (
    options.appCandidates ?? [
      process.env.AGENT_COLLAB_CURSOR_APP,
      "/Applications/Cursor.app",
      join(home, "Applications", "Cursor.app"),
    ]
  ).filter((value): value is string => Boolean(value));

  if (options.appCandidates === undefined && options.searchSpotlight !== false) {
    candidates.push(...spotlightCursorApps());
  }

  const appPath = await firstExistingApp(candidates);
  if (!appPath) return null;

  const userDir = join(home, ".cursor");
  await mkdir(userDir, { recursive: true });
  return {
    appPath,
    userDir,
    hooksPath: join(userDir, "hooks.json"),
    supportDir: join(home, "Library", "Application Support", "Cursor"),
  };
}

export async function ensureCursorInstall(options: LocateCursorOptions = {}): Promise<CursorInstall> {
  const found = await locateCursor(options);
  if (!found) {
    throw new Error("未找到 Cursor 应用");
  }
  return found;
}

async function firstExistingApp(candidates: string[]): Promise<string | null> {
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (await isCursorApp(candidate)) return candidate;
  }
  return null;
}

async function isCursorApp(appPath: string): Promise<boolean> {
  if (!appPath.endsWith(".app")) return false;
  try {
    await access(join(appPath, "Contents", "Info.plist"));
  } catch {
    return false;
  }

  const bundleId = readBundleIdentifier(appPath);
  if (bundleId) return CURSOR_BUNDLE_IDS.includes(bundleId);
  return appPath.endsWith("/Cursor.app");
}

function readBundleIdentifier(appPath: string): string | null {
  const result = spawnSync(
    "defaults",
    ["read", join(appPath, "Contents", "Info"), "CFBundleIdentifier"],
    { encoding: "utf8" },
  );
  if (result.status !== 0) return null;
  const value = result.stdout.trim();
  return value || null;
}

function spotlightCursorApps(): string[] {
  const queries = [
    ...CURSOR_BUNDLE_IDS.map((id) => `kMDItemCFBundleIdentifier == '${id}'`),
    "kMDItemFSName == 'Cursor.app'",
  ];
  const found: string[] = [];
  for (const query of queries) {
    const result = spawnSync("mdfind", [query], { encoding: "utf8" });
    if (result.status !== 0 || !result.stdout) continue;
    for (const line of result.stdout.split("\n")) {
      const path = line.trim();
      if (path.endsWith(".app")) found.push(path);
    }
  }
  return found;
}
