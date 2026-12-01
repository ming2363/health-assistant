export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { dot += a[i]! * b[i]!; na += a[i]! ** 2; nb += b[i]! ** 2; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// 个人菜品库规模小（几百道），内存暴力计算即可
export function topMatches(query: number[], pool: Array<{ dishId: number; vector: number[] }>, k: number, min: number) {
  const best = new Map<number, number>();
  for (const p of pool) {
    const s = cosine(query, p.vector);
    if (s >= min && s > (best.get(p.dishId) ?? -1)) best.set(p.dishId, s);
  }
  return [...best.entries()].map(([dishId, score]) => ({ dishId, score })).sort((a, b) => b.score - a.score).slice(0, k);
}
