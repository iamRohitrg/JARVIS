/**
 * Hand-gesture control — Tony Stark hands, fully local.
 *
 * MediaPipe HandLandmarker tracks one hand through the camera (~20 fps).
 * Recognized gestures:
 *   • open-palm SWIPE left/right → switch panels
 *   • open-palm HOLD (steady ~0.7 s) → summon JARVIS (starts listening)
 *   • FIST hold (~0.6 s)            → dismiss (stop voice / generation)
 *   • PINCH + drag                  → spin the orb
 *
 * All inference runs in-process (WASM/GPU); nothing leaves the machine.
 * A small HUD chip flashes to confirm each recognized gesture.
 */
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

/** Rotation impulse the orb consumes each frame (decays there). */
export const orbSpin = { value: 0 };

/**
 * Live hand state for scene effects (starfield etc.). Screen-space,
 * mirrored to match what the user feels: x/y in 0..1, vx = horizontal
 * velocity, open = how open the hand is (0..1), pinch = pinching now.
 */
export const handState = {
  present: false,
  x: 0.5,
  y: 0.5,
  vx: 0,
  open: 0,
  pinch: false,
};

export interface GestureHandlers {
  onSwipe: (dir: "left" | "right") => void;
  onSummon: () => void;
  onDismiss: () => void;
}

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

let running = false;
let stream: MediaStream | null = null;
let video: HTMLVideoElement | null = null;
let landmarker: HandLandmarker | null = null;
let rafId = 0;

/* ------------------------------- HUD feedback ------------------------------ */

let chip: HTMLDivElement | null = null;
let chipTimer = 0;
function flash(text: string) {
  if (!chip) {
    chip = document.createElement("div");
    chip.style.cssText =
      "position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:9998;" +
      "padding:6px 16px;border-radius:999px;background:rgba(4,12,20,.85);" +
      "border:1px solid rgba(125,211,252,.5);color:#c9ecff;font:12px ui-monospace,monospace;" +
      "letter-spacing:.15em;pointer-events:none;transition:opacity .2s;opacity:0;" +
      "box-shadow:0 0 18px rgba(56,189,248,.3);";
    document.body.appendChild(chip);
  }
  chip.textContent = text;
  chip.style.opacity = "1";
  window.clearTimeout(chipTimer);
  chipTimer = window.setTimeout(() => chip && (chip.style.opacity = "0"), 750);
}

/* ----------------------------- gesture machine ----------------------------- */

let handlers: GestureHandlers | null = null;
let lastAction = 0;
let palmTrail: Array<{ x: number; t: number }> = [];
let openSince = 0;
let fistSince = 0;
let pinchPrevX: number | null = null;

interface Pt {
  x: number;
  y: number;
}

function handleHand(lm: Pt[]) {
  const now = performance.now();
  const wrist = lm[0];
  const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  const ext = (tip: number, pip: number) => d(lm[tip], wrist) > d(lm[pip], wrist) * 1.15;
  const extCount = [ext(8, 6), ext(12, 10), ext(16, 14), ext(20, 18)].filter(Boolean).length;
  const pinching = d(lm[4], lm[8]) < 0.055;
  const palmX = lm[9].x;

  // publish live hand state for scene effects (mirrored x)
  const mx = 1 - lm[9].x;
  handState.vx = handState.vx * 0.7 + (mx - (handState.present ? handState.x : mx)) * 0.3 * 30;
  handState.x = mx;
  handState.y = lm[9].y;
  handState.open = extCount / 4;
  handState.pinch = pinching;
  handState.present = true;

  // PINCH — drag spins the orb
  if (pinching) {
    if (pinchPrevX !== null) orbSpin.value += (pinchPrevX - palmX) * 16; // mirrored
    pinchPrevX = palmX;
    openSince = fistSince = 0;
    palmTrail = [];
    return;
  }
  pinchPrevX = null;

  // OPEN PALM — swipe or steady hold to summon
  if (extCount >= 4) {
    fistSince = 0;
    palmTrail.push({ x: palmX, t: now });
    palmTrail = palmTrail.filter((p) => now - p.t < 280);
    const dx = palmX - palmTrail[0].x;

    if (Math.abs(dx) > 0.22 && now - lastAction > 900) {
      lastAction = now;
      palmTrail = [];
      openSince = 0;
      const dir: "left" | "right" = dx < 0 ? "right" : "left"; // camera is mirrored
      flash(dir === "right" ? "⟶  next panel" : "⟵  previous panel");
      handlers?.onSwipe(dir);
      return;
    }

    const steady = Math.abs(dx) < 0.05;
    if (!steady) openSince = 0;
    else if (!openSince) openSince = now;
    else if (now - openSince > 700 && now - lastAction > 1400) {
      lastAction = now;
      openSince = 0;
      flash("✋  at your service");
      handlers?.onSummon();
    }
    return;
  }
  openSince = 0;
  palmTrail = [];

  // FIST — dismiss
  if (extCount === 0) {
    if (!fistSince) fistSince = now;
    else if (now - fistSince > 600 && now - lastAction > 1400) {
      lastAction = now;
      fistSince = 0;
      flash("✊  standing down");
      handlers?.onDismiss();
    }
  } else {
    fistSince = 0;
  }
}

/* --------------------------------- control --------------------------------- */

export async function startGestures(h: GestureHandlers): Promise<boolean> {
  if (running) return true;
  handlers = h;
  try {
    const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
    landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: 1,
    });
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 360, facingMode: "user" },
    });
    video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    running = true;
    flash("👋  gesture control online");

    let lastDetect = 0;
    const loop = () => {
      if (!running) return;
      rafId = requestAnimationFrame(loop);
      const now = performance.now();
      if (now - lastDetect < 50) return; // ~20 fps is plenty
      lastDetect = now;
      if (!video || !landmarker || video.readyState < 2) return;
      try {
        const res = landmarker.detectForVideo(video, now);
        const lm = res.landmarks?.[0];
        if (lm?.length === 21) handleHand(lm as Pt[]);
        else {
          openSince = fistSince = 0;
          palmTrail = [];
          pinchPrevX = null;
          handState.present = false;
          handState.pinch = false;
          handState.vx *= 0.8;
        }
      } catch {
        /* skip frame */
      }
    };
    loop();
    return true;
  } catch (e) {
    console.warn("[gestures] failed to start:", e);
    stopGestures();
    return false;
  }
}

export function stopGestures() {
  running = false;
  cancelAnimationFrame(rafId);
  try {
    stream?.getTracks().forEach((t) => t.stop());
    landmarker?.close();
  } catch {
    /* noop */
  }
  stream = null;
  video = null;
  landmarker = null;
  handlers = null;
  chip?.remove();
  chip = null;
}
