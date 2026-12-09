import { Callout, dateTicks } from "./LineChart";

// 按日期定位的柱状图：超过 62 天按月聚合展示（调用方先聚合好，date 传月初）
const DAY = 86400000;
const t = (date: string) => +new Date(`${date}T00:00:00`);
const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];

export function BarChart({ bars, from, to, line, height = 170, color = "var(--teal)", unit = "", fmt = (v: number) => String(Math.round(v)), weekday = false, selected, onSelect, onOpen }: { bars: Array<{ date: string; y: number }>; from: string; to: string; line?: number; height?: number; color?: string; unit?: string; fmt?: (v: number) => string; weekday?: boolean; selected?: string | null; onSelect?: (date: string | null) => void; onOpen?: (date: string) => void }) {
  const W = 600, H = height, PL = 40, PR = 14, PT = 18, PB = 26;
  if (!bars.length) return <div className="muted" style={{ padding: 24, textAlign: "center" }}>还没有数据</div>;
  const t0 = t(from), t1 = t(to);
  const days = Math.round((t1 - t0) / DAY) + 1;
  const monthly = days > 62;
  const d0 = new Date(t0);
  const slots = monthly ? (new Date(t1).getFullYear() - d0.getFullYear()) * 12 + new Date(t1).getMonth() - d0.getMonth() + 1 : days;
  const idx = (date: string) => { const d = new Date(t(date)); return monthly ? (d.getFullYear() - d0.getFullYear()) * 12 + d.getMonth() - d0.getMonth() : Math.round((t(date) - t0) / DAY); };
  const top = Math.max(...bars.map((b) => b.y), line ?? 0) * 1.1 || 1;
  const sy = (y: number) => H - PB - ((H - PT - PB) * y) / top;
  const bw = (W - PL - PR) / slots;
  const ticks = monthly
    ? Array.from({ length: slots }, (_, i) => ({ x: PL + (i + 0.5) * bw, label: `${((d0.getMonth() + i) % 12) + 1}月` }))
    : dateTicks(from, to).map((k) => ({ x: PL + (idx(k.date) + 0.5) * bw, label: weekday ? `周${WEEKDAY[new Date(t(k.date)).getDay()]}` : k.label }));
  const dataMax = Math.max(...bars.map((b) => b.y), line ?? 0);
  const sel = selected ? bars.find((b) => b.date === selected) : undefined;
  const selLabel = sel ? (monthly ? `${Number(sel.date.slice(5, 7))}月 · ${fmt(sel.y)}${unit}` : `${Number(sel.date.slice(5, 7))}/${Number(sel.date.slice(8, 10))} · ${fmt(sel.y)}${unit}`) : "";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img" onClick={() => onSelect?.(null)}>
      {[dataMax, dataMax / 2].map((g, i) => <g key={i}><line x1={PL} x2={W - PR} y1={sy(g)} y2={sy(g)} stroke="var(--sep)" strokeWidth={0.6} /><text x={PL - 6} y={sy(g) + 3.5} textAnchor="end" fontSize="10" fill="var(--label2)">{fmt(g)}</text></g>)}
      <line x1={PL} x2={W - PR} y1={H - PB} y2={H - PB} stroke="var(--sep)" strokeWidth={0.6} />
      {ticks.map((k, i) => <text key={i} x={k.x} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--label2)">{k.label}</text>)}
      {bars.map((b, i) => { const x = PL + idx(b.date) * bw; return <rect key={i} x={x + bw * 0.18} y={sy(b.y)} width={Math.min(bw * 0.64, 46)} height={H - PB - sy(b.y)} rx={4} fill={i === bars.length - 1 || b.date === selected ? color : `color-mix(in srgb, ${color} 35%, white)`}><title>{`${b.date.slice(0, monthly ? 7 : 10)} ${fmt(b.y)}${unit}`}</title></rect>; })}
      {bars.length <= 8 && bw >= 34 && bars.filter((b) => b.date !== selected).map((b, i) => <text key={i} x={PL + (idx(b.date) + 0.5) * bw} y={sy(b.y) - 5} textAnchor="middle" fontSize="9.5" fontWeight={600} fill="var(--label)">{fmt(b.y)}</text>)}
      {line != null && <><line x1={PL} x2={W - PR} y1={sy(line)} y2={sy(line)} stroke="var(--brand)" strokeDasharray="4 4" /><text x={W - PR} y={sy(line) - 4} textAnchor="end" fontSize="10" fill="var(--brand)">{fmt(line)}{unit}</text></>}
      {onSelect && bars.map((b, i) => <rect key={`h${i}`} x={PL + idx(b.date) * bw} y={PT} width={bw} height={H - PT - PB} fill="transparent" style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); onSelect(selected === b.date ? null : b.date); }} />)}
      {sel && <Callout cx={PL + (idx(sel.date) + 0.5) * bw} top={sy(sel.y)} label={selLabel} hasOpen={!!onOpen && !monthly} onOpen={onOpen && !monthly ? () => onOpen(sel.date) : undefined} W={W} />}
    </svg>
  );
}
