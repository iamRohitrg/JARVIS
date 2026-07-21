# JARVIS — Setup Guide (Mac mini M4)

Everything runs locally. Budget ~15 minutes plus model download time.

## Step 1 — Install the toolchain

```bash
# Homebrew (skip if installed)
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# Node 20+ and Ollama
brew install node ollama
node -v   # should print v20 or newer
```

## Step 2 — Pull local models

The M4 (16 GB unified memory) comfortably runs 7–8B models at full speed and 11B vision models.

```bash
# Chat models — pick one or more
ollama pull llama3.1:8b        # excellent all-rounder (4.7 GB)
ollama pull qwen2.5:7b         # strong reasoning + code (4.7 GB)
ollama pull mistral:7b         # fast (4.1 GB)
ollama pull deepseek-r1:8b     # reasoning (5.2 GB)
ollama pull phi4               # 14B, if you have 24 GB+ RAM
ollama pull gemma2:9b          # Google (5.4 GB)

# Vision models — needed for image/screenshot analysis
ollama pull llama3.2-vision    # best quality (7.9 GB, 16 GB RAM min)
ollama pull llava:7b           # lighter option (4.7 GB)
```

Verify: `ollama list` and `curl http://localhost:11434/api/tags`.

> **LM Studio / llama.cpp instead of Ollama?** Both work — start their OpenAI-compatible
> server (LM Studio: Developer tab → Start Server, port 1234; llama.cpp:
> `llama-server -m model.gguf --port 8080`) and switch Provider in JARVIS Settings.

## Step 3 — Run JARVIS in development

```bash
cd jarvis
npm install
npm run dev:app
```

This compiles the Electron layer, starts Vite, and launches the app with DevTools.

## Step 4 — Build the real app (JARVIS.app + DMG)

```bash
npm run dist
open release/          # JARVIS-1.0.0-arm64.dmg
```

Drag JARVIS.app to /Applications. Done.

## Step 5 — macOS permissions

macOS will prompt on first use; you can also grant ahead of time in
**System Settings → Privacy & Security**:

| Permission | Needed for |
|---|---|
| Microphone | Voice input |
| Screen & System Audio Recording | Screenshot analysis |
| Accessibility | "Read selected text" automation |
| Automation → Notes / Reminders / Mail | Quick actions |

## Step 6 — First flight

1. Launch JARVIS — the status dot (top right panel) should be **green/online**.
2. The model selector auto-picks your first Ollama model. ◉ marks vision-capable models.
3. Type a message — the reply streams in from your local model.
4. Press the **●** mic button and speak. Enable **Auto-speak** in Settings for voice replies.
5. Drop a screenshot into the chat, or hit **⛶** to capture your screen.
6. Try a Quick Action ("New note") — notice the **Approve/Deny** gate showing the exact command.
7. Press **⌥ Space** anywhere in macOS to summon/hide JARVIS.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Status shows **offline** | `ollama serve` (or `brew services start ollama`), then ↻ Rescan |
| "No vision-capable model found" | `ollama pull llama3.2-vision`, then ↻ Rescan |
| Voice input does nothing | System Settings → Privacy → Microphone → enable JARVIS/Electron |
| Screenshot is black | Grant Screen Recording permission, restart JARVIS |
| Slow first reply | Model is loading into memory; subsequent replies are fast. Keep Ollama warm with `OLLAMA_KEEP_ALIVE=24h` |
| Vision replies slowly | Normal — vision models are heavier. Use `llava:7b` for speed |
| Notes/Reminders action fails | Approve the Automation permission prompt macOS shows on first run |

## Performance tips for the M4

- `ollama pull llama3.1:8b-instruct-q4_K_M` — q4 quants are the sweet spot for 16 GB.
- Set `OLLAMA_KEEP_ALIVE=24h` (in `~/.zshrc` or via `launchctl setenv`) so models stay resident.
- Keep one chat model + one vision model pulled; swapping models costs load time, not correctness.
- 24/32 GB machines can run `phi4`, `qwen2.5:14b`, or `deepseek-r1:14b` comfortably.

## Upgrading voice to local Whisper (optional, later)

`src/engines/voice.ts` isolates STT behind `startListening/stopListening`. To go fully local:
run [whisper.cpp](https://github.com/ggerganov/whisper.cpp) server mode and replace the Web
Speech implementation with a MediaRecorder → whisper.cpp HTTP call. The UI needs no changes.
