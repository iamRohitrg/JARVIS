/** Local model selector + provider status indicator. */
import { useJarvis } from "@/store";

const fmtSize = (bytes?: number) =>
  bytes ? `${(bytes / 1e9).toFixed(1)} GB` : "";

export default function ModelSelector() {
  const models = useJarvis((s) => s.models);
  const settings = useJarvis((s) => s.settings);
  const status = useJarvis((s) => s.status);
  const { updateSettings, refreshModels } = useJarvis();

  const dot =
    status === "online" || status === "thinking"
      ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
      : status === "checking"
        ? "bg-amber-400 animate-pulse"
        : "bg-red-500";

  return (
    <div className="glass p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted">
          Neural Core
        </span>
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${dot}`} />
          <span className="text-[10px] uppercase tracking-wider text-jarvis-dim">
            {status === "thinking" ? "active" : status}
          </span>
        </div>
      </div>

      <div className="neon-line" />

      <label className="block">
        <span className="text-[10px] text-jarvis-muted uppercase tracking-wider">Provider</span>
        <select
          value={settings.provider}
          onChange={(e) => {
            updateSettings({ provider: e.target.value as typeof settings.provider });
            setTimeout(refreshModels, 50);
          }}
          className="mt-1 w-full glass-inset text-jarvis-text text-xs px-3 py-2 outline-none appearance-none cursor-pointer"
        >
          <option value="ollama">Ollama</option>
          <option value="lmstudio">LM Studio</option>
          <option value="llamacpp">llama.cpp server</option>
        </select>
      </label>

      <label className="block">
        <span className="text-[10px] text-jarvis-muted uppercase tracking-wider">Model</span>
        <select
          value={settings.model}
          onChange={(e) => updateSettings({ model: e.target.value })}
          className="mt-1 w-full glass-inset text-jarvis-text text-xs px-3 py-2 outline-none appearance-none cursor-pointer"
        >
          {models.length === 0 && <option value="">— none detected —</option>}
          {models.map((m) => (
            <option key={m.name} value={m.name}>
              {m.name} {m.vision ? "◉" : ""} {fmtSize(m.size)}
            </option>
          ))}
        </select>
      </label>

      <button
        onClick={refreshModels}
        className="w-full glass-inset py-1.5 text-[10px] uppercase tracking-widest text-jarvis-dim hover:text-jarvis-cyan hover:shadow-glow transition-all"
      >
        ↻ Rescan
      </button>

      {models.some((m) => m.vision) && (
        <div className="text-[10px] text-jarvis-muted">◉ = vision-capable</div>
      )}
    </div>
  );
}
