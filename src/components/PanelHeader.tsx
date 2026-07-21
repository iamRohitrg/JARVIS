/** Shared module header — consistent hierarchy across every panel. */
export default function PanelHeader({
  icon,
  title,
  subtitle,
}: {
  icon: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="px-5 pt-5 pb-3 shrink-0">
      <div className="flex items-center gap-3">
        <span
          className="w-8 h-8 rounded-xl glass-inset flex items-center justify-center text-sm"
          style={{ color: "var(--accent)" }}
        >
          {icon}
        </span>
        <div>
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.3em] text-jarvis-text">
            {title}
          </h2>
          {subtitle && <p className="text-[11px] text-jarvis-muted mt-0.5">{subtitle}</p>}
        </div>
      </div>
      <div className="neon-line mt-3" />
    </div>
  );
}
