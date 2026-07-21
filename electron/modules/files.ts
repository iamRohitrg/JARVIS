/** File search (Spotlight), safe text reading, and image picking. */
import { IpcMain, dialog } from "electron";
import { execFile } from "child_process";
import fs from "fs/promises";
import path from "path";
import os from "os";

const READABLE = new Set([
  ".txt", ".md", ".json", ".csv", ".log", ".js", ".ts", ".tsx", ".jsx",
  ".py", ".swift", ".rs", ".go", ".java", ".c", ".cpp", ".h", ".html",
  ".css", ".yml", ".yaml", ".toml", ".sh", ".xml",
]);

export function registerFileHandlers(ipc: IpcMain) {
  // List installed applications (used for voice-command matching).
  ipc.handle("apps:list", async () => {
    const dirs = [
      "/Applications",
      "/Applications/Utilities",
      "/System/Applications",
      "/System/Applications/Utilities",
    ];
    const names = new Set<string>();
    for (const dir of dirs) {
      try {
        for (const entry of await fs.readdir(dir)) {
          if (entry.endsWith(".app")) names.add(entry.slice(0, -4));
        }
      } catch {
        /* directory may not exist */
      }
    }
    return Array.from(names).sort();
  });

  // Spotlight search, scoped to the user's home directory.
  ipc.handle("files:search", async (_e, query: string) => {
    const q = String(query ?? "").slice(0, 200);
    if (!q.trim()) return { ok: false, error: "Empty query" };
    return new Promise((resolve) => {
      execFile(
        "mdfind",
        ["-onlyin", os.homedir(), q],
        { timeout: 10_000, maxBuffer: 1024 * 512 },
        (err, stdout) => {
          if (err) return resolve({ ok: false, error: err.message });
          resolve({ ok: true, results: stdout.trim().split("\n").filter(Boolean).slice(0, 30) });
        },
      );
    });
  });

  // Read a text file (bounded size, whitelisted extensions, home dir only).
  ipc.handle("files:readText", async (_e, filePath: string) => {
    try {
      const resolved = path.resolve(String(filePath));
      if (!resolved.startsWith(os.homedir()))
        return { ok: false, error: "Only files in your home directory can be read." };
      if (!READABLE.has(path.extname(resolved).toLowerCase()))
        return { ok: false, error: "Unsupported file type for text reading." };
      const stat = await fs.stat(resolved);
      if (stat.size > 1024 * 1024) return { ok: false, error: "File too large (>1 MB)." };
      const content = await fs.readFile(resolved, "utf-8");
      return { ok: true, content, name: path.basename(resolved) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });

  // Native image picker → data URL for the vision engine.
  ipc.handle("files:pickImage", async () => {
    const res = await dialog.showOpenDialog({
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "heic"] }],
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false, error: "cancelled" };
    const filePath = res.filePaths[0];
    const buf = await fs.readFile(filePath);
    const ext = path.extname(filePath).slice(1).toLowerCase();
    const mime = ext === "jpg" ? "jpeg" : ext;
    return {
      ok: true,
      dataUrl: `data:image/${mime};base64,${buf.toString("base64")}`,
      name: path.basename(filePath),
    };
  });
}
