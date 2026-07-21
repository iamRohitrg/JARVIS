/**
 * Preload bridge — the ONLY surface the renderer can touch.
 * Every native capability is an explicit, typed, whitelisted channel.
 */
import { contextBridge, ipcRenderer } from "electron";

const invoke = (channel: string, ...args: unknown[]) =>
  ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld("jarvis", {
  platform: process.platform,

  automation: {
    /** Returns a preview of the action; nothing executes yet. */
    plan: (action: string, params: Record<string, string>) =>
      invoke("automation:plan", action, params),
    /** Executes a previously planned action, by plan id. */
    execute: (planId: string) => invoke("automation:execute", planId),
    openApp: (name: string) => invoke("automation:plan", "open-app", { name }),
  },

  screenshot: {
    captureScreen: () => invoke("screenshot:capture"),
  },

  clipboard: {
    read: () => invoke("clipboard:read"),
    write: (text: string) => invoke("clipboard:write", text),
  },

  files: {
    search: (query: string) => invoke("files:search", query),
    readText: (filePath: string) => invoke("files:readText", filePath),
    pickImage: () => invoke("files:pickImage"),
  },

  apps: {
    list: () => invoke("apps:list"),
  },

  memory: {
    load: () => invoke("memory:load"),
    save: (data: unknown) => invoke("memory:save", data),
    clear: () => invoke("memory:clear"),
  },

  settings: {
    load: () => invoke("settings:load"),
    save: (data: unknown) => invoke("settings:save", data),
  },

  vosk: {
    /** Returns the local speech model bytes (downloads + caches on first call). */
    getModel: () => invoke("vosk:model"),
    /** Whether the model is already on disk. */
    isCached: () => invoke("vosk:cached"),
  },

  windowCtl: {
    setMini: (mini: boolean) => invoke("window:setMini", mini),
    setIsland: (on: boolean, w?: number, h?: number) => invoke("window:setIsland", on, w, h),
    setIslandSize: (w: number, h: number) => invoke("window:setIslandSize", w, h),
  },

  skills: {
    list: () => invoke("skills:list"),
    read: (name: string) => invoke("skills:read", name),
    dir: () => invoke("skills:dir"),
    write: (name: string, description: string, instructions: string) =>
      invoke("skills:write", name, description, instructions),
  },

  docs: {
    createWord: (filename: string, title: string, markdown: string) =>
      invoke("docs:createWord", filename, title, markdown),
    createExcel: (filename: string, sheetName: string, csv: string) =>
      invoke("docs:createExcel", filename, sheetName, csv),
  },

  rag: {
    index: (folder: string, ollamaUrl: string) => invoke("rag:index", folder, ollamaUrl),
    search: (query: string, ollamaUrl: string) => invoke("rag:search", query, ollamaUrl),
    status: () => invoke("rag:status"),
  },

  phone: {
    status: () => invoke("phone:status"),
    connect: (address: string) => invoke("phone:connect", address),
    openApp: (name: string) => invoke("phone:openApp", name),
    openUrl: (url: string) => invoke("phone:openUrl", url),
    youtube: (query: string) => invoke("phone:youtube", query),
    call: (number: string) => invoke("phone:call", number),
    endCall: () => invoke("phone:endCall"),
    sms: (number: string, message: string) => invoke("phone:sms", number, message),
    key: (key: string) => invoke("phone:key", key),
    screenshot: () => invoke("phone:screenshot"),
    notifications: () => invoke("phone:notifications"),
  },

  tools: {
    weather: (location: string) => invoke("tool:weather", location),
    webSearch: (query: string) => invoke("tool:webSearch", query),
    fetchPage: (url: string) => invoke("tool:fetchPage", url),
    systemInfo: () => invoke("tool:systemInfo"),
    todayEvents: () => invoke("tool:todayEvents"),
    unreadMail: () => invoke("tool:unreadMail"),
    setVolume: (level: number) => invoke("tool:setVolume", level),
    setBrightness: (level: number) => invoke("tool:setBrightness", level),
    media: (action: string) => invoke("tool:media", action),
    playMusic: (query: string, type: string) => invoke("tool:playMusic", query, type),
    playYouTube: (query: string) => invoke("tool:playYouTube", query),
    openUrl: (url: string) => invoke("tool:openUrl", url),
    chromeReadPage: () => invoke("tool:chromeReadPage"),
  },
});
