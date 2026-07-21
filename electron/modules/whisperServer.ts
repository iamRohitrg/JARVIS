/**
 * Auto-managed local STT server (scripts/parakeet_server.py).
 * Engine follows Settings → "Multilingual ears":
 *   off → Parakeet V3 (fastest; English + European languages)
 *   on  → MLX Whisper large-v3-turbo (multilingual incl. Hindi)
 * Started on launch, stopped on quit. A stale server with the wrong engine
 * (or an old whisper-server binary) is evicted so the right one can start.
 */
import { App } from "electron";
import { spawn, execFile, ChildProcess } from "child_process";
import fs from "fs";
import net from "net";
import os from "os";
import path from "path";

const PORT = 8090;

const PYTHON_CANDIDATES = [
  path.join(os.homedir(), ".jarvis-venv", "bin", "python3"), // dedicated venv (recommended)
  "/opt/homebrew/bin/python3",
  "/usr/local/bin/python3",
  "/usr/bin/python3",
];

/**
 * The `import parakeet_mlx` probe costs 2–10 s per python candidate (it pulls
 * in MLX + numpy), so the winner is cached here and reused on later launches.
 */
const PYTHON_CACHE = path.join(os.homedir(), ".jarvis-stt-python");

let proc: ChildProcess | null = null;

/** Resolve a python3 that has parakeet_mlx importable, or null. */
function findParakeetPython(): Promise<string | null> {
  try {
    const cached = fs.readFileSync(PYTHON_CACHE, "utf8").trim();
    if (cached && fs.existsSync(cached)) return Promise.resolve(cached);
  } catch {
    /* no cache yet — run the probe below */
  }

  const candidates = PYTHON_CANDIDATES.filter((p) => fs.existsSync(p));
  return new Promise((resolve) => {
    const tryNext = (i: number) => {
      if (i >= candidates.length) return resolve(null);
      execFile(candidates[i], ["-c", "import parakeet_mlx"], { timeout: 15000 }, (err) => {
        if (err) tryNext(i + 1);
        else {
          try {
            fs.writeFileSync(PYTHON_CACHE, candidates[i]);
          } catch {
            /* cache is best-effort */
          }
          resolve(candidates[i]);
        }
      });
    };
    tryNext(0);
  });
}

function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    const done = (result: boolean) => {
      socket.destroy();
      resolve(result);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(800, () => done(false));
  });
}

/** Engine name ("parakeet" | "whisper-mlx") if OUR server is on the port. */
async function sttEngineOn(port: number): Promise<string | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`, {
      signal: AbortSignal.timeout(1500),
    });
    const json = (await res.json()) as { engine?: string };
    return json?.engine === "parakeet" || json?.engine === "whisper-mlx" ? json.engine : null;
  } catch {
    return null; // e.g. whisper-server returns HTML on GET /
  }
}

/**
 * Kill a stale server on the port so the right one can start. Only kills
 * processes whose command matches an expected STT server (whisper-server
 * binary, or a python process — our own server from a previous session).
 */
function evictSttServer(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    execFile("/usr/sbin/lsof", ["-ti", `:${port}`, "-sTCP:LISTEN"], { timeout: 3000 }, (err, out) => {
      const pid = parseInt(out?.trim().split("\n")[0] ?? "", 10);
      if (err || !pid) return resolve(false);
      execFile("/bin/ps", ["-p", String(pid), "-o", "comm="], { timeout: 3000 }, (err2, comm) => {
        if (err2 || !/whisper-server|python/i.test(comm ?? "")) return resolve(false);
        try {
          process.kill(pid);
          setTimeout(() => resolve(true), 500); // let the port free up
        } catch {
          resolve(false);
        }
      });
    });
  });
}

/** Desired engine per saved settings ("whisper" for multilingual ears). */
function desiredEngine(app: App): "parakeet" | "whisper" {
  try {
    const raw = fs.readFileSync(path.join(app.getPath("userData"), "jarvis-settings.json"), "utf8");
    const settings = JSON.parse(raw) as { earsMultilingual?: boolean };
    return settings.earsMultilingual ? "whisper" : "parakeet";
  } catch {
    return "parakeet";
  }
}

export async function startWhisperServer(app: App) {
  try {
    const want = desiredEngine(app);
    const wantName = want === "whisper" ? "whisper-mlx" : "parakeet";

    if (await portInUse(PORT)) {
      const engine = await sttEngineOn(PORT);
      if (engine === wantName) return; // right server already up
      // Wrong engine or a stale whisper-server — evict; leave unknowns alone.
      const evicted = await evictSttServer(PORT);
      if (!evicted) return; // unknown occupant — don't fight over the port
    }

    const python = await findParakeetPython();
    if (!python) return; // parakeet-mlx not installed — renderer shows install help

    // In a packaged app the script is asar-unpacked (python can't read
    // inside the asar archive); in dev this replace is a no-op.
    const script = path
      .join(app.getAppPath(), "scripts", "parakeet_server.py")
      .replace("app.asar", "app.asar.unpacked");
    if (!fs.existsSync(script)) return;

    const startedAt = Date.now();
    proc = spawn(python, [script, String(PORT)], {
      stdio: "ignore",
      detached: false,
      env: {
        ...process.env,
        JARVIS_STT_ENGINE: want,
        // Dock-launched apps have a minimal PATH — parakeet needs ffmpeg
        // from Homebrew for audio decoding.
        PATH: `${process.env.PATH ?? "/usr/bin:/bin"}:/opt/homebrew/bin:/usr/local/bin`,
      },
    });
    proc.on("exit", () => {
      // Died almost immediately → the cached python is probably stale
      // (venv removed, package uninstalled). Re-probe on next launch.
      if (Date.now() - startedAt < 15000) {
        try {
          fs.unlinkSync(PYTHON_CACHE);
        } catch {
          /* noop */
        }
      }
      proc = null;
    });

    app.on("will-quit", () => {
      try {
        proc?.kill();
      } catch {
        /* noop */
      }
      proc = null;
    });
  } catch {
    /* never block app startup on this */
  }
}
