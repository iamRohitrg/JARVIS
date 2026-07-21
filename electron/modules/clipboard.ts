import { IpcMain, clipboard } from "electron";

export function registerClipboardHandlers(ipc: IpcMain) {
  ipc.handle("clipboard:read", () => clipboard.readText());
  ipc.handle("clipboard:write", (_e, text: string) => {
    clipboard.writeText(String(text ?? ""));
    return true;
  });
}
