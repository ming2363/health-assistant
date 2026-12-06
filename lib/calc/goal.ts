const DAY = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const toUtc = (d: string) => {
  if (!ISO_DATE.test(d)) return Number.NaN;
  const [y, m, dd] = d.split("-").map(Number) as [number, number, number];
  const ms = Date.UTC(y, m - 1, dd);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== dd) return Number.NaN;
  return ms;
};

const fmt = (ms: number) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : "");

export function goalProgress(g: { startDate: string; startWeight: number; targetWeight: number; planDays: number }, currentWeight: number, today: string) {
  const startMs = toUtc(g.startDate);
  const todayMs = toUtc(today);
  const days = Number.isFinite(g.planDays) ? Math.min(3650, Math.max(0, Math.round(g.planDays))) : 0;
  const passedDays = Number.isFinite(startMs) && Number.isFinite(todayMs) ? Math.round((todayMs - startMs) / DAY) : 0;
  const remainingDays = Math.max(0, days - passedDays);
  const startW = Number.isFinite(g.startWeight) ? g.startWeight : currentWeight;
  const targetW = Number.isFinite(g.targetWeight) ? g.targetWeight : currentWeight;
  const lostKg = Math.max(0, Math.round((startW - currentWeight) * 10) / 10);
  const total = Math.max(0.1, startW - targetW);
  const percent = Math.min(100, Math.round((lostKg / total) * 100));
  const endDate = Number.isFinite(startMs) ? fmt(startMs + days * DAY) : "";
  return { passedDays, remainingDays, lostKg, percent, endDate };
}
