#!/bin/bash
# Installs the JARVIS ears (Parakeet STT server) as a macOS login service.
# The model loads once at login and stays warm — when the JARVIS app opens,
# ears are ALREADY online, no waiting. Re-run this after updating
# parakeet_server.py to refresh the service's copy.
set -e

VENV="$HOME/.jarvis-venv"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# venv + parakeet-mlx (created/installed only if missing)
if [ ! -x "$VENV/bin/python3" ]; then
  echo "Creating venv at $VENV …"
  python3 -m venv "$VENV"
fi
if ! "$VENV/bin/python3" -c "import parakeet_mlx" 2>/dev/null; then
  echo "Installing parakeet-mlx …"
  "$VENV/bin/pip" install -U parakeet-mlx
fi

# stable copy of the server script (survives app moves/updates)
cp "$SCRIPT_DIR/parakeet_server.py" "$VENV/parakeet_server.py"

PLIST="$HOME/Library/LaunchAgents/com.rohit.jarvis.stt.plist"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.rohit.jarvis.stt</string>
  <key>ProgramArguments</key><array>
    <string>$VENV/bin/python3</string>
    <string>$VENV/parakeet_server.py</string>
    <string>8090</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>StandardOutPath</key><string>/tmp/jarvis-stt.log</string>
  <key>StandardErrorPath</key><string>/tmp/jarvis-stt.log</string>
</dict></plist>
EOF

launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"

echo "✔ Ears service installed and started (log: /tmp/jarvis-stt.log)."
echo "  Parakeet now loads at login — already warm whenever JARVIS opens."
echo "  Note: the 'Multilingual ears' toggle still works; the app swaps the"
echo "  engine when needed (the service returns at next login)."
