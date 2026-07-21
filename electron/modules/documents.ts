/**
 * Document generation — Word (.docx) and Excel (.xlsx) files from agent tools.
 *
 * The model writes content as simple markdown (Word) or CSV (Excel); this
 * module renders it into a real Office file, saves it under
 * ~/Documents/JARVIS/ (never overwriting — names are uniquified), and
 * reveals it in Finder. Filenames are sanitized so the renderer can never
 * write outside the JARVIS folder.
 */
import { IpcMain, shell } from "electron";
import fs from "fs/promises";
import os from "os";
import path from "path";
import {
  AlignmentType,
  Document,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import ExcelJS from "exceljs";

const OUT_DIR = path.join(os.homedir(), "Documents", "JARVIS");

/** "Q3 Report: AI/ML trends?" → "Q3 Report AI-ML trends" */
function safeName(name: string, fallback: string): string {
  const cleaned = String(name ?? "")
    .replace(/\.(docx|xlsx)$/i, "")
    .replace(/[\/\\]/g, "-")
    .replace(/[<>:"|?*\x00-\x1f]/g, "")
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

/** Returns a path in OUT_DIR that doesn't exist yet (name, name 2, name 3…). */
async function uniquePath(base: string, ext: string): Promise<string> {
  await fs.mkdir(OUT_DIR, { recursive: true });
  for (let i = 0; ; i++) {
    const p = path.join(OUT_DIR, `${base}${i ? ` ${i + 1}` : ""}${ext}`);
    try {
      await fs.access(p);
    } catch {
      return p;
    }
  }
}

/* ------------------------------- Word (.docx) ------------------------------ */

/** Parse **bold** spans into TextRuns. */
function inlineRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (!part) continue;
    const m = part.match(/^\*\*([^*]+)\*\*$/);
    runs.push(new TextRun({ text: m ? m[1] : part, bold: !!m }));
  }
  return runs.length ? runs : [new TextRun({ text })];
}

/**
 * Minimal markdown → docx paragraphs:
 *   # / ## / ###  headings, - or * bullets, "1." numbered lists,
 *   **bold** inline, blank lines separate paragraphs.
 */
function markdownToParagraphs(md: string): Paragraph[] {
  const out: Paragraph[] = [];
  for (const raw of String(md ?? "").split("\n")) {
    const line = raw.trimEnd();
    const t = line.trim();
    if (!t) continue;

    const heading = t.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
      out.push(
        new Paragraph({
          heading: levels[heading[1].length - 1],
          children: inlineRuns(heading[2].replace(/\*\*/g, "")),
          spacing: { before: 240, after: 120 },
        }),
      );
      continue;
    }

    const bullet = t.match(/^[-*]\s+(.*)$/);
    if (bullet) {
      out.push(
        new Paragraph({
          children: inlineRuns(bullet[1]),
          bullet: { level: 0 },
          spacing: { after: 80 },
        }),
      );
      continue;
    }

    const numbered = t.match(/^\d+[.)]\s+(.*)$/);
    if (numbered) {
      out.push(
        new Paragraph({
          children: inlineRuns(numbered[1]),
          numbering: { reference: "jarvis-numbered", level: 0 },
          spacing: { after: 80 },
        }),
      );
      continue;
    }

    out.push(new Paragraph({ children: inlineRuns(t), spacing: { after: 140 } }));
  }
  return out;
}

async function createWord(
  filename: string,
  title: string,
  markdown: string,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  try {
    const docTitle = String(title ?? "").trim() || "JARVIS Document";
    const children: Paragraph[] = [
      new Paragraph({
        heading: HeadingLevel.TITLE,
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: docTitle })],
        spacing: { after: 120 },
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            text: `Prepared by JARVIS — ${new Date().toLocaleDateString()}`,
            italics: true,
            size: 18,
            color: "888888",
          }),
        ],
        spacing: { after: 360 },
      }),
      ...markdownToParagraphs(markdown),
    ];

    const doc = new Document({
      numbering: {
        config: [
          {
            reference: "jarvis-numbered",
            levels: [
              {
                level: 0,
                format: LevelFormat.DECIMAL,
                text: "%1.",
                alignment: AlignmentType.START,
                style: { paragraph: { indent: { left: 720, hanging: 360 } } },
              },
            ],
          },
        ],
      },
      sections: [{ children }],
    });

    const buf = await Packer.toBuffer(doc);
    const filePath = await uniquePath(safeName(filename, docTitle), ".docx");
    await fs.writeFile(filePath, buf);
    shell.showItemInFolder(filePath);
    return { ok: true, path: filePath };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/* ------------------------------ Excel (.xlsx) ------------------------------ */

/** RFC-4180-ish CSV parser: quoted fields, embedded commas, "" escapes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const src = String(text ?? "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

async function createExcel(
  filename: string,
  sheetName: string,
  csv: string,
): Promise<{ ok: boolean; path?: string; error?: string; rows?: number }> {
  try {
    const rows = parseCsv(csv);
    if (!rows.length) return { ok: false, error: "No data rows found in the CSV content." };

    const wb = new ExcelJS.Workbook();
    wb.creator = "JARVIS";
    const ws = wb.addWorksheet(String(sheetName ?? "").trim().slice(0, 31) || "Data", {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    for (const r of rows) {
      // numeric-looking cells become real numbers so Excel can chart/sum them
      ws.addRow(
        r.map((c) => {
          const t = c.trim();
          return t !== "" && /^-?[\d,]*\.?\d+%?$/.test(t) && !t.endsWith("%")
            ? Number(t.replace(/,/g, ""))
            : t;
        }),
      );
    }

    // header styling
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF16324A" } };
    header.alignment = { vertical: "middle" };
    header.height = 20;

    // column widths from content
    ws.columns.forEach((col, i) => {
      let max = 10;
      for (const r of rows) max = Math.max(max, String(r[i] ?? "").length + 2);
      col.width = Math.min(max, 50);
    });

    const filePath = await uniquePath(safeName(filename, "JARVIS Data"), ".xlsx");
    await wb.xlsx.writeFile(filePath);
    shell.showItemInFolder(filePath);
    return { ok: true, path: filePath, rows: rows.length - 1 };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/* --------------------------------- handlers -------------------------------- */

export function registerDocumentHandlers(ipc: IpcMain) {
  ipc.handle("docs:createWord", (_e, filename: string, title: string, markdown: string) =>
    createWord(filename, title, markdown),
  );
  ipc.handle("docs:createExcel", (_e, filename: string, sheetName: string, csv: string) =>
    createExcel(filename, sheetName, csv),
  );
}
