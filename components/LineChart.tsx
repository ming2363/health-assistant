// 体重等折线图：自动 Y 轴范围，可画目标虚线；点按显示数值由父组件用 title 提示
export function LineChart({ points, target, height = 180, color = "var(--purple)" }: { points: Array<{ x: string; y: number }>; target?: number; height?: number; color?: string }) {
  const W = 600, H = height, P = 28;
  if (!points.length) return <div className="muted" style={{ padding: 24, textAlign: "center" }}>还没有数据</div>;
  const ys = points.map((p) => p.y).concat(target != null ? [target] : []);
  const min = Math.floor(Math.min(...ys) - 1), max = Math.ceil(Math.max(...ys) + 1);
  const sx = (i: number) => P + (points.length === 1 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (points.length - 1));
  const sy = (y: number) => H - P - ((y - min) / (max - min || 1)) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? "L" : "M"}${sx(i)},${sy(p.y)}`).join("");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img">
      {target != null && <><line x1={P} x2={W - P} y1={sy(target)} y2={sy(target)} stroke="var(--green)" strokeDasharray="4 4" /><text x={W - P} y={sy(target) - 4} textAnchor="end" fontSize="11" fill="var(--green)">目标 {target}</text></>}
      <path d={`${d}L${sx(points.length - 1)},${H - P}L${sx(0)},${H - P}Z`} fill={color} opacity={0.08} />
      <path d={d} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => <circle key={i} cx={sx(i)} cy={sy(p.y)} r={i === points.length - 1 ? 5 : 3} fill={color}><title>{`${p.x} ${p.y}`}</title></circle>)}
      <text x={P} y={H - 8} fontSize="11" fill="var(--label2)">{points[0]!.x.slice(5)}</text>
      <text x={W - P} y={H - 8} fontSize="11" fill="var(--label2)" textAnchor="end">{points.at(-1)!.x.slice(5)}</text>
    </svg>
  );
}
