/**
 * Kokoro TTS worker — runs the neural voice OFF the main thread so the UI
 * never stutters. Tries the GPU (WebGPU) first, falls back to WASM.
 */
const post = (msg: unknown, transfer?: Transferable[]) =>
  (self as unknown as { postMessage: (m: unknown, t?: Transferable[]) => void }).postMessage(
    msg,
    transfer,
  );

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
let tts: any = null;

(self as any).onmessage = async (e: MessageEvent) => {
  const msg = e.data as
    | { type: "load" }
    | { type: "generate"; id: number; text: string; voice: string; speed: number };

  if (msg.type === "load") {
    try {
      const mod: any = await import("kokoro-js");
      let backend = "webgpu";
      try {
        tts = await mod.KokoroTTS.from_pretrained(MODEL, { device: "webgpu", dtype: "fp32" });
      } catch {
        backend = "wasm";
        tts = await mod.KokoroTTS.from_pretrained(MODEL, { device: "wasm", dtype: "q8" });
      }
      post({ type: "ready", backend });
    } catch (err) {
      post({ type: "error", message: String((err as Error)?.message ?? err) });
    }
    return;
  }

  if (msg.type === "generate") {
    try {
      const audio = await tts.generate(msg.text, { voice: msg.voice, speed: msg.speed });
      const samples: Float32Array = audio.audio ?? audio.data;
      const rate: number = audio.sampling_rate ?? audio.sampleRate ?? 24000;
      post({ type: "audio", id: msg.id, samples, rate }, [samples.buffer]);
    } catch (err) {
      post({ type: "audio", id: msg.id, error: String((err as Error)?.message ?? err) });
    }
  }
};
