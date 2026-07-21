/** Settings — themes, providers, voice, cloud fallback, persona, developer mode. */
import { useState } from "react";
import { useJarvis } from "@/store";
import { listVoices } from "@/engines/voice";
import { THEMES } from "@/theme";
import { KOKORO_VOICES } from "@/engines/kokoro";
import { ELEVEN_VOICES } from "@/engines/elevenlabs";
import PanelHeader from "./PanelHeader";

function PhoneSection() {
  const [addr, setAddr] = useState("");
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const s = await window.jarvis?.phone.status();
    if (!s?.adb) setStatus("adb not installed — run: brew install android-platform-tools");
    else if (s.connected) setStatus(`✓ Connected: ${s.model || s.serial}`);
    else setStatus("No phone connected");
  };

  const connect = async () => {
    setBusy(true);
    setStatus("Connecting…");
    const r = await window.jarvis?.phone.connect(addr.trim());
    setStatus(r?.ok ? `✓ Connected: ${r.model || r.serial}` : `✕ ${r?.error ?? "failed"}`);
    setBusy(false);
  };

  return (
    <section className="glass p-4">
      <div className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted mb-2">
        Android Phone
      </div>
      <div className="neon-line mb-2" />
      <Row label="Phone IP:port (Wireless debugging)">
        <input
          className={inputCls}
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          placeholder="192.168.1.5:39000"
        />
      </Row>
      <div className="flex items-center gap-2 mt-1">
        <button
          onClick={connect}
          disabled={busy}
          className="px-3 py-1.5 rounded-lg text-[11px] uppercase tracking-widest border border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-40"
        >
          Connect
        </button>
        <button
          onClick={refresh}
          className="px-3 py-1.5 rounded-lg text-[11px] uppercase tracking-widest border border-white/15 text-jarvis-muted hover:text-jarvis-text"
        >
          Check
        </button>
        {status && <span className="text-[10px] text-jarvis-muted truncate">{status}</span>}
      </div>
      <p className="text-[10px] text-jarvis-muted mt-2 leading-relaxed">
        One-time: <code>brew install android-platform-tools</code>. On the phone, enable Developer
        Options → Wireless debugging, and enter the IP:port it shows. USB works too (just plug in and
        press Check). Then say “open Chrome on my phone”, “call Mom from my phone”, etc.
      </p>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4 py-2">
      <span className="text-xs text-jarvis-muted">{label}</span>
      {children}
    </label>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!on)}
      className={`w-10 h-[22px] rounded-full transition-all relative ${
        on ? "bg-cyan-500/60 shadow-glow" : "bg-slate-700/60"
      }`}
    >
      <span
        className={`absolute top-[3px] w-4 h-4 rounded-full bg-white transition-all ${
          on ? "left-[22px]" : "left-[3px]"
        }`}
      />
    </button>
  );
}

const inputCls =
  "glass-inset text-xs text-jarvis-text px-3 py-1.5 outline-none w-52 selectable placeholder-jarvis-muted";

export default function SettingsPanel() {
  const settings = useJarvis((s) => s.settings);
  const agentEnabled = useJarvis((s) => s.agentEnabled);
  const { updateSettings, refreshModels, setAgentEnabled } = useJarvis();
  const voices = listVoices();

  return (
    <div className="h-full overflow-y-auto flex flex-col">
      <PanelHeader icon="⚙" title="System" subtitle="All configuration is stored locally." />
      <div className="px-5 pb-5 space-y-5">

      <section className="glass p-4">
        <div className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted mb-2">
          Environment
        </div>
        <div className="neon-line mb-3" />
        <div className="grid grid-cols-4 gap-2">
          {THEMES.map((t) => (
            <button
              key={t.id}
              onClick={() => updateSettings({ theme: t.id })}
              className={`rounded-xl p-2 border transition-all ${
                settings.theme === t.id
                  ? "border-white/40 shadow-glow scale-[1.04]"
                  : "border-white/5 hover:border-white/20"
              }`}
              style={{ background: `linear-gradient(140deg, ${t.bg}, ${t.accent}22)` }}
              title={t.name}
            >
              <div className="flex gap-1 justify-center mb-1.5">
                <span className="w-3 h-3 rounded-full" style={{ background: t.accent }} />
                <span className="w-3 h-3 rounded-full" style={{ background: t.accent2 }} />
              </div>
              <div className="text-[8px] uppercase tracking-wider text-jarvis-text/70 leading-tight">
                {t.name}
              </div>
            </button>
          ))}
        </div>
        <Row label="Ambient sound design">
          <Toggle on={settings.soundEnabled} onChange={(v) => updateSettings({ soundEnabled: v })} />
        </Row>
        <Row label="Render quality">
          <select
            className={inputCls + " cursor-pointer"}
            value={settings.quality}
            onChange={(e) =>
              updateSettings({ quality: e.target.value as typeof settings.quality })
            }
          >
            <option value="auto">Auto (adaptive)</option>
            <option value="high">High — 120 fps class</option>
            <option value="low">Low — battery friendly</option>
          </select>
        </Row>
      </section>

      <section className="glass p-4">
        <div className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted mb-2">
          Local Providers
        </div>
        <div className="neon-line mb-2" />
        <Row label="Ollama URL">
          <input
            className={inputCls}
            value={settings.ollamaUrl}
            onChange={(e) => updateSettings({ ollamaUrl: e.target.value })}
            onBlur={refreshModels}
          />
        </Row>
        <Row label="LM Studio URL">
          <input
            className={inputCls}
            value={settings.lmstudioUrl}
            onChange={(e) => updateSettings({ lmstudioUrl: e.target.value })}
          />
        </Row>
        <Row label="llama.cpp URL">
          <input
            className={inputCls}
            value={settings.llamacppUrl}
            onChange={(e) => updateSettings({ llamacppUrl: e.target.value })}
          />
        </Row>
        <Row label="Vision model override">
          <input
            className={inputCls}
            placeholder="auto-detect"
            value={settings.visionModel}
            onChange={(e) => updateSettings({ visionModel: e.target.value })}
          />
        </Row>
        <Row label={`Temperature — ${settings.temperature.toFixed(1)}`}>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.1}
            value={settings.temperature}
            onChange={(e) => updateSettings({ temperature: Number(e.target.value) })}
            className="w-52 accent-cyan-400"
          />
        </Row>
      </section>

      <section className="glass p-4">
        <div className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted mb-2">Voice</div>
        <div className="neon-line mb-2" />
        <Row label="Voice output">
          <Toggle on={settings.voiceEnabled} onChange={(v) => updateSettings({ voiceEnabled: v })} />
        </Row>
        <Row label={'Wake word — say "Jarvis"'}>
          <Toggle
            on={settings.wakeWordEnabled}
            onChange={(v) => updateSettings({ wakeWordEnabled: v })}
          />
        </Row>
        <Row label="Auto-speak replies">
          <Toggle on={settings.autoSpeak} onChange={(v) => updateSettings({ autoSpeak: v })} />
        </Row>
        <Row label="Continuous conversation">
          <Toggle
            on={settings.continuousConversation}
            onChange={(v) => updateSettings({ continuousConversation: v })}
          />
        </Row>
        <Row label="Voice engine">
          <select
            className={inputCls + " cursor-pointer"}
            value={settings.ttsEngine}
            onChange={(e) =>
              updateSettings({ ttsEngine: e.target.value as typeof settings.ttsEngine })
            }
          >
            <option value="system">macOS system voice — instant, zero load</option>
            <option value="kokoro">Kokoro neural voice — experimental, heavier</option>
            <option value="elevenlabs">ElevenLabs — premium cloud voice</option>
          </select>
        </Row>
        {settings.ttsEngine === "elevenlabs" && (
          <>
            <Row label="ElevenLabs API key">
              <input
                className={inputCls}
                type="password"
                value={settings.elevenKey}
                onChange={(e) => updateSettings({ elevenKey: e.target.value })}
                placeholder="sk_..."
              />
            </Row>
            <Row label="ElevenLabs voice">
              <select
                className={inputCls + " cursor-pointer"}
                value={settings.elevenVoice}
                onChange={(e) => updateSettings({ elevenVoice: e.target.value })}
              >
                {ELEVEN_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </Row>
            <p className="text-[10px] text-jarvis-muted -mt-1 mb-1">
              Cloud service — text sent to ElevenLabs when speaking. Falls back to the system
              voice on any error, so speech never goes silent.
            </p>
          </>
        )}
        {settings.ttsEngine === "kokoro" && (
          <Row label="Kokoro voice">
            <select
              className={inputCls + " cursor-pointer"}
              value={settings.kokoroVoice}
              onChange={(e) => updateSettings({ kokoroVoice: e.target.value })}
            >
              {KOKORO_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </Row>
        )}
        <Row label="Parakeet server (STT)">
          <input
            className={inputCls}
            value={settings.whisperUrl}
            onChange={(e) => updateSettings({ whisperUrl: e.target.value })}
            placeholder="http://localhost:8090"
          />
        </Row>
        <p className="text-[10px] text-jarvis-muted -mt-1 mb-1">
          JARVIS starts this automatically. One-time install:{" "}
          <code>python3 -m venv ~/.jarvis-venv && ~/.jarvis-venv/bin/pip install -U parakeet-mlx</code>
        </p>
        <Row label="Hindi mode (ElevenLabs Scribe ears)">
          <Toggle on={settings.hindiMode} onChange={(v) => updateSettings({ hindiMode: v })} />
        </Row>
        <p className="text-[10px] text-jarvis-muted -mt-1 mb-1">
          Best Hindi/Hinglish accuracy (cloud — audio goes to ElevenLabs; needs your API key).
          JARVIS also replies in Hindi. Say “Jarvis, Hindi mode” / “English mode” to switch by
          voice.
        </p>
        <Row label="Multilingual ears (Hindi + 90 languages)">
          <Toggle
            on={settings.earsMultilingual}
            onChange={(v) => updateSettings({ earsMultilingual: v })}
          />
        </Row>
        <p className="text-[10px] text-jarvis-muted -mt-1 mb-1">
          Uses MLX Whisper instead of Parakeet. One-time install:{" "}
          <code>~/.jarvis-venv/bin/pip install -U mlx-whisper</code> — then restart JARVIS to
          apply. First run downloads the model (~1.6 GB).
        </p>
        <Row label={`Speech rate — ${settings.voiceRate.toFixed(1)}×`}>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={settings.voiceRate}
            onChange={(e) => updateSettings({ voiceRate: Number(e.target.value) })}
            className="w-52 accent-cyan-400"
          />
        </Row>
        <Row label="Voice">
          <select
            className={inputCls + " cursor-pointer"}
            value={settings.voiceName}
            onChange={(e) => updateSettings({ voiceName: e.target.value })}
          >
            <option value="">System default</option>
            {voices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
              </option>
            ))}
          </select>
        </Row>
      </section>

      <section className="glass p-4">
        <div className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted mb-2">
          Cloud Fallback
        </div>
        <div className="neon-line mb-2" />
        <Row label="Allow cloud models">
          <Toggle on={settings.cloudEnabled} onChange={(v) => updateSettings({ cloudEnabled: v })} />
        </Row>
        {settings.cloudEnabled && (
          <>
            <Row label="Anthropic API key">
              <input
                type="password"
                className={inputCls}
                placeholder="sk-ant-…"
                value={settings.anthropicKey}
                onChange={(e) => updateSettings({ anthropicKey: e.target.value })}
              />
            </Row>
            <Row label="Cloud model">
              <input
                className={inputCls}
                value={settings.cloudModel}
                onChange={(e) => updateSettings({ cloudModel: e.target.value })}
              />
            </Row>
            <p className="text-[10px] text-amber-400/70 mt-1">
              When enabled, prompts sent to cloud leave this Mac. Keep off for full privacy.
            </p>
          </>
        )}
      </section>

      <section className="glass p-4">
        <div className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted mb-2">
          Persona & Developer
        </div>
        <div className="neon-line mb-2" />
        <Row label="Agent mode (tool use)">
          <Toggle on={agentEnabled} onChange={setAgentEnabled} />
        </Row>
        <Row label="Developer mode">
          <Toggle on={settings.developerMode} onChange={(v) => updateSettings({ developerMode: v })} />
        </Row>
        <Row label="Auto-memory (learn about you)">
          <Toggle on={settings.autoMemory} onChange={(v) => updateSettings({ autoMemory: v })} />
        </Row>
        <Row label="Gesture control (camera)">
          <Toggle
            on={settings.gesturesEnabled}
            onChange={(v) => updateSettings({ gesturesEnabled: v })}
          />
        </Row>
        <p className="text-[10px] text-jarvis-muted -mt-1 mb-1">
          Open-palm swipe = switch panels · hold palm = summon · fist = dismiss · pinch-drag =
          spin the orb. Keeps the camera on while enabled; all tracking is local.
        </p>
        <div className="mt-2">
          <span className="text-xs text-jarvis-muted">System prompt</span>
          <textarea
            rows={5}
            value={settings.systemPrompt}
            onChange={(e) => updateSettings({ systemPrompt: e.target.value })}
            className="mt-1 w-full glass-inset text-xs text-jarvis-text p-3 outline-none resize-none selectable"
          />
        </div>
      </section>

      <PhoneSection />

      <section className="glass p-4">
        <div className="text-[10px] uppercase tracking-[0.25em] text-jarvis-muted mb-2">
          Scheduled Tasks
        </div>
        <div className="neon-line mb-2" />
        {(settings.scheduledTasks ?? []).length === 0 && (
          <p className="text-[10px] text-jarvis-muted">
            No tasks yet. Ask JARVIS, e.g. “give me a briefing every morning at 8” — or it will
            offer when a request sounds recurring.
          </p>
        )}
        {(settings.scheduledTasks ?? []).map((t) => (
          <div key={t.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="text-xs text-jarvis-text truncate">{t.name}</div>
              <div className="text-[10px] text-jarvis-muted truncate">
                {t.kind === "daily"
                  ? `daily at ${t.time}`
                  : t.kind === "once"
                    ? `once at ${new Date(t.at ?? 0).toLocaleString([], { hour: "2-digit", minute: "2-digit", month: "short", day: "numeric" })}`
                    : `every ${t.everyMinutes} min`}{" "}
                — {t.prompt}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Toggle
                on={t.enabled}
                onChange={(v) =>
                  updateSettings({
                    scheduledTasks: settings.scheduledTasks.map((x) =>
                      x.id === t.id ? { ...x, enabled: v } : x,
                    ),
                  })
                }
              />
              <button
                onClick={() =>
                  updateSettings({
                    scheduledTasks: settings.scheduledTasks.filter((x) => x.id !== t.id),
                  })
                }
                className="text-jarvis-muted hover:text-red-400 text-sm px-1"
                title="Delete task"
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </section>
      </div>
    </div>
  );
}
