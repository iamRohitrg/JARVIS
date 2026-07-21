/**
 * Central state — single zustand store wiring every engine together.
 */
import { create } from "zustand";
import type {
  ActionPlanPreview,
  ChatMessage,
  EngineStatus,
  MemoryFact,
  ModelInfo,
  ScheduledTask,
  Settings,
  SkillMeta,
} from "./types";
import { DEFAULT_SETTINGS } from "./types";
import {
  checkProvider,
  listModels,
  OLLAMA_NUM_CTX,
  streamChat,
  thinkingOff,
  warmUpModel,
  type StreamHandle,
} from "./engines/ai";
import { bootFaceAuth } from "./engines/bootAuth";
import { runAgent } from "./engines/agent";
import { bindToolContext, toolSchemas } from "./engines/tools";
import { prepareImage, resolveVisionModel, VISION_PROMPT } from "./engines/vision";
import {
  setVoiceConfig,
  speak,
  speakQueued,
  startListening,
  startWakeWord,
  stopListening,
  stopSpeaking,
  stopWakeWord,
  sttStatus,
} from "./engines/voice";
import { ensureKokoro, setKokoroNotifier } from "./engines/kokoro";
import { setElevenConfig, setElevenNotifier } from "./engines/elevenlabs";
import { recognizeFaces } from "./engines/face";
import { parakeetAvailable } from "./engines/parakeet";
import { startGestures, stopGestures } from "./engines/gestures";
import { startMicMeter, stopMicMeter } from "./engines/audio";
import { setCommandVocabulary, setVoiceNotifier } from "./engines/voskEngine";
import { playCue, setSoundEnabled, startHum } from "./engines/sound";
import { applyThemeToDOM, getTheme } from "./theme";

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

interface JarvisState {
  settings: Settings;
  messages: ChatMessage[];
  models: ModelInfo[];
  status: EngineStatus;
  listening: boolean;
  speaking: boolean;
  /** true briefly after the wake word fires — drives the orb flare */
  wakeFlare: boolean;
  interimTranscript: string;
  pendingImages: string[];
  pendingPlan: ActionPlanPreview | null;
  /** tools the agent invoked this turn — shown as live status chips */
  toolTrail: string[];
  /** master switch: let the model use tools (agent mode) */
  agentEnabled: boolean;
  /** live vision mode — camera stays on; questions auto-include the current frame */
  liveVision: boolean;
  /** question to ask automatically once the live feed is ready */
  pendingCameraQuestion: string | null;
  memoryFacts: MemoryFact[];
  /** skill catalog (names + descriptions) — full instructions load on demand */
  skills: SkillMeta[];
  /** archived past sessions (newest last) — browsable in the Memory panel */
  history: ChatMessage[][];
  activePanel: "chat" | "vision" | "memory" | "settings";
  /**
   * "mini" = compact always-on-top HUD docked at the screen edge;
   * "island" = Dynamic-Island pill pinned top-center, above every app
   */
  uiMode: "full" | "mini" | "island";
  bootTime: number;
  /** live generation throughput (approx tokens/sec) */
  tokensPerSec: number;

  init: () => Promise<void>;
  refreshModels: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => void;
  setActivePanel: (p: JarvisState["activePanel"]) => void;
  setUiMode: (mode: "full" | "mini" | "island") => void;
  setAgentEnabled: (on: boolean) => void;

  sendMessage: (text: string) => void;
  stopGeneration: () => void;
  clearChat: () => void;

  attachImage: (dataUrl: string) => Promise<void>;
  removeImage: (index: number) => void;
  captureScreen: () => Promise<void>;
  startLiveVision: (question?: string) => void;
  stopLiveVision: () => void;
  clearPendingCameraQuestion: () => void;
  /** one narration pass: look at the current frame and comment briefly */
  analyzeLive: () => Promise<void>;

  toggleListening: () => void;
  onWake: () => void;
  speakText: (text: string) => void;
  stopVoice: () => void;

  requestAction: (action: string, params: Record<string, string>) => Promise<void>;
  approvePlan: () => Promise<void>;
  rejectPlan: () => void;

  addMemoryFact: (text: string) => void;
  removeMemoryFact: (id: string) => void;
  clearMemory: () => void;
  clearHistory: () => void;
}

let activeStream: StreamHandle | null = null;
/** true when the current question arrived by voice — the answer is then spoken aloud */
let voiceConversation = false;
/** boot greeting fires exactly once per launch */
let bootGreeted = false;

const PANELS: Array<JarvisState["activePanel"]> = ["chat", "vision", "memory", "settings"];
/** Gesture handlers bound to the store (swipe panels, palm summon, fist dismiss). */
function gestureHandlers(get: () => JarvisState) {
  return {
    onSwipe: (dir: "left" | "right") => {
      const st = get();
      const i = PANELS.indexOf(st.activePanel);
      st.setActivePanel(PANELS[(i + (dir === "right" ? 1 : -1) + PANELS.length) % PANELS.length]);
    },
    onSummon: () => {
      const st = get();
      if (!st.listening && !st.speaking) st.onWake();
    },
    onDismiss: () => {
      const st = get();
      st.stopVoice();
      if (st.listening) st.toggleListening();
      if (st.status === "thinking") st.stopGeneration();
    },
  };
}
/** name confirmed by the boot face gate (null = skipped/unverified) */
let verifiedUser: string | null = null;

/** Benign actions that execute immediately, without the Approve dialog. */
const AUTO_APPROVED = new Set(["open-app", "open-url"]);

/* ----------------------- streamed speech (talk-as-it-types) ---------------- */

let speechBuf = "";
/** speak the very first clause early (at a comma) so replies feel instant */
let firstFlushDone = false;
/** after a spoken answer finishes, reopen the mic for a follow-up */
let followUpArmed = false;
/**
 * When TTS audio last finished. The wake word is deaf while JARVIS speaks and
 * for a short echo window afterwards — otherwise it hears its own voice say
 * "Jarvis" through the speakers and barges in on its own response.
 */
let lastSpokeAt = 0;

const ACKS = ["On it.", "One moment.", "Right away.", "Let me check.", "Working on it."];

function maybeFollowUp(get: () => JarvisState) {
  if (!followUpArmed) return;
  followUpArmed = false;
  const st = get();
  if (!st.settings.continuousConversation) return;
  setTimeout(() => {
    const s = get();
    if (!s.listening && !s.speaking && s.status === "online" && s.pendingPlan === null) {
      s.toggleListening();
    }
  }, 350);
}

function speechActive(st: JarvisState) {
  return st.settings.voiceEnabled && (st.settings.autoSpeak || voiceConversation);
}

function enqueueSentence(get: () => JarvisState, text: string) {
  const clean = text
    .replace(/```[\s\S]*?```/g, " code block omitted. ")
    .replace(/[*_#`>|]/g, "")
    .trim();
  if (!clean) return;
  const st = get();
  useJarvis.setState({ speaking: true });
  speakQueued(clean, { rate: st.settings.voiceRate, voiceName: st.settings.voiceName }, () => {
    lastSpokeAt = Date.now();
    useJarvis.setState({ speaking: false });
    maybeFollowUp(get);
  });
}

/** Feed streamed tokens; complete sentences are spoken immediately. */
function speakStreamed(get: () => JarvisState, token: string) {
  if (!speechActive(get())) return;
  speechBuf += token;
  // never speak through an open code fence
  if (((speechBuf.match(/```/g) ?? []).length) % 2 === 1) return;
  for (;;) {
    // the first clause flushes early (at a comma) so speech starts sooner
    const boundary = firstFlushDone
      ? /[\s\S]*?(?:[.!?](?:\s|$)|\n)/
      : /[\s\S]*?(?:[.!?,;:](?:\s|$)|\n)/;
    const match = speechBuf.match(boundary);
    if (match) {
      const sentence = match[0];
      speechBuf = speechBuf.slice(sentence.length);
      enqueueSentence(get, sentence);
      firstFlushDone = true;
      continue;
    }
    // very long clause with no punctuation — flush at the last space
    if (speechBuf.length > 220) {
      const cut = speechBuf.lastIndexOf(" ", 200);
      if (cut > 40) {
        enqueueSentence(get, speechBuf.slice(0, cut));
        speechBuf = speechBuf.slice(cut + 1);
        continue;
      }
    }
    break;
  }
}

function flushSpeech(get: () => JarvisState) {
  if (speechActive(get()) && speechBuf.trim()) enqueueSentence(get, speechBuf);
  speechBuf = "";
}

/** Registered by the LiveVision dock — returns the current camera frame. */
let liveFrameProvider: (() => string | null) | null = null;
export function setLiveFrameProvider(fn: (() => string | null) | null) {
  liveFrameProvider = fn;
}
/** ensure the STT failure explanation is only posted once per session */
let sttErrorShown = false;

/** When a tool requests approval, its result waits on this resolver. */
let toolApprovalResolver: ((result: string) => void) | null = null;

/**
 * Tool-side approval: plan the action, show the gate, and return a promise that
 * resolves with the execution result text once the user approves or denies.
 */
function requestApprovalPromise(
  get: () => JarvisState,
  action: string,
  params: Record<string, string>,
  _description: string,
): Promise<string> {
  return new Promise(async (resolve) => {
    const res = await window.jarvis?.automation.plan(action, params);
    if (!res?.ok || !res.plan) {
      resolve(`Could not prepare action: ${res?.error ?? "unavailable"}`);
      return;
    }
    toolApprovalResolver = resolve;
    get; // (kept for signature symmetry)
    useJarvis.setState({ pendingPlan: res.plan });
  });
}

/** One-shot vision analysis returning the full text (used by the analyze_screen tool). */
function analyzeImageOnce(
  get: () => JarvisState,
  dataUrl: string,
  prompt: string,
): Promise<string> {
  return new Promise(async (resolve) => {
    const vm = await resolveVisionModel(get().settings);
    if (!vm) {
      resolve("No vision model available. Pull one, e.g. `ollama pull qwen2.5vl:7b`.");
      return;
    }
    let out = "";
    streamChat(
      get().settings,
      [{ id: "vis", role: "user", content: prompt, images: [dataUrl], timestamp: Date.now() }],
      VISION_PROMPT,
      { model: vm },
      (t) => (out += t),
      () => resolve(out || "No description produced."),
      (e) => resolve(`Vision error: ${e}`),
    );
  });
}

/* ------------------------- natural-language commands ---------------------- */

const APP_ALIASES: Record<string, string> = {
  chrome: "Google Chrome",
  "google chrome": "Google Chrome",
  vscode: "Visual Studio Code",
  "vs code": "Visual Studio Code",
  code: "Visual Studio Code",
  word: "Microsoft Word",
  excel: "Microsoft Excel",
  powerpoint: "Microsoft PowerPoint",
  edge: "Microsoft Edge",
  teams: "Microsoft Teams",
  settings: "System Settings",
  "system settings": "System Settings",
  "system preferences": "System Settings",
  "app store": "App Store",
  facetime: "FaceTime",
  whatsapp: "WhatsApp",
};

/** Known websites — "open linkedin" should hit the browser, not app search. */
const WEB_ALIASES: Record<string, string> = {
  youtube: "https://youtube.com",
  gmail: "https://mail.google.com",
  linkedin: "https://www.linkedin.com",
  twitter: "https://x.com",
  x: "https://x.com",
  instagram: "https://www.instagram.com",
  facebook: "https://www.facebook.com",
  reddit: "https://www.reddit.com",
  github: "https://github.com",
  "google docs": "https://docs.google.com",
  "google drive": "https://drive.google.com",
  "google maps": "https://maps.google.com",
  netflix: "https://www.netflix.com",
  amazon: "https://www.amazon.in",
  chatgpt: "https://chatgpt.com",
};

const titleCase = (s: string) =>
  s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1));

/** Installed apps, loaded at boot — used for fuzzy voice-command matching. */
let installedApps: string[] = [];

const bigrams = (s: string) => {
  const t = s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
};

/** Snap a (possibly misheard) app name to the closest installed app. */
function matchInstalledApp(target: string): string | null {
  if (!installedApps.length) return null;
  const t = bigrams(target);
  if (!t.size) return null;
  let best: string | null = null;
  let bestScore = 0;
  for (const app of installedApps) {
    const a = bigrams(app);
    let inter = 0;
    t.forEach((g) => {
      if (a.has(g)) inter++;
    });
    const score = (2 * inter) / (t.size + a.size);
    if (score > bestScore) {
      bestScore = score;
      best = app;
    }
  }
  return bestScore >= 0.45 ? best : null;
}

interface Intent {
  action: string;
  params: Record<string, string>;
  ack: string;
}

/** Find a phone number for a name in memory facts (e.g. "Shreyas's number is +91 98765 43210"). */
export function phoneFromMemory(name: string, facts: string[]): string | null {
  const n = name.toLowerCase();
  for (const f of facts) {
    if (!f.toLowerCase().includes(n)) continue;
    const m = f.match(/\+?\d[\d\s\-().]{6,}\d/);
    if (m) {
      const digits = m[0].replace(/\D/g, "");
      if (digits.length >= 7) return digits;
    }
  }
  return null;
}

/** Recognize actionable commands ("open safari", "remind me to…") locally. */
function parseIntent(raw: string): Intent | null {
  const text = raw
    .trim()
    .replace(/^(hey |ok |okay )?jarvis[,!]?\s*/i, "")
    .replace(/[.!?]+$/, "")
    .trim();

  // open <app | website>
  let m = text.match(
    /^(?:please\s+)?(?:can you\s+|could you\s+)?(?:open|launch|start)\s+(?:the\s+)?(?:app(?:lication)?\s+)?(.+)$/i,
  );
  if (m) {
    let target = m[1].trim();
    // "… on my phone" → let the agent's phone tools handle it, not local open.
    if (/\bon\s+(?:my\s+)?phone\b/i.test(target)) return null;
    // "… on/in chrome / the browser" is a WHERE, not part of the name.
    const browserHint =
      /\s+(?:on|in)\s+(?:google\s+)?(?:chrome|safari|(?:the\s+|my\s+)?browser)$/i;
    const wantsBrowser = browserHint.test(target);
    if (wantsBrowser) target = target.replace(browserHint, "").trim();

    const key = target.toLowerCase();
    const web = WEB_ALIASES[key];
    const alias = APP_ALIASES[key];
    const resolved = web ?? alias ?? target;
    if (/^https?:\/\//i.test(resolved) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(resolved)) {
      const url = /^https?:/i.test(resolved) ? resolved : `https://${resolved}`;
      return { action: "open-url", params: { url }, ack: `Opening ${url.replace(/^https?:\/\//, "")}` };
    }
    if (wantsBrowser) {
      // unknown site name — open a search for it rather than failing
      const url = `https://www.google.com/search?q=${encodeURIComponent(target)}`;
      return { action: "open-url", params: { url }, ack: `Opening ${target} in the browser` };
    }
    const name = alias ?? matchInstalledApp(target) ?? titleCase(target);
    return { action: "open-app", params: { name }, ack: `Opening ${name}` };
  }

  // screen analysis: "analyze my screen", "what's on my screen", "read my screen"
  if (/\b(analy[sz]e|look at|read|check|see|describe|what(?:'s| is) on)\b.*\bscreen\b/i.test(text)) {
    return {
      action: "__screen",
      params: {
        prompt:
          "This is a screenshot of my screen. Analyze it: what's visible, and if there's an error or problem, diagnose it.",
      },
      ack: "Analyzing your screen",
    };
  }

  // window mode: "island mode" / "always active mode" / "minimize" / "expand"
  if (
    /^(?:please\s+)?(?:(?:go|switch|turn)\s+(?:to\s+|on\s+|into\s+)?)?(?:island|always[- ]?(?:active|on))(?:\s+mode)?(?:\s+on)?$/i.test(
      text,
    )
  ) {
    return { action: "__island", params: {}, ack: "Island mode — I'll stay with you on top" };
  }
  if (/^(?:please\s+)?(?:minimi[sz]e|go\s+(?:mini|small|compact)|shrink)(?:\s+yourself)?$/i.test(text)) {
    return { action: "__mini", params: {}, ack: "Going compact" };
  }
  if (/^(?:please\s+)?(?:maximi[sz]e|expand|go\s+(?:big|full|fullscreen))(?:\s+yourself)?$/i.test(text)) {
    return { action: "__full", params: {}, ack: "Expanding" };
  }

  // phone call: "call Rohit on my phone", "call +9198… on my phone"
  {
    const call = text.match(
      /^(?:please\s+)?(?:can you\s+|could you\s+)?(?:call|dial|phone|ring)\s+(.+?)(?:\s+(?:on|from|using|via)\s+(?:my\s+)?phone)?$/i,
    );
    if (call && /phone|call|dial|ring/i.test(text)) {
      const target = call[1].trim();
      if (target && !/^(me|you|him|her|them|it)$/i.test(target)) {
        return { action: "phone-call", params: { contact: target }, ack: `Calling ${target}` };
      }
    }
  }

  // language mode: "hindi mode" / "english mode"
  if (/\b(?:hindi|हिंदी)\s*(?:mode|मोड)\b|\bhindi (?:me|mein) (?:baat|bolo)\b/i.test(text)) {
    return { action: "__hindi", params: {}, ack: "हिंदी मोड चालू, sir — अब मैं हिंदी में सुनूंगा और बोलूंगा।" };
  }
  if (/\benglish\s*mode\b|\bangrezi\s*(?:mode|mein)\b/i.test(text)) {
    return { action: "__english", params: {}, ack: "English mode engaged, sir — Parakeet ears back online." };
  }

  // face recognition: "who's on the camera", "do you recognize me"
  if (
    /\bwho(?:'s| is)?\s+(?:on|in front of|at|in)\s+(?:the\s+|my\s+)?camera\b|\bdo you recognize (?:me|us)\b|\bwho do you see\b/i.test(
      text,
    )
  ) {
    return { action: "__face", params: {}, ack: "Scanning" };
  }

  // camera vision: "what's in my hand", "turn on the camera", "look at this"
  if (
    /\b(what(?:'s| is| do you see)?\s*(?:in|on)\s+my\s+hand|what am i holding|look at (?:this|what i'?m holding)|see what i'?m holding)\b/i.test(
      text,
    )
  ) {
    return {
      action: "__camera",
      params: {
        prompt:
          "This is a live camera photo. Identify what I'm holding in my hand in 2-3 short sentences.",
      },
      ack: "Let me take a look — opening the camera",
    };
  }
  m = text.match(/^(?:please\s+)?(?:turn on|open|start|use)\s+(?:the\s+|your\s+)?(?:web)?cam(?:era)?(?:\s+and\s+(.+))?$/i);
  if (m) {
    return {
      action: "__camera",
      params: {
        prompt: m[1]
          ? `This is a live camera photo. ${m[1].trim()}`
          : "This is a live camera photo. Describe what you see in 2-3 short sentences.",
      },
      ack: "Opening the camera",
    };
  }

  // reminders — "remind me at 12 pm to take a bath", "set a reminder to X tomorrow"
  m = text.match(/^(?:please\s+)?(?:can you\s+)?(?:set\s+(?:a\s+)?reminder|remind me)\b\s*(.*)$/i);
  if (m) {
    let rest = m[1].trim().replace(/^(?:to\s+|that\s+|for\s+)/i, "");
    const tomorrow = /\btomorrow\b/i.test(rest);
    rest = rest.replace(/\btomorrow\b/i, "").trim();

    let hh = -1;
    let mm = 0;
    const tm = rest.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\b/i);
    if (tm && tm.index !== undefined) {
      hh = (parseInt(tm[1], 10) % 12) + (tm[3].toLowerCase() === "p" ? 12 : 0);
      mm = tm[2] ? parseInt(tm[2], 10) : 0;
      rest = (rest.slice(0, tm.index) + rest.slice(tm.index + tm[0].length))
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^(?:to\s+|that\s+)/i, "");
    }

    const title = rest || "Reminder";
    const params: Record<string, string> = { title };
    let ack = `Setting a reminder: ${title}`;

    if (hh >= 0 || tomorrow) {
      const d = new Date();
      if (tomorrow) d.setDate(d.getDate() + 1);
      if (hh >= 0) {
        d.setHours(hh, mm, 0, 0);
        if (!tomorrow && d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); // past → tomorrow
      } else {
        d.setHours(9, 0, 0, 0); // "tomorrow" with no time → 9 am
      }
      params.year = String(d.getFullYear());
      params.month = String(d.getMonth() + 1);
      params.day = String(d.getDate());
      params.hour = String(d.getHours());
      params.minute = String(d.getMinutes());
      ack = `Setting a reminder for ${d.toLocaleString([], {
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      })}: ${title}`;
    }
    return { action: "create-reminder", params, ack };
  }

  // whatsapp — "text Shreyas Hi on whatsapp", "send Hi to Shreyas on whatsapp", "whatsapp Shreyas Hi"
  if (/whats\s*app/i.test(text)) {
    // "send <message> to <who> on whatsapp"
    m = text.match(
      /^(?:please\s+)?(?:send|text|message)\s+["']?(.+?)["']?\s+to\s+(.+?)\s+(?:on|via|in|through|using)\s+whats\s*app$/i,
    );
    if (m) {
      const message = m[1].trim();
      const contact = m[2].trim();
      return {
        action: "send-whatsapp",
        params: { contact, message },
        ack: `Sending "${message}" to ${contact} on WhatsApp`,
      };
    }
    // "send <who> a whatsapp message that/saying <message>"
    m = text.match(
      /^(?:please\s+)?send\s+(.+?)\s+a\s+whats\s*app(?:\s+(?:message|text|msg))?[\s:,]+(?:that\s+|saying\s+)?(.+)$/i,
    );
    if (m) {
      const contact = m[1].trim();
      const message = m[2].trim();
      return {
        action: "send-whatsapp",
        params: { contact, message },
        ack: `Sending "${message}" to ${contact} on WhatsApp`,
      };
    }
    // "text/message/tell <who> on whatsapp that/saying <message>"
    m = text.match(
      /^(?:please\s+)?(?:text|message|tell)\s+(.+?)\s+(?:on|via|in|through|using)\s+whats\s*app[\s:,]+(?:that\s+|saying\s+)?(.+)$/i,
    );
    if (m) {
      const contact = m[1].trim();
      const message = m[2].trim();
      return {
        action: "send-whatsapp",
        params: { contact, message },
        ack: `Sending "${message}" to ${contact} on WhatsApp`,
      };
    }
    // "text <who> <message> on whatsapp" / "whatsapp <who> <message>"
    m = text.match(
      /^(?:please\s+)?(?:text|message|whatsapp)\s+(\S+)\s+(?:saying\s+|that\s+)?["']?(.+?)["']?(?:\s+(?:on|via|in|through|using)\s+whats\s*app)?$/i,
    );
    if (m) {
      const contact = m[1].trim();
      const message = m[2].trim();
      return {
        action: "send-whatsapp",
        params: { contact, message },
        ack: `Sending "${message}" to ${contact} on WhatsApp`,
      };
    }
  }

  // take/create a note <x>
  m = text.match(/^(?:please\s+)?(?:take|create|make)\s+a\s+note(?:\s+(?:that|about|saying|:))?\s*(.*)$/i);
  if (m) {
    return {
      action: "create-note",
      params: { title: "JARVIS Note", body: m[1]?.trim() ?? "" },
      ack: "Creating a note",
    };
  }

  return null;
}

export const useJarvis = create<JarvisState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  messages: [],
  models: [],
  status: "checking",
  listening: false,
  speaking: false,
  wakeFlare: false,
  interimTranscript: "",
  pendingImages: [],
  pendingPlan: null,
  toolTrail: [],
  agentEnabled: true,
  liveVision: false,
  pendingCameraQuestion: null,
  memoryFacts: [],
  skills: [],
  history: [],
  activePanel: "chat",
  uiMode: "full",
  bootTime: Date.now(),
  tokensPerSec: 0,

  init: async () => {
    // Restore settings + memory from local disk (Electron) if available.
    const bridge = window.jarvis;
    if (bridge) {
      const saved = (await bridge.settings.load()) as Partial<Settings> | null;
      if (saved) {
        const merged = { ...DEFAULT_SETTINGS, ...saved };
        // v2 migration: Kokoro became opt-in after performance issues.
        if (!saved.settingsVersion || saved.settingsVersion < 2) {
          merged.ttsEngine = "system";
          merged.settingsVersion = 2;
          bridge.settings.save(merged);
        }
        // The antigravity core was removed from Settings — coerce old saves.
        if (merged.coreStyle !== "orb") merged.coreStyle = "orb";
        set({ settings: merged });
      }
    }
    // Theme + sound (audio starts on first user gesture per browser policy).
    applyThemeToDOM(getTheme(get().settings.theme));
    setSoundEnabled(get().settings.soundEnabled);
    const armAudio = () => {
      if (get().settings.soundEnabled) startHum();
      window.removeEventListener("pointerdown", armAudio);
    };
    window.addEventListener("pointerdown", armAudio);
    if (bridge) {
      const mem = (await bridge.memory.load()) as {
        facts?: MemoryFact[];
        messages?: ChatMessage[]; // legacy format — becomes a history entry
        history?: ChatMessage[][];
      } | null;
      if (mem?.facts) set({ memoryFacts: mem.facts });
      // Every launch starts a FRESH conversation; the past lives in history.
      const history = (mem?.history ?? []).filter((s) => s.length > 0);
      if (mem?.messages?.length) history.push(mem.messages);
      set({ history: history.slice(-10), messages: [] });
    }
    // Installed apps → fuzzy matching + command-recognizer vocabulary.
    if (bridge) {
      bridge.apps
        .list()
        .then((apps) => {
          installedApps = apps;
          setCommandVocabulary(apps);
        })
        .catch(() => {});
    }
    // Speech-engine progress messages appear right in the chat.
    const postNotice = (message: string) =>
      set((st) => ({
        messages: [
          ...st.messages,
          { id: uid(), role: "assistant" as const, content: message, timestamp: Date.now() },
        ],
      }));
    setVoiceNotifier(postNotice);
    setKokoroNotifier(postNotice);
    setElevenNotifier(postNotice);

    // Give the agent's tools access to store capabilities.
    bindToolContext({
      captureScreenFrame: async () => {
        const res = await window.jarvis?.screenshot.captureScreen();
        return res?.ok && res.dataUrl ? prepareImage(res.dataUrl) : null;
      },
      analyzeImage: (dataUrl, prompt) => analyzeImageOnce(get, dataUrl, prompt),
      rememberFact: (text) => get().addMemoryFact(text),
      getMemoryFacts: () => get().memoryFacts.map((f) => f.text),
      openApp: async (name) => {
        const res = await window.jarvis?.automation.openApp(name);
        if (res?.ok && res.plan) {
          const exec = await window.jarvis!.automation.execute(res.plan.id);
          return exec?.ok ? `Opened ${name}.` : `Failed to open ${name}: ${exec?.error ?? ""}`;
        }
        return `Couldn't open ${name}: ${res?.error ?? ""}`;
      },
      requestApproval: (action, params, description) =>
        requestApprovalPromise(get, action, params, description),
      getSettings: () => get().settings,
      refreshSkills: async () => {
        try {
          const skills = await window.jarvis!.skills.list();
          set({ skills });
        } catch {
          /* noop */
        }
      },
      addScheduledTask: (t) => {
        const task: ScheduledTask = {
          id: uid(),
          name: t.name,
          prompt: t.prompt,
          kind: t.kind,
          time: t.time,
          everyMinutes: t.everyMinutes,
          at: t.at,
          enabled: true,
          lastRun: Date.now(), // start counting from creation
        };
        get().updateSettings({
          scheduledTasks: [...(get().settings.scheduledTasks ?? []), task],
        });
        return `Scheduled "${task.name}" — ${describeSchedule(task)}. The user can manage it in Settings.`;
      },
      listScheduledTasks: () => {
        const ts = get().settings.scheduledTasks ?? [];
        if (!ts.length) return "No scheduled tasks.";
        return ts
          .map(
            (t) => `• ${t.name} — ${describeSchedule(t)}${t.enabled ? "" : " (paused)"}: ${t.prompt}`,
          )
          .join("\n");
      },
    });

    // Push voice config + warm up the neural voice in the background.
    const s0 = get().settings;
    setVoiceConfig({
      whisperUrl: s0.whisperUrl,
      ttsEngine: s0.ttsEngine,
      kokoroVoice: s0.kokoroVoice,
      hindiMode: s0.hindiMode,
      elevenKey: s0.elevenKey,
    });
    setElevenConfig({ apiKey: s0.elevenKey, voiceId: s0.elevenVoice });
    if (s0.ttsEngine === "kokoro" && s0.voiceEnabled) void ensureKokoro();
    // Load the skills catalog (names + descriptions only — instructions load
    // on demand via the load_skill tool).
    if (bridge) {
      try {
        set({ skills: await bridge.skills.list() });
      } catch {
        /* skills are optional */
      }
    }
    await get().refreshModels();
    // Warm up the LLM in the background so the first question is fast.
    // Uses the exact same prompt builder as sendMessage — Ollama's prefix
    // cache only helps when the prompts share the same beginning.
    // Boot sequence: warm the model in the background, run the biometric
    // gate, THEN greet — so the model is hot by the time the face clears.
    if (!bootGreeted) {
      bootGreeted = true;
      if (get().settings.model && get().status === "online") {
        void warmUpModel(get().settings, buildSystemPrompt(get()), get().agentEnabled);
      }
      verifiedUser = await bootFaceAuth();
      void bootGreeting(get, set);
    }
    // Gesture control (opt-in — keeps the camera live while on).
    if (get().settings.gesturesEnabled) void startGestures(gestureHandlers(get));
    // Arm the "Jarvis" wake word.
    if (get().settings.wakeWordEnabled) {
      startWakeWord(() => get().onWake());
    }
    // Poll provider status every 15 s.
    setInterval(async () => {
      if (get().status === "thinking") return;
      const ok = await checkProvider(get().settings);
      set({ status: ok ? "online" : "offline" });
    }, 15_000);

    // Scheduled tasks — checked twice a minute; at most one fires per tick,
    // and only while idle (never interrupts a conversation or approval).
    setInterval(() => {
      const st = get();
      if (st.status !== "online" || st.pendingPlan) return;
      const due = (st.settings.scheduledTasks ?? []).find((t) => taskDue(t, new Date()));
      if (!due) return;
      get().updateSettings({
        scheduledTasks:
          due.kind === "once"
            ? st.settings.scheduledTasks.filter((t) => t.id !== due.id) // one-shot: consumed
            : st.settings.scheduledTasks.map((t) =>
                t.id === due.id ? { ...t, lastRun: Date.now() } : t,
              ),
      });
      // A reminder nobody hears is useless: fire a native notification and
      // make sure the agent's response is spoken aloud.
      if (due.kind === "once" && "Notification" in window) {
        try {
          new Notification("JARVIS", { body: due.name.replace(/^Reminder: /, "") });
        } catch {
          /* notifications unavailable */
        }
      }
      if (st.settings.voiceEnabled) voiceConversation = true;
      get().sendMessage(`[Scheduled task — ${due.name}] ${due.prompt}`);
    }, 30_000);
  },

  refreshModels: async () => {
    set({ status: "checking" });
    const s = get().settings;
    const ok = await checkProvider(s);
    const models = ok ? await listModels(s) : [];
    const patch: Partial<JarvisState> = { models, status: ok ? "online" : "offline" };
    if (models.length && !models.some((m) => m.name === s.model)) {
      patch.settings = { ...s, model: models[0].name };
    }
    set(patch as JarvisState);
  },

  updateSettings: (patch) => {
    const prev = get().settings;
    const settings = { ...prev, ...patch };
    set({ settings });
    window.jarvis?.settings.save(settings);
    if (patch.wakeWordEnabled !== undefined && patch.wakeWordEnabled !== prev.wakeWordEnabled) {
      stopWakeWord();
      if (patch.wakeWordEnabled) startWakeWord(() => get().onWake());
    }
    if (patch.theme && patch.theme !== prev.theme) applyThemeToDOM(getTheme(patch.theme));
    if (
      patch.whisperUrl !== undefined ||
      patch.ttsEngine !== undefined ||
      patch.kokoroVoice !== undefined ||
      patch.hindiMode !== undefined ||
      patch.elevenKey !== undefined
    ) {
      setVoiceConfig({
        whisperUrl: settings.whisperUrl,
        ttsEngine: settings.ttsEngine,
        kokoroVoice: settings.kokoroVoice,
        hindiMode: settings.hindiMode,
        elevenKey: settings.elevenKey,
      });
      if (patch.ttsEngine === "kokoro") void ensureKokoro();
    }
    if (patch.elevenKey !== undefined || patch.elevenVoice !== undefined) {
      setElevenConfig({ apiKey: settings.elevenKey, voiceId: settings.elevenVoice });
    }
    if (patch.gesturesEnabled !== undefined && patch.gesturesEnabled !== prev.gesturesEnabled) {
      if (patch.gesturesEnabled) void startGestures(gestureHandlers(get));
      else stopGestures();
    }
    if (patch.soundEnabled !== undefined && patch.soundEnabled !== prev.soundEnabled) {
      setSoundEnabled(patch.soundEnabled);
      if (patch.soundEnabled) startHum();
    }
  },

  setActivePanel: (activePanel) => {
    if (get().activePanel !== activePanel) playCue("panel");
    set({ activePanel });
  },

  setUiMode: (mode) => {
    const prev = get().uiMode;
    if (prev === mode) return;
    playCue("panel");
    set({ uiMode: mode });
    // leave the previous window shape first, then enter the new one
    if (prev === "mini") void window.jarvis?.windowCtl.setMini(false);
    if (prev === "island") void window.jarvis?.windowCtl.setIsland(false);
    if (mode === "mini") void window.jarvis?.windowCtl.setMini(true);
    if (mode === "island") void window.jarvis?.windowCtl.setIsland(true, 300, 64);
  },

  setAgentEnabled: (on) => set({ agentEnabled: on }),

  sendMessage: (text) => {
    const trimmed = text.trim();
    const { pendingImages, settings, messages, memoryFacts, status } = get();
    if (!trimmed && pendingImages.length === 0) return;

    // Actionable command? Route to macOS automation instead of the model.
    if (window.jarvis && pendingImages.length === 0) {
      const intent = parseIntent(trimmed);
      if (intent) {
        playCue("send");
        const isCamera = intent.action === "__camera";
        const isInternal = intent.action.startsWith("__");
        const instant = isInternal || AUTO_APPROVED.has(intent.action);
        set({
          messages: [
            ...messages,
            { id: uid(), role: "user", content: trimmed, timestamp: Date.now() },
            {
              id: uid(),
              role: "assistant",
              content: instant ? `${intent.ack}…` : `${intent.ack} — approve the action to proceed.`,
              timestamp: Date.now(),
            },
          ],
        });
        if (voiceConversation) {
          get().speakText(intent.ack);
          // keep the voice flag so the camera analysis is also spoken
          if (!isCamera) voiceConversation = false;
        }
        if (isCamera) {
          get().startLiveVision(intent.params.prompt);
        } else if (intent.action === "__screen") {
          // capture happens async; the frame lands in pendingImages, then we ask
          const prompt = intent.params.prompt;
          get()
            .captureScreen()
            .then(() => {
              if (get().pendingImages.length) get().sendMessage(prompt);
            });
        } else if (intent.action === "__face") {
          void (async () => {
            const raw = await recognizeFaces();
            // Single known face → address the user directly, JARVIS style.
            const m2 = raw.match(/^On camera: ([^.]+)\.$/);
            let phrased = raw;
            if (m2 && !/unknown/i.test(m2[1]) && !m2[1].includes(" and ")) {
              phrased = `It's you, sir — ${m2[1]}. Biometric match confirmed.`;
            }
            set((st) => ({
              messages: [
                ...st.messages,
                { id: uid(), role: "assistant" as const, content: phrased, timestamp: Date.now() },
              ],
            }));
            if (speechActive(get()) || voiceConversation) get().speakText(phrased);
            voiceConversation = false;
          })();
        } else if (intent.action === "__hindi" || intent.action === "__english") {
          const on = intent.action === "__hindi";
          if (on && !get().settings.elevenKey) {
            set((st) => ({
              messages: st.messages.map((m, i) =>
                i === st.messages.length - 1
                  ? { ...m, content: "Hindi mode needs your ElevenLabs API key — add it in Settings → Voice first." }
                  : m,
              ),
            }));
          } else {
            get().updateSettings({ hindiMode: on });
            if (!voiceConversation && speechActive(get())) get().speakText(intent.ack);
          }
          voiceConversation = false;
        } else if (intent.action === "__mini") {
          get().setUiMode("mini");
          voiceConversation = false;
        } else if (intent.action === "__island") {
          get().setUiMode("island");
          voiceConversation = false;
        } else if (intent.action === "__full") {
          get().setUiMode("full");
          voiceConversation = false;
        } else if (intent.action === "phone-call") {
          // Resolve the EXACT number ourselves — never let the model retype
          // digits (it mangles them). Name → memory lookup; number → verbatim.
          const raw = intent.params.contact;
          let number = raw.replace(/[^\d+]/g, "");
          if (!/^\+?\d{3,}$/.test(number)) {
            const found = phoneFromMemory(raw, memoryFacts.map((f) => f.text));
            number = found ?? "";
          }
          if (!number) {
            set((st) => ({
              messages: st.messages.map((m, i) =>
                i === st.messages.length - 1
                  ? {
                      ...m,
                      content: `I don't have a number saved for "${raw}". Tell me their number (e.g. "${raw}'s number is +91…") and I'll remember it, then I can call.`,
                    }
                  : m,
              ),
            }));
            if (voiceConversation) get().speakText(`I don't have a number saved for ${raw}.`);
            voiceConversation = false;
            return;
          }
          get().requestAction("phone-call", { number });
        } else {
          // WhatsApp: prefer a number Jarvis remembered over a Contacts lookup.
          if (intent.action === "send-whatsapp" && !/^\+?[\d\s\-()]+$/.test(intent.params.contact)) {
            const num = phoneFromMemory(intent.params.contact, memoryFacts.map((f) => f.text));
            if (num) intent.params.contact = num;
          }
          get().requestAction(intent.action, intent.params);
        }
        return;
      }
    }

    if (status === "offline") {
      set({
        messages: [
          ...messages,
          {
            id: uid(),
            role: "assistant",
            content:
              "I can't reach the local model server. Start Ollama (`ollama serve`) or check the provider URL in Settings.",
            timestamp: Date.now(),
          },
        ],
      });
      return;
    }

    // In live vision mode, every question automatically sees the current frame.
    let images = pendingImages.length ? [...pendingImages] : [];
    if (images.length === 0 && get().liveVision && liveFrameProvider) {
      const frame = liveFrameProvider();
      if (frame) images = [frame];
    }

    const userMsg: ChatMessage = {
      id: uid(),
      role: "user",
      content: trimmed || "Analyze this image.",
      images: images.length ? images : undefined,
      timestamp: Date.now(),
    };
    const assistantMsg: ChatMessage = {
      id: uid(),
      role: "assistant",
      content: "",
      timestamp: Date.now(),
      streaming: true,
    };
    playCue("send");
    set({
      messages: [...messages, userMsg, assistantMsg],
      pendingImages: [],
      status: "thinking",
    });
    let tokAccum = 0;
    let tokStamp = Date.now();
    speechBuf = "";
    firstFlushDone = false;
    if (speechActive(get())) {
      stopSpeaking();
      // instant verbal acknowledgment while the model thinks
      if (voiceConversation) {
        enqueueSentence(get, ACKS[Math.floor(Math.random() * ACKS.length)]);
        firstFlushDone = true; // ack covers the gap; wait for a full first sentence
      }
    }

    (async () => {
      const hasImages = !!userMsg.images?.length;
      let model = settings.model;
      let systemPrompt = buildSystemPrompt(get());
      if (hasImages) {
        const vm = await resolveVisionModel(settings);
        if (vm) {
          model = vm;
          systemPrompt = VISION_PROMPT;
        } else {
          finishAssistant(
            set,
            get,
            assistantMsg.id,
            "No vision-capable model found. Pull one with `ollama pull llama3.2-vision` or `ollama pull llava`, then try again.",
          );
          return;
        }
      }

      // Keep the resent context tight — long histories force the model to
      // re-process a large prompt every turn, which reads as "slow".
      const history = get()
        .messages.filter((m) => m.id !== assistantMsg.id)
        .slice(-12)
        .map((m, i, arr) => ({
          ...m,
          // only the newest message keeps its images; old ones send text only
          images: i === arr.length - 1 ? m.images : undefined,
        }));

      // Tokens are batched into ~90 ms flushes — rendering per-token froze
      // the UI at high generation speeds.
      let streamBuf = "";
      let streamTimer: number | null = null;
      const flushStream = () => {
        streamTimer = null;
        if (!streamBuf) return;
        const chunk = streamBuf;
        streamBuf = "";
        set((st) => ({
          messages: st.messages.map((m) =>
            m.id === assistantMsg.id ? { ...m, content: m.content + chunk } : m,
          ),
        }));
      };

      const onToken = (token: string) => {
        tokAccum += Math.max(1, token.length / 4);
        const now = Date.now();
        if (now - tokStamp > 600) {
          set({ tokensPerSec: Math.round((tokAccum * 1000) / (now - tokStamp)) });
          tokAccum = 0;
          tokStamp = now;
        }
        speakStreamed(get, token);
        streamBuf += token;
        if (streamTimer === null) streamTimer = window.setTimeout(flushStream, 90);
      };
      const onDone = (full: string) => {
        if (streamTimer !== null) {
          window.clearTimeout(streamTimer);
          streamTimer = null;
        }
        set({ toolTrail: [] });
        finishAssistant(set, get, assistantMsg.id, full || "…");
        // Skip memory capture on vision turns — running the chat model right
        // after would evict the vision model, making the NEXT vision question
        // pay a full reload.
        if (!userMsg.images?.length) void autoCaptureMemory(get, userMsg.content, full);
        flushSpeech(get);
        if (voiceConversation) {
          followUpArmed = true;
          if (!speechActive(get())) maybeFollowUp(get);
        }
        voiceConversation = false;
      };
      const onError = (err: string) => {
        set({ toolTrail: [] });
        finishAssistant(set, get, assistantMsg.id, `⚠︎ ${err}`);
      };

      // Agent mode: local Ollama + text turn → give the model its toolbox.
      const canUseTools =
        get().agentEnabled && !hasImages && settings.provider === "ollama" && !!window.jarvis;

      if (canUseTools) {
        activeStream = runAgent(
          settings,
          history,
          systemPrompt +
            "\n\nYou have tools available — use them to take real action or fetch live data " +
            "instead of guessing. After tools return, answer the user naturally and concisely. " +
            "If you just completed a novel multi-step task the user may repeat, offer to save it " +
            "as a skill (save_skill).",
          model,
          onToken,
          onDone,
          onError,
          (label) => set((st) => ({ toolTrail: [...st.toolTrail, label] })),
        );
      } else {
        activeStream = streamChat(settings, history, systemPrompt, { model }, onToken, onDone, onError);
      }
    })();
  },

  stopGeneration: () => {
    activeStream?.abort();
    activeStream = null;
  },

  clearChat: () => {
    get().stopGeneration();
    // archive the session being cleared instead of destroying it
    const current = get().messages;
    if (current.length) {
      set((st) => ({ history: [...st.history, current].slice(-10) }));
    }
    set({ messages: [], status: "online" });
    persistMemory(get);
  },

  attachImage: async (dataUrl) => {
    const prepared = await prepareImage(dataUrl);
    set((st) => ({ pendingImages: [...st.pendingImages, prepared].slice(0, 4) }));
  },

  removeImage: (index) =>
    set((st) => ({ pendingImages: st.pendingImages.filter((_, i) => i !== index) })),

  captureScreen: async () => {
    const res = await window.jarvis?.screenshot.captureScreen();
    if (res?.ok && res.dataUrl) {
      await get().attachImage(res.dataUrl);
      set({ activePanel: "chat" });
    }
  },

  startLiveVision: (question) =>
    set({ liveVision: true, pendingCameraQuestion: question ?? null, activePanel: "chat" }),

  stopLiveVision: () => set({ liveVision: false, pendingCameraQuestion: null }),

  clearPendingCameraQuestion: () => set({ pendingCameraQuestion: null }),

  analyzeLive: async () => {
    const st = get();
    if (st.status !== "online" || !st.liveVision || !liveFrameProvider) return;
    const frame = liveFrameProvider();
    if (!frame) return;
    const vm = await resolveVisionModel(st.settings);
    if (!vm) return;

    const asst: ChatMessage = {
      id: uid(),
      role: "assistant",
      content: "",
      timestamp: Date.now(),
      streaming: true,
    };
    set((s) => ({ messages: [...s.messages, asst], status: "thinking" }));

    activeStream = streamChat(
      st.settings,
      [
        {
          id: uid(),
          role: "user",
          content:
            "Live camera frame. In one or two short sentences, say what you see — focus on anything new, notable, or in the person's hands.",
          images: [frame],
          timestamp: Date.now(),
        },
      ],
      VISION_PROMPT,
      { model: vm },
      (token) => {
        speakStreamed(get, token);
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === asst.id ? { ...m, content: m.content + token } : m,
          ),
        }));
      },
      (full) => {
        finishAssistant(set, get, asst.id, full || "…");
        flushSpeech(get);
      },
      (err) => finishAssistant(set, get, asst.id, `⚠︎ ${err}`),
    );
  },

  toggleListening: () => {
    const { listening } = get();
    if (listening) {
      stopListening();
      stopMicMeter();
      set({ listening: false, interimTranscript: "" });
      return;
    }
    stopSpeaking();
    const started = startListening(
      (transcript, isFinal) => {
        if (isFinal) {
          set({ interimTranscript: "" });
          voiceConversation = true; // spoken question → spoken answer
          get().sendMessage(transcript);
        } else {
          set({ interimTranscript: transcript });
        }
      },
      () => {
        stopMicMeter();
        set({ listening: false, interimTranscript: "" });
        // Surface speech-engine failures instead of failing silently.
        if (sttStatus.lastError && !sttStatus.gotResult && !sttErrorShown) {
          sttErrorShown = true;
          set((st) => ({
            messages: [
              ...st.messages,
              {
                id: uid(),
                role: "assistant" as const,
                content:
                  `⚠︎ Speech recognition failed (error: **${sttStatus.lastError}**).\n\n` +
                  (sttStatus.lastError === "network" || sttStatus.lastError === "service-not-allowed"
                    ? "This Electron build can't reach Chromium's speech service — a known Electron limitation. Tell me and I'll switch JARVIS to a fully local speech engine (Parakeet) so voice and the wake word work offline."
                    : sttStatus.lastError === "not-allowed"
                      ? "Microphone permission was denied. Enable it in System Settings → Privacy & Security → Microphone, then restart JARVIS."
                      : "Check microphone permissions and try again."),
                timestamp: Date.now(),
              },
            ],
          }));
        }
        // Re-arm the wake word after command listening ends.
        if (get().settings.wakeWordEnabled) {
          stopWakeWord();
          startWakeWord(() => get().onWake());
        }
      },
    );
    if (started) startMicMeter();
    set({ listening: started });
  },

  onWake: () => {
    if (get().listening) return;
    // Self-trigger guard: while JARVIS is speaking (or just finished — TTS
    // echo lingers), the wake recognizer is hearing the speakers, not the
    // user. Ignoring these prevents JARVIS interrupting its own responses.
    if (get().speaking || Date.now() - lastSpokeAt < 1500) return;
    playCue("wake");
    // barge-in on generation: saying "Jarvis" while it thinks silently
    if (get().status === "thinking") get().stopGeneration();
    followUpArmed = false;
    // orb flare + immediately drop into listening mode
    set({ wakeFlare: true });
    setTimeout(() => set({ wakeFlare: false }), 1400);
    get().toggleListening();
  },

  speakText: (text) => {
    if (!get().settings.voiceEnabled) return;
    set({ speaking: true });
    speak(text, { rate: get().settings.voiceRate, voiceName: get().settings.voiceName }, () => {
      lastSpokeAt = Date.now();
      set({ speaking: false });
    });
  },

  stopVoice: () => {
    speechBuf = "";
    stopSpeaking();
    lastSpokeAt = Date.now();
    set({ speaking: false });
  },

  requestAction: async (action, params) => {
    const res = await window.jarvis?.automation.plan(action, params);
    if (!res) return;
    if (res.ok && res.plan) {
      // Benign actions (opening apps) skip the approval gate entirely.
      if (AUTO_APPROVED.has(action)) {
        const exec = await window.jarvis!.automation.execute(res.plan.id);
        if (!exec?.ok) {
          set((st) => ({
            messages: [
              ...st.messages,
              {
                id: uid(),
                role: "assistant",
                content: `⚠︎ Failed — ${exec?.error ?? "unknown error"}`,
                timestamp: Date.now(),
              },
            ],
          }));
        }
        return;
      }
      set({ pendingPlan: res.plan });
    } else
      set((st) => ({
        messages: [
          ...st.messages,
          {
            id: uid(),
            role: "assistant",
            content: `⚠︎ ${res.error ?? "Action unavailable"}`,
            timestamp: Date.now(),
          },
        ],
      }));
  },

  approvePlan: async () => {
    const plan = get().pendingPlan;
    if (!plan) return;
    playCue("confirm");
    set({ pendingPlan: null });
    const res = await window.jarvis?.automation.execute(plan.id);

    // If a tool is waiting on this approval, feed the result back to the agent
    // (no separate chat message — the agent narrates the outcome itself).
    if (toolApprovalResolver) {
      const resolve = toolApprovalResolver;
      toolApprovalResolver = null;
      resolve(res?.ok ? `Done — ${plan.description}. ${res.output ?? ""}`.trim() : `Failed: ${res?.error ?? "error"}`);
      return;
    }

    const note = res?.ok
      ? `✓ Done — ${plan.description}${res.output ? `\n\n\`\`\`\n${res.output}\n\`\`\`` : ""}`
      : `⚠︎ Failed — ${res?.error ?? "unknown error"}`;
    set((st) => ({
      messages: [
        ...st.messages,
        { id: uid(), role: "assistant", content: note, timestamp: Date.now() },
      ],
    }));
  },

  rejectPlan: () => {
    playCue("deny");
    set({ pendingPlan: null });
    if (toolApprovalResolver) {
      const resolve = toolApprovalResolver;
      toolApprovalResolver = null;
      resolve("The user denied this action.");
    }
  },

  addMemoryFact: (text) => {
    if (!text.trim()) return;
    set((st) => ({
      memoryFacts: [...st.memoryFacts, { id: uid(), text: text.trim(), createdAt: Date.now() }],
    }));
    persistMemory(get);
  },

  removeMemoryFact: (id) => {
    set((st) => ({ memoryFacts: st.memoryFacts.filter((f) => f.id !== id) }));
    persistMemory(get);
  },

  clearMemory: () => {
    set({ memoryFacts: [] });
    window.jarvis?.memory.clear();
  },

  clearHistory: () => {
    set({ history: [] });
    persistMemory(get);
  },
}));

function finishAssistant(
  set: (fn: (st: JarvisState) => Partial<JarvisState>) => void,
  get: () => JarvisState,
  id: string,
  content: string,
) {
  activeStream = null;
  set((st) => ({
    messages: st.messages.map((m) => (m.id === id ? { ...m, content, streaming: false } : m)),
    status: "online",
  }));
  persistMemory(get);
}

function persistMemory(get: () => JarvisState) {
  const { memoryFacts, messages, history } = get();
  const sessions = [...history, messages.slice(-50)].filter((s) => s.length > 0).slice(-10);
  window.jarvis?.memory.save({ facts: memoryFacts, history: sessions });
}

/**
 * The single system-prompt builder — used by sendMessage AND the launch
 * warmup so Ollama's prefix cache always hits. Persona, memory facts,
 * developer mode, then the skills catalog.
 */
function buildSystemPrompt(st: JarvisState): string {
  // ORDER MATTERS for speed: stable content (persona, skills) comes first so
  // the model's prompt cache survives; memory facts go LAST because they
  // change over time — a new fact then only invalidates the tail.
  let p = st.settings.systemPrompt;
  if (st.settings.developerMode) {
    p +=
      "\n\nDeveloper mode is ON: give expert-level technical answers with code, be direct, skip caveats.";
  }
  if (st.settings.hindiMode) {
    p +=
      "\n\nHINDI MODE is ON: the user speaks Hindi/Hinglish. Reply in natural, conversational Hindi " +
      "(Devanagari script; keep technical terms in English where that's natural). " +
      "Tool calls still use English tool names and arguments.";
  }
  if (st.skills.length) {
    p +=
      "\n\nSkills catalog — when a task matches one of these, call load_skill first and follow its instructions:\n" +
      st.skills.map((s) => `- ${s.name}: ${s.description}`).join("\n");
  }
  if (st.memoryFacts.length) {
    p +=
      "\n\nThings to remember about the user:\n" +
      st.memoryFacts.map((f) => `- ${f.text}`).join("\n");
  }
  return p;
}

/** Human-readable schedule, e.g. "daily at 08:00" / "once at 10:07 PM". */
function describeSchedule(t: ScheduledTask): string {
  if (t.kind === "daily") return `daily at ${t.time}`;
  if (t.kind === "once")
    return `once at ${new Date(t.at ?? 0).toLocaleString([], {
      hour: "2-digit",
      minute: "2-digit",
      month: "short",
      day: "numeric",
    })}`;
  return `every ${t.everyMinutes} min`;
}

/**
 * Boot greeting — composed BY the model from live context (time, system
 * state, scheduled tasks) + its memory of the user, so it's personal and
 * different every launch. Falls back to a canned line if the model is
 * unreachable. Doubles as the warmup request.
 */
async function bootGreeting(
  get: () => JarvisState,
  set: (fn: (st: JarvisState) => Partial<JarvisState>) => void,
) {
  const post = (content: string) => {
    set((st) => ({
      messages: [
        ...st.messages,
        { id: uid(), role: "assistant" as const, content, timestamp: Date.now() },
      ],
    }));
    get().speakText(content);
  };
  const hour = new Date().getHours();
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const s = get().settings;
  if (get().status !== "online" || !s.model || s.provider !== "ollama") {
    post(
      `${part}, sir — JARVIS interface online, but the model server is unreachable. Start Ollama and I'll be fully operational.`,
    );
    return;
  }
  const earsUp = await parakeetAvailable(s.whisperUrl);
  const tasks = (s.scheduledTasks ?? []).filter((t) => t.enabled);
  const now = new Date();
  const context =
    (verifiedUser
      ? `Biometric check PASSED — the person at the machine is ${verifiedUser}, verified by camera. Address them by name. `
      : "Biometric check was skipped — greet politely but don't assume who is present. ") +
    `Current time: ${now.toLocaleString([], { weekday: "long", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}. ` +
    `Boot check: ${get().models.length} local models ready; voice ears ${earsUp ? "online" : "still warming up"}; ` +
    (tasks.length
      ? `scheduled tasks armed: ${tasks.map((t) => t.name).join(", ")}.`
      : "no scheduled tasks.");
  try {
    const res = await fetch(`${s.ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: s.model,
        stream: false,
        keep_alive: "30m",
        ...thinkingOff(s.model),
        options: { temperature: 0.9, num_predict: 90, num_ctx: OLLAMA_NUM_CTX },
        ...(get().agentEnabled ? { tools: toolSchemas() } : {}),
        messages: [
          { role: "system", content: buildSystemPrompt(get()) },
          {
            role: "user",
            content:
              `${context}\n\nYou have just been powered on. Greet the user: 1-2 spoken sentences, warm, in character, ` +
              `appropriate to the time of day, and PERSONAL — where natural, weave in one specific thing you remember ` +
              `about them or something relevant to their day (a task, an ongoing project). Vary it; never a generic ` +
              `status report. No tools, no lists, no emojis. Output only the greeting.`,
          },
        ],
      }),
      signal: AbortSignal.timeout(60000),
    });
    const data = await res.json();
    const text = String(data.message?.content ?? "").trim();
    post(text || `${part}, sir — JARVIS online and fully operational. Ready when you are.`);
  } catch {
    post(`${part}, sir — JARVIS online and fully operational. Ready when you are.`);
  }
}

/** True when a scheduled task should fire now. */
function taskDue(t: ScheduledTask, now: Date): boolean {
  if (!t.enabled) return false;
  if (t.kind === "once") return now.getTime() >= (t.at ?? Infinity);
  if (t.kind === "interval") {
    const every = Math.max(5, t.everyMinutes ?? 60) * 60_000;
    return now.getTime() - (t.lastRun || 0) >= every;
  }
  // daily at HH:MM — fires once after that moment each day
  const [h = 9, m = 0] = (t.time ?? "09:00").split(":").map((n) => parseInt(n, 10) || 0);
  const todayAt = new Date(now);
  todayAt.setHours(h, m, 0, 0);
  return now.getTime() >= todayAt.getTime() && (t.lastRun || 0) < todayAt.getTime();
}

/**
 * Auto-memory capture (Hermes-style): after a completed exchange, a small
 * background model pass extracts NEW lasting facts about the user and files
 * them into the memory core. Best-effort, non-blocking, local-only.
 *
 * THROTTLED HARD: every capture run competes with the conversation for the
 * model's prompt cache, so captures run at most every 4 minutes and only
 * after 20 s of idle — chat speed always wins over memory freshness.
 */
let lastCaptureAt = 0;
async function autoCaptureMemory(get: () => JarvisState, userText: string, replyText: string) {
  const st = get();
  const s = st.settings;
  if (!s.autoMemory || s.provider !== "ollama" || !s.model) return;
  if (userText.trim().length < 12 || replyText.startsWith("⚠︎")) return;
  if (Date.now() - lastCaptureAt < 4 * 60_000) return;
  // wait for idle — never steal the model while the user is conversing
  await new Promise((r) => setTimeout(r, 20_000));
  if (get().status === "thinking" || get().listening || get().speaking) return;
  lastCaptureAt = Date.now();
  const known = st.memoryFacts.map((f) => f.text);
  try {
    const res = await fetch(`${s.ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: s.model,
        stream: false,
        keep_alive: "30m",
        options: { temperature: 0, num_predict: 200, num_ctx: OLLAMA_NUM_CTX },
        messages: [
          {
            role: "system",
            content:
              "You maintain a user's long-term memory. From the exchange, output a JSON array " +
              "(max 3 items) of NEW short facts about the user worth remembering permanently — " +
              "preferences, people, projects, places, important personal context. " +
              "Exclude anything transient, anything about this conversation itself, and anything " +
              "already in the known facts. Output ONLY the JSON array; output [] if nothing qualifies.",
          },
          {
            role: "user",
            content:
              `Known facts:\n${known.join("\n") || "(none)"}\n\n` +
              `User said: ${userText.slice(0, 500)}\n\nAssistant replied: ${replyText.slice(0, 500)}`,
          },
        ],
      }),
    });
    const data = await res.json();
    const match = String(data.message?.content ?? "").match(/\[[\s\S]*?\]/);
    if (!match) return;
    const facts: unknown = JSON.parse(match[0]);
    if (!Array.isArray(facts)) return;
    for (const f of facts.slice(0, 3)) {
      const text = String(f).trim();
      if (text.length < 6 || text.length > 200) continue;
      const lower = text.toLowerCase();
      const dup = get().memoryFacts.some((k) => {
        const kl = k.text.toLowerCase();
        return kl === lower || kl.includes(lower) || lower.includes(kl);
      });
      if (!dup) get().addMemoryFact(text);
    }
  } catch {
    /* memory capture is best-effort */
  }
}
