/**
 * Android phone control via ADB.
 *
 * JARVIS drives a paired Android phone over Wi-Fi (or USB) using the Android
 * Debug Bridge. Requires `adb` on the Mac (brew install android-platform-tools)
 * and the phone paired once (Developer Options → Wireless debugging).
 *
 * Actions are intentionally scoped and safe: launch apps, open URLs, place
 * calls, media keys, screenshot. No destructive shell — the renderer can only
 * reach the fixed verbs below, and mutating actions route through the app's
 * approval gate before they run.
 */
import { IpcMain } from "electron";
import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

const ADB_CANDIDATES = [
  "/opt/homebrew/bin/adb",
  "/usr/local/bin/adb",
  path.join(os.homedir(), "Library", "Android", "sdk", "platform-tools", "adb"),
  "adb",
];

function adbBin(): string {
  return ADB_CANDIDATES.find((p) => p === "adb" || fs.existsSync(p)) ?? "adb";
}

/** Last device we successfully talked to — reused so tools need no address. */
let lastSerial: string | null = null;

function adb(args: string[], timeout = 15000): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(adbBin(), args, { timeout, maxBuffer: 1024 * 1024 * 8 }, (err, stdout, stderr) => {
      if (err) resolve({ ok: false, out: (stderr || err.message).trim() });
      else resolve({ ok: true, out: stdout.trim() });
    });
  });
}

/** First device in `adb devices` that's fully connected. */
async function pickDevice(): Promise<string | null> {
  const r = await adb(["devices"]);
  if (!r.ok) return null;
  const serials = r.out
    .split("\n")
    .slice(1)
    .map((l) => l.split("\t"))
    .filter(([, state]) => state === "device")
    .map(([s]) => s);
  if (lastSerial && serials.includes(lastSerial)) return lastSerial;
  lastSerial = serials[0] ?? null;
  return lastSerial;
}

/** Run an adb command targeted at the active device. */
async function onDevice(args: string[], timeout = 15000) {
  const serial = await pickDevice();
  if (!serial)
    return {
      ok: false,
      out: "No Android device connected. Pair it first (JARVIS: 'connect my phone').",
    };
  return adb(["-s", serial, ...args], timeout);
}

/** Best-effort: resolve a spoken app name to a package via the launcher. */
const APP_PACKAGES: Record<string, string> = {
  chrome: "com.android.chrome",
  youtube: "com.google.android.youtube",
  whatsapp: "com.whatsapp",
  instagram: "com.instagram.android",
  gmail: "com.google.android.gm",
  maps: "com.google.android.apps.maps",
  "google maps": "com.google.android.apps.maps",
  spotify: "com.spotify.music",
  settings: "com.android.settings",
  camera: "com.android.camera2",
  phone: "com.android.dialer",
  messages: "com.google.android.apps.messaging",
  photos: "com.google.android.apps.photos",
  playstore: "com.android.vending",
  "play store": "com.android.vending",
  netflix: "com.netflix.mediaclient",
  telegram: "org.telegram.messenger",
};

/** Find an installed package whose name contains the query. */
async function resolvePackage(name: string): Promise<string | null> {
  const key = name.toLowerCase().trim();
  if (APP_PACKAGES[key]) return APP_PACKAGES[key];
  const r = await onDevice(["shell", "pm", "list", "packages"]);
  if (!r.ok) return null;
  const pkgs = r.out.split("\n").map((l) => l.replace("package:", "").trim());
  const q = key.replace(/\s+/g, "");
  // exact-ish contains match, preferring shorter package names
  const hits = pkgs.filter((p) => p.toLowerCase().includes(q)).sort((a, b) => a.length - b.length);
  return hits[0] ?? null;
}

export function registerPhoneHandlers(ipc: IpcMain) {
  // Is adb present + a device connected? Drives the "Phone" status row.
  ipc.handle("phone:status", async () => {
    const bin = adbBin();
    const haveAdb = bin === "adb" ? (await adb(["version"])).ok : fs.existsSync(bin);
    if (!haveAdb) return { ok: false, adb: false, connected: false };
    const serial = await pickDevice();
    let model = "";
    if (serial) {
      const m = await adb(["-s", serial, "shell", "getprop", "ro.product.model"]);
      model = m.ok ? m.out : "";
    }
    return { ok: true, adb: true, connected: !!serial, serial, model };
  });

  // Pair over Wi-Fi: `adb connect <ip:port>`. USB devices need no address.
  ipc.handle("phone:connect", async (_e, address: string) => {
    const addr = String(address || "").trim();
    if (addr) {
      const r = await adb(["connect", addr], 12000);
      if (!r.ok || /failed|cannot|unable/i.test(r.out))
        return { ok: false, error: r.out || "connect failed" };
    }
    const serial = await pickDevice();
    if (!serial)
      return {
        ok: false,
        error:
          "No device found. On the phone: Settings → Developer options → Wireless debugging → ON, " +
          "then 'Pair device with pairing code' — but for a running connection use the IP:port shown " +
          "under Wireless debugging (e.g. 192.168.1.5:39000).",
      };
    const m = await adb(["-s", serial, "shell", "getprop", "ro.product.model"]);
    return { ok: true, serial, model: m.ok ? m.out : "" };
  });

  ipc.handle("phone:openApp", async (_e, name: string) => {
    const pkg = await resolvePackage(String(name || ""));
    if (!pkg) return `Couldn't find an app matching "${name}" on the phone.`;
    const r = await onDevice([
      "shell",
      "monkey",
      "-p",
      pkg,
      "-c",
      "android.intent.category.LAUNCHER",
      "1",
    ]);
    return r.ok ? `Opened ${name} on the phone.` : `Failed to open ${name}: ${r.out}`;
  });

  ipc.handle("phone:openUrl", async (_e, url: string) => {
    const u = String(url || "").trim();
    if (!/^https?:\/\//i.test(u)) return "ERROR: only http(s) URLs can be opened.";
    const r = await onDevice(["shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", u]);
    return r.ok ? `Opened ${u} on the phone.` : `Failed: ${r.out}`;
  });

  // Search + play a YouTube video on the phone's screen.
  ipc.handle("phone:youtube", async (_e, query: string) => {
    const q = encodeURIComponent(String(query || "").trim());
    const r = await onDevice([
      "shell",
      "am",
      "start",
      "-a",
      "android.intent.action.VIEW",
      "-d",
      `"https://www.youtube.com/results?search_query=${q}"`,
    ]);
    return r.ok ? `Searching YouTube on the phone for "${query}".` : `Failed: ${r.out}`;
  });

  // Place a call. Dials AND presses call via the CALL intent.
  ipc.handle("phone:call", async (_e, number: string) => {
    const num = String(number || "").replace(/[^\d+*#]/g, "");
    if (num.length < 3) return "ERROR: invalid phone number.";
    const r = await onDevice(["shell", "am", "start", "-a", "android.intent.action.CALL", "-d", `tel:${num}`]);
    if (!r.ok) return `Failed to start the call: ${r.out}`;
    return `Calling ${num} from the phone.`;
  });

  // End the current call.
  ipc.handle("phone:endCall", async () => {
    const r = await onDevice(["shell", "input", "keyevent", "KEYCODE_ENDCALL"]);
    return r.ok ? "Call ended." : `Failed: ${r.out}`;
  });

  // Send an SMS (opens the composer prefilled, then presses send).
  ipc.handle("phone:sms", async (_e, number: string, message: string) => {
    const num = String(number || "").replace(/[^\d+]/g, "");
    const msg = String(message || "");
    if (!num || !msg) return "ERROR: need a number and a message.";
    const r = await onDevice([
      "shell",
      "am",
      "start",
      "-a",
      "android.intent.action.SENDTO",
      "-d",
      `sms:${num}`,
      "--es",
      "sms_body",
      `"${msg.replace(/"/g, '\\"')}"`,
      "--ez",
      "exit_on_sent",
      "true",
    ]);
    if (!r.ok) return `Failed to open the SMS composer: ${r.out}`;
    await new Promise((res) => setTimeout(res, 1200));
    await onDevice(["shell", "input", "keyevent", "22"]); // focus send
    await onDevice(["shell", "input", "keyevent", "66"]); // enter/send
    return `SMS sent to ${num}.`;
  });

  // Current notifications on the phone (title + text per app), best-effort
  // parse of the notification service dump.
  ipc.handle("phone:notifications", async () => {
    const r = await onDevice(["shell", "dumpsys", "notification", "--noredact"], 20000);
    if (!r.ok) return `Couldn't read notifications: ${r.out}`;
    const items: string[] = [];
    const seen = new Set<string>();
    // records look like: NotificationRecord(... pkg=com.whatsapp ...)
    //   ... android.title=String (Priya) ... android.text=String (see you at 6)
    const records = r.out.split(/NotificationRecord/).slice(1);
    const appName = (pkg: string) => {
      const known = Object.entries(APP_PACKAGES).find(([, p]) => p === pkg)?.[0];
      if (known) return known[0].toUpperCase() + known.slice(1);
      const tail = pkg.split(".").pop() ?? pkg;
      return tail[0]?.toUpperCase() + tail.slice(1);
    };
    for (const rec of records) {
      const pkg = rec.match(/pkg=([\w.]+)/)?.[1] ?? "";
      if (!pkg || /systemui|android$|com\.android\.system/.test(pkg)) continue;
      const title = rec.match(/android\.title=(?:String\s*)?\(([^)]*)\)/)?.[1]?.trim();
      const text = rec.match(/android\.text=(?:String\s*)?\(([^)]*)\)/)?.[1]?.trim();
      if (!title && !text) continue;
      const line = `${appName(pkg)}: ${title ?? ""}${title && text ? " — " : ""}${text ?? ""}`.slice(0, 160);
      if (seen.has(line)) continue;
      seen.add(line);
      items.push(line);
      if (items.length >= 15) break;
    }
    if (!items.length) return "No notifications on the phone right now.";
    return `${items.length} notification${items.length === 1 ? "" : "s"} on the phone:\n` + items.join("\n");
  });

  // Media / navigation keys.
  ipc.handle("phone:key", async (_e, key: string) => {
    const map: Record<string, string> = {
      play: "KEYCODE_MEDIA_PLAY_PAUSE",
      pause: "KEYCODE_MEDIA_PLAY_PAUSE",
      next: "KEYCODE_MEDIA_NEXT",
      previous: "KEYCODE_MEDIA_PREVIOUS",
      volup: "KEYCODE_VOLUME_UP",
      voldown: "KEYCODE_VOLUME_DOWN",
      home: "KEYCODE_HOME",
      back: "KEYCODE_BACK",
      lock: "KEYCODE_POWER",
    };
    const code = map[String(key || "").toLowerCase()];
    if (!code) return `Unknown key "${key}".`;
    const r = await onDevice(["shell", "input", "keyevent", code]);
    return r.ok ? `Sent ${key} to the phone.` : `Failed: ${r.out}`;
  });

  // Screenshot the phone → returns a data URL for vision analysis.
  // Base64-encode ON the device so we get clean text over execFile (raw PNG
  // bytes would be mangled by the utf8 stdout decode).
  ipc.handle("phone:screenshot", async () => {
    const serial = await pickDevice();
    if (!serial) return { ok: false, error: "No Android device connected." };
    const b64 = await adb(["-s", serial, "shell", "screencap -p | base64"], 25000);
    if (!b64.ok) return { ok: false, error: b64.out };
    return { ok: true, dataUrl: `data:image/png;base64,${b64.out.replace(/\s+/g, "")}` };
  });
}
