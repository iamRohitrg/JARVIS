/**
 * ElevenLabs TTS — premium cloud voice, the most JARVIS-like option.
 *
 * Same queue contract as the Kokoro engine: sentences are synthesized and
 * played in order while the reply is still typing. Any failure (missing key,
 * quota exhausted, offline) falls back to the system voice per sentence, so
 * speech never goes silent.
 */

export const ELEVEN_VOICES = [
  { id: "JBFqnCBsd6RMkjVDRZzb", label: "George — British male (JARVIS)" },
  { id: "onwK4e9ZLuTAKqWW03F9", label: "Daniel — British male, deep" },
  { id: "pNInz6obpgDQGcFmaJgB", label: "Adam — American male" },
  { id: "EXAVITQu4vr4xnSDxMaL", label: "Sarah — American female" },
  { id: "XB0fDUnXU5powFXDhCwa", label: "Charlotte — British female" },
];

type Notifier = (msg: string) => void;
let notify: Notifier = () => {};
export function setElevenNotifier(fn: Notifier) {
  notify = fn;
}

/** Fallback speaker (system TTS), injected by voice.ts to avoid circular imports. */
let fallbackSpeak: ((text: string, rate: number, onDone?: () => void) => void) | null = null;
export function setElevenFallback(fn: typeof fallbackSpeak) {
  fallbackSpeak = fn;
}

const cfg = { apiKey: "", voiceId: "JBFqnCBsd6RMkjVDRZzb" };
let warned = false;
export function setElevenConfig(c: Partial<typeof cfg>) {
  Object.assign(cfg, c);
  warned = false; // config changed — allow a fresh diagnostic if it's wrong
}

/* --------------------------------- synthesis ------------------------------- */

async function generate(text: string, rate: number): Promise<Blob | null> {
  if (!cfg.apiKey) {
    if (!warned) {
      warned = true;
      notify(
        "⚠︎ ElevenLabs is selected but no API key is set — using the system voice. " +
          "Add your key in Settings → Voice (get one free at elevenlabs.io).",
      );
    }
    return null;
  }
  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${cfg.voiceId}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: { "xi-api-key": cfg.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          model_id: "eleven_flash_v2_5", // lowest-latency model
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75,
            speed: Math.max(0.7, Math.min(1.2, rate)),
          },
        }),
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.warn(`[eleven] HTTP ${res.status}:`, detail.slice(0, 200));
      if (!warned) {
        warned = true;
        notify(
          `⚠︎ ElevenLabs error ${res.status}${res.status === 401 ? " (invalid API key)" : res.status === 429 ? " (quota exhausted)" : ""} — falling back to the system voice.`,
        );
      }
      return null;
    }
    return await res.blob();
  } catch (e) {
    console.warn("[eleven] request failed:", e);
    return null;
  }
}

/* --------------------------------- playback -------------------------------- */

interface QueueItem {
  text: string;
  rate: number;
}

const queue: QueueItem[] = [];
let pumping = false;
let currentAudio: HTMLAudioElement | null = null;
let onQueueEmpty: (() => void) | null = null;
let epoch = 0; // bumped by elevenStop() to discard in-flight audio

export function elevenEnqueue(text: string, rate: number, onEmpty?: () => void) {
  if (onEmpty) onQueueEmpty = onEmpty;
  queue.push({ text, rate });
  void pump();
}

export function elevenStop() {
  epoch++;
  queue.length = 0;
  try {
    currentAudio?.pause();
  } catch {
    /* noop */
  }
  currentAudio = null;
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.length) {
      const myEpoch = epoch;
      const item = queue.shift()!;
      const blob = await generate(item.text, item.rate);
      if (epoch !== myEpoch) continue;
      if (!blob) {
        fallbackSpeak?.(item.text, item.rate);
        continue;
      }
      const played = await playBlob(blob);
      // Playback failure (e.g. codec/CSP issues) — don't go silent.
      if (!played && epoch === myEpoch) fallbackSpeak?.(item.text, item.rate);
    }
  } finally {
    pumping = false;
    if (queue.length === 0) onQueueEmpty?.();
  }
}

function playBlob(blob: Blob): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    currentAudio = audio;
    const done = (ok: boolean) => () => {
      URL.revokeObjectURL(url);
      if (currentAudio === audio) currentAudio = null;
      resolve(ok);
    };
    audio.onended = done(true);
    audio.onerror = (e) => {
      console.warn("[eleven] audio playback failed:", e);
      done(false)();
    };
    audio.onpause = () => {
      if (!audio.ended && audio.currentTime < (audio.duration || Infinity)) done(true)();
    };
    audio.play().catch((e) => {
      console.warn("[eleven] audio.play() rejected:", e);
      done(false)();
    });
  });
}
