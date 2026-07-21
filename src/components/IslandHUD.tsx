/**
 * Island HUD — a Dynamic-Island-style pill pinned to the top of the screen.
 *
 * Always-active mode: the pill floats above every app (fullscreen video, all
 * Spaces) while the wake word stays live. Idle, it's a slim black capsule with
 * a breathing core. It morphs open when JARVIS hears the wake word, listens,
 * reasons, speaks, or has a fresh reply — then melts back to the capsule.
 * Hovering also expands it, revealing quick actions.
 *
 * The Electron window is resized to match via windowCtl.setIslandSize, so the
 * pill never occludes more of the screen than it's showing.
 */
import { useEffect, useRef, useState } from "react";
import { useJarvis } from "@/store";

/** window sizes (pill + breathing room for the glow) */
const COLLAPSED = { w: 300, h: 64 };
const EXPANDED = { w: 520, h: 200 };
/** how long a fresh reply keeps the island open (ms) */
const REPLY_LINGER_MS = 7000;

export default function IslandHUD() {
  const status = useJarvis((s) => s.status);
  const listening = useJarvis((s) => s.listening);
  const speaking = useJarvis((s) => s.speaking);
  const wakeFlare = useJarvis((s) => s.wakeFlare);
  const interim = useJarvis((s) => s.interimTranscript);
  const messages = useJarvis((s) => s.messages);
  const { setUiMode, toggleListening, sendMessage, captureScreen } = useJarvis();

  const [hovered, setHovered] = useState(false);
  const [replyFlash, setReplyFlash] = useState(false);

  const lastReply = [...messages].reverse().find((m) => m.role === "assistant");

  // a fresh assistant reply holds the island open briefly, then it collapses
  const lastReplyId = lastReply?.id;
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenReply = useRef<string | undefined>(lastReplyId);
  useEffect(() => {
    if (!lastReplyId || lastReplyId === seenReply.current) return;
    seenReply.current = lastReplyId;
    setReplyFlash(true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setReplyFlash(false), REPLY_LINGER_MS);
  }, [lastReplyId]);

  const busy = listening || speaking || status === "thinking" || wakeFlare || !!interim;
  const expanded = busy || replyFlash || hovered;

  // keep the native window snapped to the pill's current size
  useEffect(() => {
    const s = expanded ? EXPANDED : COLLAPSED;
    void window.jarvis?.windowCtl.setIslandSize(s.w, s.h);
  }, [expanded]);

  const stateLabel = listening
    ? "listening…"
    : status === "thinking"
      ? "reasoning"
      : speaking
        ? "speaking"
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
    <div
      className="h-screen w-screen overflow-hidden flex justify-center items-start"
      style={{ background: "transparent" }}
    >
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className="drag-region overflow-hidden"
        style={{
          marginTop: 4,
          width: expanded ? EXPANDED.w - 40 : 210,
          height: expanded ? EXPANDED.h - 26 : 40,
          borderRadius: expanded ? 24 : 22,
          background: "rgba(4, 8, 14, 0.92)",
          border: "1px solid rgb(var(--accent-rgb) / 0.35)",
          boxShadow: busy
            ? "0 4px 28px rgb(var(--accent-rgb) / 0.45), inset 0 0 18px rgb(var(--accent-rgb) / 0.08)"
            : "0 4px 18px rgba(0,0,0,0.55)",
          backdropFilter: "blur(16px)",
          transition:
            "width .35s cubic-bezier(.34,1.3,.5,1), height .35s cubic-bezier(.34,1.3,.5,1), border-radius .35s, box-shadow .4s",
        }}
      >
        {/* header row — always visible */}
        <div className="flex items-center gap-2.5 px-4" style={{ height: 40 }}>
          {/* breathing core */}
          <div className="relative w-5 h-5 shrink-0">
            <div
              className={`absolute inset-0 rounded-full ${busy ? "animate-ping" : ""}`}
              style={{ background: "rgb(var(--accent-rgb) / 0.3)" }}
            />
            <div
              className={`absolute inset-1 rounded-full ${!busy ? "animate-pulse" : ""}`}
              style={{
                background:
                  "radial-gradient(circle at 35% 35%, rgb(var(--accent-light-rgb)), var(--accent))",
                boxShadow: "0 0 12px rgb(var(--accent-rgb) / 0.9)",
              }}
            />
          </div>
          <span className="text-[10px] uppercase tracking-[0.45em] text-jarvis-text/90 shrink-0">
            Jarvis
          </span>
          <span className="text-[9px] uppercase tracking-[0.2em] text-jarvis-muted truncate flex-1">
            {stateLabel}
          </span>

          {/* voice bars while listening / speaking */}
          {(listening || speaking) && (
            <div className="flex items-end gap-[3px] h-4 shrink-0">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className="w-[3px] rounded-full"
                  style={{
                    background: "var(--accent)",
                    height: "100%",
                    animation: `island-bar 0.${6 + i * 2}s ease-in-out infinite alternate`,
                  }}
                />
              ))}
            </div>
          )}

          {/* quick actions — revealed when expanded */}
          {expanded && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={toggleListening}
                title={listening ? "Stop listening" : "Voice"}
                className={`w-7 h-7 rounded-full text-xs transition-all ${
                  listening
                    ? "bg-cyan-500/30 text-white"
                    : "glass-inset text-jarvis-dim hover:text-jarvis-cyan"
                }`}
              >
                ●
              </button>
              <button
                onClick={analyzeScreen}
                title="Analyze screen"
                className="w-7 h-7 rounded-full glass-inset text-jarvis-dim hover:text-jarvis-cyan text-xs"
              >
                ⛶
              </button>
              <button
                onClick={() => setUiMode("full")}
                title="Open JARVIS"
                className="w-7 h-7 rounded-full glass-inset text-jarvis-dim hover:text-jarvis-cyan text-xs"
              >
                ⤢
              </button>
            </div>
          )}
        </div>

        {/* body — live transcript / reply preview */}
        {expanded && (
          <div className="px-4 pb-3 pt-1 overflow-hidden" style={{ height: EXPANDED.h - 26 - 44 }}>
            {interim ? (
              <p className="text-[12px] italic text-jarvis-dim line-clamp-4 leading-relaxed">
                “{interim}”
              </p>
            ) : lastReply?.content ? (
              <p className="text-[12px] text-jarvis-text/85 leading-relaxed line-clamp-4 selectable">
                {lastReply.content.replace(/[#*`>]/g, "").slice(0, 320)}
              </p>
            ) : (
              <p className="text-[11px] text-jarvis-muted leading-relaxed">
                Say “Jarvis” anytime — I'm always listening. Try “analyze my screen”, “what's the
                weather”, or “play some music”.
              </p>
            )}
          </div>
        )}
      </div>

      <style>{`
        @keyframes island-bar {
          from { transform: scaleY(0.25); }
          to   { transform: scaleY(1); }
        }
      `}</style>
    </div>
  );
}
