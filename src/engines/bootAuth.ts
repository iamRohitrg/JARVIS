/**
 * Boot gate — biometric verification before JARVIS goes live.
 *
 * Flow: camera verifies the face → match: proceed (greeting addresses the
 * user by name). No match / no profile / camera trouble → a password lock
 * appears; the correct access password unlocks face (re)registration or
 * lets the user continue without biometrics.
 *
 * NOTE: the password is a plaintext constant — a theatrical lock, not real
 * security (anyone with the source or disk access can bypass it).
 */
import { enrollFace, verifyKnownFace } from "./face";

const ACCESS_PASSWORD = "Rohit@2004";
const CYAN = "#7dd3fc";

const el = (tag: string, css: string, text?: string) => {
  const e = document.createElement(tag);
  e.style.cssText = css;
  if (text) e.textContent = text;
  return e;
};

const inputCss =
  `width:260px;padding:10px 14px;background:rgba(8,18,30,.9);border:1px solid rgba(125,211,252,.4);` +
  `border-radius:10px;color:${CYAN};font:13px ui-monospace,monospace;outline:none;text-align:center;letter-spacing:.1em;`;
const btnCss =
  `padding:10px 22px;background:rgba(56,189,248,.15);border:1px solid rgba(125,211,252,.6);border-radius:10px;` +
  `color:${CYAN};font:11px ui-monospace,monospace;letter-spacing:.25em;text-transform:uppercase;cursor:pointer;`;

/**
 * Runs the boot authentication. Resolves with the verified user's name, or
 * null if the user continued without biometrics.
 */
export function bootFaceAuth(): Promise<string | null> {
  return new Promise((resolve) => {
    const wrap = el(
      "div",
      "position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;" +
        "justify-content:flex-start;padding-top:9vh;gap:16px;background:rgba(2,6,12,.94);" +
        "backdrop-filter:blur(14px);transition:opacity .4s;opacity:0;",
    );
    const title = el(
      "div",
      `color:${CYAN};font:22px ui-monospace,monospace;letter-spacing:.7em;text-shadow:0 0 18px rgba(125,211,252,.7);`,
      "J A R V I S",
    );
    const sub = el(
      "div",
      "color:rgba(125,211,252,.55);font:10px ui-monospace,monospace;letter-spacing:.4em;text-transform:uppercase;",
      "biometric access control",
    );
    const status = el(
      "div",
      `color:${CYAN};font:12px ui-monospace,monospace;letter-spacing:.15em;min-height:18px;`,
      "initializing biometric verification…",
    );
    const box = el("div", "display:flex;flex-direction:column;align-items:center;gap:12px;");
    wrap.append(title, sub, status, box);
    document.body.appendChild(wrap);
    requestAnimationFrame(() => (wrap.style.opacity = "1"));

    const finish = (name: string | null, msg: string) => {
      box.innerHTML = "";
      status.textContent = msg;
      setTimeout(() => {
        wrap.style.opacity = "0";
        setTimeout(() => wrap.remove(), 450);
        resolve(name);
      }, 1100);
    };

    const showRegister = () => {
      box.innerHTML = "";
      status.textContent = "access granted — set up biometric profile";
      const nameInput = el("input", inputCss) as HTMLInputElement;
      nameInput.placeholder = "Your name";
      nameInput.value = "Rohit";
      const scanBtn = el("button", btnCss, "scan & register face") as HTMLButtonElement;
      const contBtn = el(
        "button",
        btnCss + "opacity:.55;border-color:rgba(125,211,252,.25);",
        "continue without face",
      ) as HTMLButtonElement;
      scanBtn.onclick = async () => {
        const name = nameInput.value.trim() || "Rohit";
        scanBtn.disabled = true;
        status.textContent = "hold still — scanning…";
        const result = await enrollFace(name, true);
        if (result.startsWith("Face memorized")) {
          finish(name, `✓ biometric profile locked — welcome, ${name}`);
        } else {
          status.textContent = result.toLowerCase();
          scanBtn.disabled = false;
        }
      };
      contBtn.onclick = () => finish(null, "proceeding — biometrics skipped");
      box.append(nameInput, scanBtn, contBtn);
    };

    const showPasswordGate = (reason: string) => {
      box.innerHTML = "";
      status.textContent = reason;
      const input = el("input", inputCss) as HTMLInputElement;
      input.type = "password";
      input.placeholder = "Access password";
      const btn = el("button", btnCss, "unlock") as HTMLButtonElement;
      const err = el("div", "color:#f87171;font:11px ui-monospace,monospace;min-height:14px;");
      const submit = () => {
        if (input.value === ACCESS_PASSWORD) {
          showRegister();
        } else {
          err.textContent = "✕ incorrect password";
          input.value = "";
          input.focus();
        }
      };
      btn.onclick = submit;
      input.onkeydown = (e) => {
        if (e.key === "Enter") submit();
      };
      box.append(input, btn, err);
      setTimeout(() => input.focus(), 50);
    };

    const attempt = async (tryN: number): Promise<void> => {
      const r = await verifyKnownFace();
      if (r.status === "match") return finish(r.name!, `✓ identity confirmed — welcome back, ${r.name}`);
      if (r.status === "none-enrolled")
        return showPasswordGate("no biometric profile found — enter access password to set up");
      if (r.status === "no-face" && tryN < 1) {
        status.textContent = "no face visible — retrying…";
        return attempt(tryN + 1);
      }
      return showPasswordGate(
        r.status === "unknown"
          ? "⚠ face not recognized — enter access password"
          : "camera unavailable — enter access password",
      );
    };

    setTimeout(() => void attempt(0), 500);
  });
}
