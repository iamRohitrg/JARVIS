# J A R V I S  X

A cinematic, local-first AI operating assistant for macOS — built for Apple Silicon (Mac mini M4).

The entire UI lives inside a real-time 3D scene: a plasma-shader AI core with glass atmosphere,
magnetic energy arcs and gyroscopic rings; a cinematic spring-physics camera that leans in when
JARVIS speaks and pulls back when it listens; a living background of procedural nebulae, an aurora
ribbon and a twinkling starfield; floating holographic panels that tilt toward your cursor; a
neural graph that visibly *grows* while the model reasons (no spinners, ever); a 96-bar voice
frequency ring driven by the live microphone; your Memory facts orbiting the core as a 3D knowledge
graph; 8 environment themes that recolor every shader, particle and pane; and fully synthesized
ambient sound design (energy hum + spatial UI cues, one toggle to silence).

Say **"Jarvis"** — the wake word flares the core and drops straight into listening.

![stack](https://img.shields.io/badge/Electron-React%2018-22d3ee) ![stack](https://img.shields.io/badge/Three.js-R3F-0ea5e9) ![stack](https://img.shields.io/badge/Ollama-local--first-38bdf8)

---

## What it does

| Capability | How |
|---|---|
| Conversational AI | Streaming chat against any local model (Ollama / LM Studio / llama.cpp), context memory, persona system prompt |
| Local models | Auto-detects installed models, model selector, live status indicator, per-provider URLs |
| Vision | Drag-drop images, one-click **screen capture analysis**, auto-routes to a vision model (LLaVA, Llama 3.2 Vision, Qwen-VL, MiniCPM-V…) |
| Voice | Push-to-talk STT (Web Speech), TTS replies with voice/rate control, auto-speak mode |
| macOS automation | Open apps, Spotlight file search, clipboard summarize, Apple Notes, Reminders, Mail drafts, safe shell — **every action previews the exact command and requires your Approve click** |
| Memory | Persistent "memory core" facts injected into every conversation, stored only on disk |
| Cloud fallback | Optional Anthropic API — off by default, local-only by default |
| Summon | ⌥ Space global hotkey from anywhere in macOS |

## Quick start (Mac mini M4)

```bash
# 1. Prerequisites
brew install node ollama

# 2. Pull models (pick any; these run great on M4)
ollama pull llama3.1:8b          # general chat
ollama pull qwen2.5:7b           # alternative
ollama pull llama3.2-vision      # vision (11B, needs 16 GB RAM)
#   or: ollama pull llava:7b     # lighter vision

# 3. Start the model server
ollama serve   # (usually already running as a service after install)

# 4. Run JARVIS
cd jarvis
npm install
npm run dev:app
```

Full instructions, packaging, and troubleshooting: see [SETUP.md](./SETUP.md).

## Architecture

```
jarvis/
├── electron/                  # native layer (main process)
│   ├── main.ts                # window, vibrancy, ⌥Space hotkey
│   ├── preload.ts             # typed, whitelisted IPC bridge
│   └── modules/
│       ├── automation.ts      # macOS automation — plan/approve/execute
│       ├── screenshot.ts      # screen capture for vision
│       ├── clipboard.ts       # clipboard read/write
│       ├── files.ts           # Spotlight search, safe file reading
│       ├── memoryStore.ts     # persistent memory (local JSON)
│       └── settingsStore.ts   # persistent settings
└── src/                       # renderer (React + Three.js)
    ├── engines/
    │   ├── ai.ts              # streaming clients: Ollama, LM Studio, llama.cpp, Anthropic
    │   ├── vision.ts          # vision-model routing + image prep
    │   └── voice.ts           # STT + TTS (Whisper-swappable contract)
    ├── components/
    │   ├── Orb.tsx            # animated 3D core (React Three Fiber)
    │   ├── ChatPanel.tsx      # streaming chat + attachments + voice
    │   ├── VisionPanel.tsx    # upload / screenshot / analysis presets
    │   ├── ModelSelector.tsx  # provider + model picker + status
    │   ├── SystemStatus.tsx   # live capability readout
    │   ├── QuickActions.tsx   # one-tap automations
    │   ├── MemoryPanel.tsx    # memory core editor
    │   ├── SettingsPanel.tsx  # all configuration
    │   └── ApprovalModal.tsx  # the safety gate
    ├── store.ts               # zustand — wires everything together
    └── types.ts               # shared contracts
```

## Safety model

1. The renderer can only request **whitelisted** actions — never raw shell strings via IPC.
2. Every automation returns a **plan**: human description + the exact command. Nothing runs yet.
3. Execution needs a second IPC call that the UI only makes after you click **Approve**.
4. Destructive commands (`rm`, `sudo`, `shutdown`, `kill`, …) are rejected outright, even after approval.
5. Plans expire after 2 minutes. File reads are capped at 1 MB and scoped to your home directory.
6. Everything — chat history, memory, settings, images — stays on your Mac unless you explicitly enable cloud fallback.

## License

MIT — build your own Iron Man setup.
