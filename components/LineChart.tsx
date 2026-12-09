// 按日期定位的时间轴折线图：Y 轴刻度 + X 轴日期刻度，点少时直接标数值
const DAY = 86400000;
const t = (date: string) => +new Date(`${date}T00:00:00`);
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

// 点按数值气泡：深色底 + 日期数值 + 「详情」入口；宽度按中英文字宽估算
export function calloutWidth(label: string, hasOpen: boolean) {
  const cjk = (label.match(/[一-鿿]/g) ?? []).length;
  return Math.ceil(cjk * 11 + (label.length - cjk) * 6.4) + 20 + (hasOpen ? 36 : 0);
}

export function Callout({ cx, top, label, hasOpen, onOpen, W }: { cx: number; top: number; label: string; hasOpen: boolean; onOpen?: () => void; W: number }) {
  const w = calloutWidth(label, hasOpen), h = 26;
  const x = Math.min(Math.max(cx - w / 2, 4), W - w - 4);
  const y = top - h - 10 < 2 ? top + 12 : top - h - 10;
  return (
    <g onClick={(e) => { e.stopPropagation(); onOpen?.(); }} style={{ cursor: onOpen ? "pointer" : "default" }}>
      <rect x={x} y={y} width={w} height={h} rx={8} fill="var(--label)" opacity={0.92} />
      <text x={x + 10} y={y + 17.5} fontSize={11} fontWeight={600} fill="#fff">{label}</text>
      {hasOpen && <text x={x + w - 30} y={y + 17.5} fontSize={11} fill="#fff">详情›</text>}
    </g>
  );
}

// X 轴刻度：≤7 天逐日、≤31 天取 6 个、更长逐月
export function dateTicks(from: string, to: string): Array<{ date: string; label: string }> {
  const t0 = t(from), t1 = t(to), days = Math.round((t1 - t0) / DAY) + 1;
  const out: Array<{ date: string; label: string }> = [];
  const iso = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  if (days <= 7) { for (let i = 0; i < days; i++) { const s = iso(t0 + i * DAY); out.push({ date: s, label: md(s) }); } }
  else if (days <= 31) { for (let i = 0; i < 6; i++) { const s = iso(t0 + Math.round((i * (days - 1)) / 5) * DAY); out.push({ date: s, label: md(s) }); } }
  else { const d = new Date(t0); d.setDate(1); if (+d < t0) d.setMonth(d.getMonth() + 1); while (+d <= t1) { out.push({ date: iso(+d), label: `${d.getMonth() + 1}月` }); d.setMonth(d.getMonth() + 1); } }
  return out;
}

export function LineChart({ points, from, to, target, height = 190, color = "var(--purple)", unit = "", selected, onSelect, onOpen }: { points: Array<{ date: string; y: number }>; from: string; to: string; target?: number; height?: number; color?: string; unit?: string; selected?: string | null; onSelect?: (date: string | null) => void; onOpen?: (date: string) => void }) {
  const W = 600, H = height, PL = 40, PR = 14, PT = 18, PB = 26;
  if (!points.length) return <div className="muted" style={{ padding: 24, textAlign: "center" }}>还没有数据</div>;
  const t0 = t(from), span = Math.max(t(to) - t0, DAY);
  const ys = points.map((p) => p.y).concat(target != null ? [target] : []);
  const min = Math.floor(Math.min(...ys) - 1), max = Math.ceil(Math.max(...ys) + 1);
  const sx = (date: string) => PL + ((t(date) - t0) / span) * (W - PL - PR);
  const sy = (y: number) => H - PB - ((y - min) / (max - min || 1)) * (H - PT - PB);
  const d = points.map((p, i) => `${i ? "L" : "M"}${sx(p.date)},${sy(p.y)}`).join("");
  const grid = [min, (min + max) / 2, max];
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  // 点太密时不标数值，避免月/年视图里挤成一团
  const gap = points.length > 1 ? (sx(points.at(-1)!.date) - sx(points[0]!.date)) / (points.length - 1) : Infinity;
  const showValues = points.length <= 8 && gap >= 30;
  const sel = selected ? points.find((p) => p.date === selected) : undefined;
  const hitW = Math.max(24, Math.min(gap, 60));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img" onClick={() => onSelect?.(null)}>
      {grid.map((g) => <g key={g}><line x1={PL} x2={W - PR} y1={sy(g)} y2={sy(g)} stroke="var(--sep)" strokeWidth={0.6} /><text x={PL - 6} y={sy(g) + 3.5} textAnchor="end" fontSize="10" fill="var(--label2)">{fmt(Math.round(g * 10) / 10)}</text></g>)}
      {dateTicks(from, to).map((k) => <text key={k.date} x={sx(k.date)} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--label2)">{k.label}</text>)}
      {target != null && <><line x1={PL} x2={W - PR} y1={sy(target)} y2={sy(target)} stroke="var(--green)" strokeDasharray="4 4" /><text x={W - PR} y={sy(target) - 4} textAnchor="end" fontSize="11" fill="var(--green)">目标 {target}</text></>}
      <path d={`${d}L${sx(points.at(-1)!.date)},${H - PB}L${sx(points[0]!.date)},${H - PB}Z`} fill={color} opacity={0.08} />
      <path d={d} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => <circle key={i} cx={sx(p.date)} cy={sy(p.y)} r={p.date === selected ? 6 : i === points.length - 1 ? 5 : 3} fill={color}><title>{`${md(p.date)} ${fmt(p.y)}${unit}`}</title></circle>)}
      {sel && <circle cx={sx(sel.date)} cy={sy(sel.y)} r={10} fill="none" stroke={color} opacity={0.35} strokeWidth={2} />}
      {showValues && points.filter((p) => p.date !== selected).map((p, i) => <text key={i} x={sx(p.date)} y={sy(p.y) - 8} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--label)">{fmt(p.y)}</text>)}
      {onSelect && points.map((p, i) => <rect key={`h${i}`} x={sx(p.date) - hitW / 2} y={PT} width={hitW} height={H - PT - PB} fill="transparent" style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); onSelect(selected === p.date ? null : p.date); }} />)}
      {sel && <Callout cx={sx(sel.date)} top={sy(sel.y)} label={`${md(sel.date)} · ${fmt(sel.y)}${unit}`} hasOpen={!!onOpen} onOpen={onOpen ? () => onOpen(sel.date) : undefined} W={W} />}
    </svg>
  );
}
