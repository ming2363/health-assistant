// 把 foodlib/foods.jsonl 整表导入 foods 表；重复执行结果一样
import fs from "node:fs";
import readline from "node:readline";
import mysql from "mysql2/promise";

const conn = await mysql.createConnection({
  host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
});
await conn.beginTransaction();
try {
  await conn.query("DELETE FROM foods");
  const rl = readline.createInterface({ input: fs.createReadStream("foodlib/foods.jsonl", "utf8") });
  let batch = [], total = 0;
  const flush = async () => {
    if (!batch.length) return;
    await conn.query("INSERT INTO foods (id, source, code, name, name_zh, name_en, aliases, category, kind, kcal, protein, fat, carb, fiber, sodium, edible_pct, portions, recipe, search_text) VALUES ?", [batch]);
    total += batch.length;
    batch = [];
  };
  for await (const line of rl) {
    if (!line.trim()) continue;
    const o = JSON.parse(line);
    // search_text：名称、中文名、英文名、别名去重后用空格连接
    const search = [...new Set([o.name, o.nameZh, o.nameEn, ...(o.aliases ?? [])].filter(Boolean))].join(" ");
    batch.push([o.id, o.source, o.code, o.name, o.nameZh ?? null, o.nameEn ?? null, o.aliases?.length ? JSON.stringify(o.aliases) : null, o.category ?? null, o.kind,
      o.kcal, o.protein, o.fat, o.carb, o.fiber ?? null, o.sodium ?? null, o.ediblePct ?? null,
      o.portions?.length ? JSON.stringify(o.portions) : null, o.recipe ? JSON.stringify(o.recipe) : null, search]);
    if (batch.length >= 500) await flush();
  }
  await flush();
  await conn.commit();
  console.log(`已导入 ${total} 条`);
} catch (e) {
  await conn.rollback();
  throw e;
} finally {
  await conn.end();
}
