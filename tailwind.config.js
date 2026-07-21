/** @type {import('tailwindcss').Config} */
// The entire palette is driven by CSS variables so themes recolor everything —
// glass, borders, glow, text — without touching component code.
const acc = (v) => `rgb(var(${v}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        cyan: {
          100: acc("--accent-light-rgb"),
          200: acc("--accent-light-rgb"),
          300: acc("--accent-light-rgb"),
          400: acc("--accent-rgb"),
          500: acc("--accent-rgb"),
          600: acc("--accent-dark-rgb"),
          700: acc("--accent-dark-rgb"),
          800: acc("--accent-dark-rgb"),
          900: acc("--accent-dark-rgb"),
          950: acc("--accent-dark-rgb"),
        },
        jarvis: {
          bg: "var(--bg)",
          panel: "rgba(10, 18, 32, 0.55)",
          border: "rgb(var(--accent-rgb) / 0.18)",
          cyan: acc("--accent-rgb"),
          blue: acc("--accent2-rgb"),
          glow: acc("--accent-light-rgb"),
          dim: acc("--accent-light-rgb"),
          text: "#e6f2fa",
          muted: "#64798c",
        },
      },
      fontFamily: {
        display: ["'SF Pro Display'", "-apple-system", "Inter", "sans-serif"],
        mono: ["'SF Mono'", "'JetBrains Mono'", "monospace"],
      },
      boxShadow: {
        glow: "0 0 24px rgb(var(--accent-rgb) / 0.25)",
        "glow-lg": "0 0 60px rgb(var(--accent-rgb) / 0.35)",
        panel: "0 8px 32px rgba(0, 0, 0, 0.45)",
      },
      animation: {
        "pulse-slow": "pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        shimmer: "shimmer 2.5s linear infinite",
        "fade-up": "fadeUp 0.5s cubic-bezier(0.16, 1, 0.3, 1)",
      },
      keyframes: {
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        fadeUp: {
          "0%": { opacity: "0", transform: "translateY(14px) scale(0.98)" },
          "60%": { transform: "translateY(-2px) scale(1.003)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
      },
    },
  },
  plugins: [],
};
