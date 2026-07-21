/** Settings persistence — local JSON in Application Support. */
import { IpcMain } from "electron";
import fs from "fs/promises";
import path from "path";

export function registerSettingsHandlers(ipc: IpcMain, userDataDir: string) {
  const file = path.join(userDataDir, "jarvis-settings.json");

  ipc.handle("settings:load", async () => {
    try {
      return JSON.parse(await fs.readFile(file, "utf-8"));
    } catch {
      return null;
    }
  });

  ipc.handle("settings:save", async (_e, data: unknown) => {
    await fs.mkdir(userDataDir, { recursive: true });
    await fs.writeFile(file, JSON.stringify(data, null, 2), "utf-8");
    return true;
  });
}
