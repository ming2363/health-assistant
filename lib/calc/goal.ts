const DAY = 86_400_000;
const toUtc = (d: string) => { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return Date.UTC(y, m - 1, dd); };
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function goalProgress(g: { startDate: string; startWeight: number; targetWeight: number; planDays: number }, currentWeight: number, today: string) {
  const passedDays = Math.round((toUtc(today) - toUtc(g.startDate)) / DAY);
  const remainingDays = Math.max(0, g.planDays - passedDays);
  const lostKg = Math.max(0, Math.round((g.startWeight - currentWeight) * 10) / 10);
  const total = Math.max(0.1, g.startWeight - g.targetWeight);
  const percent = Math.min(100, Math.round((lostKg / total) * 100));
  return { passedDays, remainingDays, lostKg, percent, endDate: fmt(toUtc(g.startDate) + g.planDays * DAY) };
}
