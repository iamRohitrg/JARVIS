/**
 * JARVIS — Electron main process.
 * Owns the window, native macOS integrations, and the safety gate
 * for every privileged action requested by the renderer.
 */
import {
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  screen,
  systemPreferences,
} from "electron";
import path from "path";
import { registerAutomationHandlers } from "./modules/automation";
import { registerScreenshotHandlers } from "./modules/screenshot";
import { registerClipboardHandlers } from "./modules/clipboard";
import { registerFileHandlers } from "./modules/files";
import { registerMemoryHandlers } from "./modules/memoryStore";
import { registerSettingsHandlers } from "./modules/settingsStore";
import { registerVoskHandlers } from "./modules/voskModel";
import { startWhisperServer } from "./modules/whisperServer";
import { registerSkillsHandlers } from "./modules/skills";
import { registerDocumentHandlers } from "./modules/documents";
import { registerPhoneHandlers } from "./modules/phone";
import { registerRagHandlers } from "./modules/rag";
import { registerToolHandlers } from "./modules/tools";

let win: BrowserWindow | null = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    title: "JARVIS",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 18, y: 18 },
    // macOS swallows the first click on an unfocused window (it only focuses).
    // This delivers that first click to the UI too — buttons work immediately.
    acceptFirstMouse: true,
    vibrancy: "under-window",
    visualEffectState: "active",
    backgroundColor: "#00000000",
    transparent: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
    win.webContents.openDevTools({ mode: "detach" });
  } else {
    win.loadFile(path.join(__dirname, "../dist/index.html"));
  }

  win.on("closed", () => (win = null));
}

app.whenReady().then(() => {
  // Explicitly request mic + camera access — the reliable way to make the
  // macOS TCC prompts appear for a packaged app (getUserMedia alone can
  // fail silently if a stale denial is recorded).
  if (process.platform === "darwin") {
    void systemPreferences.askForMediaAccess("microphone");
    void systemPreferences.askForMediaAccess("camera");
  }

  createWindow();

  // Global summon shortcut — ⌥ Space brings JARVIS forward.
  globalShortcut.register("Alt+Space", () => {
    if (!win) return createWindow();
    if (win.isFocused()) win.hide();
    else {
      win.show();
      win.focus();
    }
  });

  registerAutomationHandlers(ipcMain);
  registerScreenshotHandlers(ipcMain);
  registerClipboardHandlers(ipcMain);
  registerFileHandlers(ipcMain);
  registerMemoryHandlers(ipcMain, app.getPath("userData"));
  registerSettingsHandlers(ipcMain, app.getPath("userData"));
  registerVoskHandlers(ipcMain, app.getPath("userData"));
  registerToolHandlers(ipcMain);
  registerSkillsHandlers(ipcMain, app.getPath("userData"));
  registerDocumentHandlers(ipcMain);
  registerPhoneHandlers(ipcMain);
  registerRagHandlers(ipcMain, app.getPath("userData"));
  // Start the local Parakeet STT server automatically if it's installed.
  void startWhisperServer(app);

  // Mini mode — compact always-on-top HUD docked to the right screen edge.
  let savedBounds: Electron.Rectangle | null = null;
  ipcMain.handle("window:setMini", (_e, mini: boolean) => {
    if (!win) return false;
    if (mini) {
      savedBounds = win.getBounds();
      const { workArea } = screen.getPrimaryDisplay();
      win.setMinimumSize(340, 190);
      win.setAlwaysOnTop(true, "floating");
      win.setBounds(
        { x: workArea.x + workArea.width - 384, y: workArea.y + 96, width: 368, height: 212 },
        true,
      );
    } else {
      win.setAlwaysOnTop(false);
      win.setMinimumSize(1100, 720);
      if (savedBounds) win.setBounds(savedBounds, true);
    }
    return true;
  });

  // Island mode — a Dynamic-Island-style pill pinned to the top-center of the
  // screen. It floats above EVERYTHING (fullscreen apps, all Spaces) so JARVIS
  // stays visible while the user browses, watches videos, or listens to music.
  let islandSavedBounds: Electron.Rectangle | null = null;

  /** Top-center position for a given size on the display the window is on. */
  const islandBounds = (w: number, h: number): Electron.Rectangle => {
    const display = win
      ? screen.getDisplayMatching(win.getBounds())
      : screen.getPrimaryDisplay();
    const { workArea } = display;
    return {
      x: Math.round(workArea.x + (workArea.width - w) / 2),
      y: workArea.y + 6,
      width: w,
      height: h,
    };
  };

  ipcMain.handle("window:setIsland", (_e, on: boolean, w?: number, h?: number) => {
    if (!win) return false;
    if (on) {
      islandSavedBounds = win.getBounds();
      win.setWindowButtonVisibility?.(false); // hide traffic lights
      win.setMinimumSize(10, 10);
      win.setAlwaysOnTop(true, "screen-saver"); // above fullscreen video
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setBounds(islandBounds(w ?? 300, h ?? 60), true);
      win.setResizable(false);
    } else {
      win.setResizable(true);
      win.setVisibleOnAllWorkspaces(false);
      win.setAlwaysOnTop(false);
      win.setWindowButtonVisibility?.(true);
      win.setMinimumSize(1100, 720);
      if (islandSavedBounds) win.setBounds(islandSavedBounds, true);
      win.focus();
    }
    return true;
  });

  // Renderer-driven resize as the pill expands/collapses (stays top-centered).
  ipcMain.handle("window:setIslandSize", (_e, w: number, h: number) => {
    if (!win) return false;
    win.setResizable(true);
    win.setBounds(islandBounds(Math.round(w), Math.round(h)));
    win.setResizable(false);
    return true;
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
