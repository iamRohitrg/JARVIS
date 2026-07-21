/**
 * Kokoro neural TTS — near-human local voice (82M params, Apache 2.0).
 *
 * All inference happens in a dedicated Web Worker (see kokoroWorker.ts) so the
 * UI and the 3D scene never stutter. GPU (WebGPU) when available, WASM
 * otherwise. Sentences flow through a queue so speech streams while the reply
 * is still typing. Falls back to the macOS system voice per-sentence on error.
 */

export const KOKORO_VOICES = [
  { id: "bm_george", label: "George — British male (JARVIS)" },
  { id: "bm_lewis", label: "Lewis — British male" },
  { id: "bf_emma", label: "Emma — British female" },
  { id: "af_heart", label: "Heart — American female" },
  { id: "af_bella", label: "Bella — American female" },
  { id: "am_michael", label: "Michael — American male" },
  { id: "am_adam", label: "Adam — American male" },
];

type Notifier = (msg: string) => void;
let notify: Notifier = () => {};
export function setKokoroNotifier(fn: Notifier) {
  notify = fn;
}

/** Fallback speaker (system TTS), injected by voice.ts to avoid circular imports. */
let fallbackSpeak: ((text: string, rate: number, onDone?: () => void) => void) | null = null;
export function setKokoroFallback(fn: typeof fallbackSpeak) {
  fallbackSpeak = fn;
}

/* ------------------------------ worker plumbing ---------------------------- */

let worker: Worker | null = null;
let loadPromise: Promise<boolean> | null = null;
let failed = false;
let ready = false;
let genId = 0;
const pending = new Map<
  number,
  (result: { samples: Float32Array; rate: number } | null) => void
>();

export function kokoroReady() {
  return ready;
}

export function ensureKokoro(): Promise<boolean> {
  if (ready) return Promise.resolve(true);
  if (failed) return Promise.resolve(false);
  if (!loadPromise) {
    loadPromise = new Promise<boolean>((resolve) => {
      try {
        notify("Loading the Kokoro neural voice… first run downloads ~90 MB, then it's cached.");
        worker = new Worker(new URL("./kokoroWorker.ts", import.meta.url), { type: "module" });
        worker.onmessage = (e: MessageEvent) => {
          const msg = e.data;
          if (msg.type === "ready") {
            ready = true;
            notify(
              `Kokoro voice online (${msg.backend === "webgpu" ? "GPU accelerated" : "CPU"}) — JARVIS speaks with a neural voice.`,
            );
            resolve(true);
          } else if (msg.type === "error") {
            failed = true;
            worker?.terminate();
            worker = null;
            notify(
              `⚠︎ Kokoro voice couldn't load (${msg.message}). Using the system voice instead — switch engines in Settings → Voice.`,
            );
            resolve(false);
          } else if (msg.type === "audio") {
            const cb = pending.get(msg.id);
            pending.delete(msg.id);
            cb?.(msg.error ? null : { samples: msg.samples, rate: msg.rate });
          }
        };
        worker.onerror = () => {
          if (!ready) {
            failed = true;
            notify("⚠︎ Kokoro worker crashed — using the system voice instead.");
            resolve(false);
          }
        };
        worker.postMessage({ type: "load" });
      } catch (e) {
        failed = true;
        notify(`⚠︎ Kokoro voice couldn't start (${(e as Error).message}).`);
        resolve(false);
      }
    });
  }
  return loadPromise;
}

function generate(
  text: string,
  voice: string,
  speed: number,
): Promise<{ samples: Float32Array; rate: number } | null> {
  return new Promise((resolve) => {
    if (!worker) return resolve(null);
    const id = ++genId;
    pending.set(id, resolve);
    worker.postMessage({ type: "generate", id, text, voice, speed });
    // safety: never hang the queue more than 30 s per sentence
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        resolve(null);
      }
    }, 30000);
  });
}

/* --------------------------------- playback -------------------------------- */

interface QueueItem {
  text: string;
  voice: string;
  rate: number;
}

const queue: QueueItem[] = [];
let pumping = false;
let currentAudio: HTMLAudioElement | null = null;
let onQueueEmpty: (() => void) | null = null;
let epoch = 0; // bumped by kokoroStop() to discard in-flight audio

export function kokoroEnqueue(text: string, voice: string, rate: number, onEmpty?: () => void) {
  if (onEmpty) onQueueEmpty = onEmpty;
  queue.push({ text, voice, rate });
  void pump();
}

export function kokoroStop() {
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
      const ok = await ensureKokoro();
      if (epoch !== myEpoch) continue;
      if (!ok) {
        fallbackSpeak?.(item.text, item.rate);
        continue;
      }
      const result = await generate(item.text, item.voice, item.rate);
      if (epoch !== myEpoch) continue;
      if (!result) {
        fallbackSpeak?.(item.text, item.rate);
        continue;
      }
      await playBlob(samplesToWav(result.samples, result.rate));
    }
  } finally {
    pumping = false;
    if (queue.length === 0) onQueueEmpty?.();
  }
}

function playBlob(blob: Blob): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    currentAudio = audio;
    const done = () => {
      URL.revokeObjectURL(url);
      if (currentAudio === audio) currentAudio = null;
      resolve();
    };
    audio.onended = done;
    audio.onerror = done;
    audio.onpause = () => {
      if (!audio.ended && audio.currentTime < (audio.duration || Infinity)) done();
    };
    audio.play().catch(done);
  });
}

function samplesToWav(samples: Float32Array, rate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}
