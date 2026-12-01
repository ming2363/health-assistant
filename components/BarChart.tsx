export function BarChart({ bars, line, height = 160, color = "var(--teal)" }: { bars: Array<{ x: string; y: number }>; line?: number; height?: number; color?: string }) {
  const W = 600, H = height, P = 24;
  if (!bars.length) return <div className="muted" style={{ padding: 24, textAlign: "center" }}>还没有数据</div>;
  const max = Math.max(...bars.map((b) => b.y), line ?? 0) * 1.1 || 1;
  const bw = (W - 2 * P) / bars.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img">
      {bars.map((b, i) => { const h = ((H - 2 * P) * b.y) / max; return <rect key={i} x={P + i * bw + bw * 0.18} y={H - P - h} width={bw * 0.64} height={h} rx={5} fill={i === bars.length - 1 ? color : `color-mix(in srgb, ${color} 35%, white)`}><title>{`${b.x} ${b.y}`}</title></rect>; })}
      {line != null && <line x1={P} x2={W - P} y1={H - P - ((H - 2 * P) * line) / max} y2={H - P - ((H - 2 * P) * line) / max} stroke="var(--brand)" strokeDasharray="4 4" />}
    </svg>
  );
}
