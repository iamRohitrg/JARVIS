/**
 * Mini HUD — the compact always-on-top JARVIS that floats at the screen edge.
 * Wake word stays live ("Jarvis… analyze my screen"), replies are spoken and
 * previewed here. The heavy 3D scene is unmounted in this mode.
 */
import { useJarvis } from "@/store";

export default function MiniHUD() {
  const status = useJarvis((s) => s.status);
  const listening = useJarvis((s) => s.listening);
  const speaking = useJarvis((s) => s.speaking);
  const interim = useJarvis((s) => s.interimTranscript);
  const messages = useJarvis((s) => s.messages);
  const { setUiMode, toggleListening, sendMessage, captureScreen } = useJarvis();

  const lastReply = [...messages].reverse().find((m) => m.role === "assistant");
  const stateLabel = listening
    ? "listening…"
    : speaking
      ? "speaking"
      : status === "thinking"
        ? "reasoning"
        : status === "offline"
          ? "offline"
          : "standing by";

  const analyzeScreen = () => {
    captureScreen().then(() => {
      if (useJarvis.getState().pendingImages.length) {
        sendMessage(
          "This is a screenshot of my screen. Analyze it: what's visible, and if there's an error or problem, diagnose it.",
        );
      }
    });
  };

  return (
    <div className="h-screen w-screen overflow-hidden p-2" style={{ background: "transparent" }}>
      <div className="glass h-full flex flex-col drag-region">
        {/* header row */}
        <div className="flex items-center gap-2.5 px-3.5 pt-3">
          {/* pulsing core */}
          <div className="relative w-8 h-8 shrink-0">
            <div
              className={`absolute inset-0 rounded-full ${listening || speaking || status === "thinking" ? "animate-ping" : ""}`}
              style={{ background: "rgb(var(--accent-rgb) / 0.25)" }}
            />
            <div
              className="absolute inset-1.5 rounded-full"
              style={{
                background: `radial-gradient(circle at 35% 35%, rgb(var(--accent-light-rgb)), var(--accent))`,
                boxShadow: "0 0 16px rgb(var(--accent-rgb) / 0.8)",
              }}
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] uppercase tracking-[0.4em] text-jarvis-dim">Jarvis</div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-jarvis-muted">
              {stateLabel}
            </div>
          </div>
          <button
            onClick={() => setUiMode("full")}
            title="Expand"
            className="w-7 h-7 rounded-lg glass-inset text-jarvis-dim hover:text-jarvis-cyan text-xs"
          >
            ⤢
          </button>
        </div>

        {/* last reply preview / live transcript */}
        <div className="flex-1 min-h-0 px-3.5 py-2 overflow-hidden">
          {interim ? (
            <p className="text-[11.5px] italic text-jarvis-dim line-clamp-3">{interim}</p>
          ) : lastReply?.content ? (
            <p className="text-[11.5px] text-jarvis-text/85 leading-relaxed line-clamp-3 selectable">
              {lastReply.content.replace(/[#*`>]/g, "").slice(0, 220)}
            </p>
          ) : (
            <p className="text-[11px] text-jarvis-muted">
              Say “Jarvis” — try “analyze my screen”, “open calculator”, or ask anything.
            </p>
          )}
        </div>

        {/* actions */}
        <div className="flex items-center gap-1.5 px-3 pb-3">
          <button
            onClick={toggleListening}
            className={`flex-1 h-8 rounded-xl text-[9px] uppercase tracking-[0.2em] transition-all ${
              listening
                ? "bg-cyan-500/25 text-white shadow-glow"
                : "glass-inset text-jarvis-dim hover:text-jarvis-cyan"
            }`}
          >
            ● {listening ? "Listening" : "Voice"}
          </button>
          <button
            onClick={analyzeScreen}
            className="flex-1 h-8 rounded-xl glass-inset text-[9px] uppercase tracking-[0.2em] text-jarvis-dim hover:text-jarvis-cyan transition-all"
          >
            ⛶ Screen
          </button>
        </div>
      </div>
    </div>
  );
}
