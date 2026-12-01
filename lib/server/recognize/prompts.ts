import portions from "@/foodlib/portions_cn.json";

export const MARK = "<<<JSON>>>";

// 常见份量参照：每条取第一个关键词和各份量，一行一条
export const PORTIONS_LINE = portions.items.map((it) => `${it.keywords[0]}：${it.portions.map((p) => `${p.label}约 ${p.grams} 克`).join("、")}`).join("\n");

export const R1_SYSTEM = `你是营养师。看照片或读文字，识别这一餐里的每种食物，按中国常见做法估算克数和每 100 克营养。
要求：
- 中文名用大陆通用叫法，外国菜用常见中文译名，同时给英文名 nameEn。
- 估克数先找参照物（饭碗口径约 11 厘米、平盘约 20–25 厘米、筷子约 24 厘米、手机、手掌），按熟重和可食部分估，扣掉骨头、壳、汤汁和吃剩的部分；炒、炸、红烧类要算进吸收的油。
- kind：dish 是做好的菜，必须给 ingredients（主要配料 + 烹调油，克数为熟重下的可食部分）；food 是单一食物或原料。
- 同时给出你估算的每 100 克营养（kcalPer100g、proteinPer100g、carbPer100g、fatPer100g），gramsBasis 写克数是怎么估的，confidence 0–1。
- 如果某种食物就是「我的菜品」里的某一道，填它的 dishId，否则 dishId 为 null。
- 看不清也要给出最可能的食物和克数，confidence 标低；不能返回空清单，不能回答无法识别。
先写 1–3 句观察（看到了什么、容器多大、用什么参照估的份量、是否吃剩），然后单独一行写 ${MARK}，再只输出 JSON：
{"items":[{"name":"菜名","nameEn":"English name","kind":"food|dish","grams":整数,"gramsBasis":"怎么估的","ingredients":[{"name":"配料","nameEn":"Ingredient","grams":整数}],"kcalPer100g":数字,"proteinPer100g":数字,"carbPer100g":数字,"fatPer100g":数字,"confidence":0.8,"dishId":null}]}`;

export function r1User(d: { known: Array<{ id: number; name: string }>; text: string | null; photoCount: number }): string {
  const lines = [R1_SYSTEM, "", "常见份量参照：", PORTIONS_LINE, "", `我的菜品：${d.known.length ? d.known.map((x) => `${x.id}: ${x.name}`).join("；") : "无"}`];
  if (d.photoCount > 1) lines.push("", `这是同一餐的 ${d.photoCount} 张照片，角度不同，不要重复计算。`);
  if (d.text) lines.push("", `用户补充：${d.text}`);
  return lines.join("\n");
}

export const R2_PROMPT = `请为每种食物选定数据来源。下面是每种食物在公共食物库和「我的菜品」里检索到的候选（编号、名称、来源、每 100 克四项营养、常见份量）。
规则：
- 成品菜在候选里有中式菜品库（cn_dish）的同名或同类菜时优先选它（use=food），没有才用 compose 按配料求和。
- use=food 填 foodId；use=compose 填 parts（每个配料的 foodId 和克数，foodId 必须取自该食物的配料候选）；use=dish 填 dishId；库里没有合适条目时 use=search；都用不上时 use=model。
- 每种食物必须给一个选择，index 与清单一致。只输出 JSON：
{"items":[{"index":0,"use":"food","foodId":"cn_fct6:012401x"},{"index":1,"use":"compose","parts":[{"foodId":"cn_fct6:043119","grams":140}]},{"index":2,"use":"dish","dishId":12},{"index":3,"use":"search"},{"index":4,"use":"model"}]}`;

export const FIX_JSON_PROMPT = `你上一次的输出不是合法 JSON。只输出修正后的 JSON，不要任何其他文字。`;

export const EMPTY_RETRY_PROMPT = `即使看不清，也必须给出最可能的食物和克数。先写观察，再单独一行写 ${MARK}，再输出 JSON 清单。`;

export const SEARCH_PROMPT = `联网查询这种食物每 100 克可食部分的热量、蛋白质、碳水、脂肪，优先取品牌官方或权威食物成分数据。只输出 JSON：{"kcalPer100g":数字,"proteinPer100g":数字,"carbPer100g":数字,"fatPer100g":数字,"source":"来源名"}`;
