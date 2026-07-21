/** Persistent conversation memory — stored locally, never leaves the Mac. */
import { IpcMain } from "electron";
import fs from "fs/promises";
import path from "path";

export function registerMemoryHandlers(ipc: IpcMain, userDataDir: string) {
  const file = path.join(userDataDir, "jarvis-memory.json");

  ipc.handle("memory:load", async () => {
    try {
      return JSON.parse(await fs.readFile(file, "utf-8"));
    } catch {
      return null;
    }
  });

  ipc.handle("memory:save", async (_e, data: unknown) => {
    await fs.mkdir(userDataDir, { recursive: true });
    await fs.writeFile(file, JSON.stringify(data, null, 2), "utf-8");
    return true;
  });

  ipc.handle("memory:clear", async () => {
    try {
      await fs.unlink(file);
    } catch {
      /* already gone */
    }
    return true;
  });
}
