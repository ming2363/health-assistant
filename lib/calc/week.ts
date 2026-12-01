const toUtc = (d: string) => { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return Date.UTC(y, m - 1, dd); };
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function weekStart(date: string): string {
  const t = toUtc(date);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // 周一=0
  return fmt(t - dow * 86_400_000);
}

export function weekDays(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => fmt(toUtc(start) + i * 86_400_000));
}
