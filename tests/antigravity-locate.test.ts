import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { locateAntigravity } from "../src/plugins/antigravity/locate.ts";

describe("Antigravity locate", () => {
  it("finds Antigravity.app and prepares the global hooks path", async () => {
    const home = await mkdtemp(join(tmpdir(), "antigravity-home-"));
    const appPath = join(home, "Antigravity.app");
    await mkdir(join(appPath, "Contents"), { recursive: true });
    await writeFile(
      join(appPath, "Contents", "Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key>
  <string>com.google.antigravity</string>
</dict></plist>
`,
    );

    const found = await locateAntigravity({
      home,
      appCandidates: [appPath],
      searchSpotlight: false,
    });

    expect(found?.appPath).toBe(appPath);
    expect(found?.hooksPath).toBe(join(home, ".gemini", "config", "hooks.json"));
    expect(found?.dataDir).toBe(join(home, ".gemini", "antigravity"));
  });

  it("returns null when neither the app nor the data directory exists", async () => {
    const home = await mkdtemp(join(tmpdir(), "antigravity-home-"));
    const found = await locateAntigravity({
      home,
      appCandidates: [join(home, "Missing.app")],
      searchSpotlight: false,
    });
    expect(found).toBeNull();
  });
});
