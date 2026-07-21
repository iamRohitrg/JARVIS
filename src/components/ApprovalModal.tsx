/**
 * Safety gate — shows exactly what JARVIS wants to do before it does it.
 * No automation executes without an explicit click on "Approve".
 */
import { useJarvis } from "@/store";

export default function ApprovalModal() {
  const plan = useJarvis((s) => s.pendingPlan);
  const { approvePlan, rejectPlan } = useJarvis();
  if (!plan) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="glass !border-amber-400/30 w-[440px] p-6 space-y-4 animate-fade-up">
        <div className="flex items-center gap-2.5">
          <span className="text-amber-400 text-lg">⚠</span>
          <h3 className="text-sm uppercase tracking-[0.25em] text-amber-200">
            Authorization required
          </h3>
        </div>
        <p className="text-sm text-jarvis-text/90">{plan.description}</p>
        <div className="glass-inset p-3">
          <div className="text-[10px] uppercase tracking-widest text-jarvis-muted mb-1">
            Exact command
          </div>
          <code className="block max-h-32 overflow-y-auto text-[11px] text-cyan-200/90 break-all selectable">
            {plan.preview}
          </code>
        </div>
        <div className="flex gap-3 justify-end">
          <button
            onClick={rejectPlan}
            className="px-5 py-2 rounded-xl glass-inset text-xs uppercase tracking-wider text-jarvis-muted hover:text-jarvis-text"
          >
            Deny
          </button>
          <button
            onClick={approvePlan}
            className="px-5 py-2 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-jarvis-cyan text-xs uppercase tracking-wider hover:bg-cyan-500/30 hover:shadow-glow"
          >
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}
