import { z } from "zod";
import { aiChat, aiChatStream, aiEmbed, aiModels } from "../toolbox";
import { HttpError } from "../errors";
import { imageDataUrl } from "../storage";
import { embeddingPool, getDish, listDishes, MATCH_MIN_SCORE, MATCH_TOP_K, type Dish } from "../repo/dishes";
import { markMeal } from "../repo/meals";
import { cnPortions, mergePortions } from "../foods/portions";
import { getFoodsByIds, searchFoods, type FoodHit } from "../foods/search";
import { mapIngredient } from "../foods/ingredient-map";
import { parseSse } from "../ask/sse";
import { topMatches } from "./cosine";
import { applyChoices, type Candidates, type DraftItem, type Resolved } from "./choose";
import { fixGrams, fixPer100 } from "./fix";
import { EMPTY_RETRY_PROMPT, FIX_JSON_PROMPT, MARK, R2_PROMPT, SEARCH_PROMPT, r1User } from "./prompts";
import { createSplitter } from "./split";

export type RecognizeEvent =
  | { type: "stage"; key: "look" | "match" | "calc"; state: "start" | "done"; ms?: number }
  | { type: "thought"; text: string; reset?: true }
  | { type: "items"; items: Resolved[] }
  | { type: "matches"; refs: Array<{ index: number; label: string }> }
  | { type: "done"; status: "pending_confirm" | "failed"; failReason?: "UNAVAILABLE" | "BUDGET" };

export type RecognizeLog = { thought: string; items: Resolved[]; refs: Array<{ index: number; label: string }>; model: string; stagesMs: Record<"look" | "match" | "calc", number> };
type Emit = (e: RecognizeEvent) => void;
type Msg = { role: string; content: unknown };

const Item = z.object({
  name: z.string().trim().min(1).max(64), nameEn: z.string().trim().max(64).optional(), kind: z.enum(["food", "dish"]).default("food"),
  grams: z.number().optional(), gramsBasis: z.string().max(64).optional(),
  ingredients: z.array(z.object({ name: z.string().trim().min(1).max(64), nameEn: z.string().max(64).optional(), grams: z.number().optional() })).default([]),
  kcalPer100g: z.number().optional(), proteinPer100g: z.number().optional(), carbPer100g: z.number().optional(), fatPer100g: z.number().optional(),
  confidence: z.number().min(0).max(1).optional(), dishId: z.number().int().nullable().optional(),
});
const Round1 = z.object({ items: z.array(Item) });
const safeJson = (s: string): unknown => { try { return JSON.parse(s.trim() || "null"); } catch { return null; } };

const NAME_MAX = 32;
// 第 1 轮清单落地：数值只修正不判失败；命中我的菜品的直接用库里营养
function toItems(raw: unknown, known: Dish[]): DraftItem[] | null {
  const p = Round1.safeParse(raw);
  if (!p.success) return null;
  return p.data.items.map((i) => {
    const d = i.dishId != null ? known.find((k) => k.id === i.dishId) : undefined;
    const portions = mergePortions(null, i.name);
    const grams = fixGrams(i.grams, portions);
    const base = { name: i.name.slice(0, NAME_MAX), nameEn: i.nameEn ?? null, kind: i.kind, grams, gramsBasis: i.gramsBasis?.slice(0, 64) ?? null, confidence: i.confidence ?? 0.5, ingredients: [], portions };
    if (d) return { ...base, name: d.name, source: "dish", dishId: d.id, foodId: null, basis: "dish", basisLabel: "我的菜品", kcalPer100g: d.kcalPer100g, proteinPer100g: d.proteinPer100g, carbPer100g: d.carbPer100g, fatPer100g: d.fatPer100g, portions: [{ label: "一份", grams: d.portionGrams }] } as DraftItem;
    const per = fixPer100({ kcal: i.kcalPer100g, protein: i.proteinPer100g, carb: i.carbPer100g, fat: i.fatPer100g }, "model");
    return { ...base, ingredients: i.ingredients.map((g) => ({ name: g.name.slice(0, NAME_MAX), nameEn: g.nameEn, grams: fixGrams(g.grams, cnPortions(g.name)) })), source: "ai", dishId: null, foodId: null, basis: "model", basisLabel: "估算", kcalPer100g: per.kcal, proteinPer100g: per.protein, carbPer100g: per.carb, fatPer100g: per.fat } as DraftItem;
  });
}

// 流式读一轮：观察文字实时发出，返回完整观察文字与 JSON 文本
async function streamOnce(userId: number, purpose: "text" | "vision", model: string | undefined, messages: Msg[], emit: Emit) {
  const { stream, model: used } = await aiChatStream(userId, { purpose, model, messages, maxTokens: 1500, extra: { enable_thinking: false } });
  const sp = createSplitter();
  for await (const d of parseSse(stream)) { const t = d.content ? sp.push(d.content) : ""; if (t) emit({ type: "thought", text: t }); }
  return { ...sp.end(), model: used };
}

export async function runRecognition(userId: number, mealId: number, input: { photos: string[]; text: string | null; model?: string }, emit: Emit): Promise<void> {
  const purpose = input.photos.length ? "vision" : "text";
  const stagesMs: RecognizeLog["stagesMs"] = { look: 0, match: 0, calc: 0 };
  try {
    // 看图：候选菜品沿用向量召回，没有向量时按使用次数取前 30 道
    emit({ type: "stage", key: "look", state: "start" });
    const t0 = Date.now();
    let embedding: number[] | null = null;
    let known: Dish[] = [];
    const all = await listDishes(userId);
    if (input.photos.length) {
      const photo = await imageDataUrl(userId, input.photos[0]!);
      embedding = (await aiEmbed(userId, [{ image: photo }]).catch(() => [null]))[0] ?? null;
      if (embedding) {
        for (const m of topMatches(embedding, await embeddingPool(userId), MATCH_TOP_K, MATCH_MIN_SCORE)) { const d = await getDish(userId, m.dishId); if (d) known.push(d); }
      } else known = all.slice(0, 30);
    } else known = all.slice(0, 30);
    const head = r1User({ known, text: input.text, photoCount: input.photos.length });
    const content: unknown[] = [{ type: "text", text: head }];
    for (const [i, p] of input.photos.entries()) content.push({ type: "text", text: `第 ${i + 1} 张照片：` }, { type: "image_url", image_url: { url: await imageDataUrl(userId, p) } });
    // 只有向量命中的候选才附参考图；按菜名列出的不附
    if (embedding) for (const d of known) if (d.images[0]) content.push({ type: "text", text: `参考图：${d.id}: ${d.name}` }, { type: "image_url", image_url: { url: await imageDataUrl(userId, d.images[0].path) } });
    const messages: Msg[] = [{ role: "user", content }];

    // 最多试 3 个模型：非法 JSON 先修一次，清单为空再要一次，都不行换下一个
    let model = input.model;
    // tried：实际用过的模型名；attempted：请求时指定的模型（首次不指定时默认模型也算试过）
    const tried = new Set<string>();
    const attempted = new Set<string>(model ? [model] : [""]);
    let look: { thought: string; json: string; model: string; items: DraftItem[]; messages: Msg[] } | null = null;
    let last: unknown;
    for (let n = 0; n < 3 && !look; n++) {
      attempted.add(model ?? "");
      try {
        // 换模型重做时观察文字重新开始，先让前端清空上一段
        if (n > 0) emit({ type: "thought", text: "", reset: true });
        const out = await streamOnce(userId, purpose, model, messages, emit);
        tried.add(out.model);
        let items = toItems(safeJson(out.json), known);
        if (!items) {
          const fix = await aiChat(userId, { purpose, model: out.model, messages: [...messages, { role: "assistant", content: out.json || out.thought }, { role: "user", content: FIX_JSON_PROMPT }], responseFormat: "json", maxTokens: 1500 }).catch(() => null);
          if (fix) { items = toItems(safeJson(fix.content), known); if (items) out.json = fix.content; }
        }
        if (items && !items.length) {
          // 清单为空再要一次：这也是一段新的观察
          emit({ type: "thought", text: "", reset: true });
          const again = await streamOnce(userId, purpose, out.model, [...messages, { role: "assistant", content: out.thought }, { role: "user", content: EMPTY_RETRY_PROMPT }], emit).catch(() => null);
          if (again) { const items2 = toItems(safeJson(again.json), known); if (items2?.length) { out.thought = again.thought; out.json = again.json; items = items2; } }
        }
        if (items?.length) look = { thought: out.thought, json: out.json, model: out.model, items, messages: [...messages, { role: "assistant", content: `${out.thought}\n${MARK}\n${out.json}` }] };
      } catch (e) {
        if (e instanceof HttpError && e.status === 429) throw e;
        last = e;
      }
      const list = await aiModels(purpose, userId);
      if (n === 0 && !model) { const d = list.find((m) => m.isDefault); if (d) attempted.add(d.model); }
      const next = list.find((m) => !tried.has(m.model) && !attempted.has(m.model));
      if (!next) break;
      model = next.model;
    }
    if (!look) throw last ?? new HttpError(502, "AI_UNAVAILABLE");
    stagesMs.look = Date.now() - t0;
    let items: Resolved[] = look.items.map((i) => ({ ...i, pendingSearch: false }));
    emit({ type: "items", items });
    emit({ type: "stage", key: "look", state: "done", ms: stagesMs.look });

    // 查食物库：每项中英文名各检索取前 6，配料各取前 3，同时查我的菜品同名或包含的
    emit({ type: "stage", key: "match", state: "start" });
    const t1 = Date.now();
    const find = async (q: string | null | undefined, preferDish: boolean, n: number, ingredient = false) => { if (!q) return []; try { return await searchFoods(q, { limit: n, preferDish, ...(ingredient ? { ingredient: true } : {}) }); } catch { return []; } };
    const uniq = (list: FoodHit[]) => [...new Map(list.map((f) => [f.id, f])).values()];
    const cands: Candidates[] = await Promise.all(look.items.map(async (it) => {
      const preferDish = it.kind === "dish";
      const foods = uniq([...await find(it.name, preferDish, 6), ...await find(it.nameEn, preferDish, 6)]).slice(0, 6);
      // 配料候选：对照表命中的条目放最前面（「青椒」→「辣椒（青、尖）」这类名字对不上的靠它），再接中英文名的检索结果
      const ingredientFoods = uniq((await Promise.all(it.ingredients.map(async (g) => {
        const mapped = mapIngredient(g.name);
        const known = mapped ? await getFoodsByIds([mapped]).catch(() => []) : [];
        return uniq([...known, ...await find(g.name, false, 3, true), ...await find(g.nameEn, false, 3, true)]).slice(0, 3);
      }))).flat());
      const dishes = all.filter((d) => d.name.includes(it.name) || it.name.includes(d.name));
      return { foods, ingredientFoods, dishes };
    }));
    const refs = cands.flatMap((c, i) => c.dishes[0] ? [{ index: i, label: `${c.dishes[0]!.name} · 我的菜品` }] : c.foods[0] ? [{ index: i, label: `${c.foods[0]!.nameZh} · ${c.foods[0]!.sourceLabel}` }] : []);
    emit({ type: "matches", refs });
    stagesMs.match = Date.now() - t1;
    emit({ type: "stage", key: "match", state: "done", ms: stagesMs.match });

    // 算营养：第 2 轮选择；出任何错都跳过，用第 1 轮的值
    emit({ type: "stage", key: "calc", state: "start" });
    const t2 = Date.now();
    try {
      const per = (f: FoodHit) => `热量 ${f.kcal} 蛋白 ${f.protein} 碳水 ${f.carb} 脂肪 ${f.fat}`;
      const candText = look.items.map((it, i) => {
        const c = cands[i]!;
        const lines = [`食物 ${i}「${it.name}」：`];
        for (const f of c.foods) lines.push(`  ${f.id}｜${f.nameZh}｜${f.sourceLabel}｜每 100 克 ${per(f)}｜份量：${f.portions.slice(0, 2).map((p) => `${p.label} ${p.grams} 克`).join("、") || "无"}`);
        for (const d of c.dishes) lines.push(`  我的菜品 ${d.id}｜${d.name}｜每 100 克 热量 ${d.kcalPer100g} 蛋白 ${d.proteinPer100g} 碳水 ${d.carbPer100g} 脂肪 ${d.fatPer100g}｜一份 ${d.portionGrams} 克`);
        if (c.ingredientFoods.length) {
          lines.push("  配料候选：");
          for (const f of c.ingredientFoods) lines.push(`    ${f.id}｜${f.nameZh}｜${f.sourceLabel}｜每 100 克 ${per(f)}`);
        }
        return lines.join("\n");
      }).join("\n\n");
      const out = await aiChat(userId, { purpose, model: look.model || undefined, messages: [...look.messages, { role: "user", content: `${candText}\n\n${R2_PROMPT}` }], responseFormat: "json", maxTokens: 800 });
      const resolved = applyChoices(look.items, cands, safeJson(out.content));
      // 需要联网的项：直接请求 search（百宝箱网关未单配 search 时自动复用 text 模型并挂载 web_search 工具），失败退回 model
      const pending = resolved.filter((r) => r.pendingSearch);
      if (pending.length) {
        await Promise.all(pending.slice(0, 3).map(async (it) => {
          try {
            const r = await aiChat(userId, { purpose: "search", messages: [{ role: "user", content: `${SEARCH_PROMPT}\n\n食物：${it.name}` }], responseFormat: "json", maxTokens: 512 });
            const j = safeJson(r.content) as any;
            if (j && typeof j.kcalPer100g === "number") {
              const idx = resolved.indexOf(it);
              // 搜索结果按每 100 克字段名回写，不能把 kcal / protein 等平铺到条目上
              const w = fixPer100({ kcal: j.kcalPer100g, protein: j.proteinPer100g, carb: j.carbPer100g, fat: j.fatPer100g }, "web");
              resolved[idx] = { ...it, kcalPer100g: w.kcal, proteinPer100g: w.protein, carbPer100g: w.carb, fatPer100g: w.fat, basis: "web", basisLabel: "联网查询", pendingSearch: false };
            }
          } catch { /* 查不到退回估算 */ }
        }));
      }
      items = resolved.map((r) => ({ ...r, pendingSearch: false }));
    } catch { /* 第 2 轮出错：用第 1 轮的值 */ }
    stagesMs.calc = Date.now() - t2;
    emit({ type: "items", items });
    emit({ type: "stage", key: "calc", state: "done", ms: stagesMs.calc });
    await markMeal(userId, mealId, "pending_confirm", null, embedding, { thought: look.thought, items, refs, model: look.model, stagesMs } satisfies RecognizeLog);
    emit({ type: "done", status: "pending_confirm" });
  } catch (e) {
    const budget = e instanceof HttpError && e.status === 429;
    await markMeal(userId, mealId, "failed", budget ? "BUDGET" : "UNAVAILABLE");
    emit({ type: "done", status: "failed", failReason: budget ? "BUDGET" : "UNAVAILABLE" });
  }
}
