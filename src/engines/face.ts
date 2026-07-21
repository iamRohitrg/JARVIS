/**
 * Face memory — local face recognition (Iron Man mode).
 *
 * Uses @vladmandic/face-api (TensorFlow.js) fully in the renderer: detect a
 * face on the camera, compute a 128-d descriptor, and match against faces
 * the user asked JARVIS to memorize. Descriptors live in localStorage —
 * nothing ever leaves the machine. Model weights (~6 MB) download once from
 * jsdelivr and are cached by Chromium.
 */
import * as faceapi from "@vladmandic/face-api";

const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model";
const STORE_KEY = "jarvis-faces";
/** Euclidean distance below this counts as the same person. */
const MATCH_THRESHOLD = 0.5;

let modelsLoaded = false;
async function ensureModels() {
  if (modelsLoaded) return;
  await faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL);
  await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
  await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);
  modelsLoaded = true;
}

type FaceStore = Record<string, number[]>; // name → 128-d descriptor

function loadFaces(): FaceStore {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export const knownFaceNames = (): string[] => Object.keys(loadFaces());

export function forgetFace(name: string): boolean {
  const faces = loadFaces();
  const key = Object.keys(faces).find((k) => k.toLowerCase() === name.toLowerCase());
  if (!key) return false;
  delete faces[key];
  localStorage.setItem(STORE_KEY, JSON.stringify(faces));
  return true;
}

/**
 * Floating camera HUD — grid, corner brackets, spinning reticle, scan line.
 * `big` renders it large and centered (boot-gate mode) instead of docked
 * in the corner.
 */
function showCameraOverlay(stream: MediaStream, label: string, big = false) {
  const CYAN = "rgba(125,211,252,";
  const R1 = big ? 180 : 110; // outer reticle px
  const R2 = big ? 124 : 76; // inner ring px
  const CR = big ? 240 : 130; // crosshair span px
  const wrap = document.createElement("div");
  wrap.style.cssText =
    (big
      ? "position:fixed;top:58%;left:50%;transform:translate(-50%,-50%);z-index:10001;width:min(460px,64vw);"
      : "position:fixed;bottom:24px;right:24px;z-index:9999;width:280px;") +
    "border-radius:16px;" +
    "overflow:hidden;border:1px solid rgba(56,189,248,.5);box-shadow:0 0 32px rgba(56,189,248,.4);" +
    "background:rgba(4,10,18,.85);backdrop-filter:blur(12px);transition:opacity .25s;opacity:0;";
  const video = document.createElement("video");
  video.muted = true;
  video.srcObject = stream;
  video.style.cssText = "width:100%;display:block;transform:scaleX(-1);";

  // targeting grid
  const grid = document.createElement("div");
  grid.style.cssText =
    "position:absolute;inset:0;pointer-events:none;" +
    `background-image:linear-gradient(${CYAN}.08) 1px,transparent 1px),` +
    `linear-gradient(90deg,${CYAN}.08) 1px,transparent 1px);background-size:22px 22px;`;

  // spinning biometric reticle (dashed ring + crosshair)
  const reticle = document.createElement("div");
  reticle.style.cssText =
    `position:absolute;top:50%;left:50%;width:${R1}px;height:${R1}px;margin:-${R1 / 2}px 0 0 -${R1 / 2}px;` +
    `border:1px dashed ${CYAN}.85);border-radius:50%;pointer-events:none;` +
    "animation:jarvis-face-spin 3.2s linear infinite;" +
    `box-shadow:0 0 18px ${CYAN}.25),inset 0 0 18px ${CYAN}.15);`;
  const ring2 = document.createElement("div");
  ring2.style.cssText =
    `position:absolute;top:50%;left:50%;width:${R2}px;height:${R2}px;margin:-${R2 / 2}px 0 0 -${R2 / 2}px;` +
    `border:1px solid ${CYAN}.35);border-radius:50%;pointer-events:none;` +
    "animation:jarvis-face-spin 2.1s linear infinite reverse;border-top-color:transparent;border-bottom-color:transparent;";
  const crossH = document.createElement("div");
  crossH.style.cssText = `position:absolute;top:50%;left:50%;width:${CR}px;height:1px;margin-left:-${CR / 2}px;background:${CYAN}.25);pointer-events:none;`;
  const crossV = document.createElement("div");
  crossV.style.cssText = `position:absolute;top:50%;left:50%;height:${CR}px;width:1px;margin-top:-${CR / 2}px;background:${CYAN}.25);pointer-events:none;`;

  // corner brackets
  const corners = ["nw", "ne", "sw", "se"].map((pos) => {
    const c = document.createElement("div");
    const base = `position:absolute;width:20px;height:20px;pointer-events:none;border-color:${CYAN}.9);`;
    if (pos === "nw") c.style.cssText = base + "top:8px;left:8px;border-top:2px solid;border-left:2px solid;";
    if (pos === "ne") c.style.cssText = base + "top:8px;right:8px;border-top:2px solid;border-right:2px solid;";
    if (pos === "sw") c.style.cssText = base + "bottom:30px;left:8px;border-bottom:2px solid;border-left:2px solid;";
    if (pos === "se") c.style.cssText = base + "bottom:30px;right:8px;border-bottom:2px solid;border-right:2px solid;";
    return c;
  });

  // sweeping scan line
  const scan = document.createElement("div");
  scan.style.cssText =
    `position:absolute;left:0;right:0;top:0;height:2px;background:${CYAN}.95);` +
    `box-shadow:0 0 14px ${CYAN}.95);animation:jarvis-face-scan 1.1s linear infinite;pointer-events:none;`;

  // landmark mesh canvas (drawn after detection)
  const mesh = document.createElement("canvas");
  mesh.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;";

  const cap = document.createElement("div");
  cap.textContent = label;
  cap.style.cssText =
    "position:absolute;left:0;right:0;bottom:0;padding:7px 10px;text-align:center;" +
    "font:10px/1.4 ui-monospace,monospace;letter-spacing:.25em;text-transform:uppercase;" +
    "color:#7dd3fc;background:linear-gradient(transparent,rgba(2,8,16,.92));";
  const style = document.createElement("style");
  style.textContent =
    "@keyframes jarvis-face-scan{0%{top:0}100%{top:100%}}" +
    "@keyframes jarvis-face-spin{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}";

  wrap.append(video, grid, reticle, ring2, crossH, crossV, ...corners, scan, mesh, cap, style);
  document.body.appendChild(wrap);
  requestAnimationFrame(() => (wrap.style.opacity = "1"));

  return {
    video,
    setLabel: (t: string) => (cap.textContent = t),
    /** Plot detected landmark points over the (mirrored) preview. */
    drawMesh: (points: Array<{ x: number; y: number }>, srcW: number, srcH: number) => {
      const w = wrap.clientWidth;
      const h = (video.videoHeight / video.videoWidth) * w || w * 0.56;
      mesh.width = w;
      mesh.height = h;
      const g = mesh.getContext("2d")!;
      g.clearRect(0, 0, w, h);
      g.fillStyle = "rgba(125,211,252,.95)";
      g.shadowColor = "rgba(125,211,252,.9)";
      g.shadowBlur = 6;
      const sx = w / srcW;
      const sy = h / srcH;
      for (const p of points) {
        g.beginPath();
        g.arc(w - p.x * sx, p.y * sy, 1.6, 0, Math.PI * 2); // mirrored X
        g.fill();
      }
      // lock-on flash: hide the searching reticle once the face is mapped
      reticle.style.display = ring2.style.display = "none";
      crossH.style.display = crossV.style.display = "none";
      scan.style.display = "none";
    },
    close: (delay = 0) =>
      setTimeout(() => {
        wrap.style.opacity = "0";
        setTimeout(() => wrap.remove(), 300);
      }, delay),
  };
}

/** Grab one frame from the camera, with the scanning HUD + progress ticker. */
async function grabCameraFrame(
  label: string,
  big = false,
): Promise<{
  canvas: HTMLCanvasElement;
  setLabel: (t: string) => void;
  drawMesh: (points: Array<{ x: number; y: number }>, srcW: number, srcH: number) => void;
  close: (delay?: number) => void;
}> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 960, facingMode: "user" },
  });
  const overlay = showCameraOverlay(stream, label, big);
  try {
    await overlay.video.play();
    // animated progress ticker while the scan settles
    const start = Date.now();
    const SCAN_MS = 1600;
    const tick = setInterval(() => {
      const pct = Math.min(99, Math.round(((Date.now() - start) / SCAN_MS) * 100));
      overlay.setLabel(`${label} ${pct}%`);
    }, 90);
    await new Promise((r) => setTimeout(r, SCAN_MS));
    clearInterval(tick);
    const canvas = document.createElement("canvas");
    canvas.width = overlay.video.videoWidth || 960;
    canvas.height = overlay.video.videoHeight || 540;
    canvas.getContext("2d")!.drawImage(overlay.video, 0, 0);
    return { canvas, setLabel: overlay.setLabel, drawMesh: overlay.drawMesh, close: overlay.close };
  } finally {
    // stop the camera shortly after capture; the HUD lingers to show the result
    setTimeout(() => stream.getTracks().forEach((t) => t.stop()), 2600);
  }
}

/** Memorize the face currently on camera under the given name. */
export async function enrollFace(name: string, big = false): Promise<string> {
  try {
    await ensureModels();
    const { canvas, setLabel, drawMesh, close } = await grabCameraFrame("◉ scanning face", big);
    const det = await faceapi
      .detectSingleFace(canvas)
      .withFaceLandmarks()
      .withFaceDescriptor();
    if (!det) {
      setLabel("✕ no face visible");
      close(1200);
      return "No face is clearly visible on the camera — face the camera in decent light and try again.";
    }
    const faces = loadFaces();
    faces[name] = Array.from(det.descriptor);
    localStorage.setItem(STORE_KEY, JSON.stringify(faces));
    drawMesh(det.landmarks.positions, canvas.width, canvas.height);
    setLabel(`✓ biometrics locked — ${name}`);
    close(2200);
    return `Face memorized. I will now recognize ${name} on the camera.`;
  } catch (e) {
    return `Face enrollment failed: ${(e as Error).message}`;
  }
}

export interface VerifyResult {
  status: "match" | "unknown" | "no-face" | "none-enrolled" | "error";
  name?: string;
}

/** Boot-gate check: is a memorized face on the camera right now? */
export async function verifyKnownFace(): Promise<VerifyResult> {
  try {
    const known = loadFaces();
    if (!Object.keys(known).length) return { status: "none-enrolled" };
    await ensureModels();
    const { canvas, setLabel, drawMesh, close } = await grabCameraFrame("◉ verifying identity", true);
    const dets = await faceapi
      .detectAllFaces(canvas)
      .withFaceLandmarks()
      .withFaceDescriptors();
    if (!dets.length) {
      setLabel("✕ nobody visible");
      close(900);
      return { status: "no-face" };
    }
    for (const d of dets) {
      for (const [name, desc] of Object.entries(known)) {
        if (faceapi.euclideanDistance(Array.from(d.descriptor), desc) < MATCH_THRESHOLD) {
          drawMesh(d.landmarks.positions, canvas.width, canvas.height);
          setLabel(`✓ identity confirmed — ${name}`);
          close(1600);
          return { status: "match", name };
        }
      }
    }
    setLabel("✕ not recognized");
    close(1200);
    return { status: "unknown" };
  } catch {
    return { status: "error" };
  }
}

/** Identify who is currently on the camera. */
export async function recognizeFaces(): Promise<string> {
  try {
    await ensureModels();
    const known = loadFaces();
    const { canvas, setLabel, drawMesh, close } = await grabCameraFrame("◉ identifying");
    const dets = await faceapi
      .detectAllFaces(canvas)
      .withFaceLandmarks()
      .withFaceDescriptors();
    if (!dets.length) {
      setLabel("✕ nobody visible");
      close(1200);
      return "No one is visible on the camera right now.";
    }
    if (!Object.keys(known).length) {
      setLabel("? face not memorized");
      close(1500);
      return `${dets.length} ${dets.length === 1 ? "person is" : "people are"} on camera, but no faces have been memorized yet — ask the user if they want their face remembered (remember_face).`;
    }

    const names = dets.map((d) => {
      let best = "an unknown person";
      let bestDist = MATCH_THRESHOLD;
      for (const [name, desc] of Object.entries(known)) {
        const dist = faceapi.euclideanDistance(Array.from(d.descriptor), desc);
        if (dist < bestDist) {
          bestDist = dist;
          best = name;
        }
      }
      return best;
    });
    drawMesh(
      dets.flatMap((d) => d.landmarks.positions),
      canvas.width,
      canvas.height,
    );
    setLabel(`✓ ${names.join(" + ")}`);
    close(2200);
    return `On camera: ${names.join(" and ")}.`;
  } catch (e) {
    return `Face recognition failed: ${(e as Error).message}`;
  }
}
