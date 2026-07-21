/**
 * Voice engine — speech-to-text + text-to-speech.
 *
 * STT backends (same contract, auto-selected):
 *  • Electron app  → Parakeet (local server, auto-started) for all command
 *    transcription. Vosk is used ONLY for the always-on wake word (cheap,
 *    continuous). No Whisper/Vosk fallback for ears.
 *  • Plain browser → Web Speech API
 */
import { notifyVoice, voskStartWake, voskStopWake } from "./voskEngine";
import { parakeetAvailable, parakeetListen, parakeetStopListening, setSttConfig } from "./parakeet";
import { kokoroEnqueue, kokoroStop, setKokoroFallback } from "./kokoro";
import { elevenEnqueue, elevenStop, setElevenFallback } from "./elevenlabs";

const useVosk = () => !!window.jarvis;

/** Runtime voice configuration, pushed from the store on init/settings change. */
const voiceCfg = {
  whisperUrl: "http://localhost:8090",
  ttsEngine: "system" as "system" | "kokoro" | "elevenlabs",
  kokoroVoice: "bm_george",
  hindiMode: false,
  elevenKey: "",
};
export function setVoiceConfig(cfg: Partial<typeof voiceCfg>) {
  Object.assign(voiceCfg, cfg);
  setSttConfig({ scribe: voiceCfg.hindiMode, apiKey: voiceCfg.elevenKey });
}

/** which engine transcribed the last utterance — shown in System Status */
export const earsEngine = { value: "—" };
let parakeetWarned = false;

type STTCallback = (transcript: string, isFinal: boolean) => void;

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as any;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const sttSupported = () => useVosk() || getRecognitionCtor() !== null;

/** Last recognition error ("network", "not-allowed", …) — for diagnostics. */
export const sttStatus = { lastError: "", gotResult: false };

let activeRecognition: SpeechRecognitionLike | null = null;

export function startListening(onResult: STTCallback, onEnd: () => void): boolean {
  if (useVosk()) {
    (async () => {
      // Hindi mode → ElevenLabs Scribe transcribes; no local server needed.
      if (voiceCfg.hindiMode && voiceCfg.elevenKey) {
        earsEngine.value = "Scribe (हिंदी)";
        parakeetListen(voiceCfg.whisperUrl, onResult, onEnd);
        return;
      }
      if (voiceCfg.hindiMode && !voiceCfg.elevenKey) {
        notifyVoice(
          "⚠︎ Hindi mode needs your ElevenLabs API key (Settings → Voice) — falling back to the local ears.",
        );
      }
      // Local server — poll briefly since the model may still be loading
      // right after app launch.
      for (let attempt = 0; attempt < 12; attempt++) {
        const engine = await parakeetAvailable(voiceCfg.whisperUrl);
        if (engine) {
          earsEngine.value = engine;
          parakeetListen(voiceCfg.whisperUrl, onResult, onEnd);
          return;
        }
        await new Promise((r) => setTimeout(r, 800));
      }
      earsEngine.value = "—";
      if (!parakeetWarned) {
        parakeetWarned = true;
        notifyVoice(
          "⚠︎ Parakeet ears not reachable — it may still be loading (first launch downloads " +
            "the model, ~1.2 GB), or parakeet-mlx isn't installed:\n\n" +
            "```\npython3 -m venv ~/.jarvis-venv\n~/.jarvis-venv/bin/pip install -U parakeet-mlx\n```\n\n" +
            "Then restart JARVIS.",
        );
      }
      onEnd();
    })();
    return true;
  }

  const Ctor = getRecognitionCtor();
  if (!Ctor) return false;

  stopListening();
  const rec = new Ctor();
  rec.lang = "en-US";
  rec.continuous = true;
  rec.interimResults = true;

  rec.onresult = (e: any) => {
    sttStatus.gotResult = true;
    let interim = "";
    let final = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) final += r[0].transcript;
      else interim += r[0].transcript;
    }
    if (final) onResult(final, true);
    else if (interim) onResult(interim, false);
  };
  rec.onerror = (e: any) => {
    sttStatus.lastError = e?.error ?? "unknown";
    onEnd();
  };
  rec.onend = () => {
    activeRecognition = null;
    onEnd();
  };

  rec.start();
  activeRecognition = rec;
  return true;
}

export function stopListening() {
  if (useVosk()) {
    parakeetStopListening();
    return;
  }
  activeRecognition?.stop();
  activeRecognition = null;
}

/* ------------------------------ Wake word ------------------------------- */
/**
 * Always-on background recognizer that waits for "Jarvis" / "Hey Jarvis".
 * Auto-restarts itself until stopWakeWord() is called. Pauses automatically
 * while command listening is active (both can't share the recognizer).
 */
const WAKE_RE = /\b(hey|okay|ok|yo)?[\s,]*jarvis\b/i;

let wakeEnabled = false;
let wakeRec: SpeechRecognitionLike | null = null;

export function startWakeWord(onWake: () => void): boolean {
  if (useVosk()) {
    voskStartWake(onWake);
    return true;
  }

  const Ctor = getRecognitionCtor();
  if (!Ctor) return false;
  wakeEnabled = true;

  const loop = () => {
    if (!wakeEnabled) return;
    if (activeRecognition) {
      // command listening owns the mic — retry shortly
      setTimeout(loop, 1000);
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (WAKE_RE.test(e.results[i][0].transcript)) {
          wakeRec = null;
          rec.onend = null;
          try {
            rec.stop();
          } catch {
            /* noop */
          }
          onWake();
          return;
        }
      }
    };
    rec.onerror = (e: any) => {
      sttStatus.lastError = e?.error ?? "unknown";
      /* onend fires next and reschedules */
    };
    rec.onend = () => {
      wakeRec = null;
      if (wakeEnabled) setTimeout(loop, 400);
    };
    try {
      rec.start();
      wakeRec = rec;
    } catch {
      setTimeout(loop, 1500);
    }
  };

  loop();
  return true;
}

export function stopWakeWord() {
  if (useVosk()) {
    voskStopWake();
    return;
  }
  wakeEnabled = false;
  try {
    wakeRec?.stop();
  } catch {
    /* noop */
  }
  wakeRec = null;
}

/* ---------------------------------- TTS ---------------------------------- */

export function listVoices(): SpeechSynthesisVoice[] {
  return window.speechSynthesis?.getVoices() ?? [];
}

const cleanForSpeech = (text: string) =>
  text
    .replace(/```[\s\S]*?```/g, " code block omitted. ")
    .replace(/[*_#`>|]/g, "")
    .slice(0, 2000);

export function speak(
  text: string,
  opts: { rate?: number; voiceName?: string },
  onEnd?: () => void,
) {
  stopSpeaking();
  const clean = cleanForSpeech(text);

  if (voiceCfg.ttsEngine === "elevenlabs") {
    elevenEnqueue(clean, opts.rate ?? 1.0, onEnd);
    return;
  }
  if (voiceCfg.ttsEngine === "kokoro") {
    kokoroEnqueue(clean, voiceCfg.kokoroVoice, opts.rate ?? 1.0, onEnd);
    return;
  }

  if (!window.speechSynthesis) return;
  const utter = new SpeechSynthesisUtterance(clean);
  utter.rate = opts.rate ?? 1.0;
  const voice = listVoices().find((v) => v.name === opts.voiceName);
  if (voice) utter.voice = voice;
  if (onEnd) utter.onend = onEnd;
  window.speechSynthesis.speak(utter);
}

/**
 * Queue a chunk of speech WITHOUT cancelling what's already being spoken.
 * Used for streamed sentence-by-sentence narration while the reply types.
 * onQueueEmpty fires when the entire speech queue has drained.
 */
function systemSpeakQueued(
  text: string,
  opts: { rate?: number; voiceName?: string },
  onQueueEmpty?: () => void,
) {
  if (!window.speechSynthesis || !text.trim()) return;
  const utter = new SpeechSynthesisUtterance(text);
  utter.rate = opts.rate ?? 1.0;
  const voice = listVoices().find((v) => v.name === opts.voiceName);
  if (voice) utter.voice = voice;
  utter.onend = () => {
    setTimeout(() => {
      const ss = window.speechSynthesis;
      if (ss && !ss.pending && !ss.speaking) onQueueEmpty?.();
    }, 60);
  };
  window.speechSynthesis.speak(utter);
}

export function speakQueued(
  text: string,
  opts: { rate?: number; voiceName?: string },
  onQueueEmpty?: () => void,
) {
  if (!text.trim()) return;
  if (voiceCfg.ttsEngine === "elevenlabs") {
    elevenEnqueue(text, opts.rate ?? 1.0, onQueueEmpty);
    return;
  }
  if (voiceCfg.ttsEngine === "kokoro") {
    kokoroEnqueue(text, voiceCfg.kokoroVoice, opts.rate ?? 1.0, onQueueEmpty);
    return;
  }
  systemSpeakQueued(text, opts, onQueueEmpty);
}

// Kokoro/ElevenLabs fall back to the system voice per-sentence on failure.
setKokoroFallback((text, rate, onDone) => systemSpeakQueued(text, { rate }, onDone));
setElevenFallback((text, rate, onDone) => systemSpeakQueued(text, { rate }, onDone));

export const stopSpeaking = () => {
  kokoroStop();
  elevenStop();
  window.speechSynthesis?.cancel();
};
export const isSpeaking = () => window.speechSynthesis?.speaking ?? false;
