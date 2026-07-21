/** Memory panel — persistent facts JARVIS injects into every conversation. */
import { useState } from "react";
import { useJarvis } from "@/store";
import PanelHeader from "./PanelHeader";

function fmtSession(msgs: { timestamp: number }[]) {
  const d = new Date(msgs[0]?.timestamp ?? Date.now());
  return d.toLocaleString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function MemoryPanel() {
  const facts = useJarvis((s) => s.memoryFacts);
  const history = useJarvis((s) => s.history);
  const { addMemoryFact, removeMemoryFact, clearMemory, clearHistory } = useJarvis();
  const [draft, setDraft] = useState("");
  const [openSession, setOpenSession] = useState<number | null>(null);

  return (
    <div className="flex flex-col h-full">
      <PanelHeader
        icon="◇"
        title="Memory Core"
        subtitle="Facts orbit the core in 3D and shape every reply — stored only on this Mac."
      />
      <div className="flex flex-col flex-1 min-h-0 gap-3 px-5 pb-5">

      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              addMemoryFact(draft);
              setDraft("");
            }
          }}
          placeholder="e.g. I prefer TypeScript. My timezone is IST."
          className="flex-1 glass-inset text-sm text-jarvis-text placeholder-jarvis-muted px-3 py-2.5 outline-none selectable"
        />
        <button
          onClick={() => {
            addMemoryFact(draft);
            setDraft("");
          }}
          className="glass-inset px-4 text-jarvis-cyan text-xs uppercase tracking-wider hover:shadow-glow"
        >
          Store
        </button>
      </div>

      <div className="flex-1 overflow-y-auto space-y-2 min-h-0">
        {facts.length === 0 && (
          <div className="text-center text-jarvis-muted text-xs pt-10">Memory core empty.</div>
        )}
        {facts.map((f) => (
          <div
            key={f.id}
            className="glass-inset flex items-start justify-between gap-3 px-3.5 py-2.5 animate-fade-up"
          >
            <div>
              <div className="text-[13px] text-jarvis-text/90 selectable">{f.text}</div>
              <div className="text-[10px] text-jarvis-muted mt-0.5">
                {new Date(f.createdAt).toLocaleString()}
              </div>
            </div>
            <button
              onClick={() => removeMemoryFact(f.id)}
              className="text-jarvis-muted hover:text-red-400 text-xs shrink-0"
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      {facts.length > 0 && (
        <button
          onClick={clearMemory}
          className="self-end text-[10px] uppercase tracking-wider text-jarvis-muted hover:text-red-400"
        >
          Wipe memory core
        </button>
      )}

      {/* -------- past conversations -------- */}
      <div className="shrink-0 pt-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted">
            Past conversations
          </span>
          {history.length > 0 && (
            <button
              onClick={clearHistory}
              className="text-[9px] uppercase tracking-wider text-jarvis-muted hover:text-red-400"
            >
              clear
            </button>
          )}
        </div>
        <div className="neon-line mt-2 mb-2" />
        <div className="space-y-1.5 max-h-[38%] overflow-y-auto">
          {history.length === 0 && (
            <div className="text-[11px] text-jarvis-muted py-2">
              No archived sessions yet — each launch starts fresh and the previous conversation
              lands here.
            </div>
          )}
          {[...history].reverse().map((session, ri) => {
            const idx = history.length - 1 - ri;
            const firstUser = session.find((m) => m.role === "user");
            const open = openSession === idx;
            return (
              <div key={idx} className="glass-inset overflow-hidden">
                <button
                  onClick={() => setOpenSession(open ? null : idx)}
                  className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-[12px] text-jarvis-text/85 truncate">
                      {firstUser?.content.slice(0, 70) || "(no messages)"}
                    </div>
                    <div className="text-[9px] text-jarvis-muted mt-0.5">
                      {fmtSession(session)} · {session.length} messages
                    </div>
                  </div>
                  <span className="text-jarvis-muted text-[10px] shrink-0">
                    {open ? "▲" : "▼"}
                  </span>
                </button>
                {open && (
                  <div className="px-3.5 pb-3 space-y-2 max-h-64 overflow-y-auto border-t border-white/5 pt-2">
                    {session.map((m) => (
                      <div key={m.id} className="text-[11.5px] leading-relaxed selectable">
                        <span
                          className={
                            m.role === "user" ? "text-jarvis-cyan/90" : "text-jarvis-dim"
                          }
                        >
                          {m.role === "user" ? "You" : "Jarvis"}:
                        </span>{" "}
                        <span className="text-jarvis-text/75">
                          {m.content.replace(/[#*`>]/g, "").slice(0, 400)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      </div>
    </div>
  );
}
