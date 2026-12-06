// 食物库语义搜索：关键词无结果时，用查询向量与名称向量余弦相似兜底
import { database } from "../db";
import { aiEmbed } from "../toolbox";
import { getFoodsByIds, type FoodHit } from "./search";

const MIN_SCORE = 0.65;

// 向量池常驻内存（约 250MB）；行数变化时重载，重跑生成脚本后无需重启
let cache: { count: number; ids: string[]; dim: number; vecs: Float32Array } | null = null;

async function pool() {
  const [cnt] = await database().query<any[]>("SELECT COUNT(*) AS n FROM food_embeddings");
  const n = Number(cnt[0].n);
  if (cache && cache.count === n) return cache;
  if (!n) { cache = null; return null; }
  const [rows] = await database().query<any[]>("SELECT food_id, vec FROM food_embeddings");
  const dim = (rows[0].vec as Buffer).byteLength / 4;
  const vecs = new Float32Array(rows.length * dim);
  const ids: string[] = [];
  rows.forEach((r, i) => {
    const b = r.vec as Buffer;
    const v = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    let norm = 0;
    for (let j = 0; j < dim; j++) norm += v[j]! * v[j]!;
    norm = Math.sqrt(norm) || 1;
    for (let j = 0; j < dim; j++) vecs[i * dim + j] = v[j]! / norm;
    ids.push(r.food_id);
  });
  cache = { count: n, ids, dim, vecs };
  return cache;
}

export async function semanticSearchFoods(userId: number, q: string, limit = 8): Promise<FoodHit[]> {
  const p = await pool();
  if (!p) return [];
  const qv = (await aiEmbed(userId, [{ text: q }]))[0];
  if (!qv || qv.length !== p.dim) return [];
  let qn = 0;
  for (const x of qv) qn += x * x;
  qn = Math.sqrt(qn) || 1;
  const scored: Array<{ i: number; s: number }> = [];
  for (let i = 0; i < p.ids.length; i++) {
    let s = 0;
    for (let j = 0; j < p.dim; j++) s += p.vecs[i * p.dim + j]! * (qv[j]! / qn);
    if (s >= MIN_SCORE) scored.push({ i, s });
  }
  scored.sort((a, b) => b.s - a.s);
  return getFoodsByIds(scored.slice(0, limit).map((x) => p.ids[x.i]!));
}
