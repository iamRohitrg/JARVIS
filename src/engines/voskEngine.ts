/**
 * Vosk local speech engine — fully offline STT + wake word.
 *
 * One shared microphone pipeline feeds whichever recognizer is active:
 *  • wake recognizer — grammar-constrained to ["jarvis", "[unk]"], always on
 *  • command recognizer — full vocabulary, active while listening
 *
 * The model (~40 MB) is fetched from the Electron main process (which
 * downloads it once and caches it on disk), so after first run everything
 * works with zero network access.
 */
import { createModel, type Model } from "vosk-browser";

type Notifier = (message: string) => void;
let notify: Notifier = () => {};
export function setVoiceNotifier(fn: Notifier) {
  notify = fn;
}
/** Post a voice-system notice into the chat (shared with other engines). */
export function notifyVoice(message: string) {
  notify(message);
}

let model: Model | null = null;
let modelPromise: Promise<boolean> | null = null;

let audioCtx: AudioContext | null = null;
let micStream: MediaStream | null = null;
let processor: ScriptProcessorNode | null = null;

let commandRec: any = null;
let grammarRec: any = null;
let wakeRec: any = null;

/**
 * Installed app names — powers a parallel command recognizer whose vocabulary
 * is constrained to "open/launch/start <app>". It literally cannot mishear
 * "calculator" as "catalytic regulator" because those words aren't in it.
 */
let commandWords: string[] = [];
export function setCommandVocabulary(appNames: string[]) {
  const words = new Set<string>(["open", "launch", "start", "the", "app"]);
  for (const name of appNames) {
    for (const w of name.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ")) {
      if (w.length > 1) words.add(w);
    }
  }
  commandWords = Array.from(words);
}
let wakeCb: (() => void) | null = null;
let listenEndCb: (() => void) | null = null;
let listenTimeout: number | undefined;
let lastWakeAt = 0;

export let voskLastError = "";

async function ensureModel(): Promise<boolean> {
  if (model) return true;
  if (!modelPromise) {
    modelPromise = (async () => {
      try {
        if (!window.jarvis) return false;
        // Only announce on the very first run (when it actually downloads).
        const cached = await window.jarvis.vosk.isCached();
        if (!cached) {
          notify("Setting up the wake-word engine — one-time ~40 MB download, please wait…");
        }
        const bytes = await window.jarvis.vosk.getModel();
        const blobUrl = URL.createObjectURL(
          new Blob([bytes as unknown as BlobPart], { type: "application/gzip" }),
        );
        model = await createModel(blobUrl);
        if (!cached) notify("Wake word armed — say “Jarvis” anytime.");
        return true;
      } catch (e) {
        voskLastError = (e as Error).message;
        notify(
          `⚠︎ Couldn't load the local speech model: ${voskLastError}. ` +
            "Check your internet connection for the one-time download, then try the mic again.",
        );
        modelPromise = null;
        return false;
      }
    })();
  }
  return modelPromise;
}

async function ensureAudio(): Promise<boolean> {
  if (audioCtx && micStream && processor) return true;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    audioCtx = new AudioContext();
    if (audioCtx.state === "suspended") await audioCtx.resume();
    const source = audioCtx.createMediaStreamSource(micStream);
    processor = audioCtx.createScriptProcessor(4096, 1, 1);
    source.connect(processor);
    // keep the node alive without routing mic audio to the speakers
    const mute = audioCtx.createGain();
    mute.gain.value = 0;
    processor.connect(mute);
    mute.connect(audioCtx.destination);

    processor.onaudioprocess = (e) => {
      try {
        if (commandRec) {
          commandRec.acceptWaveform(e.inputBuffer);
          grammarRec?.acceptWaveform(e.inputBuffer);
        } else {
          wakeRec?.acceptWaveform(e.inputBuffer);
        }
      } catch {
        /* recognizer disposed mid-frame */
      }
    };
    return true;
  } catch (e) {
    voskLastError = (e as Error).message || "microphone unavailable";
    return false;
  }
}

/* --------------------------------- wake word ------------------------------ */

function fireWake() {
  const now = Date.now();
  if (now - lastWakeAt < 3000) return;
  lastWakeAt = now;
  wakeCb?.();
}

export async function voskStartWake(onWake: () => void): Promise<boolean> {
  wakeCb = onWake;
  if (!(await ensureModel()) || !(await ensureAudio()) || !model || !audioCtx) return false;
  if (wakeRec) return true;

  const rec: any = new (model as any).KaldiRecognizer(
    audioCtx.sampleRate,
    JSON.stringify(["jarvis", "[unk]"]),
  );
  rec.on("result", (m: any) => {
    if (String(m?.result?.text ?? "").includes("jarvis")) fireWake();
  });
  rec.on("partialresult", (m: any) => {
    if (String(m?.result?.partial ?? "").includes("jarvis")) fireWake();
  });
  wakeRec = rec;
  return true;
}

export function voskStopWake() {
  const rec = wakeRec;
  wakeRec = null;
  wakeCb = null;
  try {
    rec?.remove();
  } catch {
    /* noop */
  }
}

/* ------------------------------ command listening ------------------------- */

export async function voskStartListening(
  onResult: (transcript: string, isFinal: boolean) => void,
  onEnd: () => void,
): Promise<void> {
  listenEndCb = onEnd;
  if (!(await ensureModel()) || !(await ensureAudio()) || !model || !audioCtx) {
    const end = listenEndCb;
    listenEndCb = null;
    end?.();
    return;
  }

  const rec: any = new (model as any).KaldiRecognizer(audioCtx.sampleRate);
  let finalized = false;
  const finalize = (text: string) => {
    if (finalized || !text) return;
    finalized = true;
    onResult(text, true);
    voskStopListening();
  };

  rec.on("partialresult", (m: any) => {
    const partial = String(m?.result?.partial ?? "").trim();
    if (partial && !finalized) onResult(partial, false);
  });
  // Small delay: if the command-locked recognizer also produced a result,
  // its clean "open <app>" beats the free-vocabulary guess.
  rec.on("result", (m: any) => {
    const text = String(m?.result?.text ?? "").trim();
    window.setTimeout(() => finalize(text), 350);
  });
  commandRec = rec;

  // Parallel command recognizer — vocabulary locked to app-launch phrases.
  // If it hears a clean "open <app>", it wins over the free-vocabulary result.
  if (commandWords.length) {
    const gRec: any = new (model as any).KaldiRecognizer(
      audioCtx.sampleRate,
      JSON.stringify([...commandWords, "[unk]"]),
    );
    gRec.on("result", (m: any) => {
      const text = String(m?.result?.text ?? "")
        .replace(/\[unk\]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (/^(open|launch|start)\s+\S/.test(text)) finalize(text);
    });
    grammarRec = gRec;
  }

  // hard stop if nothing conclusive arrives
  window.clearTimeout(listenTimeout);
  listenTimeout = window.setTimeout(() => voskStopListening(), 15000);
}

export function voskStopListening() {
  window.clearTimeout(listenTimeout);
  const rec = commandRec;
  const gRec = grammarRec;
  commandRec = null;
  grammarRec = null;
  try {
    rec?.remove();
    gRec?.remove();
  } catch {
    /* noop */
  }
  const end = listenEndCb;
  listenEndCb = null;
  end?.();
}

export const voskReady = () => model !== null;
