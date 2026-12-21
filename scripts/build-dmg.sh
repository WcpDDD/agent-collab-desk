#!/bin/zsh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist"
APP_NAME="Agent Collab Desk"
APP="$DIST/$APP_NAME.app"
STAGE="$DIST/dmg-stage"
DMG="$DIST/agent-collab-desk.dmg"
NODE_BIN="${AGENT_COLLAB_NODE:-$(command -v node)}"

cd "$ROOT"

rm -rf "$APP" "$STAGE" "$DMG"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/overlay" "$STAGE"

npx esbuild src/app.ts \
  --bundle \
  --platform=node \
  --format=esm \
  --outfile="$APP/Contents/Resources/app.mjs"

cp "$ROOT/src/plugins/cursor/hook-client.mjs" "$APP/Contents/Resources/hook-client.mjs"
cp "$ROOT/overlay/"* "$APP/Contents/Resources/overlay/"
cp "$NODE_BIN" "$APP/Contents/Resources/node"
chmod +x "$APP/Contents/Resources/node" "$APP/Contents/Resources/hook-client.mjs"

swiftc -O -o "$APP/Contents/MacOS/PetOverlay" "$ROOT/macos/PetOverlay.swift" \
  -framework Cocoa -framework Carbon -framework UserNotifications
swiftc -O -parse-as-library -o "$APP/Contents/MacOS/AntigravityFocus" "$ROOT/macos/AntigravityFocus.swift" \
  -framework Cocoa -framework ApplicationServices
swiftc -O -o "$APP/Contents/MacOS/AgentCollabDesk" "$ROOT/macos/AppMain.swift" \
  -framework Cocoa -framework UserNotifications

cp "$ROOT/macos/Info.plist" "$APP/Contents/Info.plist"
chmod +x "$APP/Contents/MacOS/AgentCollabDesk" "$APP/Contents/MacOS/PetOverlay" "$APP/Contents/MacOS/AntigravityFocus"

codesign --force --deep --sign - "$APP"

cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "$APP_NAME" -srcfolder "$STAGE" -ov -format UDZO "$DMG"

echo "DMG ready: $DMG"
