/**
 * Skills — on-demand instruction documents (Hermes-agent style).
 *
 * Each skill is a markdown file in <userData>/skills/, either `<name>.md` or
 * `<name>/SKILL.md`, with optional frontmatter:
 *
 *   ---
 *   name: morning-briefing
 *   description: Compose a morning briefing with weather and system status
 *   ---
 *   ...step-by-step instructions the model follows...
 *
 * The catalog (names + one-line descriptions) is cheap and goes into every
 * system prompt; a skill's full instructions load only when the agent calls
 * the load_skill tool. This keeps prompts small no matter how many skills
 * the user collects.
 */
import { IpcMain } from "electron";
import fs from "fs";
import path from "path";

export interface SkillMeta {
  name: string;
  description: string;
}

const MAX_SKILL_BYTES = 64 * 1024;

/** Bundled skills — written into the skills folder when missing. */
const BUNDLED_SKILLS: Record<string, string> = {
  "morning-briefing.md": `---
name: morning-briefing
description: Compose the user's morning briefing — weather, time, system status, day plan
---
# Morning Briefing

When the user asks for their morning briefing (or a scheduled task requests it):

1. Call get_datetime for the current date and time.
2. Call get_weather for the user's city (check memory facts for where they live; ask if unknown).
3. Call system_info for battery and disk status — mention anything concerning.
4. Check memory facts for ongoing projects or commitments and mention the most relevant one.
5. Deliver it all as ONE short spoken-friendly paragraph: greeting, weather, anything
   needing attention, then an encouraging note about the day. No bullet points — this
   will be read aloud.
`,
  "daily-update.md": `---
name: daily-update
description: Today's update — summarize today's calendar meetings (incl. Google Meet) and unread email
---
# Today's Update

When the user asks "what's today's update", "what's on today", "brief me on my day",
or anything about their meetings + mail together:

1. Call get_datetime for today's date.
2. Call get_todays_events — these are the user's meetings, with times and Meet/Zoom links.
3. Call get_unread_mail — the unread inbox.
4. Summarize as ONE tight spoken-friendly answer, in this order:
   - Meetings in time order: time, title, and say "with a Meet link" when one exists.
     Flag the next upcoming meeting relative to the current time.
   - Then mail: total unread count, and call out only the 2-3 that look important
     (a real person or something actionable). Skip newsletters, promos, notifications.
5. If a tool returns an ERROR about permissions, tell the user exactly what to enable
   and where. If there are no meetings and no unread mail, say the day is clear.

Keep it under 120 words — it will be read aloud.
`,
  "research-report.md": `---
name: research-report
description: Research a topic on the web and deliver it as a Word document or Excel spreadsheet
---
# Research Report

When the user asks to research something AND produce a document, report, or spreadsheet
("research X and make a Word doc", "create an Excel of Y"):

1. Research first: call web_search 2-4 times with DIFFERENT angles on the topic
   (overview, numbers/statistics, recent developments, comparisons).
2. Go DEEP: pick the 2-3 most promising URLs from the search results and call
   fetch_webpage on each to read the full articles. Base the document on this
   full text, not on snippets.
3. Synthesize everything you found — do not skip this; the document must contain
   real findings, not filler.
4. For a document: call create_word_document with the COMPLETE write-up in markdown —
   # title sections, ## subsections, short paragraphs, - bullets for key points,
   and a final "## Sources" section listing where facts came from.
5. For tabular data: call create_excel_document with CSV — first line headers,
   one row per item. Numbers as plain digits (no units in the cell; put units
   in the header).
6. Tell the user the file is ready — it opens in Finder automatically. Keep the
   spoken confirmation to one sentence; do NOT read the document aloud.
`,
};

function parseSkill(raw: string, fallbackName: string): { meta: SkillMeta; body: string } {
  let name = fallbackName;
  let description = "";
  let body = raw;
  const fm = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (fm) {
    body = raw.slice(fm[0].length);
    for (const line of fm[1].split("\n")) {
      const kv = line.match(/^(\w+)\s*:\s*(.+)$/);
      if (kv?.[1] === "name") name = kv[2].trim();
      else if (kv?.[1] === "description") description = kv[2].trim();
    }
  }
  if (!description) {
    description =
      body
        .split("\n")
        .find((l) => l.trim() && !l.trim().startsWith("#"))
        ?.trim()
        .slice(0, 140) ?? "";
  }
  return { meta: { name, description }, body };
}

export function registerSkillsHandlers(ipcMain: IpcMain, userDataPath: string) {
  const dir = path.join(userDataPath, "skills");

  // Ensure the folder + bundled skills exist (each written only if missing,
  // so user edits to them are never overwritten).
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const [file, content] of Object.entries(BUNDLED_SKILLS)) {
      const p = path.join(dir, file);
      if (!fs.existsSync(p)) fs.writeFileSync(p, content);
    }
  } catch {
    /* skills are optional — never block startup */
  }

  /** All skill files: flat `<name>.md` or nested `<name>/SKILL.md`. */
  const skillFiles = (): Array<{ file: string; fallback: string }> => {
    const out: Array<{ file: string; fallback: string }> = [];
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith(".md")) {
          out.push({ file: path.join(dir, entry.name), fallback: entry.name.replace(/\.md$/, "") });
        } else if (entry.isDirectory()) {
          const nested = path.join(dir, entry.name, "SKILL.md");
          if (fs.existsSync(nested)) out.push({ file: nested, fallback: entry.name });
        }
      }
    } catch {
      /* unreadable dir → empty catalog */
    }
    return out;
  };

  const readSkill = (file: string, fallback: string) => {
    const raw = fs.readFileSync(file, "utf8").slice(0, MAX_SKILL_BYTES);
    return parseSkill(raw, fallback);
  };

  ipcMain.handle("skills:list", (): SkillMeta[] => {
    const metas: SkillMeta[] = [];
    for (const { file, fallback } of skillFiles()) {
      try {
        metas.push(readSkill(file, fallback).meta);
      } catch {
        /* skip unreadable skill */
      }
    }
    return metas;
  });

  ipcMain.handle("skills:read", (_e, name: string) => {
    const wanted = String(name ?? "").trim().toLowerCase();
    if (!wanted) return { ok: false, error: "No skill name given." };
    for (const { file, fallback } of skillFiles()) {
      try {
        const { meta, body } = readSkill(file, fallback);
        if (meta.name.toLowerCase() === wanted || fallback.toLowerCase() === wanted) {
          return { ok: true, content: body };
        }
      } catch {
        /* skip unreadable skill */
      }
    }
    return { ok: false, error: `No skill named "${name}". Check the catalog in the system prompt.` };
  });

  ipcMain.handle("skills:dir", () => dir);

  // Self-writing skills: JARVIS saves a new skill it authored. Name is
  // sanitized to a slug; existing skills of the same name are overwritten
  // (that's how it refines its own procedures).
  ipcMain.handle(
    "skills:write",
    (_e, name: string, description: string, instructions: string) => {
      try {
        const slug = String(name ?? "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 48);
        if (!slug) return { ok: false, error: "Invalid skill name." };
        const desc = String(description ?? "").replace(/\n/g, " ").slice(0, 160);
        const body = String(instructions ?? "").slice(0, MAX_SKILL_BYTES / 2);
        if (!desc || !body) return { ok: false, error: "Need a description and instructions." };
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, `${slug}.md`),
          `---\nname: ${slug}\ndescription: ${desc}\n---\n${body}\n`,
        );
        return { ok: true, name: slug };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
  );
}
