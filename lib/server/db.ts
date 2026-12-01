import mysql from "mysql2";
import type { Pool } from "mysql2/promise";
import { env } from "./env";

let pool: Pool | null = null;

// 全局连接池；会话时区固定 +08:00，按北京时间计日
export function database(): Pool {
  if (pool) return pool;
  const e = env();
  const p = mysql.createPool({
    host: e.MYSQL_HOST, port: e.MYSQL_PORT, user: e.MYSQL_USER, password: e.MYSQL_PASSWORD,
    database: e.MYSQL_DATABASE, connectionLimit: 5, charset: "utf8mb4", timezone: "+08:00",
    enableKeepAlive: true, decimalNumbers: true,
  });
  p.on("connection", (c) => c.query("SET time_zone = '+08:00'"));
  pool = p.promise();
  return pool;
}
