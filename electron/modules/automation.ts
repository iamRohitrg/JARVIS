/**
 * macOS automation layer — plan/approve/execute model.
 *
 * SAFETY DESIGN:
 * 1. The renderer can only request actions from a fixed whitelist.
 * 2. Every request returns a PLAN (human-readable preview + the exact
 *    command). Nothing runs at plan time.
 * 3. Execution requires a second, explicit call with the plan id —
 *    which the UI only makes after the user clicks "Approve".
 * 4. Destructive verbs (rm, delete, kill, format…) are rejected outright.
 * 5. All params are passed as osascript arguments, never interpolated
 *    into shell strings.
 */
import { IpcMain } from "electron";
import { execFile } from "child_process";
import { randomUUID } from "crypto";
import { existsSync } from "fs";

interface ActionPlan {
  id: string;
  action: string;
  description: string;
  command: string[];
  createdAt: number;
}

const PLAN_TTL_MS = 2 * 60 * 1000;
const pendingPlans = new Map<string, ActionPlan>();

const FORBIDDEN = /\b(rm|rmdir|unlink|mkfs|dd|kill(all)?|shutdown|reboot|halt|diskutil\s+erase|srm|sudo|chmod\s+777|launchctl\s+unload)\b/i;

/** Whitelisted actions → osascript command builders. */
const ACTIONS: Record<
  string,
  (p: Record<string, string>) => { description: string; command: string[] } | { error: string }
> = {
  "open-app": (p) => {
    const name = (p.name ?? "").trim();
    if (!name || !/^[\w .\-+]+$/.test(name)) return { error: "Invalid app name" };
    return {
      description: `Open the application “${name}”`,
      command: ["open", "-a", name],
    };
  },

  "open-url": (p) => {
    const url = (p.url ?? "").trim();
    if (!/^https?:\/\/[^\s"']+$/.test(url)) return { error: "Invalid URL" };
    return { description: `Open ${url} in your default browser`, command: ["open", url] };
  },

  "create-note": (p) => {
    const body = p.body ?? "";
    const title = p.title ?? "JARVIS Note";
    return {
      description: `Create a note in Apple Notes titled “${title}”`,
      command: [
        "osascript",
        "-e",
        'on run argv\ntell application "Notes" to make new note at folder "Notes" with properties {name:(item 1 of argv), body:(item 2 of argv)}\nend run',
        title,
        body,
      ],
    };
  },

  "create-reminder": (p) => {
    const title = p.title ?? "";
    if (!title) return { error: "Reminder needs a title" };
    const hasDate = p.year && p.month && p.day && p.hour !== undefined && p.minute !== undefined;
    if (!hasDate) {
      return {
        description: `Add a reminder: “${title}”`,
        command: [
          "osascript",
          "-e",
          'on run argv\ntell application "Reminders" to make new reminder with properties {name:(item 1 of argv)}\nend run',
          title,
        ],
      };
    }
    // Build the date via components — locale-proof, no string parsing.
    const script =
      "on run argv\n" +
      "set d to current date\n" +
      "set year of d to (item 2 of argv) as integer\n" +
      "set month of d to (item 3 of argv) as integer\n" +
      "set day of d to (item 4 of argv) as integer\n" +
      "set hours of d to (item 5 of argv) as integer\n" +
      "set minutes of d to (item 6 of argv) as integer\n" +
      "set seconds of d to 0\n" +
      'tell application "Reminders" to make new reminder with properties {name:(item 1 of argv), remind me date:d}\n' +
      "end run";
    return {
      description: `Add a reminder for ${p.day}/${p.month} at ${p.hour}:${String(p.minute).padStart(2, "0")} — “${title}”`,
      command: ["osascript", "-e", script, title, p.year, p.month, p.day, p.hour, p.minute],
    };
  },

  "compose-mail": (p) => {
    const subject = p.subject ?? "";
    const body = p.body ?? "";
    const to = p.to ?? "";
    return {
      description: `Open a draft email${to ? ` to ${to}` : ""} — “${subject}” (nothing is sent automatically)`,
      command: [
        "osascript",
        "-e",
        'on run argv\ntell application "Mail"\nset m to make new outgoing message with properties {subject:(item 1 of argv), content:(item 2 of argv), visible:true}\nif (item 3 of argv) is not "" then tell m to make new to recipient with properties {address:(item 3 of argv)}\nactivate\nend tell\nend run',
        subject,
        body,
        to,
      ],
    };
  },

  "send-whatsapp": (p) => {
    const contact = (p.contact ?? "").trim();
    const message = (p.message ?? "").trim();
    if (!contact || !message) return { error: "WhatsApp needs a contact and a message" };
    if (!/^[\w .+()'\-]+$/.test(contact)) return { error: "Invalid contact" };
    const isPhone = /^\+?[\d\s\-()]{7,}$/.test(contact);

    // Prefer the native WhatsApp desktop app when installed.
    if (existsSync("/Applications/WhatsApp.app")) {
      if (isPhone) {
        // URL scheme opens the chat with the text pre-filled; Enter sends.
        const script =
          "on run argv\n" +
          "open location (item 1 of argv)\n" +
          "delay 4\n" +
          'tell application "System Events"\n' +
          'tell process "WhatsApp"\n' +
          "set frontmost to true\n" +
          "delay 0.5\n" +
          "key code 36\n" +
          "end tell\n" +
          "end tell\n" +
          'return "WhatsApp message sent"\n' +
          "end run";
        const url = `whatsapp://send?phone=${contact.replace(/\D/g, "")}&text=${encodeURIComponent(message)}`;
        return {
          description: `Send WhatsApp message to ${contact} — “${message}” (opens the chat in the WhatsApp app and presses Enter to send)`,
          command: ["osascript", "-e", script, url],
        };
      }
      // Name → the app's chat search (⌘F). Keyboard navigation doesn't open
      // results in the Mac app, so we locate the matching result row via
      // accessibility and physically click it, then type and send.
      const script =
        "on run argv\n" +
        "set contactName to item 1 of argv\n" +
        "set msg to item 2 of argv\n" +
        "set firstWord to word 1 of contactName\n" +
        'tell application "WhatsApp" to activate\n' +
        "delay 0.8\n" +
        'tell application "WhatsApp" to reopen\n' + // restores a closed window
        "delay 0.7\n" +
        'tell application "System Events"\n' +
        'tell process "WhatsApp"\n' +
        "set frontmost to true\n" +
        "repeat with i from 1 to 20\n" + // wait up to 10s for a window
        "if (count of windows) > 0 then exit repeat\n" +
        "delay 0.5\n" +
        "end repeat\n" +
        'if (count of windows) = 0 then error "WhatsApp has no open window - open the WhatsApp window once, then try again."\n' +
        "key code 53\n" + // Esc — reset any leftover search state
        "delay 0.4\n" +
        'keystroke "f" using {command down}\n' +
        "delay 0.6\n" +
        'keystroke "a" using {command down}\n' + // select leftover search text
        "delay 0.2\n" +
        "keystroke contactName\n" +
        "delay 2\n" + // let results populate
        "set winPos to position of window 1\n" +
        "set wy to item 2 of winPos\n" +
        "set clicked to false\n" +
        "set allEls to entire contents of window 1\n" +
        "set n to count of allEls\n" +
        "repeat with el in allEls\n" +
        "try\n" +
        "set r to role of el\n" +
        'if r is "AXStaticText" or r is "AXCell" or r is "AXRow" or r is "AXGroup" or r is "AXButton" or r is "AXImage" then\n' +
        'set v to ""\n' +
        "try\n" +
        "set v to (value of el) as text\n" +
        "end try\n" +
        "if v does not contain firstWord then\n" +
        "try\n" +
        'set v to v & " " & ((name of el) as text)\n' +
        "end try\n" +
        "end if\n" +
        "if v does not contain firstWord then\n" +
        "try\n" +
        'set v to v & " " & ((description of el) as text)\n' +
        "end try\n" +
        "end if\n" +
        "if v contains firstWord then\n" +
        "set p to position of el\n" +
        "set sz to size of el\n" +
        // below the search field, and row-sized (not a giant container)
        "if (item 2 of p) > (wy + 110) and (item 2 of sz) < 90 then\n" +
        "click at {(item 1 of p) + 30, (item 2 of p) + ((item 2 of sz) div 2)}\n" +
        "set clicked to true\n" +
        "exit repeat\n" +
        "end if\n" +
        "end if\n" +
        "end if\n" +
        "end try\n" +
        "end repeat\n" +
        'if not clicked then error "No chat matching " & contactName & " in WhatsApp results (scanned " & n & " UI elements). Try saving the number: tell JARVIS to remember it."\n' +
        "delay 1.2\n" +
        // Clicking a row doesn't give the composer keyboard focus — click the
        // message box (bottom of the right pane) explicitly before typing.
        "set frontmost to true\n" +
        "set winPos to position of window 1\n" +
        "set winSz to size of window 1\n" +
        "set cx to (item 1 of winPos) + ((item 1 of winSz) * 2 div 3)\n" +
        "set cy to (item 2 of winPos) + (item 2 of winSz) - 40\n" +
        "click at {cx, cy}\n" +
        "delay 0.5\n" +
        "set frontmost to true\n" +
        "keystroke msg\n" +
        "delay 0.5\n" +
        "key code 36\n" + // Return — send
        "end tell\n" +
        "end tell\n" +
        'return "Sent to " & contactName & " on WhatsApp"\n' +
        "end run";
      return {
        description: `Send WhatsApp message to “${contact}” — “${message}” (in the WhatsApp app: ⌘F search for the name, open top chat, type and send)`,
        command: ["osascript", "-e", script, contact, message],
      };
    }

    // Everything runs as in-page JavaScript (no simulated keystrokes, so no
    // Accessibility permission needed). Contact/message are embedded via
    // JSON.stringify for safe escaping; scripts are passed as argv.

    // Step 1 (name only): put the name into WhatsApp's chat search.
    const jsSearch =
      "(function(){" +
      "if(document.querySelector('canvas[aria-label*=\"Scan\"], [data-testid=\"qrcode\"]'))return 'not-logged-in';" +
      "var el=document.querySelector('div[contenteditable=\"true\"][data-tab=\"3\"]')" +
      "||document.querySelector('[aria-label=\"Search input textbox\"]')" +
      "||document.querySelector('#side div[contenteditable=\"true\"]');" +
      "if(!el){var all=document.querySelectorAll('div[contenteditable=\"true\"]');" +
      "for(var i=0;i<all.length;i++){if(!all[i].closest('#main')&&!all[i].closest('footer')){el=all[i];break}}}" +
      "if(!el)return 'no-search';el.focus();" +
      "document.execCommand('selectAll',false,null);" +
      `document.execCommand('insertText',false,${JSON.stringify(contact)});` +
      "return 'ok';})();";

    // Step 2 (name only): open the top search result.
    const jsOpenChat =
      "(function(){var row=document.querySelector('[aria-label=\"Search results.\"] [role=\"listitem\"]')" +
      "||document.querySelector('#pane-side [role=\"listitem\"]')" +
      "||document.querySelector('#side [role=\"listitem\"]');" +
      "if(!row)return 'no-result';var t=row.querySelector('div')||row;" +
      "['mousedown','mouseup','click'].forEach(function(n){t.dispatchEvent(new MouseEvent(n,{bubbles:true,cancelable:true,view:window}))});" +
      "return 'ok';})();";

    // Step 3: insert the message into the composer (skipped for phone —
    // the ?text= URL pre-fills it).
    const jsType =
      "(function(){var box=document.querySelector('footer div[contenteditable=\"true\"]')" +
      "||document.querySelector('div[contenteditable=\"true\"][data-tab=\"10\"]');" +
      "if(!box)return 'no-composer';box.focus();" +
      `document.execCommand('insertText',false,${JSON.stringify(message)});` +
      "return 'ok';})();";

    // Step 4: click the send button.
    const jsSend =
      "(function(){var b=document.querySelector('button[aria-label=\"Send\"]')" +
      "||document.querySelector('[data-testid=\"send\"]');" +
      "if(!b){var ic=document.querySelector('span[data-icon=\"send\"]')||document.querySelector('span[data-icon=\"wds-ic-send-filled\"]');" +
      "if(ic)b=ic.closest('button')||ic.parentElement}" +
      "if(!b)return 'no-send';" +
      "['mousedown','mouseup','click'].forEach(function(n){b.dispatchEvent(new MouseEvent(n,{bubbles:true,cancelable:true,view:window}))});" +
      "return 'ok';})();";

    const findTab =
      'tell application "Safari"\n' +
      "activate\n" +
      "if (count of windows) = 0 then make new document\n" +
      "set found to false\n" +
      "repeat with wi from 1 to count of windows\n" +
      "set w to window wi\n" +
      "repeat with ti from 1 to count of tabs of w\n" +
      "set u to URL of tab ti of w\n" +
      'if u is not missing value and u contains "web.whatsapp.com" then\n' +
      "set current tab of w to tab ti of w\n" +
      "set index of w to 1\n" +
      "set found to true\n" +
      "exit repeat\n" +
      "end if\n" +
      "end repeat\n" +
      "if found then exit repeat\n" +
      "end repeat\n";

    if (isPhone) {
      const script =
        "on run argv\n" +
        findTab +
        "if found then\n" +
        "set URL of current tab of front window to (item 1 of argv)\n" +
        "else\n" +
        "tell front window to set current tab to (make new tab with properties {URL:(item 1 of argv)})\n" +
        "end if\n" +
        "delay 12\n" +
        "set r to do JavaScript (item 2 of argv) in current tab of front window\n" +
        'if r is not "ok" then error "Could not find the Send button - is WhatsApp Web logged in and the number valid?"\n' +
        "end tell\n" +
        'return "WhatsApp message sent"\n' +
        "end run";
      const url = `https://web.whatsapp.com/send?phone=${contact.replace(/\D/g, "")}&text=${encodeURIComponent(message)}`;
      return {
        description: `Send WhatsApp message to ${contact} — “${message}” (opens the chat in WhatsApp Web in Safari and clicks Send)`,
        command: ["osascript", "-e", script, url, jsSend],
      };
    }

    const script =
      "on run argv\n" +
      findTab +
      "if not found then\n" +
      'tell front window to set current tab to (make new tab with properties {URL:"https://web.whatsapp.com"})\n' +
      "delay 10\n" +
      "end if\n" +
      "delay 1\n" +
      "set r to do JavaScript (item 1 of argv) in current tab of front window\n" +
      'if r is "not-logged-in" then error "WhatsApp Web is showing the QR code - scan it with your phone first, then try again."\n' +
      'if r is not "ok" then error "Could not find WhatsApp search box (page may still be loading - try again in a few seconds)."\n' +
      "delay 2\n" +
      "set r to do JavaScript (item 2 of argv) in current tab of front window\n" +
      'if r is not "ok" then error "No chat matching that name was found in WhatsApp search."\n' +
      "delay 1.5\n" +
      "set r to do JavaScript (item 3 of argv) in current tab of front window\n" +
      'if r is not "ok" then error "Could not find the message box."\n' +
      "delay 0.5\n" +
      "set r to do JavaScript (item 4 of argv) in current tab of front window\n" +
      'if r is not "ok" then error "Message typed but the Send button was not found - press Enter in the chat to send it."\n' +
      "end tell\n" +
      'return "Sent on WhatsApp"\n' +
      "end run";
    return {
      description: `Send WhatsApp message to “${contact}” — “${message}” (uses your open WhatsApp Web in Safari: searches the name, opens the top chat, sends)`,
      command: ["osascript", "-e", script, jsSearch, jsOpenChat, jsType, jsSend],
    };
  },

  "phone-call": (p) => {
    const number = (p.number ?? "").replace(/[^\d+*#]/g, "");
    if (number.length < 3) return { error: "Invalid phone number" };
    const adb = [
      "/opt/homebrew/bin/adb",
      "/usr/local/bin/adb",
      `${process.env.HOME}/Library/Android/sdk/platform-tools/adb`,
    ].find((f) => existsSync(f)) ?? "adb";
    return {
      description: `Place a call to ${number} from your Android phone`,
      command: [adb, "shell", "am", "start", "-a", "android.intent.action.CALL", "-d", `tel:${number}`],
    };
  },

  "chrome-js": (p) => {
    const code = (p.code ?? "").trim();
    if (!code) return { error: "No JavaScript given" };
    return {
      description: `Run JavaScript in the current Chrome tab: ${code.slice(0, 120)}${code.length > 120 ? "…" : ""}`,
      command: [
        "osascript",
        "-e",
        'on run argv\ntell application "Google Chrome"\nif (count of windows) = 0 then error "No Chrome window open"\nset r to execute active tab of front window javascript (item 1 of argv)\nif r is missing value then return "done"\nreturn r as text\nend tell\nend run',
        code,
      ],
    };
  },

  "get-selected-text": () => ({
    description: "Read the currently selected text (via clipboard copy)",
    command: [
      "osascript",
      "-e",
      'tell application "System Events" to keystroke "c" using {command down}\ndelay 0.15\nreturn (the clipboard as text)',
    ],
  }),

  "reveal-in-finder": (p) => {
    const target = p.path ?? "";
    if (!target.startsWith("/") || target.includes("..")) return { error: "Invalid path" };
    return { description: `Reveal “${target}” in Finder`, command: ["open", "-R", target] };
  },

  "run-shell": (p) => {
    const cmd = (p.command ?? "").trim();
    if (!cmd) return { error: "Empty command" };
    if (FORBIDDEN.test(cmd))
      return { error: "Blocked: destructive commands are never executed by JARVIS." };
    return {
      description: `Run shell command: ${cmd}`,
      command: ["/bin/zsh", "-c", cmd],
    };
  },
};

export function registerAutomationHandlers(ipc: IpcMain) {
  ipc.handle("automation:plan", (_e, action: string, params: Record<string, string>) => {
    const builder = ACTIONS[action];
    if (!builder) return { ok: false, error: `Unknown action “${action}”` };

    const built = builder(params ?? {});
    if ("error" in built) return { ok: false, error: built.error };

    const plan: ActionPlan = {
      id: randomUUID(),
      action,
      description: built.description,
      command: built.command,
      createdAt: Date.now(),
    };
    pendingPlans.set(plan.id, plan);

    return {
      ok: true,
      plan: {
        id: plan.id,
        action,
        description: plan.description,
        preview:
          plan.command.join(" ").length > 500
            ? plan.command.join(" ").slice(0, 500) + " … [script truncated — full automation runs only the steps described above]"
            : plan.command.join(" "),
      },
    };
  });

  ipc.handle("automation:execute", async (_e, planId: string) => {
    const plan = pendingPlans.get(planId);
    pendingPlans.delete(planId);
    if (!plan) return { ok: false, error: "Plan not found — please re-request the action." };
    if (Date.now() - plan.createdAt > PLAN_TTL_MS)
      return { ok: false, error: "Plan expired — please re-request the action." };

    const [bin, ...args] = plan.command;
    return new Promise((resolve) => {
      execFile(bin, args, { timeout: 45_000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) {
          let message = stderr?.trim() || err.message;
          // Accessibility denial (error 1002) — keystrokes blocked
          if (/1002|not allowed to send keystrokes/i.test(message)) {
            message =
              "macOS blocked JARVIS from sending keystrokes. Fix: System Settings → Privacy & Security → Accessibility → add and enable “Electron” " +
              "(in dev it lives at node_modules/electron/dist/Electron.app — use the + button, press ⌘⇧G in the file picker and paste that path). " +
              "Then fully restart JARVIS and try again.";
            resolve({ ok: false, error: message });
            return;
          }
          // macOS TCC denial — translate to actionable instructions
          if (/-1743|not authori[sz]ed|not allowed assistive/i.test(message)) {
            message =
              "macOS blocked JARVIS from controlling that app. Fix: System Settings → Privacy & Security → Automation → enable the app under “Electron” (or “JARVIS”), then try again. " +
              "If no prompt ever appeared, run this in Terminal to reset and re-prompt: tccutil reset AppleEvents";
          }
          resolve({ ok: false, error: message });
        } else resolve({ ok: true, output: stdout.trim() });
      });
    });
  });
}
