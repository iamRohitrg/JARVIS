/**
 * Local speech model provisioning.
 * Downloads the Vosk small-English model once (~40 MB), caches it in
 * Application Support, and hands the bytes to the renderer over IPC.
 * After the first download, voice recognition is fully offline.
 */
import { IpcMain } from "electron";
import fs from "fs/promises";
import path from "path";

const MODEL_URL =
  "https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz";
const MODEL_FILE = "vosk-model-small-en-us-0.15.tar.gz";

let cached: Buffer | null = null;

export function registerVoskHandlers(ipc: IpcMain, userDataDir: string) {
  // True if the model is already downloaded (so the UI can skip the notice).
  ipc.handle("vosk:cached", async () => {
    try {
      await fs.access(path.join(userDataDir, MODEL_FILE));
      return true;
    } catch {
      return false;
    }
  });

  ipc.handle("vosk:model", async () => {
    if (cached) return cached;
    const file = path.join(userDataDir, MODEL_FILE);

    try {
      cached = await fs.readFile(file);
      return cached;
    } catch {
      /* not on disk yet — download */
    }

    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`model download failed (HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.mkdir(userDataDir, { recursive: true });
    await fs.writeFile(file, buf);
    cached = buf;
    return buf;
  });
}
