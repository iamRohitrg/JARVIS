/** Vision panel — image upload, screenshot capture, guided analysis presets. */
import { useRef } from "react";
import { useJarvis } from "@/store";
import PanelHeader from "./PanelHeader";

const PRESETS = [
  { label: "Explain what's visible", prompt: "Explain everything visible in this image." },
  { label: "Debug this error", prompt: "This screenshot shows an error. Diagnose it and suggest a fix." },
  { label: "Extract all text", prompt: "Extract all text from this image, preserving structure." },
  { label: "Review this UI design", prompt: "Critique this UI design: layout, hierarchy, spacing, accessibility." },
  { label: "Explain this chart", prompt: "Explain this chart: what it shows, trends, and key takeaways." },
  { label: "Review this code", prompt: "Review the code in this screenshot for bugs and improvements." },
];

export default function VisionPanel() {
  const pendingImages = useJarvis((s) => s.pendingImages);
  const models = useJarvis((s) => s.models);
  const { attachImage, removeImage, captureScreen, sendMessage, setActivePanel, startLiveVision } =
    useJarvis();
  const fileRef = useRef<HTMLInputElement>(null);

  const hasVision = models.some((m) => m.vision);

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

  const analyze = (prompt: string) => {
    sendMessage(prompt);
    setActivePanel("chat");
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      <PanelHeader
        icon="◎"
        title="Vision System"
        subtitle={
          hasVision
            ? "Local vision model online — images never leave this Mac."
            : "No vision model detected — run `ollama pull qwen2.5vl:7b` to enable."
        }
      />
      <div className="flex flex-col gap-4 px-5 pb-5">

      {/* drop zone */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onFile(e.dataTransfer.files);
        }}
        onClick={() => fileRef.current?.click()}
        className="glass-inset border-dashed !border-cyan-400/25 h-36 flex flex-col items-center justify-center gap-2 cursor-pointer hover:shadow-glow transition-all"
      >
        <span className="text-2xl text-jarvis-cyan/70">◎</span>
        <span className="text-xs text-jarvis-muted">Drop an image or click to browse</span>
      </div>

      <div className="flex gap-2">
        <button
          onClick={() => startLiveVision()}
          className="flex-1 glass-inset py-2.5 text-xs uppercase tracking-wider text-jarvis-dim hover:text-jarvis-cyan hover:shadow-glow transition-all"
        >
          ◉ Go live
        </button>
        <button
          onClick={captureScreen}
          className="flex-1 glass-inset py-2.5 text-xs uppercase tracking-wider text-jarvis-dim hover:text-jarvis-cyan hover:shadow-glow transition-all"
        >
          ⛶ Capture screen
        </button>
        <button
          onClick={async () => {
            const res = await window.jarvis?.files.pickImage();
            if (res?.ok && res.dataUrl) await attachImage(res.dataUrl);
          }}
          className="flex-1 glass-inset py-2.5 text-xs uppercase tracking-wider text-jarvis-dim hover:text-jarvis-cyan hover:shadow-glow transition-all"
        >
          ⌲ Browse files
        </button>
      </div>

      {pendingImages.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {pendingImages.map((img, i) => (
              <div key={i} className="relative group">
                <img src={img} className="w-full h-28 object-cover rounded-lg border border-jarvis-border" />
                <button
                  onClick={() => removeImage(i)}
                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-500/80 text-white text-[10px] opacity-0 group-hover:opacity-100"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          <div>
            <span className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted">
              Analysis presets
            </span>
            <div className="grid grid-cols-1 gap-1.5 mt-2">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => analyze(p.prompt)}
                  className="glass-inset px-3 py-2 text-xs text-jarvis-dim hover:text-jarvis-cyan hover:shadow-glow transition-all text-left"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      </div>

      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => onFile(e.target.files)} />
    </div>
  );
}
