/**
 * LiveVision dock — persistent camera feed for real-time visual chat.
 *
 * While live:
 *  • every question (typed or voice) automatically includes the current frame
 *  • optional Narrate mode makes JARVIS continuously comment on what it sees
 *  • the feed never leaves the Mac; frames go only to the local vision model
 */
import { useEffect, useRef, useState } from "react";
import { useJarvis, setLiveFrameProvider } from "@/store";

export default function LiveVisionDock() {
  const live = useJarvis((s) => s.liveVision);
  const pendingQuestion = useJarvis((s) => s.pendingCameraQuestion);
  const status = useJarvis((s) => s.status);
  const { stopLiveVision, clearPendingCameraQuestion, sendMessage, analyzeLive } = useJarvis();

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [narrate, setNarrate] = useState(false);
  const [error, setError] = useState("");

  /* camera lifecycle */
  useEffect(() => {
    if (!live) return;
    let alive = true;
    setReady(false);
    setError("");
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      } catch {
        setError("Camera unavailable — check Privacy & Security → Camera.");
      }
    })();

    // register the frame grabber used by the chat pipeline
    setLiveFrameProvider(() => {
      const v = videoRef.current;
      if (!v || !v.videoWidth) return null;
      const scale = Math.min(1, 1024 / v.videoWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      canvas.getContext("2d")!.drawImage(v, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.85);
    });

    return () => {
      alive = false;
      setLiveFrameProvider(null);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setNarrate(false);
    };
  }, [live]);

  /* auto-ask the question that opened the camera ("what's in my hand?") */
  useEffect(() => {
    if (live && ready && pendingQuestion) {
      const q = pendingQuestion;
      clearPendingCameraQuestion();
      // small delay lets exposure settle
      setTimeout(() => sendMessage(q), 700);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, ready, pendingQuestion]);

  /* narrate loop — one look at a time, back-to-back while idle */
  useEffect(() => {
    if (!live || !narrate) return;
    const iv = window.setInterval(() => {
      if (useJarvis.getState().status === "online") analyzeLive();
    }, 2000);
    return () => window.clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, narrate]);

  if (!live) return null;

  return (
    <div className="fixed bottom-24 left-5 z-40 w-[280px] animate-fade-up">
      <div className="glass overflow-hidden">
        {/* header */}
        <div className="flex items-center justify-between px-3 py-2">
          <span className="flex items-center gap-2 text-[9px] uppercase tracking-[0.25em] text-jarvis-dim">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            Live vision
          </span>
          <span className="text-[9px] uppercase tracking-wider text-jarvis-muted">
            {status === "thinking" ? "analyzing…" : "watching"}
          </span>
        </div>

        {/* feed */}
        <div className="relative mx-2 rounded-lg overflow-hidden border border-jarvis-border">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            onLoadedMetadata={() => setReady(true)}
            className="w-full aspect-video object-cover bg-black"
          />
          {status === "thinking" && (
            <div
              className="absolute inset-x-0 top-0 h-0.5 animate-shimmer"
              style={{
                background:
                  "linear-gradient(90deg, transparent, var(--accent), transparent)",
                backgroundSize: "200% 100%",
              }}
            />
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-[10px] text-red-300 px-4 text-center">
              {error}
            </div>
          )}
        </div>

        {/* controls */}
        <div className="flex items-center justify-between px-3 py-2.5">
          <button
            onClick={() => setNarrate((n) => !n)}
            className={`text-[9px] uppercase tracking-[0.2em] px-3 py-1.5 rounded-lg border transition-all ${
              narrate
                ? "text-jarvis-cyan border-cyan-400/40 bg-cyan-500/10 shadow-glow"
                : "text-jarvis-muted border-white/10 hover:text-jarvis-dim"
            }`}
          >
            {narrate ? "◉ Narrating" : "○ Narrate"}
          </button>
          <span className="text-[9px] text-jarvis-muted">ask me anything</span>
          <button
            onClick={stopLiveVision}
            className="text-[9px] uppercase tracking-[0.2em] px-3 py-1.5 rounded-lg border border-white/10 text-jarvis-muted hover:text-red-400 hover:border-red-400/30"
          >
            ✕ End
          </button>
        </div>
      </div>
    </div>
  );
}
