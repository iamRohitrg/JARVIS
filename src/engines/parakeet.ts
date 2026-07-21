/**
 * Parakeet STT client — records an utterance with silence detection, encodes
 * 16 kHz WAV, and sends it to the local Parakeet server for transcription.
 *
 * The server (scripts/parakeet_server.py) is auto-started by the app.
 * Parakeet is the ONLY ears engine — if the responder on the port isn't
 * Parakeet, it is treated as unavailable. The wake word runs on Vosk
 * (cheap, continuous); Parakeet handles the accuracy-critical part.
 */

export const parakeetState = { lastError: "" };

/**
 * Transcription routing: default = local server (Parakeet/Whisper-MLX);
 * Hindi mode = ElevenLabs Scribe (cloud, excellent Hindi/Hinglish).
 */
const sttCfg = { scribe: false, apiKey: "" };
export function setSttConfig(c: Partial<typeof sttCfg>) {
  Object.assign(sttCfg, c);
}

async function scribeTranscribe(wav: Blob): Promise<string> {
  const form = new FormData();
  form.append("file", wav, "audio.wav");
  form.append("model_id", "scribe_v1");
  form.append("language_code", "hi");
  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": sttCfg.apiKey },
    body: form,
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok)
    throw new Error(
      `Scribe HTTP ${res.status}${res.status === 401 ? " (check the ElevenLabs key / Speech-to-Text permission)" : ""}`,
    );
  const json = await res.json();
  return String(json.text ?? "");
}

let recStream: MediaStream | null = null;
let recCtx: AudioContext | null = null;
let recProcessor: ScriptProcessorNode | null = null;
let active = false;

const SILENCE_RMS = 0.012;
const MAX_MS = 15000;
const MIN_SPEECH_MS = 350;
/**
 * Adaptive end-of-turn detection ("smart turn", approximated):
 * short utterances are commands — end the turn fast; longer utterances are
 * dictation/thoughts — allow a natural mid-sentence pause.
 */
const silenceLimitFor = (speechMs: number) => (speechMs < 2500 ? 750 : 1150);

/**
 * Engine label when OUR STT server is up ("Parakeet" or "Whisper-MLX"),
 * else null. Any other responder on the port is deliberately ignored.
 */
export async function parakeetAvailable(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
    const j = await res.json();
    if (j?.engine === "parakeet") return "Parakeet";
    if (j?.engine === "whisper-mlx") return "Whisper-MLX";
    return null;
  } catch {
    return null;
  }
}

export function parakeetStopListening() {
  active = false; // the capture loop sees this and finalizes/aborts
}

export async function parakeetListen(
  url: string,
  onResult: (transcript: string, isFinal: boolean) => void,
  onEnd: () => void,
): Promise<void> {
  cleanup();
  active = true;

  try {
    recStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    recCtx = new AudioContext();
    if (recCtx.state === "suspended") await recCtx.resume();
    const source = recCtx.createMediaStreamSource(recStream);
    recProcessor = recCtx.createScriptProcessor(4096, 1, 1);
    source.connect(recProcessor);
    const mute = recCtx.createGain();
    mute.gain.value = 0;
    recProcessor.connect(mute);
    mute.connect(recCtx.destination);

    const chunks: Float32Array[] = [];
    const chunkMs = (4096 / recCtx.sampleRate) * 1000;
    let elapsed = 0;
    let speechMs = 0;
    let silence = 0;
    let heardSpeech = false;
    const sampleRate = recCtx.sampleRate;

    recProcessor.onaudioprocess = (e) => {
      if (!active) return;
      const data = e.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(data));
      elapsed += chunkMs;

      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);

      if (rms > SILENCE_RMS) {
        heardSpeech = true;
        speechMs += chunkMs;
        silence = 0;
      } else if (heardSpeech) {
        silence += chunkMs;
      }

      const done =
        (heardSpeech && speechMs > MIN_SPEECH_MS && silence > silenceLimitFor(speechMs)) ||
        elapsed > MAX_MS;
      if (done) {
        active = false;
        finalize(chunks, sampleRate, url, heardSpeech, onResult, onEnd);
      }
    };

    // caller may abort before anything was said
    const guard = window.setInterval(() => {
      if (!active) {
        window.clearInterval(guard);
        if (!heardSpeech) {
          cleanup();
          onEnd();
        }
      }
    }, 200);
  } catch (e) {
    parakeetState.lastError = (e as Error).message;
    cleanup();
    onEnd();
  }
}

async function finalize(
  chunks: Float32Array[],
  sampleRate: number,
  url: string,
  heardSpeech: boolean,
  onResult: (t: string, f: boolean) => void,
  onEnd: () => void,
) {
  cleanup();
  if (!heardSpeech) {
    onEnd();
    return;
  }
  try {
    const wav = encodeWav16k(chunks, sampleRate);
    let raw: string;
    if (sttCfg.scribe && sttCfg.apiKey) {
      raw = await scribeTranscribe(wav);
    } else {
      const form = new FormData();
      form.append("file", wav, "audio.wav");
      form.append("response_format", "json");
      form.append("temperature", "0.0");
      const res = await fetch(`${url}/inference`, { method: "POST", body: form });
      if (!res.ok) throw new Error(`Parakeet server HTTP ${res.status}`);
      raw = String((await res.json()).text ?? "");
    }
    const text = raw
      .replace(/\[[^\]]*\]|\([^)]*\)/g, "") // strip [BLANK_AUDIO] style tags
      .replace(/\s+/g, " ")
      .trim();
    if (text) onResult(text, true);
  } catch (e) {
    parakeetState.lastError = (e as Error).message;
  }
  onEnd();
}

function cleanup() {
  try {
    recProcessor?.disconnect();
    recStream?.getTracks().forEach((t) => t.stop());
    recCtx?.close().catch(() => {});
  } catch {
    /* noop */
  }
  recProcessor = null;
  recStream = null;
  recCtx = null;
}

/** Downsample to 16 kHz mono and encode PCM16 WAV. */
function encodeWav16k(chunks: Float32Array[], inputRate: number): Blob {
  let total = 0;
  for (const c of chunks) total += c.length;
  const all = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.length;
  }

  const ratio = inputRate / 16000;
  const outLen = Math.floor(all.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(all.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += all[j];
    out[i] = sum / Math.max(1, end - start);
  }

  const buffer = new ArrayBuffer(44 + outLen * 2);
  const view = new DataView(buffer);
  const writeStr = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + outLen * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, outLen * 2, true);
  for (let i = 0; i < outLen; i++) {
    const s = Math.max(-1, Math.min(1, out[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}
