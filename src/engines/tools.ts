/**
 * JARVIS tool registry — the model's toolbox.
 *
 * Each tool exposes an Ollama/OpenAI-style JSON schema plus an executor that
 * returns a short text result the model reads back. Tools flagged `approve`
 * route through the human confirmation gate before running; the rest execute
 * immediately (they're read-only or benign).
 *
 * Some executors resolve against the running store (screen capture, memory,
 * app opening) — those are injected via `bindToolContext` to avoid a circular
 * import with store.ts.
 */
import type { ScheduledTask, Settings } from "@/types";
import { enrollFace, forgetFace, knownFaceNames, recognizeFaces } from "./face";

export interface ToolSchema {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, { type: string; description: string; enum?: string[] }>;
      required?: string[];
    };
  };
}

export interface ToolDef {
  schema: ToolSchema;
  approve?: boolean; // needs the confirmation gate
  run: (args: Record<string, unknown>) => Promise<string>;
}

/* --------- context injected by the store (avoids circular imports) --------- */

interface ToolContext {
  captureScreenFrame: () => Promise<string | null>; // vision, returns data URL
  analyzeImage: (dataUrl: string, prompt: string) => Promise<string>;
  rememberFact: (text: string) => void;
  getMemoryFacts: () => string[];
  openApp: (name: string) => Promise<string>;
  requestApproval: (
    action: string,
    params: Record<string, string>,
    description: string,
  ) => Promise<string>;
  getSettings: () => Settings;
  refreshSkills: () => Promise<void>;
  addScheduledTask: (
    t: Pick<ScheduledTask, "name" | "prompt" | "kind" | "time" | "everyMinutes" | "at">,
  ) => string;
  listScheduledTasks: () => string;
}

let ctx: ToolContext | null = null;
export function bindToolContext(c: ToolContext) {
  ctx = c;
}

const bridge = () => window.jarvis;

/* ------------------------------ tool registry ------------------------------ */

export const TOOLS: Record<string, ToolDef> = {
  get_datetime: {
    schema: {
      type: "function",
      function: {
        name: "get_datetime",
        description: "Get the current local date and time. Use for any 'what time/day is it' question.",
        parameters: { type: "object", properties: {} },
      },
    },
    run: async () => new Date().toLocaleString(),
  },

  get_weather: {
    schema: {
      type: "function",
      function: {
        name: "get_weather",
        description: "Get the current weather for a place. Use whenever the user asks about weather.",
        parameters: {
          type: "object",
          properties: { location: { type: "string", description: "City or place name" } },
          required: ["location"],
        },
      },
    },
    run: async (a) => (await bridge()?.tools.weather(String(a.location ?? ""))) ?? "unavailable",
  },

  web_search: {
    schema: {
      type: "function",
      function: {
        name: "web_search",
        description:
          "Search the web for current facts, news, prices, or anything past your training data. Returns concise snippets.",
        parameters: {
          type: "object",
          properties: { query: { type: "string", description: "Search query" } },
          required: ["query"],
        },
      },
    },
    run: async (a) => (await bridge()?.tools.webSearch(String(a.query ?? ""))) ?? "unavailable",
  },

  index_documents: {
    schema: {
      type: "function",
      function: {
        name: "index_documents",
        description:
          "Index a folder of the user's documents (md, txt, pdf, code) for semantic search. Takes a while for big folders. Use when the user says 'index my notes folder' or asks about their documents when nothing is indexed yet.",
        parameters: {
          type: "object",
          properties: {
            folder: { type: "string", description: "Folder path, e.g. ~/Documents/Notes" },
          },
          required: ["folder"],
        },
      },
    },
    run: async (a) => {
      if (!ctx) return "unavailable";
      return (
        (await bridge()?.rag.index(String(a.folder ?? ""), ctx.getSettings().ollamaUrl)) ??
        "unavailable"
      );
    },
  },

  search_my_docs: {
    schema: {
      type: "function",
      function: {
        name: "search_my_docs",
        description:
          "Semantic search over the user's OWN indexed documents (notes, PDFs, agreements, code). Use for any question about the user's personal files — 'what does my rental agreement say about the deposit?'. Quote the matching passages and cite the file name.",
        parameters: {
          type: "object",
          properties: { query: { type: "string", description: "What to look for, phrased as a question" } },
          required: ["query"],
        },
      },
    },
    run: async (a) => {
      if (!ctx) return "unavailable";
      return (
        (await bridge()?.rag.search(String(a.query ?? ""), ctx.getSettings().ollamaUrl)) ??
        "unavailable"
      );
    },
  },

  fetch_webpage: {
    schema: {
      type: "function",
      function: {
        name: "fetch_webpage",
        description:
          "Fetch a URL and read its FULL article text (far deeper than web_search snippets). Use after web_search returns interesting links, or when the user gives a URL. Essential for research: search first, then fetch the top 2-3 result URLs before writing anything.",
        parameters: {
          type: "object",
          properties: { url: { type: "string", description: "Full http(s) URL to read" } },
          required: ["url"],
        },
      },
    },
    run: async (a) => (await bridge()?.tools.fetchPage(String(a.url ?? ""))) ?? "unavailable",
  },

  search_files: {
    schema: {
      type: "function",
      function: {
        name: "search_files",
        description: "Find files on the user's Mac by name or content (Spotlight). Returns file paths.",
        parameters: {
          type: "object",
          properties: { query: { type: "string", description: "What to search for" } },
          required: ["query"],
        },
      },
    },
    run: async (a) => {
      const res = await bridge()?.files.search(String(a.query ?? ""));
      if (!res?.ok) return `No files found: ${res?.error ?? ""}`;
      return res.results?.length ? res.results.slice(0, 15).join("\n") : "No matching files.";
    },
  },

  system_info: {
    schema: {
      type: "function",
      function: {
        name: "system_info",
        description: "Get Mac status: battery, memory, disk space, CPU load, uptime.",
        parameters: { type: "object", properties: {} },
      },
    },
    run: async () => (await bridge()?.tools.systemInfo()) ?? "unavailable",
  },

  get_todays_events: {
    schema: {
      type: "function",
      function: {
        name: "get_todays_events",
        description:
          "Get today's calendar events/meetings from the user's calendar (includes Google Calendar synced to macOS), with times and Google Meet/Zoom links. Use for 'what's on today', 'my meetings', 'today's update'.",
        parameters: { type: "object", properties: {} },
      },
    },
    run: async () => (await bridge()?.tools.todayEvents()) ?? "unavailable",
  },

  get_unread_mail: {
    schema: {
      type: "function",
      function: {
        name: "get_unread_mail",
        description:
          "List the user's unread emails (sender, subject, time) from Apple Mail (includes Gmail synced to macOS). Read-only. Use for 'check my mail', 'any new emails', 'today's update'.",
        parameters: { type: "object", properties: {} },
      },
    },
    run: async () => (await bridge()?.tools.unreadMail()) ?? "unavailable",
  },

  remember_face: {
    schema: {
      type: "function",
      function: {
        name: "remember_face",
        description:
          "Memorize the face currently visible on the camera under a person's name, so JARVIS can recognize them later. Use when the user says 'remember my face' / 'remember this person'. For the user themselves, use their name from memory facts.",
        parameters: {
          type: "object",
          properties: {
            name: { type: "string", description: "The person's name, e.g. Rohit" },
          },
          required: ["name"],
        },
      },
    },
    run: async (a) => enrollFace(String(a.name ?? "").trim() || "the user"),
  },

  who_is_on_camera: {
    schema: {
      type: "function",
      function: {
        name: "who_is_on_camera",
        description:
          "Look through the camera and identify WHO is there by matching against memorized faces. Use for 'who's on the camera', 'do you recognize me', 'who am I'. Known faces: use forget_face to remove one.",
        parameters: { type: "object", properties: {} },
      },
    },
    run: async () => {
      const result = await recognizeFaces();
      const known = knownFaceNames();
      return known.length ? `${result} (Memorized faces: ${known.join(", ")})` : result;
    },
  },

  forget_face: {
    schema: {
      type: "function",
      function: {
        name: "forget_face",
        description: "Delete a memorized face by name.",
        parameters: {
          type: "object",
          properties: { name: { type: "string", description: "Name to forget" } },
          required: ["name"],
        },
      },
    },
    run: async (a) => {
      const name = String(a.name ?? "").trim();
      return forgetFace(name) ? `Forgot ${name}'s face.` : `No memorized face named ${name}.`;
    },
  },

  analyze_screen: {
    schema: {
      type: "function",
      function: {
        name: "analyze_screen",
        description:
          "Capture and analyze what is currently on the user's screen. Use for 'what's on my screen', debugging screenshots, reading the display.",
        parameters: {
          type: "object",
          properties: {
            question: { type: "string", description: "What to look for or answer about the screen" },
          },
        },
      },
    },
    run: async (a) => {
      if (!ctx) return "unavailable";
      const frame = await ctx.captureScreenFrame();
      if (!frame) return "Couldn't capture the screen.";
      return ctx.analyzeImage(
        frame,
        `This is the user's screen. ${String(a.question ?? "Describe what's visible and diagnose any errors.")}`,
      );
    },
  },

  set_volume: {
    schema: {
      type: "function",
      function: {
        name: "set_volume",
        description: "Set the Mac output volume (0-100).",
        parameters: {
          type: "object",
          properties: { level: { type: "number", description: "Volume 0 to 100" } },
          required: ["level"],
        },
      },
    },
    run: async (a) => (await bridge()?.tools.setVolume(Number(a.level ?? 50))) ?? "unavailable",
  },

  set_brightness: {
    schema: {
      type: "function",
      function: {
        name: "set_brightness",
        description: "Set the display brightness (0-100 percent).",
        parameters: {
          type: "object",
          properties: { level: { type: "number", description: "Brightness 0 to 100" } },
          required: ["level"],
        },
      },
    },
    run: async (a) =>
      (await bridge()?.tools.setBrightness(Number(a.level ?? 50) / 100)) ?? "unavailable",
  },

  control_media: {
    schema: {
      type: "function",
      function: {
        name: "control_media",
        description: "Control music playback in the Music app.",
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              description: "Playback action",
              enum: ["play", "pause", "next", "previous"],
            },
          },
          required: ["action"],
        },
      },
    },
    run: async (a) => (await bridge()?.tools.media(String(a.action ?? "playpause"))) ?? "unavailable",
  },

  play_music: {
    schema: {
      type: "function",
      function: {
        name: "play_music",
        description:
          "Play a specific song, album, artist, or playlist in Apple Music. Auto-plays songs saved in the user's library; songs only in the streaming catalog are opened in the Music app one tap from playing (Apple blocks scripted catalog playback — offer play_youtube for instant playback). For plain play/pause/skip use control_media.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "Song, album, artist, or playlist name exactly as the user said it" },
            type: {
              type: "string",
              description: "What kind of thing to search for (default song)",
              enum: ["song", "album", "artist", "playlist"],
            },
          },
          required: ["query"],
        },
      },
    },
    run: async (a) =>
      (await bridge()?.tools.playMusic(String(a.query ?? ""), String(a.type ?? "song"))) ??
      "unavailable",
  },

  play_youtube: {
    schema: {
      type: "function",
      function: {
        name: "play_youtube",
        description:
          "Search YouTube and play the top matching video in the browser (autoplays). Use when the user asks to play a song/video on YouTube, or asks for music NOT in their Apple Music library — e.g. 'play an SRK song on YouTube'.",
        parameters: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "What to search for, e.g. 'Shah Rukh Khan hit songs'",
            },
          },
          required: ["query"],
        },
      },
    },
    run: async (a) => (await bridge()?.tools.playYouTube(String(a.query ?? ""))) ?? "unavailable",
  },

  open_url: {
    schema: {
      type: "function",
      function: {
        name: "open_url",
        description: "Open a website URL in the user's default browser.",
        parameters: {
          type: "object",
          properties: { url: { type: "string", description: "Full http(s) URL to open" } },
          required: ["url"],
        },
      },
    },
    run: async (a) => (await bridge()?.tools.openUrl(String(a.url ?? ""))) ?? "unavailable",
  },

  read_browser_page: {
    schema: {
      type: "function",
      function: {
        name: "read_browser_page",
        description:
          "Read the current Chrome tab: title, URL, and visible page text. Use to see what the user is looking at, verify a page opened, or answer questions about a webpage.",
        parameters: { type: "object", properties: {} },
      },
    },
    run: async () => (await bridge()?.tools.chromeReadPage()) ?? "unavailable",
  },

  browser_javascript: {
    schema: {
      type: "function",
      function: {
        name: "browser_javascript",
        description:
          "Run JavaScript in the current Chrome tab to interact with the page — click buttons, fill inputs, scroll, control video (e.g. document.querySelector('video').play()). Requires user approval. Use read_browser_page first to understand the page. Return a value from the code to see a result.",
        parameters: {
          type: "object",
          properties: {
            code: { type: "string", description: "JavaScript to execute in the page" },
          },
          required: ["code"],
        },
      },
    },
    approve: true,
    run: async (a) => {
      if (!ctx) return "unavailable";
      const code = String(a.code ?? "").trim();
      if (!code) return "No JavaScript given.";
      return ctx.requestApproval(
        "chrome-js",
        { code },
        `Run JavaScript in the current Chrome tab`,
      );
    },
  },

  open_app: {
    schema: {
      type: "function",
      function: {
        name: "open_app",
        description: "Open / launch a macOS application by name.",
        parameters: {
          type: "object",
          properties: { name: { type: "string", description: "Application name, e.g. Safari" } },
          required: ["name"],
        },
      },
    },
    run: async (a) => (ctx ? ctx.openApp(String(a.name ?? "")) : "unavailable"),
  },

  remember: {
    schema: {
      type: "function",
      function: {
        name: "remember",
        description:
          "Save a durable fact about the user (preferences, names, context) to long-term memory. Use when the user shares something worth remembering.",
        parameters: {
          type: "object",
          properties: { fact: { type: "string", description: "The fact to remember, concise" } },
          required: ["fact"],
        },
      },
    },
    run: async (a) => {
      const fact = String(a.fact ?? "").trim();
      if (!fact || !ctx) return "nothing to remember";
      ctx.rememberFact(fact);
      return `Remembered: ${fact}`;
    },
  },

  create_reminder: {
    schema: {
      type: "function",
      function: {
        name: "create_reminder",
        description: "Create a reminder in Apple Reminders, optionally at a date/time.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string", description: "Reminder text" },
            datetime: {
              type: "string",
              description: "Optional ISO-8601 datetime, e.g. 2026-07-08T12:00",
            },
          },
          required: ["title"],
        },
      },
    },
    approve: true,
    run: async (a) => {
      if (!ctx) return "unavailable";
      const params: Record<string, string> = { title: String(a.title ?? "Reminder") };
      let desc = `Add a reminder: "${params.title}"`;
      if (a.datetime) {
        const d = new Date(String(a.datetime));
        if (!isNaN(d.getTime())) {
          params.year = String(d.getFullYear());
          params.month = String(d.getMonth() + 1);
          params.day = String(d.getDate());
          params.hour = String(d.getHours());
          params.minute = String(d.getMinutes());
          desc = `Add a reminder for ${d.toLocaleString()} — "${params.title}"`;
        }
      }
      return ctx.requestApproval("create-reminder", params, desc);
    },
  },

  create_note: {
    schema: {
      type: "function",
      function: {
        name: "create_note",
        description: "Create a note in Apple Notes.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string", description: "Note title" },
            body: { type: "string", description: "Note body text" },
          },
          required: ["title"],
        },
      },
    },
    approve: true,
    run: async (a) => {
      if (!ctx) return "unavailable";
      const title = String(a.title ?? "JARVIS Note");
      return ctx.requestApproval(
        "create-note",
        { title, body: String(a.body ?? "") },
        `Create a note titled "${title}"`,
      );
    },
  },

  send_whatsapp: {
    schema: {
      type: "function",
      function: {
        name: "send_whatsapp",
        description:
          "Send a WhatsApp message. Uses the WhatsApp desktop app if installed, otherwise WhatsApp Web in Safari. Give a contact name (searched inside WhatsApp) or a phone number with country code. Use when the user asks to text/message someone on WhatsApp.",
        parameters: {
          type: "object",
          properties: {
            contact: { type: "string", description: "Contact name exactly as the user said it (e.g. Shreyas), or a phone number with country code. Never invent or modify names." },
            message: { type: "string", description: "The exact message text to send, verbatim. Do not add, rephrase, or include text from earlier in the conversation." },
          },
          required: ["contact", "message"],
        },
      },
    },
    approve: true,
    run: async (a) => {
      if (!ctx) return "unavailable";
      let contact = String(a.contact ?? "").trim();
      const message = String(a.message ?? "").trim();
      if (!contact || !message) return "Need both a contact and a message.";
      // If it's a name, prefer a number saved in Jarvis memory over Contacts.
      if (!/^\+?[\d\s\-()]+$/.test(contact)) {
        const n = contact.toLowerCase();
        for (const f of ctx.getMemoryFacts()) {
          if (!f.toLowerCase().includes(n)) continue;
          const m = f.match(/\+?\d[\d\s\-().]{6,}\d/);
          const digits = m?.[0].replace(/\D/g, "");
          if (digits && digits.length >= 7) {
            contact = digits;
            break;
          }
        }
      }
      return ctx.requestApproval(
        "send-whatsapp",
        { contact, message },
        `Send WhatsApp message to ${contact}: "${message}"`,
      );
    },
  },

  save_skill: {
    schema: {
      type: "function",
      function: {
        name: "save_skill",
        description:
          "Save a NEW reusable skill you just figured out, so next time it's one step. Use after completing a novel multi-step task the user might repeat, or when the user says 'remember how to do this'. Write instructions as numbered steps naming the exact tools to call.",
        parameters: {
          type: "object",
          properties: {
            name: { type: "string", description: "Short kebab-case name, e.g. 'evening-shutdown'" },
            description: {
              type: "string",
              description: "One line saying WHEN this skill applies (it's shown in every prompt)",
            },
            instructions: {
              type: "string",
              description: "Markdown: numbered steps with exact tool names and arguments to use",
            },
          },
          required: ["name", "description", "instructions"],
        },
      },
    },
    run: async (a) => {
      const res = await bridge()?.skills.write(
        String(a.name ?? ""),
        String(a.description ?? ""),
        String(a.instructions ?? ""),
      );
      if (!res?.ok) return `Couldn't save the skill: ${res?.error ?? "unavailable"}`;
      await ctx?.refreshSkills();
      return `Skill "${res.name}" saved — it's now in the catalog and will load automatically when relevant.`;
    },
  },

  load_skill: {
    schema: {
      type: "function",
      function: {
        name: "load_skill",
        description:
          "Load the full step-by-step instructions of a skill from the skills catalog in the system prompt. Call this BEFORE attempting a task that matches a skill's description, then follow the loaded instructions.",
        parameters: {
          type: "object",
          properties: { name: { type: "string", description: "Skill name exactly as listed in the catalog" } },
          required: ["name"],
        },
      },
    },
    run: async (a) => {
      const res = await bridge()?.skills.read(String(a.name ?? ""));
      if (!res?.ok) return res?.error ?? "Skills unavailable.";
      return `Skill instructions — follow these now:\n\n${res.content}`;
    },
  },

  set_reminder: {
    schema: {
      type: "function",
      function: {
        name: "set_reminder",
        description:
          "Set a ONE-TIME reminder that JARVIS itself will announce (spoken + notification) at the given time. Use for 'remind me at 10pm', 'remind me in 20 minutes'. For repeating reminders use schedule_task instead; for reminders in the Apple Reminders app use create_reminder.",
        parameters: {
          type: "object",
          properties: {
            message: { type: "string", description: "What to remind the user about, verbatim" },
            datetime: {
              type: "string",
              description: "When to fire, ISO-8601 local, e.g. 2026-07-15T22:07 (use get_datetime first if you need today's date)",
            },
            minutes_from_now: {
              type: "number",
              description: "Alternative to datetime: fire this many minutes from now",
            },
          },
          required: ["message"],
        },
      },
    },
    run: async (a) => {
      if (!ctx) return "unavailable";
      const message = String(a.message ?? "").trim();
      if (!message) return "Need a reminder message.";
      let at = 0;
      if (a.minutes_from_now != null && Number(a.minutes_from_now) > 0) {
        at = Date.now() + Number(a.minutes_from_now) * 60_000;
      } else if (a.datetime) {
        const d = new Date(String(a.datetime));
        if (isNaN(d.getTime())) return "Invalid datetime — use ISO format like 2026-07-15T22:07.";
        at = d.getTime();
      } else {
        return "Need either datetime or minutes_from_now.";
      }
      if (at <= Date.now()) return "That time is in the past — give a future time.";
      return ctx.addScheduledTask({
        name: `Reminder: ${message.slice(0, 40)}`,
        prompt: `REMINDER — tell the user now, briefly and directly: ${message}`,
        kind: "once",
        at,
      });
    },
  },

  schedule_task: {
    schema: {
      type: "function",
      function: {
        name: "schedule_task",
        description:
          "Create a RECURRING task that runs automatically: JARVIS sends itself the given prompt on the schedule. Use when the user asks for something 'every day/morning', 'every N minutes/hours', or a recurring check/briefing. For a one-time reminder use set_reminder instead.",
        parameters: {
          type: "object",
          properties: {
            name: { type: "string", description: "Short task name, e.g. 'Morning briefing'" },
            prompt: {
              type: "string",
              description: "The exact prompt the agent should run each time, e.g. 'Give me my morning briefing'",
            },
            schedule: { type: "string", description: "Recurrence type", enum: ["daily", "interval"] },
            time: { type: "string", description: "For daily: 24h local time HH:MM, e.g. 08:00" },
            every_minutes: { type: "number", description: "For interval: minutes between runs (min 5)" },
          },
          required: ["name", "prompt", "schedule"],
        },
      },
    },
    run: async (a) => {
      if (!ctx) return "unavailable";
      const kind = a.schedule === "interval" ? "interval" : "daily";
      return ctx.addScheduledTask({
        name: String(a.name ?? "Task"),
        prompt: String(a.prompt ?? ""),
        kind,
        time: kind === "daily" ? String(a.time ?? "09:00") : undefined,
        everyMinutes: kind === "interval" ? Math.max(5, Number(a.every_minutes ?? 60)) : undefined,
      });
    },
  },

  list_scheduled_tasks: {
    schema: {
      type: "function",
      function: {
        name: "list_scheduled_tasks",
        description: "List the user's recurring scheduled tasks and their schedules.",
        parameters: { type: "object", properties: {} },
      },
    },
    run: async () => (ctx ? ctx.listScheduledTasks() : "unavailable"),
  },

  create_word_document: {
    schema: {
      type: "function",
      function: {
        name: "create_word_document",
        description:
          "Create a Word (.docx) document on the user's Mac and reveal it in Finder. Use when the user asks for a report, research write-up, essay, letter, or any document — e.g. 'research X and make a Word doc'. Gather facts FIRST (web_search etc.), then call this with the full written content. Write content as markdown: # / ## / ### headings, - bullets, 1. numbered lists, **bold**.",
        parameters: {
          type: "object",
          properties: {
            filename: { type: "string", description: "File name without extension, e.g. 'EV Market Research'" },
            title: { type: "string", description: "Document title shown on the first page" },
            content: {
              type: "string",
              description: "The COMPLETE document body in markdown. Write it fully — headings, paragraphs, bullets. Do not summarize or truncate.",
            },
          },
          required: ["filename", "title", "content"],
        },
      },
    },
    run: async (a) => {
      const res = await bridge()?.docs.createWord(
        String(a.filename ?? ""),
        String(a.title ?? ""),
        String(a.content ?? ""),
      );
      if (!res?.ok) return `Couldn't create the document: ${res?.error ?? "docs unavailable"}`;
      return `Word document created and revealed in Finder: ${res.path}`;
    },
  },

  create_excel_document: {
    schema: {
      type: "function",
      function: {
        name: "create_excel_document",
        description:
          "Create an Excel (.xlsx) spreadsheet on the user's Mac and reveal it in Finder. Use when the user asks for a spreadsheet, table, comparison sheet, or data export — e.g. 'make an Excel of this data'. Gather the data FIRST (web_search etc.), then call this. Pass the data as CSV: first line = column headers, one line per row, quote cells containing commas.",
        parameters: {
          type: "object",
          properties: {
            filename: { type: "string", description: "File name without extension, e.g. 'Top Smartphones 2026'" },
            sheet_name: { type: "string", description: "Worksheet tab name, e.g. 'Comparison'" },
            csv_data: {
              type: "string",
              description: "ALL the data as CSV text. First line is the header row, e.g.:\nModel,Price (USD),Rating\niPhone 17,999,4.8",
            },
          },
          required: ["filename", "csv_data"],
        },
      },
    },
    run: async (a) => {
      const res = await bridge()?.docs.createExcel(
        String(a.filename ?? ""),
        String(a.sheet_name ?? "Data"),
        String(a.csv_data ?? ""),
      );
      if (!res?.ok) return `Couldn't create the spreadsheet: ${res?.error ?? "docs unavailable"}`;
      return `Excel file created (${res.rows ?? "?"} data rows) and revealed in Finder: ${res.path}`;
    },
  },

  phone_open_app: {
    schema: {
      type: "function",
      function: {
        name: "phone_open_app",
        description:
          "Open / launch an app on the user's connected Android PHONE (not the Mac) by name, e.g. 'open WhatsApp on my phone', 'open Chrome on my phone'.",
        parameters: {
          type: "object",
          properties: { name: { type: "string", description: "App name, e.g. Chrome, WhatsApp, Instagram" } },
          required: ["name"],
        },
      },
    },
    run: async (a) => (await bridge()?.phone.openApp(String(a.name ?? ""))) ?? "unavailable",
  },

  phone_open_url: {
    schema: {
      type: "function",
      function: {
        name: "phone_open_url",
        description: "Open a website URL on the user's Android phone's browser.",
        parameters: {
          type: "object",
          properties: { url: { type: "string", description: "Full http(s) URL" } },
          required: ["url"],
        },
      },
    },
    run: async (a) => (await bridge()?.phone.openUrl(String(a.url ?? ""))) ?? "unavailable",
  },

  phone_play_youtube: {
    schema: {
      type: "function",
      function: {
        name: "phone_play_youtube",
        description: "Search and open a YouTube video ON THE PHONE's screen, e.g. 'play an SRK song on my phone'.",
        parameters: {
          type: "object",
          properties: { query: { type: "string", description: "What to search on YouTube" } },
          required: ["query"],
        },
      },
    },
    run: async (a) => (await bridge()?.phone.youtube(String(a.query ?? ""))) ?? "unavailable",
  },

  phone_call: {
    schema: {
      type: "function",
      function: {
        name: "phone_call",
        description:
          "Place a phone CALL from the user's Android phone. Give a contact name (looked up in JARVIS memory) or a full number. Requires approval.",
        parameters: {
          type: "object",
          properties: {
            contact: { type: "string", description: "Contact name or phone number with country code" },
          },
          required: ["contact"],
        },
      },
    },
    approve: true,
    run: async (a) => {
      if (!ctx) return "unavailable";
      let target = String(a.contact ?? "").trim();
      let display = target;
      if (!/^\+?[\d\s\-()]+$/.test(target)) {
        // name → look up a number saved in JARVIS memory
        const num = (() => {
          const n = target.toLowerCase();
          for (const f of ctx.getMemoryFacts()) {
            if (!f.toLowerCase().includes(n)) continue;
            const m = f.match(/\+?\d[\d\s\-().]{6,}\d/);
            if (m) return m[0].replace(/[^\d+]/g, "");
          }
          return null;
        })();
        if (!num)
          return `I don't have a number for "${target}". Tell me their number to save it, then I can call.`;
        display = `${target} (${num})`;
        target = num;
      }
      return ctx.requestApproval("phone-call", { number: target }, `Call ${display} from your phone`);
    },
  },

  phone_notifications: {
    schema: {
      type: "function",
      function: {
        name: "phone_notifications",
        description:
          "Read the current notifications on the user's Android phone (app, sender, message preview). Use for 'any new notifications?', 'did anyone message me?', 'check my phone'.",
        parameters: { type: "object", properties: {} },
      },
    },
    run: async () => (await bridge()?.phone.notifications()) ?? "unavailable",
  },

  phone_media: {
    schema: {
      type: "function",
      function: {
        name: "phone_media",
        description: "Control the phone: media playback and navigation keys.",
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              description: "Phone control action",
              enum: ["play", "pause", "next", "previous", "volup", "voldown", "home", "back", "lock"],
            },
          },
          required: ["action"],
        },
      },
    },
    run: async (a) => (await bridge()?.phone.key(String(a.action ?? ""))) ?? "unavailable",
  },

  phone_screen: {
    schema: {
      type: "function",
      function: {
        name: "phone_screen",
        description: "Look at what's currently on the phone's screen and describe or answer a question about it.",
        parameters: {
          type: "object",
          properties: { question: { type: "string", description: "What to look for on the phone screen" } },
        },
      },
    },
    run: async (a) => {
      if (!ctx) return "unavailable";
      const shot = await bridge()?.phone.screenshot();
      if (!shot?.ok || !shot.dataUrl) return `Couldn't capture the phone screen: ${shot?.error ?? ""}`;
      return ctx.analyzeImage(
        shot.dataUrl,
        `This is the user's Android phone screen. ${String(a.question ?? "Describe what's on it.")}`,
      );
    },
  },

  run_shell: {
    schema: {
      type: "function",
      function: {
        name: "run_shell",
        description:
          "Run a read-only shell command to inspect the system (e.g. ls, cat, ps, df). Destructive commands are blocked. Always requires user approval.",
        parameters: {
          type: "object",
          properties: { command: { type: "string", description: "The shell command" } },
          required: ["command"],
        },
      },
    },
    approve: true,
    run: async (a) => {
      if (!ctx) return "unavailable";
      const command = String(a.command ?? "");
      return ctx.requestApproval("run-shell", { command }, `Run shell command: ${command}`);
    },
  },
};

export const toolSchemas = (): ToolSchema[] => Object.values(TOOLS).map((t) => t.schema);
