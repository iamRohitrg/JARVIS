/**
 * JARVIS X — holographic command center layout.
 *
 * The 3D scene fills the viewport; every DOM element floats above it as a
 * glass hologram with depth, cursor-tilt and spring transitions.
 *
 *      ┌────────────────────────────────────────────────┐
 *      │            (transparent titlebar)              │
 *      │  ┌──────────┐        ✦            ┌──────────┐ │
 *      │  │ telemetry│      AI CORE        │  module  │ │
 *      │  │ modules  │   (3D, behind)      │  panel   │ │
 *      │  │ actions  │                     │          │ │
 *      │  └──────────┘                     └──────────┘ │
 *      │              ◈  ◎  ◇  ⚙   dock                 │
 *      └────────────────────────────────────────────────┘
 */
import { useEffect, useRef, useState } from "react";
import { useJarvis } from "./store";
import JarvisScene, { pointer } from "./scene/JarvisScene";
import { VoicePoweredOrb } from "./components/ui/voice-powered-orb";
import { accentHueShift } from "./theme";
import ChatPanel from "./components/ChatPanel";
import VisionPanel from "./components/VisionPanel";
import MemoryPanel from "./components/MemoryPanel";
import SettingsPanel from "./components/SettingsPanel";
import ModelSelector from "./components/ModelSelector";
import SystemStatus from "./components/SystemStatus";
import QuickActions from "./components/QuickActions";
import ApprovalModal from "./components/ApprovalModal";
import LiveVisionDock from "./components/CameraModal";
import MiniHUD from "./components/MiniHUD";
import IslandHUD from "./components/IslandHUD";

function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="absolute left-5 text-[9px] text-jarvis-muted uppercase tracking-[0.25em] tabular-nums">
      {now.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} ·{" "}
      {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
    </span>
  );
}

const NAV: { id: "chat" | "vision" | "memory" | "settings"; icon: string; label: string }[] = [
  { id: "chat", icon: "◈", label: "Converse" },
  { id: "vision", icon: "◎", label: "Vision" },
  { id: "memory", icon: "◇", label: "Memory" },
  { id: "settings", icon: "⚙", label: "System" },
];

export default function App() {
  const activePanel = useJarvis((s) => s.activePanel);
  const status = useJarvis((s) => s.status);
  const listening = useJarvis((s) => s.listening);
  const speaking = useJarvis((s) => s.speaking);
  const wakeFlare = useJarvis((s) => s.wakeFlare);
  const coreStyle = useJarvis((s) => s.settings.coreStyle);
  const themeId = useJarvis((s) => s.settings.theme);
  const quality = useJarvis((s) => s.settings.quality);
  const model = useJarvis((s) => s.settings.model);
  const uiMode = useJarvis((s) => s.uiMode);
  const { init, setActivePanel, setUiMode, captureScreen, toggleListening } = useJarvis();
  const cursorLight = useRef<HTMLDivElement>(null);

  useEffect(() => {
    init();
    // rAF-throttled: style writes happen at most once per frame, not per event
    let raf = 0;
    let lastX = 0;
    let lastY = 0;
    const apply = () => {
      raf = 0;
      const nx = (lastX / window.innerWidth) * 2 - 1;
      const ny = -((lastY / window.innerHeight) * 2 - 1);
      pointer.x = nx;
      pointer.y = ny;
      document.documentElement.style.setProperty("--px", nx.toFixed(3));
      document.documentElement.style.setProperty("--py", ny.toFixed(3));
      if (cursorLight.current) {
        cursorLight.current.style.transform = `translate(${lastX - 300}px, ${lastY - 300}px)`;
      }
    };
    const onMove = (e: MouseEvent) => {
      lastX = e.clientX;
      lastY = e.clientY;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // compact HUD mode — the heavy scene unmounts entirely
  if (uiMode === "mini") {
    return (
      <>
        <MiniHUD />
        <ApprovalModal />
      </>
    );
  }

  // always-active island — a Dynamic-Island pill floating above every app
  if (uiMode === "island") {
    return (
      <>
        <IslandHUD />
        <ApprovalModal />
      </>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden boot-fade" style={{ background: "var(--bg)" }}>
      {/* the living 3D world */}
      <JarvisScene />

      {/* voice-powered orb core (shadcn/ogl) — reacts to your voice while listening */}
      {coreStyle === "orb" && (
        <div
          className={`orb-stage ${listening || wakeFlare ? "orb-stage-live" : ""} ${
            status === "thinking" ? "orb-stage-think" : ""
          } ${speaking ? "orb-stage-speak" : ""}`}
        >
          <VoicePoweredOrb
            hue={accentHueShift(themeId)}
            enableVoiceControl={listening}
            speaking={speaking}
            voiceSensitivity={1.6}
            maxRotationSpeed={1.4}
            maxHoverIntensity={0.9}
          />
        </div>
      )}

      {/* cursor light — a soft photon following the hand (High quality only) */}
      {quality === "high" && <div ref={cursorLight} className="cursor-light" />}

      {/* cinematic film grain */}
      <div className="grain" />

      {/* titlebar */}
      <div className="drag-region absolute top-0 inset-x-0 h-11 z-30 flex items-center justify-center">
        <Clock />
        <span className="text-[11px] uppercase tracking-[0.6em] text-jarvis-dim opacity-80">
          J A R V I S
        </span>
        <span className="absolute right-[84px] flex items-center gap-3 text-[9px] text-jarvis-muted uppercase tracking-[0.25em]">
          {model && <span className="normal-case tracking-wide opacity-70">{model}</span>}
          <span className="flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                status === "offline"
                  ? "bg-red-500"
                  : status === "thinking"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-emerald-400"
              }`}
            />
            {status === "thinking" ? "reasoning" : status}
          </span>
        </span>
        <button
          onClick={() => setUiMode("island")}
          title='Always-active island (or say "Jarvis, island mode")'
          className="absolute right-11 w-7 h-7 rounded-lg text-jarvis-muted hover:text-jarvis-cyan text-sm"
        >
          ▬
        </button>
        <button
          onClick={() => setUiMode("mini")}
          title='Compact mode (or say "Jarvis, minimize")'
          className="absolute right-4 w-7 h-7 rounded-lg text-jarvis-muted hover:text-jarvis-cyan text-sm"
        >
          ◱
        </button>
      </div>

      {/* left telemetry column */}
      <aside className="holo holo-left absolute left-5 top-14 bottom-28 w-60 z-20 flex flex-col gap-3 overflow-y-auto pr-1">
        <ModelSelector />
        <SystemStatus />
        <QuickActions />
      </aside>

      {/* main module — flies in when switching */}
      <main
        key={activePanel}
        className="holo holo-right module-fly absolute right-5 top-14 bottom-28 z-20 w-[46vw] max-w-[680px] min-w-[420px]"
      >
        <div className="glass h-full overflow-hidden">
          {activePanel === "chat" && <ChatPanel />}
          {activePanel === "vision" && <VisionPanel />}
          {activePanel === "memory" && <MemoryPanel />}
          {activePanel === "settings" && <SettingsPanel />}
        </div>
      </main>

      {/* dock */}
      <nav className="absolute bottom-6 inset-x-0 z-30 flex justify-center pointer-events-none">
        <div className="dock pointer-events-auto">
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => setActivePanel(n.id)}
              className={`dock-btn ${activePanel === n.id ? "dock-btn-active" : ""}`}
              title={n.label}
            >
              <span className="text-lg leading-none">{n.icon}</span>
              <span className="dock-label">{n.label}</span>
            </button>
          ))}
          <div className="w-px h-8 mx-1" style={{ background: "var(--accent-30)" }} />
          <button
            onClick={toggleListening}
            className={`dock-btn ${listening ? "dock-btn-live" : ""}`}
            title="Voice"
          >
            <span className="text-lg leading-none">●</span>
            <span className="dock-label">{listening ? "Listening" : "Voice"}</span>
          </button>
          <button onClick={captureScreen} className="dock-btn" title="Analyze screen">
            <span className="text-lg leading-none">⛶</span>
            <span className="dock-label">Screen</span>
          </button>
        </div>
      </nav>

      <ApprovalModal />
      <LiveVisionDock />
    </div>
  );
}
