// 按文件名顺序执行 db/migrations/*.sql，已执行的记录在 schema_migrations 表
import fs from "node:fs/promises";
import path from "node:path";
import mysql from "mysql2/promise";

const dir = path.resolve("db/migrations");
const conn = await mysql.createConnection({
  host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD,
  database: process.env.MYSQL_DATABASE, multipleStatements: true, timezone: "+08:00",
});
await conn.query("CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(128) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");
const [rows] = await conn.query("SELECT name FROM schema_migrations");
const done = new Set(rows.map((r) => r.name));
for (const file of (await fs.readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(file)) continue;
  await conn.query(await fs.readFile(path.join(dir, file), "utf8"));
  await conn.query("INSERT INTO schema_migrations (name) VALUES (?)", [file]);
  console.log(`已执行 ${file}`);
}
await conn.end();
