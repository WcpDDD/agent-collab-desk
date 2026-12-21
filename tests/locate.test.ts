import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { locateCursor } from "../src/plugins/cursor/locate.ts";

describe("Cursor locate", () => {
  it("finds Cursor.app and prepares the user hooks directory", async () => {
    const home = await mkdtemp(join(tmpdir(), "cursor-home-"));
    const appPath = join(home, "Cursor.app");
    await mkdir(join(appPath, "Contents"), { recursive: true });
    await writeFile(
      join(appPath, "Contents", "Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key>
  <string>com.todesktop.230313mzl4w4u92</string>
</dict></plist>
`,
    );

    const found = await locateCursor({
      home,
      appCandidates: [appPath],
      searchSpotlight: false,
    });

    expect(found?.appPath).toBe(appPath);
    expect(found?.hooksPath).toBe(join(home, ".cursor", "hooks.json"));
    expect(found?.userDir).toBe(join(home, ".cursor"));
  });

  it("returns null when Cursor.app is missing", async () => {
    const home = await mkdtemp(join(tmpdir(), "cursor-home-"));
    const found = await locateCursor({
      home,
      appCandidates: [join(home, "Missing.app")],
      searchSpotlight: false,
    });
    expect(found).toBeNull();
  });

  it("ignores an app bundle that is not Cursor", async () => {
    const home = await mkdtemp(join(tmpdir(), "cursor-home-"));
    const appPath = join(home, "Other.app");
    await mkdir(join(appPath, "Contents"), { recursive: true });
    await writeFile(
      join(appPath, "Contents", "Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key>
  <string>com.example.other</string>
</dict></plist>
`,
    );

    const found = await locateCursor({
      home,
      appCandidates: [appPath],
      searchSpotlight: false,
    });
    expect(found).toBeNull();
  });
});
