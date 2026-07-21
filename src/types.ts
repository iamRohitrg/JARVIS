/** Shared types across all JARVIS engines and UI. */

export type Role = "user" | "assistant" | "system";

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  images?: string[]; // data URLs attached for vision
  timestamp: number;
  streaming?: boolean;
}

export type ProviderKind = "ollama" | "lmstudio" | "llamacpp" | "anthropic" | "openai";

export interface ModelInfo {
  name: string;
  provider: ProviderKind;
  size?: number;
  family?: string;
  vision?: boolean;
}

export type EngineStatus = "online" | "offline" | "checking" | "thinking";

export interface ActionPlanPreview {
  id: string;
  action: string;
  description: string;
  preview: string;
}

export interface MemoryFact {
  id: string;
  text: string;
  createdAt: number;
}

/** A skill's catalog entry — full instructions load on demand. */
export interface SkillMeta {
  name: string;
  description: string;
}

/** A recurring or one-shot agent task (Hermes-style cron). */
export interface ScheduledTask {
  id: string;
  name: string;
  /** the prompt sent to the agent when the task fires */
  prompt: string;
  kind: "daily" | "interval" | "once";
  /** "HH:MM" 24h local time — for kind "daily" */
  time?: string;
  /** minutes between runs — for kind "interval" */
  everyMinutes?: number;
  /** epoch ms to fire at — for kind "once" (removed after firing) */
  at?: number;
  enabled: boolean;
  lastRun: number;
}

export interface Settings {
  provider: ProviderKind;
  ollamaUrl: string;
  lmstudioUrl: string;
  llamacppUrl: string;
  model: string;
  visionModel: string;
  cloudEnabled: boolean;
  anthropicKey: string;
  openaiKey: string;
  cloudModel: string;
  voiceEnabled: boolean;
  wakeWordEnabled: boolean;
  voiceRate: number;
  voiceName: string;
  autoSpeak: boolean;
  /** local Parakeet STT server (auto-started by the app; the only ears engine) */
  whisperUrl: string;
  /** true → STT server runs MLX Whisper (multilingual incl. Hindi) instead of Parakeet */
  earsMultilingual: boolean;
  /** Hindi mode: ears via ElevenLabs Scribe (cloud), replies in Hindi */
  hindiMode: boolean;
  /** "elevenlabs" = premium cloud voice, "kokoro" = local neural, "system" = macOS built-in */
  ttsEngine: "kokoro" | "system" | "elevenlabs";
  kokoroVoice: string;
  elevenKey: string;
  elevenVoice: string;
  /** after a spoken answer, automatically reopen the mic for a follow-up */
  continuousConversation: boolean;
  developerMode: boolean;
  temperature: number;
  systemPrompt: string;
  theme: string;
  soundEnabled: boolean;
  quality: "auto" | "high" | "low";
  coreStyle: "orb" | "antigravity";
  settingsVersion: number;
  /** background pass that saves lasting facts about the user automatically */
  autoMemory: boolean;
  /** hand-gesture control via the camera (MediaPipe, local) */
  gesturesEnabled: boolean;
  /** recurring agent tasks (managed in Settings or via the schedule_task tool) */
  scheduledTasks: ScheduledTask[];
}

export const DEFAULT_SETTINGS: Settings = {
  provider: "ollama",
  ollamaUrl: "http://localhost:11434",
  lmstudioUrl: "http://localhost:1234",
  llamacppUrl: "http://localhost:8080",
  model: "",
  visionModel: "",
  cloudEnabled: false,
  anthropicKey: "",
  openaiKey: "",
  cloudModel: "claude-sonnet-5",
  voiceEnabled: true,
  wakeWordEnabled: true,
  voiceRate: 1.0,
  voiceName: "",
  autoSpeak: false,
  whisperUrl: "http://localhost:8090",
  earsMultilingual: false,
  hindiMode: false,
  ttsEngine: "system",
  kokoroVoice: "bm_george",
  elevenKey: "",
  elevenVoice: "JBFqnCBsd6RMkjVDRZzb", // George — British male
  continuousConversation: true,
  developerMode: false,
  temperature: 0.7,
  theme: "midnight-titanium",
  soundEnabled: true,
  quality: "auto",
  coreStyle: "orb",
  settingsVersion: 2,
  autoMemory: true,
  gesturesEnabled: false,
  scheduledTasks: [],
  systemPrompt:
    "You are JARVIS, a refined, capable AI assistant running locally on Rohit's Mac mini M4. " +
    "Be concise, precise, and quietly witty. Address the user as 'sir' sparingly, only when natural. " +
    "You can help with questions, code, writing, planning, screen analysis, and macOS tasks.",
};

/** Bridge exposed by the Electron preload script. */
export interface JarvisBridge {
  platform: string;
  automation: {
    plan: (
      action: string,
      params: Record<string, string>,
    ) => Promise<{ ok: boolean; plan?: ActionPlanPreview; error?: string }>;
    execute: (planId: string) => Promise<{ ok: boolean; output?: string; error?: string }>;
    openApp: (name: string) => Promise<{ ok: boolean; plan?: ActionPlanPreview; error?: string }>;
  };
  screenshot: {
    captureScreen: () => Promise<{ ok: boolean; dataUrl?: string; error?: string }>;
  };
  clipboard: {
    read: () => Promise<string>;
    write: (text: string) => Promise<boolean>;
  };
  files: {
    search: (query: string) => Promise<{ ok: boolean; results?: string[]; error?: string }>;
    readText: (
      path: string,
    ) => Promise<{ ok: boolean; content?: string; name?: string; error?: string }>;
    pickImage: () => Promise<{ ok: boolean; dataUrl?: string; name?: string; error?: string }>;
  };
  memory: {
    load: () => Promise<unknown>;
    save: (data: unknown) => Promise<boolean>;
    clear: () => Promise<boolean>;
  };
  settings: {
    load: () => Promise<unknown>;
    save: (data: unknown) => Promise<boolean>;
  };
  vosk: {
    getModel: () => Promise<Uint8Array>;
    isCached: () => Promise<boolean>;
  };
  tools: {
    weather: (location: string) => Promise<string>;
    webSearch: (query: string) => Promise<string>;
    fetchPage: (url: string) => Promise<string>;
    systemInfo: () => Promise<string>;
    todayEvents: () => Promise<string>;
    unreadMail: () => Promise<string>;
    setVolume: (level: number) => Promise<string>;
    setBrightness: (level: number) => Promise<string>;
    media: (action: string) => Promise<string>;
    playMusic: (query: string, type: string) => Promise<string>;
    playYouTube: (query: string) => Promise<string>;
    openUrl: (url: string) => Promise<string>;
    chromeReadPage: () => Promise<string>;
  };
  apps: {
    list: () => Promise<string[]>;
  };
  windowCtl: {
    setMini: (mini: boolean) => Promise<boolean>;
    setIsland: (on: boolean, w?: number, h?: number) => Promise<boolean>;
    setIslandSize: (w: number, h: number) => Promise<boolean>;
  };
  skills: {
    list: () => Promise<SkillMeta[]>;
    read: (name: string) => Promise<{ ok: boolean; content?: string; error?: string }>;
    dir: () => Promise<string>;
    write: (
      name: string,
      description: string,
      instructions: string,
    ) => Promise<{ ok: boolean; name?: string; error?: string }>;
  };
  rag: {
    index: (folder: string, ollamaUrl: string) => Promise<string>;
    search: (query: string, ollamaUrl: string) => Promise<string>;
    status: () => Promise<{ folders: string[]; files: number; chunks: number }>;
  };
  phone: {
    status: () => Promise<{
      ok: boolean;
      adb?: boolean;
      connected?: boolean;
      serial?: string;
      model?: string;
    }>;
    connect: (address: string) => Promise<{ ok: boolean; serial?: string; model?: string; error?: string }>;
    openApp: (name: string) => Promise<string>;
    openUrl: (url: string) => Promise<string>;
    youtube: (query: string) => Promise<string>;
    call: (number: string) => Promise<string>;
    endCall: () => Promise<string>;
    sms: (number: string, message: string) => Promise<string>;
    key: (key: string) => Promise<string>;
    screenshot: () => Promise<{ ok: boolean; dataUrl?: string; error?: string }>;
    notifications: () => Promise<string>;
  };
  docs: {
    createWord: (
      filename: string,
      title: string,
      markdown: string,
    ) => Promise<{ ok: boolean; path?: string; error?: string }>;
    createExcel: (
      filename: string,
      sheetName: string,
      csv: string,
    ) => Promise<{ ok: boolean; path?: string; error?: string; rows?: number }>;
  };
}

declare global {
  interface Window {
    jarvis?: JarvisBridge;
  }
}
