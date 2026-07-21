/** Zero-dependency lightweight markdown renderer (code, bold, italics, lists, links). */
import { memo, useMemo } from "react";

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function inline(s: string) {
  return s
    .replace(/`([^`]+)`/g, '<code class="text-cyan-300 bg-cyan-950/60 px-1 py-0.5 rounded text-[12px]">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,
      '<a href="$2" target="_blank" rel="noreferrer" class="text-cyan-400 underline">$1</a>',
    );
}

function render(md: string): string {
  const parts = md.split(/```(\w*)\n?([\s\S]*?)```/g);
  let html = "";
  for (let i = 0; i < parts.length; i += 3) {
    // prose segment
    const prose = escapeHtml(parts[i] ?? "");
    const lines = prose.split("\n");
    let inList = false;
    for (const line of lines) {
      const li = line.match(/^\s*[-*•]\s+(.*)/);
      const num = line.match(/^\s*\d+\.\s+(.*)/);
      const h = line.match(/^(#{1,3})\s+(.*)/);
      if (li || num) {
        if (!inList) {
          html += '<ul class="list-disc pl-5 space-y-1 my-1">';
          inList = true;
        }
        html += `<li>${inline((li ?? num)![1])}</li>`;
        continue;
      }
      if (inList) {
        html += "</ul>";
        inList = false;
      }
      if (h) {
        html += `<div class="font-semibold text-cyan-100 mt-2 mb-1">${inline(h[2])}</div>`;
      } else if (line.trim()) {
        html += `<p class="my-1 leading-relaxed">${inline(line)}</p>`;
      }
    }
    if (inList) html += "</ul>";

    // code segment — header bar with language + copy button
    if (i + 2 < parts.length && parts[i + 2] !== undefined) {
      const lang = parts[i + 1] || "code";
      html += `<div class="code-block"><div class="code-head"><span>${escapeHtml(lang)}</span><button class="code-copy" type="button">⧉ copy</button></div><pre><code>${escapeHtml(parts[i + 2])}</code></pre></div>`;
    }
  }
  return html;
}

export default memo(function Markdown({ text }: { text: string }) {
  const html = useMemo(() => render(text), [text]);

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const btn = (e.target as HTMLElement).closest(".code-copy") as HTMLButtonElement | null;
    if (!btn) return;
    const code = btn.closest(".code-block")?.querySelector("code")?.textContent ?? "";
    navigator.clipboard.writeText(code);
    const original = btn.textContent;
    btn.textContent = "✓ copied";
    setTimeout(() => {
      btn.textContent = original;
    }, 1400);
  };

  return (
    <div
      className="selectable text-[13.5px] text-jarvis-text/90"
      onClick={onClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
