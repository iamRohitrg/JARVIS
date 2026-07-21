/**
 * Local document Q&A (RAG) — fully offline semantic search over the user's
 * own files.
 *
 * Indexing: walk a folder (md/txt/pdf/code), chunk text (~1200 chars with
 * overlap), embed each chunk with a local Ollama embedding model
 * (nomic-embed-text), and persist vectors to a JSON index in userData.
 * Search: embed the query, cosine-rank all chunks, return the top excerpts
 * with file paths. Personal-scale corpora (thousands of chunks) rank in
 * milliseconds in-memory — no database needed.
 */
import { IpcMain } from "electron";
import fs from "fs/promises";
import os from "os";
import path from "path";

const EMBED_MODEL = "nomic-embed-text";
const CHUNK_CHARS = 1200;
const CHUNK_OVERLAP = 150;
const MAX_FILES = 400;
const MAX_FILE_BYTES = 1024 * 1024;
const TEXT_EXTS = new Set([
  ".md", ".txt", ".pdf", ".rtf", ".csv", ".json", ".html",
  ".js", ".ts", ".tsx", ".jsx", ".py", ".swift", ".java", ".c", ".cpp", ".sh", ".css",
]);
const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", "release", "Library", ".Trash",
  "Pictures", "Movies", "Music", ".cache", "__pycache__",
]);

interface Chunk {
  file: string;
  text: string;
  vec: number[];
}
interface RagIndex {
  model: string;
  folders: string[];
  files: number;
  chunks: Chunk[];
}

let indexCache: RagIndex | null = null;
let indexFile = "";

async function loadIndex(): Promise<RagIndex> {
  if (indexCache) return indexCache;
  try {
    indexCache = JSON.parse(await fs.readFile(indexFile, "utf8"));
  } catch {
    indexCache = { model: EMBED_MODEL, folders: [], files: 0, chunks: [] };
  }
  return indexCache!;
}

async function saveIndex(idx: RagIndex) {
  indexCache = idx;
  await fs.writeFile(indexFile, JSON.stringify(idx));
}

async function embed(ollamaUrl: string, inputs: string[]): Promise<number[][] | string> {
  try {
    const res = await fetch(`${ollamaUrl}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: EMBED_MODEL, input: inputs }),
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      if (res.status === 404 || /not found/i.test(detail))
        return `The embedding model isn't installed — run: ollama pull ${EMBED_MODEL}`;
      return `Embedding failed: HTTP ${res.status}`;
    }
    const data = (await res.json()) as { embeddings?: number[][] };
    return data.embeddings ?? [];
  } catch (e) {
    return `Embedding failed: ${(e as Error).message}`;
  }
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

function chunkText(text: string): string[] {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!clean) return [];
  const chunks: string[] = [];
  for (let i = 0; i < clean.length; i += CHUNK_CHARS - CHUNK_OVERLAP) {
    const piece = clean.slice(i, i + CHUNK_CHARS).trim();
    if (piece.length > 80) chunks.push(piece);
    if (chunks.length > 200) break; // one file can't flood the index
  }
  return chunks;
}

async function readFileText(filePath: string): Promise<string> {
  if (filePath.toLowerCase().endsWith(".pdf")) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfParse = require("pdf-parse") as (b: Buffer) => Promise<{ text: string }>;
    const data = await pdfParse(await fs.readFile(filePath));
    return data.text ?? "";
  }
  return fs.readFile(filePath, "utf8");
}

async function walk(dir: string, out: string[], depth = 0): Promise<void> {
  if (depth > 6 || out.length >= MAX_FILES) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    if (e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) await walk(p, out, depth + 1);
    } else if (TEXT_EXTS.has(path.extname(e.name).toLowerCase())) {
      try {
        const st = await fs.stat(p);
        if (st.size <= MAX_FILE_BYTES) out.push(p);
      } catch {
        /* skip */
      }
    }
  }
}

export function registerRagHandlers(ipc: IpcMain, userDataPath: string) {
  indexFile = path.join(userDataPath, "rag-index.json");

  // Index (or re-index) a folder. Returns a summary string for the agent.
  ipc.handle("rag:index", async (_e, folder: string, ollamaUrl: string) => {
    const home = os.homedir();
    let target = String(folder || "").trim().replace(/^~(?=\/|$)/, home);
    if (!path.isAbsolute(target)) target = path.join(home, target);
    target = path.resolve(target);
    if (!target.startsWith(home)) return "ERROR: only folders inside your home directory can be indexed.";
    try {
      const st = await fs.stat(target);
      if (!st.isDirectory()) return `ERROR: ${target} is not a folder.`;
    } catch {
      return `ERROR: folder not found: ${target}`;
    }

    const files: string[] = [];
    await walk(target, files);
    if (!files.length) return `No indexable documents found in ${target} (md, txt, pdf, code files).`;

    const idx = await loadIndex();
    // drop previous chunks from this folder, then re-add
    idx.chunks = idx.chunks.filter((c) => !c.file.startsWith(target + path.sep) && c.file !== target);

    let indexedFiles = 0;
    let failed = 0;
    for (const file of files) {
      try {
        const text = await readFileText(file);
        const pieces = chunkText(text);
        if (!pieces.length) continue;
        // embed in batches of 16
        for (let i = 0; i < pieces.length; i += 16) {
          const batch = pieces.slice(i, i + 16);
          const vecs = await embed(String(ollamaUrl || "http://localhost:11434"), batch);
          if (typeof vecs === "string") return `ERROR: ${vecs}`;
          vecs.forEach((vec, j) => idx.chunks.push({ file, text: batch[j], vec }));
        }
        indexedFiles++;
      } catch {
        failed++;
      }
    }

    if (!idx.folders.includes(target)) idx.folders.push(target);
    idx.files = indexedFiles;
    await saveIndex(idx);
    return (
      `Indexed ${indexedFiles} documents (${idx.chunks.length} searchable passages) from ${target}.` +
      (failed ? ` ${failed} files couldn't be read.` : "") +
      " You can now answer questions from these documents with search_my_docs."
    );
  });

  // Semantic search over everything indexed.
  ipc.handle("rag:search", async (_e, query: string, ollamaUrl: string) => {
    const idx = await loadIndex();
    if (!idx.chunks.length)
      return "No documents are indexed yet. Ask the user which folder to index (index_documents), e.g. ~/Documents/Notes.";
    const q = String(query || "").trim();
    if (!q) return "ERROR: empty query.";
    const vecs = await embed(String(ollamaUrl || "http://localhost:11434"), [q]);
    if (typeof vecs === "string") return `ERROR: ${vecs}`;
    const qv = vecs[0];
    const scored = idx.chunks
      .map((c) => ({ c, score: cosine(qv, c.vec) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    return (
      `Top matches from the user's documents:\n\n` +
      scored
        .map(
          ({ c, score }, i) =>
            `[${i + 1}] ${path.basename(c.file)} (relevance ${(score * 100).toFixed(0)}%)\n${c.text.slice(0, 700)}\n(source: ${c.file})`,
        )
        .join("\n\n")
    );
  });

  ipc.handle("rag:status", async () => {
    const idx = await loadIndex();
    return { folders: idx.folders, files: idx.files, chunks: idx.chunks.length };
  });
}
