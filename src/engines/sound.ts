/**
 * Ambient sound engine — fully synthesized (no audio files).
 * A barely-audible energy hum plus short spatial UI cues.
 * Everything routes through one master gain that settings can mute.
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let humNodes: { osc1: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;
let enabled = true;

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

export function setSoundEnabled(on: boolean) {
  enabled = on;
  if (!on) stopHum();
  else startHum();
}

/** Ultra-quiet detuned drone — the room tone of the command center. */
export function startHum() {
  if (!enabled) return;
  const c = ensureCtx();
  if (!c || !master || humNodes) return;
  const gain = c.createGain();
  gain.gain.value = 0.0;
  gain.gain.linearRampToValueAtTime(0.012, c.currentTime + 3);
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 160;
  const osc1 = c.createOscillator();
  osc1.type = "sine";
  osc1.frequency.value = 54;
  const osc2 = c.createOscillator();
  osc2.type = "sine";
  osc2.frequency.value = 54.7; // slow beat frequency
  osc1.connect(filter);
  osc2.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  osc1.start();
  osc2.start();
  humNodes = { osc1, osc2, gain };
}

export function stopHum() {
  if (!humNodes || !ctx) return;
  const { osc1, osc2, gain } = humNodes;
  gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6);
  setTimeout(() => {
    try {
      osc1.stop();
      osc2.stop();
    } catch {
      /* noop */
    }
  }, 700);
  humNodes = null;
}

type Cue = "wake" | "confirm" | "deny" | "panel" | "send";

/** Short synthesized UI cues. */
export function playCue(cue: Cue) {
  if (!enabled) return;
  const c = ensureCtx();
  if (!c || !master) return;
  const t = c.currentTime;
  const gain = c.createGain();
  gain.connect(master);

  const blip = (freq: number, start: number, dur: number, vol: number, type: OscillatorType = "sine") => {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t + start);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t + start);
    g.gain.linearRampToValueAtTime(vol, t + start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + start + dur);
    o.connect(g);
    g.connect(gain);
    o.start(t + start);
    o.stop(t + start + dur + 0.05);
  };

  switch (cue) {
    case "wake": // rising fifth — "yes?"
      blip(660, 0, 0.16, 0.06);
      blip(990, 0.09, 0.22, 0.05);
      break;
    case "confirm":
      blip(880, 0, 0.1, 0.05);
      blip(1320, 0.06, 0.14, 0.04);
      break;
    case "deny":
      blip(330, 0, 0.14, 0.05, "triangle");
      blip(220, 0.08, 0.18, 0.04, "triangle");
      break;
    case "panel": // soft airy whoosh
      blip(520, 0, 0.12, 0.025, "sine");
      blip(780, 0.03, 0.1, 0.02, "sine");
      break;
    case "send":
      blip(740, 0, 0.08, 0.035);
      break;
  }
}
