// 数据页指标对比：与上一条记录比涨跌；上一条正好是前一天时标「较昨日」，否则标具体日期
export type Delta = { arrow: "↑" | "↓" | "→"; text: string; label: string };

export function dayDelta(cur: number, prev: number | null | undefined, curDate: string, prevDate: string | null | undefined, digits = 1): Delta | null {
  if (prev == null || !prevDate) return null;
  const diff = Number((cur - prev).toFixed(digits));
  const yesterday = new Date(new Date(curDate + "T00:00:00Z").getTime() - 86400000).toISOString().slice(0, 10);
  const label = prevDate === yesterday ? "较昨日" : `较${Number(prevDate.slice(5, 7))}月${Number(prevDate.slice(8, 10))}日`;
  return {
    arrow: diff > 0 ? "↑" : diff < 0 ? "↓" : "→",
    text: Math.abs(diff).toLocaleString("zh-CN", { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    label,
  };
}
