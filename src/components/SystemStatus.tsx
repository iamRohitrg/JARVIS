/** Live system status readout — uptime, session stats, capability flags. */
import { useEffect, useState } from "react";
import { useJarvis } from "@/store";
import { earsEngine, sttSupported } from "@/engines/voice";

function fmtUptime(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

export default function SystemStatus() {
  const bootTime = useJarvis((s) => s.bootTime);
  const messages = useJarvis((s) => s.messages);
  const models = useJarvis((s) => s.models);
  const settings = useJarvis((s) => s.settings);
  const tokensPerSec = useJarvis((s) => s.tokensPerSec);
  const status = useJarvis((s) => s.status);
  const skills = useJarvis((s) => s.skills);
  const [, tick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const rows: [string, string, boolean][] = [
    ["Uptime", fmtUptime(Date.now() - bootTime), true],
    ["Throughput", status === "thinking" && tokensPerSec > 0 ? `${tokensPerSec} tok/s` : "—", true],
    ["Messages", String(messages.length), true],
    ["Models", String(models.length), models.length > 0],
    ["Voice I/O", sttSupported() ? "ready" : "unavailable", sttSupported()],
    ["Ears", earsEngine.value, earsEngine.value !== "—"],
    ["Vision", models.some((m) => m.vision) ? "ready" : "no model", models.some((m) => m.vision)],
    ["Automation", window.jarvis ? "armed" : "web mode", !!window.jarvis],
    ["Skills", String(skills.length), skills.length > 0],
    ["Tasks", String((settings.scheduledTasks ?? []).filter((t) => t.enabled).length), true],
    ["Cloud", settings.cloudEnabled ? "enabled" : "local only", true],
  ];

  return (
    <div className="glass p-4 space-y-2.5">
      <span className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted">
        System Status
      </span>
      <div className="neon-line" />
      {rows.map(([label, value, ok]) => (
        <div key={label} className="flex items-center justify-between text-xs">
          <span className="text-jarvis-muted">{label}</span>
          <span className={ok ? "text-jarvis-dim" : "text-amber-400/80"}>{value}</span>
        </div>
      ))}
    </div>
  );
}
