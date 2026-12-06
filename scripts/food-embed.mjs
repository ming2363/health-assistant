// 为 foods 全库名称批量生成向量写入 food_embeddings；可断点续跑，--force 全量重做
// 在容器内运行：docker exec health-assistant node scripts/food-embed.mjs
import mysql from "mysql2/promise";

const conn = await mysql.createConnection({
  host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
});
const force = process.argv.includes("--force");
const [done] = force ? [[]] : await conn.query("SELECT food_id FROM food_embeddings");
const skip = new Set(done.map((r) => r.food_id));
const [foods] = await conn.query("SELECT id, name, name_zh FROM foods");
const todo = foods.filter((f) => !skip.has(f.id))
  .map((f) => ({ id: f.id, text: (f.name_zh || f.name).replace(/[［\]］，、/]/g, " ").replace(/\s+/g, " ").trim() }));
console.log(`待生成 ${todo.length} / ${foods.length}`);

const url = `${process.env.TOOLBOX_INTERNAL_URL}/api/internal/ai/embed`;
const headers = { "content-type": "application/json", "x-app-code": process.env.TOOLBOX_APP_CODE, "x-app-secret": process.env.TOOLBOX_APP_SECRET };
const userId = Number(process.env.FOOD_EMBED_USER_ID || 1);

async function embedBatch(batch) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ userId, inputs: batch.map((b) => ({ text: b.text })) }) }).catch(() => null);
    if (res?.ok) return (await res.json()).vectors;
    if (attempt >= 3) throw new Error(`HTTP ${res?.status ?? "network"}`);
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
}

const batches = [];
for (let i = 0; i < todo.length; i += 16) batches.push(todo.slice(i, i + 16));
let cursor = 0, ok = 0, fail = 0;
async function worker() {
  while (cursor < batches.length) {
    const b = batches[cursor++];
    try {
      const vecs = await embedBatch(b);
      await conn.query("INSERT INTO food_embeddings (food_id, vec) VALUES ? ON DUPLICATE KEY UPDATE vec = VALUES(vec)",
        [b.map((x, i) => [x.id, Buffer.from(new Float32Array(vecs[i]).buffer)])]);
      ok += b.length;
    } catch (e) {
      fail += b.length;
      console.error("批次失败", b[0].id, e.message);
    }
    if ((ok + fail) % 1600 < 16) console.log(`进度 ${ok + fail}/${todo.length}`);
  }
}
await Promise.all([worker(), worker(), worker()]);
console.log(`完成：成功 ${ok}，失败 ${fail}`);
await conn.end();
