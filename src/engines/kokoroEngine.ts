/**
 * Kokoro neural TTS — fully local, natural-sounding JARVIS voice.
 *
 * The 82M-parameter model (~90 MB) downloads once on first use and is cached
 * by the browser; after that it's fully offline. Synthesis runs in a Web
 * Worker (kokoroWorker.ts) so the UI never blocks; this module keeps the
 * sentence queue and audio playback. Sentences are generated ahead of
 * playback, so speech flows while later sentences are still synthesizing.
 * If Kokoro can't load, voice.ts falls back to the system voice.
 */

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
/** British male — the closest stock voice to a JARVIS timbre. */
const VOICE = "bm_george";

type Notifier = (message: string) => void;
let notify: Notifier = () => {};
export function setKokoroNotifier(fn: Notifier) {
  notify = fn;
}

/* ------------------------------ worker bridge ----------------------------- */

let worker: Worker | null = null;
let ready = false;
let failed = false;
const pendingGen = new Map<
  number,
  (res: { audio: Float32Array; samplingRate: number } | null) => void
>();
let nextId = 1;

/** Kick off model download/compile in the background (idempotent). */
export function kokoroPreload() {
  if (worker || failed) return;
  notify("Preparing the neural voice… first run downloads ~90 MB.");
  worker = new Worker(new URL("./kokoroWorker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data;
    if (m.type === "ready") {
      ready = true;
      notify("Neural voice online — JARVIS sounds like JARVIS now.");
    } else if (m.type === "load-error") {
      failed = true;
      console.warn("[kokoro] unavailable, using system voice:", m.error);
      worker?.terminate();
      worker = null;
    } else if (m.type === "audio") {
      if (m.error) console.warn("[kokoro] generate failed:", m.error);
      const cb = pendingGen.get(m.id);
      pendingGen.delete(m.id);
      cb?.(m.audio ? { audio: m.audio, samplingRate: m.samplingRate } : null);
    }
  };
  worker.onerror = (e) => {
    failed = true;
    console.warn("[kokoro] worker error:", e.message);
  };
  worker.postMessage({ type: "load", model: MODEL });
}

export const kokoroAvailable = () => ready;

function workerGenerate(
  text: string,
  speed: number,
): Promise<{ audio: Float32Array; samplingRate: number } | null> {
  if (!worker || !ready) return Promise.resolve(null);
  const id = nextId++;
  const p = new Promise<{ audio: Float32Array; samplingRate: number } | null>((res) => {
    pendingGen.set(id, res);
    // Never let a hung generation stall the whole speech queue.
    setTimeout(() => {
      if (pendingGen.has(id)) {
        pendingGen.delete(id);
        console.warn("[kokoro] generation timed out for:", text.slice(0, 40));
        res(null);
      }
    }, 30000);
  });
  worker.postMessage({ type: "generate", id, text, voice: VOICE, speed });
  return p;
}

/** Consecutive generation failures — after 3, give up and let the system voice take over. */
let genFailures = 0;
function noteGenFailure() {
  genFailures++;
  if (genFailures >= 3 && !failed) {
    failed = true;
    ready = false;
    console.warn("[kokoro] repeated generation failures — switching to system voice");
    worker?.terminate();
    worker = null;
  }
}

/* ------------------------------ playback queue ---------------------------- */

let audioCtx: AudioContext | null = null;
let session = 0; // bumped on stop — invalidates all in-flight work
let textQueue: { text: string; raw: string }[] = [];
let audioQueue: { buf: AudioBuffer; raw: string }[] = [];
/** Fired the moment a chunk's audio starts — lets the UI reveal text in sync. */
let onChunk: ((raw: string) => void) | undefined;
let genRunning = false;
let playRunning = false;
let ended = false;
let rate = 1.0;
let onDrained: (() => void) | undefined;
let currentSource: AudioBufferSourceNode | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function ctx(): AudioContext {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

function toAudioBuffer(audio: Float32Array, samplingRate: number): AudioBuffer {
  const data = new Float32Array(audio); // ensure plain ArrayBuffer backing
  const buf = ctx().createBuffer(1, data.length, samplingRate);
  buf.copyToChannel(data, 0);
  return buf;
}

function maybeDone(s: number) {
  if (s !== session) return;
  if (ended && !genRunning && !playRunning && !textQueue.length && !audioQueue.length) {
    const cb = onDrained;
    onDrained = undefined;
    cb?.();
  }
}

async function genLoop(s: number) {
  if (genRunning) return;
  genRunning = true;
  try {
    while (textQueue.length && s === session) {
      const item = textQueue.shift()!;
      const t0 = performance.now();
      const res = await workerGenerate(item.text, rate);
      if (s !== session) return;
      if (res) {
        genFailures = 0;
        console.info(
          `[kokoro] synthesized ${(res.audio.length / res.samplingRate).toFixed(1)}s of audio in ${Math.round(performance.now() - t0)} ms for: "${item.text.slice(0, 50)}"`,
        );
        audioQueue.push({ buf: toAudioBuffer(res.audio, res.samplingRate), raw: item.raw });
        void playLoop(s);
      } else {
        noteGenFailure();
        onChunk?.(item.raw); // synthesis failed — still reveal the text
      }
    }
  } finally {
    genRunning = false;
    maybeDone(s);
  }
}

async function playBuffer(item: { buf: AudioBuffer; raw: string }, s: number): Promise<void> {
  const c = ctx();
  if (c.state === "suspended") {
    await c.resume().catch(() => {});
    console.info(`[kokoro] audio context state: ${c.state}`);
  }
  return new Promise((resolve) => {
    if (s !== session) return resolve();
    onChunk?.(item.raw); // reveal this chunk's text the moment it's voiced
    const src = c.createBufferSource();
    src.buffer = item.buf;
    src.connect(c.destination);
    currentSource = src;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (currentSource === src) currentSource = null;
      resolve();
    };
    src.onended = finish;
    // Watchdog: if onended never fires (suspended context, device change),
    // don't let one chunk freeze the whole speech queue.
    setTimeout(() => {
      if (!settled) console.warn("[kokoro] playback watchdog fired — forcing queue forward");
      finish();
    }, item.buf.duration * 1000 + 3000);
    src.start();
  });
}

async function playLoop(s: number) {
  if (playRunning) return;
  playRunning = true;
  try {
    while (s === session && (audioQueue.length || genRunning || textQueue.length || !ended)) {
      if (!audioQueue.length) {
        await sleep(60);
        continue;
      }
      const item = audioQueue.shift()!;
      await playBuffer(item, s);
    }
  } finally {
    playRunning = false;
    maybeDone(s);
  }
}

/* -------------------------------- public API ------------------------------ */

/** Begin a spoken stream. Returns false if Kokoro isn't ready (fall back). */
export function kokoroStreamStart(
  opts: { rate?: number },
  onEnd?: () => void,
  onChunkStart?: (raw: string) => void,
): boolean {
  kokoroPreload();
  if (!ready) return false;
  kokoroStop();
  session++;
  ended = false;
  genFailures = 0; // transient failures from earlier streams don't carry over
  rate = opts.rate ?? 1.0;
  onDrained = onEnd;
  onChunk = onChunkStart;
  return true;
}

/** Queue a cleaned sentence for synthesis; `raw` is the original text
 *  (markdown intact) revealed via onChunkStart when its audio plays. */
export function kokoroStreamPush(text: string, raw?: string) {
  if (!ready) return;
  const t = text.trim();
  if (!t) {
    if (raw) onChunk?.(raw);
    return;
  }
  textQueue.push({ text: t, raw: raw ?? text });
  void genLoop(session);
  void playLoop(session);
}

/** No more text is coming; onEnd fires when the last audio finishes. */
export function kokoroStreamEnd() {
  ended = true;
  maybeDone(session);
}

/** Hard stop: silences playback and discards everything queued. */
export function kokoroStop() {
  session++;
  textQueue = [];
  audioQueue = [];
  ended = false;
  onDrained = undefined;
  onChunk = undefined;
  try {
    currentSource?.stop();
  } catch {
    /* already stopped */
  }
  currentSource = null;
}

/** One-shot convenience: speak a complete text (split into sentences —
 *  Kokoro has a per-generation length limit). */
export function kokoroSpeak(text: string, opts: { rate?: number }, onEnd?: () => void): boolean {
  if (!kokoroStreamStart(opts, onEnd)) return false;
  const parts = text.match(/[^.!?\n]+[.!?…]*\s*/g) ?? [text];
  for (const p of parts) kokoroStreamPush(p);
  kokoroStreamEnd();
  return true;
}
