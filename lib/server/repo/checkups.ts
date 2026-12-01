import type { ResultSetHeader } from "mysql2";
import { database } from "../db";
import { mergePages, recognizePage, type CheckupItem } from "../checkup/recognize";

export async function createCheckup(userId: number, imagePaths: string[]): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO checkups (user_id, status) VALUES (?, 'recognizing')", [userId]);
  for (const [i, p] of imagePaths.entries()) await database().query("INSERT INTO checkup_pages (checkup_id, page_no, image_path) VALUES (?, ?, ?)", [r.insertId, i + 1, p]);
  return r.insertId;
}

export async function finishCheckup(userId: number, id: number, m: { reportDate: string | null; title: string; org: string; items: CheckupItem[] }) {
  await database().query("DELETE FROM checkup_items WHERE checkup_id = ?", [id]);
  for (const i of m.items) {
    await database().query("INSERT INTO checkup_items (checkup_id, category, name, value, unit, ref_range, flag) VALUES (?, ?, ?, ?, ?, ?, ?)", [id, i.category, i.name, i.value, i.unit, i.refRange, i.flag]);
  }
  await database().query("UPDATE checkups SET status = 'done', report_date = COALESCE(?, DATE(created_at)), title = ?, org = ? WHERE id = ? AND user_id = ?", [m.reportDate, m.title.slice(0, 32), m.org.slice(0, 64), id, userId]);
}

export async function failCheckup(userId: number, id: number) {
  await database().query("UPDATE checkups SET status = 'failed' WHERE id = ? AND user_id = ?", [id, userId]);
}

export async function pagesOf(userId: number, id: number): Promise<string[]> {
  const [rows] = await database().query<any[]>("SELECT p.image_path FROM checkup_pages p JOIN checkups c ON c.id = p.checkup_id WHERE c.id = ? AND c.user_id = ? ORDER BY p.page_no", [id, userId]);
  return rows.map((r) => r.image_path);
}

// 逐页识别，单页失败重试一次；后台执行，不阻塞上传请求
export async function processCheckup(userId: number, id: number, imagePaths: string[]) {
  try {
    const pages = [];
    for (const p of imagePaths) pages.push(await recognizePage(userId, p).catch(() => recognizePage(userId, p)));
    await finishCheckup(userId, id, mergePages(pages));
  } catch (e) {
    console.error("体检报告识别失败", id, e);
    await failCheckup(userId, id);
  }
}

// 服务重启会让后台识别中断；识别中超过 15 分钟的报告视为失败，可重试
async function failStaleRecognizing(userId: number) {
  await database().query("UPDATE checkups SET status = 'failed' WHERE user_id = ? AND status = 'recognizing' AND created_at < NOW() - INTERVAL 15 MINUTE", [userId]);
}

export async function listCheckups(userId: number) {
  await failStaleRecognizing(userId);
  const [rows] = await database().query<any[]>(
    `SELECT c.id, DATE_FORMAT(c.report_date, '%Y-%m-%d') AS d, c.title, c.org, c.status,
            (SELECT COUNT(*) FROM checkup_items i WHERE i.checkup_id = c.id) AS n,
            (SELECT COUNT(*) FROM checkup_items i WHERE i.checkup_id = c.id AND i.flag <> '') AS abn
       FROM checkups c WHERE c.user_id = ? ORDER BY c.report_date IS NULL, c.report_date DESC, c.id DESC`,
    [userId],
  );
  return rows.map((r) => ({ id: r.id as number, reportDate: r.d as string | null, title: r.title as string, org: r.org as string, status: r.status as string, itemCount: Number(r.n), abnormalCount: Number(r.abn) }));
}

export async function getCheckup(userId: number, id: number) {
  await failStaleRecognizing(userId);
  const [rows] = await database().query<any[]>("SELECT id, DATE_FORMAT(report_date, '%Y-%m-%d') AS d, title, org, status FROM checkups WHERE id = ? AND user_id = ?", [id, userId]);
  const c = rows[0];
  if (!c) return null;
  const [items] = await database().query<any[]>("SELECT category, name, value, unit, ref_range, flag FROM checkup_items WHERE checkup_id = ? ORDER BY id", [id]);
  const [prev] = c.d
    ? await database().query<any[]>("SELECT id FROM checkups WHERE user_id = ? AND status = 'done' AND report_date < ? ORDER BY report_date DESC LIMIT 1", [userId, c.d])
    : [[]];
  const prevMap = new Map<string, string>();
  if (prev[0]) {
    const [pi] = await database().query<any[]>("SELECT name, value FROM checkup_items WHERE checkup_id = ?", [prev[0].id]);
    for (const x of pi) prevMap.set(x.name, x.value);
  }
  return {
    id: c.id as number, reportDate: c.d as string | null, title: c.title as string, org: c.org as string, status: c.status as string,
    items: items.map((i) => ({ category: i.category, name: i.name, value: i.value, unit: i.unit, refRange: i.ref_range, flag: i.flag, prev: prevMap.get(i.name) ?? null })),
  };
}

export async function deleteCheckup(userId: number, id: number) {
  const [r] = await database().query<ResultSetHeader>("DELETE FROM checkups WHERE id = ? AND user_id = ?", [id, userId]);
  if (r.affectedRows) {
    await database().query("DELETE FROM checkup_items WHERE checkup_id = ?", [id]);
    await database().query("DELETE FROM checkup_pages WHERE checkup_id = ?", [id]);
  }
  return r.affectedRows > 0;
}
