#!/bin/bash
# One-time dev fix: the stock Electron binary has no privacy usage-description
# strings, so macOS SILENTLY DENIES Calendar/Mail access instead of showing a
# permission prompt. This adds the strings to the dev Electron.app, re-signs
# it, and clears any silent denials already recorded — after which the real
# prompts appear. Re-run after `npm install` updates Electron.
set -e
APP="node_modules/electron/dist/Electron.app"
PLIST="$APP/Contents/Info.plist"
if [ ! -f "$PLIST" ]; then
  echo "Electron not found — run npm install first." >&2
  exit 1
fi

add() {
  /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$PLIST" 2>/dev/null ||
    /usr/libexec/PlistBuddy -c "Set :$1 $2" "$PLIST"
}

add NSCalendarsUsageDescription "JARVIS reads your calendar to brief you on today's meetings."
add NSCalendarsFullAccessUsageDescription "JARVIS reads your calendar to brief you on today's meetings."
add NSRemindersUsageDescription "JARVIS creates reminders you approve."
add NSAppleEventsUsageDescription "JARVIS automates Mail, Notes and Reminders with your approval."
add NSContactsUsageDescription "JARVIS looks up contacts you mention."

# Re-sign (ad-hoc) so the modified plist is accepted.
codesign --force --deep --sign - "$APP"

# Clear silent denials recorded before the fix, so the prompts can fire.
tccutil reset Calendar com.github.Electron 2>/dev/null || true
tccutil reset AppleEvents com.github.Electron 2>/dev/null || true

echo "✔ Done. Restart JARVIS (npm run dev:app), ask for today's update,"
echo "  and click Allow on the Calendar + Mail prompts."
