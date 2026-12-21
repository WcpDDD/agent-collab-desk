import { access, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

export const ANTIGRAVITY_BUNDLE_IDS = [
  "com.google.antigravity",
  "com.google.antigravity-ide",
];

export interface AntigravityInstall {
  appPath: string;
  userDir: string;
  hooksPath: string;
  dataDir: string;
  summariesDbPath: string;
}

export interface LocateAntigravityOptions {
  home?: string;
  appCandidates?: string[];
  searchSpotlight?: boolean;
}

export async function locateAntigravity(
  options: LocateAntigravityOptions = {},
): Promise<AntigravityInstall | null> {
  const home = options.home ?? homedir();
  const candidates = (
    options.appCandidates ?? [
      process.env.AGENT_COLLAB_ANTIGRAVITY_APP,
      "/Applications/Antigravity.app",
      join(home, "Applications", "Antigravity.app"),
      "/Applications/Antigravity IDE.app",
      join(home, "Applications", "Antigravity IDE.app"),
    ]
  ).filter((value): value is string => Boolean(value));

  if (options.appCandidates === undefined && options.searchSpotlight !== false) {
    candidates.push(...spotlightAntigravityApps());
  }

  const appPath = await firstExistingApp(candidates);
  const dataDir = defaultDataDir(home);
  const hasDataDir = await exists(dataDir);
  if (!appPath && !hasDataDir) return null;

  const userDir = join(home, ".gemini", "config");
  await mkdir(userDir, { recursive: true });
  return {
    appPath: appPath ?? "/Applications/Antigravity.app",
    userDir,
    hooksPath: join(userDir, "hooks.json"),
    dataDir,
    summariesDbPath: join(dataDir, "conversation_summaries.db"),
  };
}

export function defaultDataDir(home = homedir()): string {
  return join(home, ".gemini", "antigravity");
}

async function firstExistingApp(candidates: string[]): Promise<string | null> {
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (await isAntigravityApp(candidate)) return candidate;
  }
  return null;
}

async function isAntigravityApp(appPath: string): Promise<boolean> {
  if (!appPath.endsWith(".app")) return false;
  try {
    await access(join(appPath, "Contents", "Info.plist"));
  } catch {
    return false;
  }

  const bundleId = readBundleIdentifier(appPath);
  if (bundleId) return ANTIGRAVITY_BUNDLE_IDS.includes(bundleId);
  return appPath.endsWith("/Antigravity.app") || appPath.endsWith("/Antigravity IDE.app");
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

function spotlightAntigravityApps(): string[] {
  const queries = [
    ...ANTIGRAVITY_BUNDLE_IDS.map((id) => `kMDItemCFBundleIdentifier == '${id}'`),
    "kMDItemFSName == 'Antigravity.app'",
    "kMDItemFSName == 'Antigravity IDE.app'",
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

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
