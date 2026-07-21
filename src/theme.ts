/**
 * JARVIS X theme system — each theme recolors the entire 3D environment,
 * glass, glow, particles, and the AI Core itself.
 */
export interface Theme {
  id: string;
  name: string;
  /** primary energy color (core, particles, glow) */
  accent: string;
  /** secondary energy color (rings, arcs, gradients) */
  accent2: string;
  /** speaking-state color */
  speak: string;
  /** thinking-state color */
  think: string;
  /** deep background base */
  bg: string;
  /** star tint */
  star: string;
}

export const THEMES: Theme[] = [
  { id: "midnight-titanium", name: "Midnight Titanium", accent: "#22d3ee", accent2: "#38bdf8", speak: "#fcd34d", think: "#818cf8", bg: "#03060c", star: "#7dd3fc" },
  { id: "obsidian-glass",    name: "Obsidian Glass",    accent: "#e2e8f0", accent2: "#94a3b8", speak: "#fbbf24", think: "#a5b4fc", bg: "#020204", star: "#cbd5e1" },
  { id: "arctic-frost",      name: "Arctic Frost",      accent: "#a5f3fc", accent2: "#e0f2fe", speak: "#fde68a", think: "#93c5fd", bg: "#040a12", star: "#e0f2fe" },
  { id: "quantum-blue",      name: "Quantum Blue",      accent: "#3b82f6", accent2: "#8b5cf6", speak: "#f472b6", think: "#a78bfa", bg: "#020412", star: "#93c5fd" },
  { id: "solar-gold",        name: "Solar Gold",        accent: "#fbbf24", accent2: "#fb923c", speak: "#fef3c7", think: "#f87171", bg: "#0a0602", star: "#fcd34d" },
  { id: "emerald-matrix",    name: "Emerald Matrix",    accent: "#34d399", accent2: "#a3e635", speak: "#fde047", think: "#2dd4bf", bg: "#02090a", star: "#6ee7b7" },
  { id: "deep-space",        name: "Deep Space",        accent: "#c084fc", accent2: "#f472b6", speak: "#fbbf24", think: "#818cf8", bg: "#060210", star: "#d8b4fe" },
  { id: "aurora",            name: "Aurora",            accent: "#5eead4", accent2: "#a78bfa", speak: "#fda4af", think: "#86efac", bg: "#020808", star: "#99f6e4" },
];

export function getTheme(id: string): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

/**
 * Hue shift (degrees) that rotates the VoicePoweredOrb's native purple/cyan
 * palette (dominant hue ≈ 230°) toward the theme accent.
 */
export function accentHueShift(themeId: string): number {
  const [r, g, b] = hexToRgb(getTheme(themeId).accent).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return Math.round(h - 230);
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
const mix = (c: [number, number, number], t: [number, number, number], k: number) =>
  c.map((v, i) => Math.round(v + (t[i] - v) * k)) as [number, number, number];
const triplet = (c: [number, number, number]) => `${c[0]} ${c[1]} ${c[2]}`;

/** Push theme colors into CSS custom properties for the DOM layer. */
export function applyThemeToDOM(t: Theme) {
  const r = document.documentElement.style;
  const acc = hexToRgb(t.accent);
  const acc2 = hexToRgb(t.accent2);
  r.setProperty("--accent", t.accent);
  r.setProperty("--accent2", t.accent2);
  r.setProperty("--bg", t.bg);
  r.setProperty("--accent-rgb", triplet(acc));
  r.setProperty("--accent2-rgb", triplet(acc2));
  r.setProperty("--accent-light-rgb", triplet(mix(acc, [255, 255, 255], 0.55)));
  r.setProperty("--accent-dark-rgb", triplet(mix(acc, [0, 0, 0], 0.45)));
  r.setProperty("--accent-08", `rgb(${triplet(acc)} / 0.08)`);
  r.setProperty("--accent-15", `rgb(${triplet(acc)} / 0.15)`);
  r.setProperty("--accent-30", `rgb(${triplet(acc)} / 0.3)`);
  r.setProperty("--accent-60", `rgb(${triplet(acc)} / 0.6)`);
}
