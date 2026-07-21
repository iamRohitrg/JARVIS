/**
 * Backend tool executors — the privileged half of JARVIS's toolbox.
 * Each returns a short plain-text result the model can read. Network tools
 * use only allowlisted endpoints; system tools use osascript with fixed verbs.
 */
import { IpcMain } from "electron";
import { execFile } from "child_process";
import os from "os";

const run = (bin: string, args: string[], timeout = 12000): Promise<string> =>
  new Promise((resolve) => {
    execFile(bin, args, { timeout, maxBuffer: 1024 * 512 }, (err, stdout, stderr) => {
      if (err) resolve(`ERROR: ${stderr?.trim() || err.message}`);
      else resolve(stdout.trim());
    });
  });

export function registerToolHandlers(ipc: IpcMain) {
  // Current weather via wttr.in (no key, concise format).
  ipc.handle("tool:weather", async (_e, location: string) => {
    try {
      const q = encodeURIComponent(String(location || "").trim());
      const res = await fetch(`https://wttr.in/${q}?format=j1`, {
        signal: AbortSignal.timeout(9000),
        headers: { "User-Agent": "curl/8" },
      });
      if (!res.ok) return `ERROR: weather service HTTP ${res.status}`;
      const d: any = await res.json();
      const c = d.current_condition?.[0];
      const area = d.nearest_area?.[0];
      if (!c) return "ERROR: no weather data";
      const place = area
        ? `${area.areaName?.[0]?.value ?? location}, ${area.country?.[0]?.value ?? ""}`.trim()
        : location;
      const today = d.weather?.[0];
      return (
        `Weather for ${place}: ${c.weatherDesc?.[0]?.value}, ${c.temp_C}°C (feels ${c.FeelsLikeC}°C). ` +
        `Humidity ${c.humidity}%, wind ${c.windspeedKmph} km/h. ` +
        (today ? `Today min ${today.mintempC}°C / max ${today.maxtempC}°C.` : "")
      );
    } catch (e) {
      return `ERROR: ${(e as Error).message}`;
    }
  });

  // Web search via DuckDuckGo Instant Answer + HTML fallback snippets.
  ipc.handle("tool:webSearch", async (_e, query: string) => {
    try {
      const q = encodeURIComponent(String(query || "").trim());
      const res = await fetch(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1`, {
        signal: AbortSignal.timeout(9000),
      });
      if (res.ok) {
        const d: any = await res.json();
        const out: string[] = [];
        if (d.AbstractText) out.push(d.AbstractText + (d.AbstractURL ? ` (${d.AbstractURL})` : ""));
        if (d.Answer) out.push(String(d.Answer));
        for (const t of d.RelatedTopics ?? []) {
          if (t.Text) out.push(t.Text + (t.FirstURL ? ` (${t.FirstURL})` : ""));
          if (out.length >= 6) break;
        }
        if (out.length) return `Search results for "${query}":\n` + out.join("\n");
      }
      return `No concise answer found for "${query}". Suggest the user open a browser for full results.`;
    } catch (e) {
      return `ERROR: ${(e as Error).message}`;
    }
  });

  // Fetch a web page and extract its readable text (real research, not
  // just search snippets). Strips boilerplate, prefers <article>/<main>.
  ipc.handle("tool:fetchPage", async (_e, url: string) => {
    try {
      const u = String(url || "").trim();
      if (!/^https?:\/\//i.test(u)) return "ERROR: only http(s) URLs.";
      const res = await fetch(u, {
        signal: AbortSignal.timeout(15000),
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
        redirect: "follow",
      });
      if (!res.ok) return `ERROR: HTTP ${res.status} from ${u}`;
      const type = res.headers.get("content-type") ?? "";
      if (!/html|text|xml/i.test(type)) return `ERROR: not a readable page (${type}).`;
      let html = await res.text();

      // prefer the article body when the page marks one
      const article =
        html.match(/<article[\s\S]*?<\/article>/i)?.[0] ??
        html.match(/<main[\s\S]*?<\/main>/i)?.[0] ??
        html;

      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? "";
      const text = article
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<(nav|header|footer|aside|form|noscript|svg|iframe)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|section)>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#?\w+;/g, " ")
        .replace(/[ \t]+/g, " ")
        .replace(/\n\s*\n\s*/g, "\n\n")
        .trim();

      if (text.length < 200)
        return `ERROR: page yielded almost no text (likely requires JavaScript). Try read_browser_page after opening it in Chrome.`;
      return `PAGE: ${title || u}\nURL: ${u}\n\n${text.slice(0, 9000)}${text.length > 9000 ? "\n[…truncated]" : ""}`;
    } catch (e) {
      return `ERROR: ${(e as Error).message}`;
    }
  });

  // System snapshot — battery, memory, disk, host.
  ipc.handle("tool:systemInfo", async () => {
    const [battery, disk] = await Promise.all([
      run("pmset", ["-g", "batt"]),
      run("df", ["-h", "/"]),
    ]);
    const memGB = (os.totalmem() / 1e9).toFixed(0);
    const freeGB = (os.freemem() / 1e9).toFixed(1);
    const load = os.loadavg().map((n) => n.toFixed(2)).join(", ");
    const up = Math.round(os.uptime() / 3600);
    const diskLine = disk.split("\n")[1]?.replace(/\s+/g, " ") ?? "";
    return (
      `Host: ${os.hostname()} (${os.cpus()[0]?.model ?? "?"}, ${os.cpus().length} cores). ` +
      `RAM ${memGB} GB total, ${freeGB} GB free. Load avg ${load}. Uptime ~${up}h.\n` +
      `Battery: ${battery.split("\n")[1]?.trim() ?? battery}\nDisk /: ${diskLine}`
    );
  });

  // Volume 0–100 (auto, benign).
  ipc.handle("tool:setVolume", async (_e, level: number) => {
    const v = Math.max(0, Math.min(100, Math.round(Number(level))));
    const r = await run("osascript", ["-e", `set volume output volume ${v}`]);
    return r.startsWith("ERROR") ? r : `Volume set to ${v}%.`;
  });

  // Display brightness 0–1 (best effort; needs the `brightness` brew tool on some Macs).
  ipc.handle("tool:setBrightness", async (_e, level: number) => {
    const v = Math.max(0, Math.min(1, Number(level)));
    const r = await run("brightness", [String(v)]);
    if (r.startsWith("ERROR"))
      return "Brightness control needs the `brightness` tool (brew install brightness).";
    return `Brightness set to ${Math.round(v * 100)}%.`;
  });

  // Today's calendar events — EventKit via JXA so recurring meetings resolve
  // correctly (AppleScript's Calendar dictionary misses recurrence instances).
  // First call triggers a one-time macOS Calendar permission prompt.
  ipc.handle("tool:todayEvents", async () => {
    const jxa = `
ObjC.import('EventKit');
ObjC.import('Foundation');
function run() {
  var store = $.EKEventStore.alloc.init;
  var granted = false, done = false;
  var completion = function (ok) { granted = !!ok; done = true; };
  try { store.requestFullAccessToEventsWithCompletion(completion); }        // macOS 14+
  catch (e) { store.requestAccessToEntityTypeCompletion($.EKEntityTypeEvent, completion); }
  var tries = 0;
  while (!done && tries++ < 200) {
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1));
  }
  if (!granted) return 'ERROR: Calendar access denied. Enable it in System Settings > Privacy & Security > Calendars.';
  var cal = $.NSCalendar.currentCalendar;
  var start = cal.startOfDayForDate($.NSDate.date);
  var end = cal.dateByAddingUnitValueToDateOptions($.NSCalendarUnitDay, 1, start, 0);
  var pred = store.predicateForEventsWithStartDateEndDateCalendars(start, end, $.nil);
  var events = store.eventsMatchingPredicate(pred);
  if (!events || events.count == 0) return 'No events on the calendar today.';
  var fmt = $.NSDateFormatter.alloc.init;
  fmt.dateFormat = 'HH:mm';
  var out = [];
  for (var i = 0; i < events.count; i++) {
    try {
      var ev = events.objectAtIndex(i);
      var title = ObjC.unwrap(ev.title) || 'Untitled';
      var loc = ObjC.unwrap(ev.location) || '';
      var notes = ObjC.unwrap(ev.notes) || '';
      var url = '';
      try { url = ObjC.unwrap(ev.URL.absoluteString) || ''; } catch (e2) {}
      var meet = (loc + ' ' + url + ' ' + notes).match(/https:..(meet.google.com|zoom.us).[^\\s<>"']*/);
      var when = ev.allDay ? 'All day' :
        ObjC.unwrap(fmt.stringFromDate(ev.startDate)) + '-' + ObjC.unwrap(fmt.stringFromDate(ev.endDate));
      out.push(when + ' | ' + title + (loc ? ' @ ' + loc : '') + (meet ? ' | join: ' + meet[0] : ''));
    } catch (e3) {}
  }
  return out.join('\\n');
}`;
    return run("osascript", ["-l", "JavaScript", "-e", jxa], 30000);
  });

  // Unread inbox mail via Apple Mail (read-only). Requires the account
  // (e.g. Gmail) added in System Settings → Internet Accounts → Mail.
  ipc.handle("tool:unreadMail", async () => {
    const script = `
tell application "Mail"
  set unreadMsgs to (messages of inbox whose read status is false)
  set total to count of unreadMsgs
  if total = 0 then return "No unread mail."
  set n to total
  if n > 12 then set n to 12
  set output to (total as string) & " unread. Most recent:" & linefeed
  repeat with i from 1 to n
    set m to item i of unreadMsgs
    set output to output & (date received of m as string) & " | " & (sender of m) & " | " & (subject of m) & linefeed
  end repeat
  return output
end tell`;
    const r = await run("osascript", ["-e", script], 30000);
    if (r.startsWith("ERROR") && /not allowed|authorized|-1743/i.test(r))
      return "ERROR: Mail access denied. Allow JARVIS to control Mail in System Settings > Privacy & Security > Automation.";
    return r;
  });

  // Prefer Chrome for web tasks; fall back to the default browser.
  const openInBrowser = async (url: string) => {
    let r = await run("open", ["-a", "Google Chrome", url]);
    if (r.startsWith("ERROR")) r = await run("open", [url]);
    return r;
  };

  // Open an http(s) URL (Chrome preferred).
  ipc.handle("tool:openUrl", async (_e, url: string) => {
    const u = String(url || "").trim();
    if (!/^https?:\/\//i.test(u)) return "ERROR: only http(s) URLs can be opened";
    const r = await openInBrowser(u);
    return r.startsWith("ERROR") ? r : `Opened ${u} in Chrome.`;
  });

  // Read the current Chrome tab: title, URL, and visible page text.
  ipc.handle("tool:chromeReadPage", async () => {
    const script = `
tell application "Google Chrome"
  if (count of windows) = 0 then return "ERROR: no Chrome window is open"
  set t to active tab of front window
  set out to (title of t) & linefeed & (URL of t)
  try
    set body to execute t javascript "document.body ? document.body.innerText.replace(/\\\\n{3,}/g,'\\\\n\\\\n').slice(0,4000) : ''"
    set out to out & linefeed & linefeed & body
  on error
    set out to out & linefeed & "(Page text unavailable - in Chrome enable View > Developer > Allow JavaScript from Apple Events, then retry.)"
  end try
  return out
end tell`;
    const r = await run("osascript", ["-e", script], 15000);
    if (r.startsWith("ERROR") && /not allowed|authorized|-1743/i.test(r))
      return "ERROR: Chrome access denied. Allow JARVIS (Electron) to control Google Chrome in System Settings > Privacy & Security > Automation.";
    return r;
  });

  // Search YouTube, grab the top result's video id, open it (autoplays).
  ipc.handle("tool:playYouTube", async (_e, query: string) => {
    try {
      const q = String(query || "").trim();
      if (!q) return "ERROR: no search query";
      const res = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
        {
          signal: AbortSignal.timeout(10000),
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36",
            "Accept-Language": "en",
          },
        },
      );
      if (!res.ok) return `ERROR: YouTube HTTP ${res.status}`;
      const html = await res.text();
      const id = html.match(/"videoId":"([\w-]{11})"/)?.[1];
      if (!id) return `ERROR: no YouTube results for "${q}"`;
      const title =
        html
          .match(/"title":\{"runs":\[\{"text":"([^"]{1,120})"/)?.[1]
          ?.replace(/\\u0026/g, "&") ?? q;
      const url = `https://www.youtube.com/watch?v=${id}`;
      const r = await openInBrowser(url);
      return r.startsWith("ERROR") ? r : `Playing on YouTube: ${title} (${url})`;
    } catch (e) {
      return `ERROR: ${(e as Error).message}`;
    }
  });

  // Play a specific song / album / artist / playlist in Apple Music.
  // Scripts the user's LIBRARY (AppleScript can't search the full catalog).
  ipc.handle("tool:playMusic", async (_e, query: string, type: string) => {
    const q = String(query || "").trim().replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    if (!q) return "ERROR: no search query";
    const kind = ["song", "album", "artist", "playlist"].includes(type) ? type : "song";
    let script: string;
    if (kind === "playlist") {
      script = `
tell application "Music"
  activate
  set pls to (every playlist whose name contains "${q}")
  if pls is {} then return "ERROR: no playlist named ${q}"
  play (item 1 of pls)
  return "Playing playlist " & (name of item 1 of pls)
end tell`;
    } else {
      const only = kind === "album" ? " only albums" : kind === "artist" ? " only artists" : " only songs";
      script = `
tell application "Music"
  activate
  set results to (search playlist 1 for "${q}"${only})
  if results is {} then set results to (search playlist 1 for "${q}")
  if results is {} then return "ERROR: NOTFOUND"
  set t to item 1 of results
  play t
  return "Playing " & (name of t) & " by " & (artist of t)
end tell`;
    }
    const r = await run("osascript", ["-e", script], 20000);
    if (r.includes("NOTFOUND")) {
      // Not in the LIBRARY — Apple blocks scripted playback of catalog-only
      // songs. Best fallback: find the exact track in the catalog and open
      // it in the Music app, one tap from playing.
      try {
        const sr = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=1&country=IN`,
          { signal: AbortSignal.timeout(8000) },
        );
        const sd = (await sr.json()) as {
          results?: Array<{ trackViewUrl?: string; trackName?: string; artistName?: string }>;
        };
        const t = sd.results?.[0];
        if (t?.trackViewUrl) {
          // Deep-link into the Music app (selects the track), then press
          // Return via System Events — plays the highlighted track. This is
          // UI automation, so it needs the Accessibility permission.
          const deepLink = t.trackViewUrl.replace(/^https:\/\//, "music://");
          const script = `
tell application "Music" to activate
delay 1
open location "${deepLink}"
delay 3.5
tell application "System Events"
  tell process "Music"
    set frontmost to true
    delay 0.5
    key code 36
  end tell
end tell
return "ok"`;
          const pr = await run("osascript", ["-e", script], 25000);
          if (/1002|not allowed to send keystrokes/i.test(pr))
            return (
              `Opened "${t.trackName}" by ${t.artistName} in Apple Music, but macOS blocked the auto-play keystroke. ` +
              "Tell the user: System Settings > Privacy & Security > Accessibility > add and enable Electron, then it will fully auto-play. Meanwhile they can tap play, or you can offer YouTube."
            );
          if (pr.startsWith("ERROR"))
            return `Opened "${t.trackName}" by ${t.artistName} in Apple Music — the user just taps play. (${pr})`;
          return `Playing "${t.trackName}" by ${t.artistName} from the Apple Music catalog.`;
        }
      } catch {
        /* fall through to the plain message */
      }
      return (
        `ERROR: nothing matches "${query}" in the Music library or catalog. ` +
        "Offer to play it on YouTube instead (play_youtube autoplays)."
      );
    }
    if (r.startsWith("ERROR") && /not allowed|authorized|-1743/i.test(r))
      return "ERROR: Music access denied. Allow JARVIS (Electron) to control Music in System Settings > Privacy & Security > Automation.";
    return r;
  });

  // Media transport for Music / Spotify (auto, benign).
  ipc.handle("tool:media", async (_e, action: string) => {
    const verb =
      action === "play" ? "play" : action === "pause" ? "pause" : action === "next" ? "next track" : action === "previous" ? "previous track" : "playpause";
    const app = "Music";
    const r = await run("osascript", [
      "-e",
      `tell application "${app}" to ${verb}`,
    ]);
    return r.startsWith("ERROR") ? `Couldn't control ${app}. ${r}` : `Media: ${action}.`;
  });
}
