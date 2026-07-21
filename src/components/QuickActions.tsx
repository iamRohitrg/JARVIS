/** Quick actions — one-tap macOS automations (each requires approval). */
import { useState } from "react";
import { useJarvis } from "@/store";

export default function QuickActions() {
  const { requestAction, captureScreen, sendMessage } = useJarvis();
  const [appName, setAppName] = useState("");

  const actions: { label: string; icon: string; run: () => void }[] = [
    { label: "Analyze screen", icon: "⛶", run: captureScreen },
    {
      label: "Summarize clipboard",
      icon: "⧉",
      run: async () => {
        const text = await window.jarvis?.clipboard.read();
        if (text?.trim()) sendMessage(`Summarize this:\n\n${text.slice(0, 8000)}`);
      },
    },
    {
      label: "Draft email",
      icon: "✉",
      run: () => requestAction("compose-mail", { subject: "Draft from JARVIS", body: "", to: "" }),
    },
    {
      label: "New note",
      icon: "✎",
      run: () => requestAction("create-note", { title: "JARVIS Note", body: "" }),
    },
    {
      label: "New reminder",
      icon: "◷",
      run: () => requestAction("create-reminder", { title: "Follow up" }),
    },
  ];

  return (
    <div className="glass p-4 space-y-2">
      <span className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted">
        Quick Actions
      </span>
      <div className="neon-line" />
      <div className="grid grid-cols-1 gap-1.5">
        {actions.map((a) => (
          <button
            key={a.label}
            onClick={a.run}
            className="glass-inset flex items-center gap-2.5 px-3 py-2 text-xs text-jarvis-dim hover:text-jarvis-cyan hover:shadow-glow transition-all text-left"
          >
            <span className="text-jarvis-cyan/80">{a.icon}</span>
            {a.label}
          </button>
        ))}
      </div>
      <div className="flex gap-1.5 pt-1">
        <input
          value={appName}
          onChange={(e) => setAppName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && appName.trim()) {
              useJarvis.getState().requestAction("open-app", { name: appName.trim() });
              setAppName("");
            }
          }}
          placeholder="Open app…"
          className="flex-1 glass-inset text-xs text-jarvis-text placeholder-jarvis-muted px-3 py-2 outline-none selectable"
        />
        <button
          onClick={() => {
            if (appName.trim()) {
              requestAction("open-app", { name: appName.trim() });
              setAppName("");
            }
          }}
          className="glass-inset px-3 text-jarvis-dim hover:text-jarvis-cyan text-xs"
        >
          ⏎
        </button>
      </div>
    </div>
  );
}
