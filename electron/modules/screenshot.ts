/** Screen capture for vision analysis. Uses Electron's desktopCapturer. */
import { IpcMain, desktopCapturer, screen } from "electron";

export function registerScreenshotHandlers(ipc: IpcMain) {
  ipc.handle("screenshot:capture", async () => {
    try {
      const display = screen.getPrimaryDisplay();
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: {
          width: display.size.width,
          height: display.size.height,
        },
      });
      const source = sources[0];
      if (!source) return { ok: false, error: "No screen source available" };
      return { ok: true, dataUrl: source.thumbnail.toDataURL() };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });
}
