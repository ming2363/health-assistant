import type { ResultSetHeader } from "mysql2";
import { sumTotals } from "@/lib/calc/nutrition";
import { database } from "../db";
import type { Me } from "../toolbox";
import { latestWeight } from "./weights";
import { latestBody, sleepSeries, activityOfDay } from "./metrics";
import { mealsOfDay } from "./meals";
import { manualBetween, type ManualType } from "./manual";
import { getCheckup, listCheckups } from "./checkups";
import { addDays, today as todayStr } from "../time";

export type Scope = "body" | "meals" | "sleep" | "activity" | "manual" | "checkup";
export type ShareRow = { id: number; ownerId: number; viewerId: number; viewerUsername: string; viewerNickname: string; ownerNickname: string; alias: string; scopes: Scope[] };
const toRow = (r: any): ShareRow => ({ id: r.id, ownerId: r.owner_id, viewerId: r.viewer_id, viewerUsername: r.viewer_username, viewerNickname: r.viewer_nickname, ownerNickname: r.owner_nickname, alias: r.alias, scopes: typeof r.scopes === "string" ? JSON.parse(r.scopes) : r.scopes });

export async function createShare(owner: Me, viewer: { userId: number; username: string; nickname: string }, alias: string, scopes: Scope[]) {
  const [r] = await database().query<ResultSetHeader>(
    `INSERT INTO shares (owner_id, viewer_id, viewer_username, viewer_nickname, owner_nickname, alias, scopes) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), alias = VALUES(alias), scopes = VALUES(scopes), viewer_nickname = VALUES(viewer_nickname), owner_nickname = VALUES(owner_nickname)`,
    [owner.userId, viewer.userId, viewer.username, viewer.nickname, owner.nickname, alias, JSON.stringify(scopes)],
  );
  return r.insertId;
}

export async function updateShareScopes(ownerId: number, id: number, scopes: Scope[]) {
  const [r] = await database().query<ResultSetHeader>("UPDATE shares SET scopes = ? WHERE id = ? AND owner_id = ?", [JSON.stringify(scopes), id, ownerId]);
  return r.affectedRows > 0;
}

export async function deleteShare(ownerId: number, id: number) {
  const [r] = await database().query<ResultSetHeader>("DELETE FROM shares WHERE id = ? AND owner_id = ?", [id, ownerId]);
  return r.affectedRows > 0;
}

export async function sharesOut(ownerId: number) {
  const [rows] = await database().query<any[]>("SELECT * FROM shares WHERE owner_id = ? ORDER BY id", [ownerId]);
  return rows.map(toRow);
}

export async function sharesIn(viewerId: number) {
  const [rows] = await database().query<any[]>("SELECT * FROM shares WHERE viewer_id = ? ORDER BY id", [viewerId]);
  return rows.map(toRow);
}

export async function shareFor(ownerId: number, viewerId: number) {
  const [rows] = await database().query<any[]>("SELECT * FROM shares WHERE owner_id = ? AND viewer_id = ?", [ownerId, viewerId]);
  return rows[0] ? toRow(rows[0]) : null;
}

// 只返回授权类别的当日概览
export async function familyView(ownerId: number, scopes: Scope[], date = todayStr()) {
  const out: Record<string, unknown> = { date };
  if (scopes.includes("body")) { out.weight = await latestWeight(ownerId); out.body = (await latestBody(ownerId))?.data ?? null; }
  if (scopes.includes("meals")) { const m = await mealsOfDay(ownerId, date); out.meals = { count: m.length, kcal: sumTotals(m.map((x) => x.totals)).kcal }; }
  if (scopes.includes("sleep")) out.sleep = (await sleepSeries(ownerId, todayStr(addDays(new Date(`${date}T12:00:00+08:00`), -1)), date)).at(-1) ?? null;
  if (scopes.includes("activity")) out.activity = await activityOfDay(ownerId, date);
  if (scopes.includes("manual")) {
    const rows = await manualBetween(ownerId, todayStr(addDays(new Date(`${date}T12:00:00+08:00`), -6)), date);
    // 各取近 7 天最近一条（manualBetween 按时间升序，取 at(-1)）
    const last = (type: ManualType) => rows.filter((x) => x.type === type).at(-1) ?? null;
    const bp = last("bp"), glucose = last("glucose"), waist = last("waist");
    out.manual = {
      bp: bp ? { v1: bp.v1, v2: bp.v2, measuredAt: bp.measuredAt } : null,
      glucose: glucose ? { v1: glucose.v1, measuredAt: glucose.measuredAt } : null,
      waist: waist ? { v1: waist.v1, measuredAt: waist.measuredAt } : null,
    };
  }
  if (scopes.includes("checkup")) {
    const latest = (await listCheckups(ownerId)).find((c) => c.status === "done");
    const d = latest ? await getCheckup(ownerId, latest.id) : null;
    out.checkup = d ? { reportDate: d.reportDate, abnormal: d.items.filter((i) => i.flag).map((i) => ({ name: i.name, value: i.value, unit: i.unit, flag: i.flag })) } : null;
  }
  return out;
}
