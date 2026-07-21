/**
 * Conversation module — v2.
 * Hero greeting with suggestion chips, asymmetric message design
 * (JARVIS replies ride an energy rail, user messages float right as pills),
 * hover timestamps, fade-masked scroll, glowing composer.
 */
import { useEffect, useRef, useState } from "react";
import { useJarvis } from "@/store";
import Markdown from "./Markdown";
import VoiceWaveform from "./VoiceWaveform";

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return "Working late";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

const CHIPS: { label: string; prompt?: string; action?: "screen" | "voice" }[] = [
  { label: "⛶  Analyze my screen", action: "screen" },
  { label: "●  Talk to me", action: "voice" },
  { label: "Plan my day", prompt: "Help me plan my day. Ask me what's on my plate first." },
  { label: "Explain something", prompt: "I want you to explain a concept to me. Ask me what topic." },
  { label: "Review some code", prompt: "I'll paste some code — review it for bugs and improvements. Ask me for it." },
];

const fmtTime = (ts: number) =>
  new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export default function ChatPanel() {
  const messages = useJarvis((s) => s.messages);
  const status = useJarvis((s) => s.status);
  const pendingImages = useJarvis((s) => s.pendingImages);
  const interim = useJarvis((s) => s.interimTranscript);
  const listening = useJarvis((s) => s.listening);
  const speaking = useJarvis((s) => s.speaking);
  const toolTrail = useJarvis((s) => s.toolTrail);
  const {
    sendMessage,
    stopGeneration,
    clearChat,
    attachImage,
    removeImage,
    captureScreen,
    toggleListening,
    stopVoice,
    speakText,
  } = useJarvis();

  const [input, setInput] = useState("");
  const [focused, setFocused] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const fileRef = useRef<HTMLInputElement>(null);

  // Only auto-scroll when the user is already near the bottom — never yank
  // the view away while they're reading something above.
  useEffect(() => {
    if (nearBottom.current) {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    }
  }, [messages, interim]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    nearBottom.current = near;
    setShowJump((prev) => (prev === !near ? prev : !near));
  };

  const jumpToLatest = () => {
    nearBottom.current = true;
    setShowJump(false);
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  };

  const submit = () => {
    if (status === "thinking") return;
    sendMessage(input);
    setInput("");
  };

  const onFile = async (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/")) continue;
      const dataUrl = await new Promise<string>((res) => {
        const r = new FileReader();
        r.onload = () => res(r.result as string);
        r.readAsDataURL(f);
      });
      await attachImage(dataUrl);
    }
  };

  const chip = (c: (typeof CHIPS)[number]) => {
    if (c.action === "screen") captureScreen();
    else if (c.action === "voice") toggleListening();
    else if (c.prompt) sendMessage(c.prompt);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* message stream */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto px-5 pt-5 pb-2 space-y-5 min-h-0 scroll-fade relative"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onFile(e.dataTransfer.files);
        }}
      >
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center gap-6 animate-fade-up">
            <div>
              <div
                className="text-[26px] font-light tracking-wide text-jarvis-text"
                style={{ textShadow: "0 0 30px rgb(var(--accent-rgb) / 0.35)" }}
              >
                {greeting()}, Rohit.
              </div>
              <div className="text-[13px] text-jarvis-muted mt-2">
                All systems online. How can I help?
              </div>
            </div>
            <div className="flex flex-wrap justify-center gap-2 max-w-md">
              {CHIPS.map((c) => (
                <button key={c.label} onClick={() => chip(c)} className="chip">
                  {c.label}
                </button>
              ))}
            </div>
            <div className="text-[10px] uppercase tracking-[0.3em] text-jarvis-muted/60">
              say “jarvis” · press ⌥ space · drop an image
            </div>
          </div>
        )}

        {messages.map((m) =>
          m.role === "user" ? (
            /* ---- user: compact pill, right aligned ---- */
            <div key={m.id} className="animate-fade-up flex justify-end group">
              <div className="max-w-[78%]">
                {m.images?.map((img, i) => (
                  <img
                    key={i}
                    src={img}
                    alt=""
                    className="max-h-40 rounded-xl mb-1.5 ml-auto border border-jarvis-border shadow-panel"
                  />
                ))}
                {m.content && (
                  <div className="msg-user selectable">{m.content}</div>
                )}
                <div className="msg-meta text-right">{fmtTime(m.timestamp)}</div>
              </div>
            </div>
          ) : (
            /* ---- JARVIS: full width on an energy rail ---- */
            <div key={m.id} className="animate-fade-up group">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="msg-glyph">✦</span>
                <span className="text-[9px] uppercase tracking-[0.35em] text-jarvis-dim/80">
                  Jarvis
                </span>
                {m.streaming && <span className="neural-pulse scale-75"><span /><span /><span /><span /></span>}
              </div>
              <div className="msg-jarvis">
                {m.streaming && !m.content && toolTrail.length > 0 ? (
                  <div className="space-y-1">
                    {toolTrail.map((t, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 text-[11px] text-jarvis-dim animate-fade-up"
                      >
                        <span className="text-jarvis-cyan">▸</span>
                        {t}
                        {i === toolTrail.length - 1 && (
                          <span className="neural-pulse scale-[0.6]">
                            <span /><span /><span /><span />
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : m.streaming && !m.content ? (
                  <span className="shimmer-text text-[12px] tracking-wide">
                    forming response…
                  </span>
                ) : m.streaming ? (
                  /* plain text while streaming — markdown parsing per frame froze the UI */
                  <div className="caret whitespace-pre-wrap selectable text-[13.5px] text-jarvis-text/90 leading-relaxed">
                    {m.content}
                  </div>
                ) : (
                  <Markdown text={m.content} />
                )}
                {!m.streaming && m.content && (
                  <div className="flex items-center gap-3 mt-2 opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                    <button
                      onClick={() => navigator.clipboard.writeText(m.content)}
                      className="msg-action"
                    >
                      ⧉ copy
                    </button>
                    <button onClick={() => speakText(m.content)} className="msg-action">
                      ◉ speak
                    </button>
                    <span className="msg-meta !mt-0 ml-auto">{fmtTime(m.timestamp)}</span>
                  </div>
                )}
              </div>
            </div>
          ),
        )}

        {interim && (
          <div className="flex justify-end">
            <div className="msg-user !border-dashed !bg-transparent italic text-jarvis-dim">
              {interim}
            </div>
          </div>
        )}
      </div>

      {/* jump to latest */}
      {showJump && (
        <div className="relative">
          <button onClick={jumpToLatest} className="jump-btn" title="Jump to latest">
            ↓ latest
          </button>
        </div>
      )}

      {/* pending attachments */}
      {pendingImages.length > 0 && (
        <div className="flex gap-2 px-5 pb-2 shrink-0">
          {pendingImages.map((img, i) => (
            <div key={i} className="relative group animate-fade-up">
              <img
                src={img}
                className="h-14 w-14 object-cover rounded-xl border border-jarvis-border"
              />
              <button
                onClick={() => removeImage(i)}
                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-500/80 text-white text-[9px] leading-4 opacity-0 group-hover:opacity-100 transition-opacity"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {/* voice indicator */}
      {(listening || speaking) && (
        <div className="px-6 pb-2 flex items-center gap-3 shrink-0">
          <VoiceWaveform active bars={26} />
          <span className="text-[10px] uppercase tracking-[0.35em]" style={{ color: "var(--accent)" }}>
            {listening ? "listening" : "speaking"}
          </span>
          {speaking && (
            <button onClick={stopVoice} className="msg-action !text-red-400/80">
              stop
            </button>
          )}
        </div>
      )}

      {/* composer */}
      <div className="px-4 pb-4 shrink-0">
        <div className={`composer ${focused ? "composer-focus" : ""}`}>
          <button title="Attach image" onClick={() => fileRef.current?.click()} className="tool-btn">
            ⌲
          </button>
          <button title="Analyze my screen" onClick={captureScreen} className="tool-btn">
            ⛶
          </button>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            placeholder="Ask anything…"
            className="flex-1 bg-transparent resize-none outline-none text-[13.5px] text-jarvis-text placeholder-jarvis-muted px-2 py-2.5 max-h-32 selectable"
          />
          <button
            title="Voice input"
            onClick={toggleListening}
            className={`tool-btn ${listening ? "tool-btn-live" : ""}`}
          >
            ●
          </button>
          {status === "thinking" ? (
            <button onClick={stopGeneration} className="send-btn !border-red-400/30 !text-red-300">
              Stop
            </button>
          ) : (
            <button onClick={submit} className="send-btn">
              Send ↵
            </button>
          )}
        </div>
        <div className="flex justify-between items-center mt-1.5 px-2">
          <span className="text-[9px] tracking-wider text-jarvis-muted/70">
            ⏎ send · ⇧⏎ newline · images can be dropped anywhere
          </span>
          {messages.length > 0 && (
            <button
              onClick={clearChat}
              className="text-[9px] text-jarvis-muted hover:text-red-400 uppercase tracking-[0.2em] transition-colors"
            >
              clear session
            </button>
          )}
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => onFile(e.target.files)}
      />
    </div>
  );
}
