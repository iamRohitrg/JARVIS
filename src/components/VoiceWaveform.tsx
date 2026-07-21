/** Animated voice waveform bars. */
export default function VoiceWaveform({ active, bars = 16 }: { active: boolean; bars?: number }) {
  return (
    <div className="flex items-center gap-[3px] h-6">
      {Array.from({ length: bars }).map((_, i) => (
        <div
          key={i}
          className="wave-bar"
          style={{
            height: "100%",
            animationDelay: `${(i * 0.07) % 0.9}s`,
            animationPlayState: active ? "running" : "paused",
            opacity: active ? 1 : 0.25,
          }}
        />
      ))}
    </div>
  );
}
