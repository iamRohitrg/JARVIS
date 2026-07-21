/**
 * Live microphone level meter — drives audio-reactive orb animation.
 * Written to a mutable ref (no React re-renders at 60 fps).
 */
export const micLevel = { value: 0 };

let audioCtx: AudioContext | null = null;
let stream: MediaStream | null = null;
let raf = 0;

export async function startMicMeter() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioCtx = new AudioContext();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      // normalize to 0..1 with a little gain
      micLevel.value = Math.min(1, (sum / data.length / 255) * 3.2);
      raf = requestAnimationFrame(tick);
    };
    tick();
  } catch {
    /* mic denied — orb falls back to synthetic pulse */
  }
}

export function stopMicMeter() {
  cancelAnimationFrame(raf);
  stream?.getTracks().forEach((t) => t.stop());
  audioCtx?.close().catch(() => {});
  audioCtx = null;
  stream = null;
  micLevel.value = 0;
}
