# 二期实现计划：食谱推荐、家人共享、健康周报、手动记录

> **给执行代理：** 必须使用子技能 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 按任务逐个执行。步骤用复选框（`- [ ]`）跟踪。

**目标：** 在一期基础上实现健康小助手二期：食谱推荐（独立页签 + 今日页「下一餐吃什么」）、家人共享（授权只读查看）、AI 健康周报、手动记录血压 / 血糖 / 腰围与运动（运动消耗计入当天预算）。百宝箱补一个按用户名查用户的内部接口。

**架构：** 沿用一期结构。新增四张表，计算逻辑放 `lib/calc/`，AI 生成结果按天 / 按周缓存，避免重复消耗 Token。家人共享在健康小助手内部授权，用户名解析经百宝箱内部接口。

**技术栈：** 同一期。

**依据：** `docs/01-system-design.md` 第 2 节分期表与 5.3 节；原型 `../toolbox/prototype/v2/health/{food.html#recipes, family.html, weekly.html, data.html}`。

**前置条件：** 一期计划（`2026-11-29-phase1-health.md`）与百宝箱一期计划全部完成。

## 全局约束

- 一期计划「全局约束」全部继续有效（中文、无说明小字、无 emoji、三宽度、品牌红、所有查询带 `user_id`、AI 经百宝箱网关）。
- 食谱推荐按「用户 + 日期 + 餐次」缓存一份；记录饮食后可手动刷新。
- 周报按自然周（周一到周日）生成；当周未结束时周报显示「本周至今」，每天最多生成一次。
- 家人共享只读；可见类别：`body`（体重体脂）、`meals`（饮食）、`sleep`（睡眠）、`activity`（运动心率）、`manual`（血压血糖腰围）；三期追加 `checkup`。
- 手动运动消耗计入当天「活动消耗」：`burnKcal = activities.activeKcal + 当天手动运动消耗之和`。
- **Git：未经用户明确要求不得执行 `git add`/`git commit`/`git push`。** 检查点只运行测试与类型检查。

## 文件结构

```
health-assistant/
  db/migrations/002_phase2.sql
  lib/calc/week.ts                         # 自然周工具
  lib/server/repo/manual.ts                # 血压血糖腰围、手动运动
  lib/server/repo/shares.ts                # 家人共享
  lib/server/repo/recipes.ts  lib/server/recipes.ts
  lib/server/repo/weekly.ts   lib/server/weekly.ts
  lib/server/toolbox.ts                    # 追加 lookupUser
  app/api/manual/route.ts  app/api/manual/[id]/route.ts
  app/api/workouts/route.ts  app/api/workouts/[id]/route.ts
  app/api/family/route.ts  app/api/family/[id]/route.ts  app/api/family/view/[ownerId]/route.ts
  app/api/recipes/route.ts  app/api/recipes/use/route.ts
  app/api/weekly/route.ts
  app/family/  app/weekly/  （food、data、me、today 页面追加内容）
toolbox/
  app/api/internal/users/lookup/route.ts
```

---

### 任务 1：百宝箱按用户名查用户的内部接口

**Files（toolbox 项目）:**
- Create: `app/api/internal/users/lookup/route.ts`
- Test: `tests/internal-lookup.test.ts`

**Interfaces:**
- Produces: `POST /api/internal/users/lookup {username}`（需应用凭证）→ 200 `{ userId, username, nickname }`；不存在或已禁用 404 `USER_NOT_FOUND`

- [x] **Step 1：写失败测试**

`tests/internal-lookup.test.ts`：
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { createUser } from "@/lib/server/users";
import { listApps, resetAppSecret } from "@/lib/server/apps";
import { POST } from "@/app/api/internal/users/lookup/route";
import { database } from "@/lib/server/db";

let secret = "";
const req = (body: unknown, s = secret) => new Request("http://x", { method: "POST", headers: { "content-type": "application/json", "x-app-code": "health", "x-app-secret": s }, body: JSON.stringify(body) });

describe("按用户名查用户", () => {
  beforeEach(async () => {
    await resetDb();
    secret = await resetAppSecret((await listApps()).find((a) => a.code === "health")!.id);
  });

  it("返回昵称，不暴露角色与额度", async () => {
    const u = await createUser({ username: "linxiao", password: "secret123", nickname: "林晓" });
    expect(await (await POST(req({ username: "linxiao" }))).json()).toEqual({ userId: u.id, username: "linxiao", nickname: "林晓" });
  });

  it("不存在、已禁用、凭证错误", async () => {
    expect((await POST(req({ username: "nobody" }))).status).toBe(404);
    const u = await createUser({ username: "off", password: "secret123", nickname: "x" });
    await database().query("UPDATE users SET status = 'disabled' WHERE id = ?", [u.id]);
    expect((await POST(req({ username: "off" }))).status).toBe(404);
    expect((await POST(req({ username: "off" }, "bad"))).status).toBe(401);
  });
});
```

- [x] **Step 2：运行确认失败**

Run（toolbox 目录）: `pnpm test tests/internal-lookup.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`app/api/internal/users/lookup/route.ts`：
```ts
import { z } from "zod";
import { requireApp } from "@/lib/server/internal";
import { findUserByUsername } from "@/lib/server/users";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Body = z.object({ username: z.string().min(1).max(20) });

export async function POST(req: Request) {
  try {
    await requireApp(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    const u = await findUserByUsername(p.data.username);
    if (!u || u.status !== "active") throw new HttpError(404, "USER_NOT_FOUND");
    return json({ userId: u.id, username: u.username, nickname: u.nickname });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：运行确认通过**

Run: `pnpm test tests/internal-lookup.test.ts`
Expected: PASS。

- [x] **检查点：** toolbox `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 2：二期数据表与手动记录（血压 / 血糖 / 腰围 / 运动）

**Files（health-assistant）:**
- Create: `db/migrations/002_phase2.sql`、`lib/server/repo/manual.ts`、`app/api/manual/route.ts`、`app/api/manual/[id]/route.ts`、`app/api/workouts/route.ts`、`app/api/workouts/[id]/route.ts`
- Modify: `lib/server/today.ts`（`burnKcal` 加上手动运动）、`tests/helpers/db.ts`（`TABLES` 追加新表）
- Test: `tests/manual.test.ts`

**Interfaces:**
- Produces：
  - `type ManualType = "bp" | "glucose" | "waist"`；`ManualRow = { id: number; type: ManualType; measuredAt: string; v1: number; v2: number | null; context: string | null }`（血压 v1 收缩压 v2 舒张压；血糖 v1 mmol/L、context 为「空腹」「餐后 2 小时」「随机」；腰围 v1 厘米）
  - `addManual(userId, r: Omit<ManualRow, "id">): Promise<number>`；`deleteManual(userId, id): Promise<boolean>`；`manualBetween(userId, from, to): Promise<ManualRow[]>`
  - `type Workout = { id: number; date: string; kind: string; minutes: number; kcal: number }`；`addWorkout(userId, w: Omit<Workout, "id">)`；`deleteWorkout(userId, id)`；`workoutsBetween(userId, from, to)`；`workoutKcalOfDay(userId, date): Promise<number>`
  - 接口：`GET /api/manual?from&to` → `{rows}`；`POST /api/manual` → `{id}`；`DELETE /api/manual/:id` → 204；`GET/POST /api/workouts`、`DELETE /api/workouts/:id` 同理
  - `loadToday` 的 `burnKcal` = 导入活动消耗 + 手动运动消耗

- [x] **Step 1：数据表**

`db/migrations/002_phase2.sql`：
```sql
CREATE TABLE manual_metrics (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  type ENUM('bp','glucose','waist') NOT NULL,
  measured_at DATETIME NOT NULL,
  v1 DECIMAL(6,1) NOT NULL,
  v2 DECIMAL(6,1) NULL,
  context VARCHAR(16) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_time (user_id, measured_at)
);

CREATE TABLE workouts (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  kind VARCHAR(16) NOT NULL,
  minutes INT UNSIGNED NOT NULL,
  kcal INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_date (user_id, date)
);

CREATE TABLE shares (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  owner_id BIGINT UNSIGNED NOT NULL,
  viewer_id BIGINT UNSIGNED NOT NULL,
  viewer_username VARCHAR(20) NOT NULL,
  viewer_nickname VARCHAR(32) NOT NULL,
  owner_nickname VARCHAR(32) NOT NULL,
  alias VARCHAR(16) NOT NULL,
  scopes JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_pair (owner_id, viewer_id),
  KEY idx_viewer (viewer_id)
);

CREATE TABLE recipe_cache (
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  meal_type ENUM('breakfast','lunch','dinner','snack') NOT NULL,
  content JSON NOT NULL,
  generated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, date, meal_type)
);

CREATE TABLE weekly_reports (
  user_id BIGINT UNSIGNED NOT NULL,
  week_start DATE NOT NULL,
  generated_on DATE NOT NULL,
  stats JSON NOT NULL,
  notes JSON NOT NULL,
  PRIMARY KEY (user_id, week_start)
);
```
执行 `pnpm migrate && pnpm migrate:test`；在 `tests/helpers/db.ts` 的 `TABLES` 末尾追加 `"manual_metrics", "workouts", "shares", "recipe_cache", "weekly_reports"`。

- [x] **Step 2：写失败测试**

`tests/manual.test.ts`：
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addManual, addWorkout, deleteManual, manualBetween, workoutKcalOfDay } from "@/lib/server/repo/manual";
import { saveProfile } from "@/lib/server/repo/profile";
import { saveGoal } from "@/lib/server/repo/goal";
import { upsertWeight } from "@/lib/server/repo/weights";
import { mergeActivity } from "@/lib/server/repo/metrics";
import { loadToday } from "@/lib/server/today";

describe("手动记录", () => {
  beforeEach(resetDb);

  it("血压、血糖、腰围按时间查询，只能删自己的", async () => {
    const id = await addManual(7, { type: "bp", measuredAt: "2026-11-28 08:10:00", v1: 126, v2: 82, context: null });
    await addManual(7, { type: "glucose", measuredAt: "2026-11-28 07:30:00", v1: 5.3, v2: null, context: "空腹" });
    expect((await manualBetween(7, "2026-11-28", "2026-11-28")).map((r) => r.type)).toEqual(["glucose", "bp"]);
    expect(await deleteManual(8, id)).toBe(false);
    expect(await deleteManual(7, id)).toBe(true);
  });

  it("手动运动消耗计入今日活动消耗", async () => {
    await saveProfile(7, { sex: "male", birthday: "2002-05-20", heightCm: 173, activity: 1.375, kcalOverride: null, waterOverride: null });
    await saveGoal(7, { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
    await upsertWeight(7, "2026-11-28", 75.6);
    await mergeActivity(7, "2026-11-28", { activeKcal: 286 }, null);
    await addWorkout(7, { date: "2026-11-28", kind: "快走", minutes: 40, kcal: 210 });
    expect(await workoutKcalOfDay(7, "2026-11-28")).toBe(210);
    expect((await loadToday(7, "2026-11-28")).burnKcal).toBe(496);
  });
});
```

- [x] **Step 3：运行确认失败**

Run: `pnpm test tests/manual.test.ts`
Expected: FAIL。

- [x] **Step 4：实现**

`lib/server/repo/manual.ts`：
```ts
import type { ResultSetHeader } from "mysql2";
import { database } from "../db";

export type ManualType = "bp" | "glucose" | "waist";
export type ManualRow = { id: number; type: ManualType; measuredAt: string; v1: number; v2: number | null; context: string | null };
export type Workout = { id: number; date: string; kind: string; minutes: number; kcal: number };

export async function addManual(userId: number, r: Omit<ManualRow, "id">): Promise<number> {
  const [x] = await database().query<ResultSetHeader>("INSERT INTO manual_metrics (user_id, type, measured_at, v1, v2, context) VALUES (?, ?, ?, ?, ?, ?)", [userId, r.type, r.measuredAt, r.v1, r.v2, r.context]);
  return x.insertId;
}

export async function deleteManual(userId: number, id: number): Promise<boolean> {
  const [x] = await database().query<ResultSetHeader>("DELETE FROM manual_metrics WHERE id = ? AND user_id = ?", [id, userId]);
  return x.affectedRows > 0;
}

export async function manualBetween(userId: number, from: string, to: string): Promise<ManualRow[]> {
  const [rows] = await database().query<any[]>(
    "SELECT id, type, DATE_FORMAT(measured_at, '%Y-%m-%d %H:%i') AS m, v1, v2, context FROM manual_metrics WHERE user_id = ? AND measured_at >= ? AND measured_at < DATE_ADD(?, INTERVAL 1 DAY) ORDER BY measured_at",
    [userId, from, to],
  );
  return rows.map((r) => ({ id: r.id, type: r.type, measuredAt: r.m, v1: Number(r.v1), v2: r.v2 == null ? null : Number(r.v2), context: r.context }));
}

export async function addWorkout(userId: number, w: Omit<Workout, "id">): Promise<number> {
  const [x] = await database().query<ResultSetHeader>("INSERT INTO workouts (user_id, date, kind, minutes, kcal) VALUES (?, ?, ?, ?, ?)", [userId, w.date, w.kind, w.minutes, w.kcal]);
  return x.insertId;
}

export async function deleteWorkout(userId: number, id: number): Promise<boolean> {
  const [x] = await database().query<ResultSetHeader>("DELETE FROM workouts WHERE id = ? AND user_id = ?", [id, userId]);
  return x.affectedRows > 0;
}

export async function workoutsBetween(userId: number, from: string, to: string): Promise<Workout[]> {
  const [rows] = await database().query<any[]>("SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, kind, minutes, kcal FROM workouts WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date, id", [userId, from, to]);
  return rows.map((r) => ({ id: r.id, date: r.date, kind: r.kind, minutes: r.minutes, kcal: r.kcal }));
}

export async function workoutKcalOfDay(userId: number, date: string): Promise<number> {
  const [rows] = await database().query<any[]>("SELECT COALESCE(SUM(kcal), 0) AS k FROM workouts WHERE user_id = ? AND date = ?", [userId, date]);
  return Number(rows[0].k);
}
```

`lib/server/today.ts` 修改：在 `Promise.all` 里追加 `workoutKcalOfDay(userId, date)`，并把
```ts
const burnKcal = activity?.activeKcal ?? 0;
```
改为
```ts
const burnKcal = (activity?.activeKcal ?? 0) + workoutKcal;
```
（`workoutKcal` 为新增的解构变量；顶部 `import { workoutKcalOfDay } from "./repo/manual";`）

`app/api/manual/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { addManual, manualBetween } from "@/lib/server/repo/manual";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bp"), measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), v1: z.number().min(60).max(260), v2: z.number().min(30).max(180) }),
  z.object({ type: z.literal("glucose"), measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), v1: z.number().min(1).max(35), context: z.enum(["空腹", "餐后 2 小时", "随机"]) }),
  z.object({ type: z.literal("waist"), measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), v1: z.number().min(40).max(200) }),
]);

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const sp = new URL(req.url).searchParams;
    const from = Day.safeParse(sp.get("from")), to = Day.safeParse(sp.get("to"));
    if (!from.success || !to.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ rows: await manualBetween(me.userId, from.data, to.data) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    const d = p.data;
    return json({ id: await addManual(me.userId, { type: d.type, measuredAt: `${d.measuredAt}:00`, v1: d.v1, v2: d.type === "bp" ? d.v2 : null, context: d.type === "glucose" ? d.context : null }) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/manual/[id]/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { deleteManual } from "@/lib/server/repo/manual";
import { errorResponse, HttpError } from "@/lib/server/errors";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    if (!(await deleteManual(me.userId, Number((await params).id)))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/workouts/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { addWorkout, workoutsBetween } from "@/lib/server/repo/manual";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.object({ date: Day, kind: z.enum(["快走", "跑步", "骑行", "力量训练", "游泳", "其他"]), minutes: z.number().int().min(1).max(600), kcal: z.number().int().min(0).max(3000) });

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const sp = new URL(req.url).searchParams;
    const from = Day.safeParse(sp.get("from")), to = Day.safeParse(sp.get("to"));
    if (!from.success || !to.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ rows: await workoutsBetween(me.userId, from.data, to.data) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ id: await addWorkout(me.userId, p.data) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/workouts/[id]/route.ts`：与 `app/api/manual/[id]/route.ts` 相同结构，调用 `deleteWorkout`：
```ts
import { requireUser } from "@/lib/server/auth";
import { deleteWorkout } from "@/lib/server/repo/manual";
import { errorResponse, HttpError } from "@/lib/server/errors";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    if (!(await deleteWorkout(me.userId, Number((await params).id)))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 5：运行确认通过**

Run: `pnpm test tests/manual.test.ts tests/today.test.ts`
Expected: 全部 PASS。

- [x] **检查点：** `pnpm typecheck` 通过。（不提交）

---

### 任务 3：手动记录接入问答、导出与数据页

**Files:**
- Modify: `lib/server/ask/tools.ts`（追加 `get_manual_metrics` 工具）、`lib/server/export.ts`（追加 `manual` 类别）、`app/api/export/route.ts`（`types` 枚举加 `manual`）、`app/data/DataClient.tsx`、`app/data/page.tsx`、`components/RecordSheet.tsx`
- Test: `tests/manual-tools.test.ts`

**Interfaces:**
- Produces：问答工具 `get_manual_metrics{days}` → `{ bp: ManualRow[]; glucose: ManualRow[]; waist: ManualRow[]; workouts: Workout[] }`，`step` 为「近 N 天血压血糖与运动」，`ref` `/health/data#manual`；导出工作表「血压血糖腰围」（列：时间、类型、数值、备注）与「手动运动」（列：日期、类型、时长(分钟)、消耗(千卡)）

- [x] **Step 1：写失败测试**

`tests/manual-tools.test.ts`：
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addManual, addWorkout } from "@/lib/server/repo/manual";
import { runTool, TOOLS } from "@/lib/server/ask/tools";
import { buildSheets } from "@/lib/server/export";
import { today } from "@/lib/server/time";

describe("手动记录接入问答与导出", () => {
  beforeEach(resetDb);

  it("问答工具返回分类结果", async () => {
    await addManual(7, { type: "bp", measuredAt: `${today()} 08:10:00`, v1: 138, v2: 86, context: null });
    await addWorkout(7, { date: today(), kind: "快走", minutes: 40, kcal: 210 });
    expect(TOOLS.some((t) => t.function.name === "get_manual_metrics")).toBe(true);
    const r = await runTool(7, "get_manual_metrics", "{\"days\":7}");
    expect((r.result as any).bp[0]).toMatchObject({ v1: 138, v2: 86 });
    expect((r.result as any).workouts[0]).toMatchObject({ kind: "快走", kcal: 210 });
    expect(r.ref.href).toBe("/health/data#manual");
  });

  it("导出两张工作表", async () => {
    await addManual(7, { type: "glucose", measuredAt: "2026-11-28 07:30:00", v1: 5.3, v2: null, context: "空腹" });
    const sheets = await buildSheets(7, ["manual"], "2026-11-01", "2026-11-30");
    expect(sheets.map((s) => s.name)).toEqual(["血压血糖腰围", "手动运动"]);
    expect(sheets[0]!.rows[0]).toEqual(["2026-11-28 07:30", "血糖", "5.3 mmol/L", "空腹"]);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/manual-tools.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

在 `lib/server/ask/tools.ts` 的 `TOOLS` 数组末尾追加：
```ts
  { type: "function", function: { name: "get_manual_metrics", description: "最近 N 天手动记录的血压、血糖、腰围和运动", parameters: daysParam } },
```
在 `runTool` 的 `switch` 中 `default` 之前追加：
```ts
    case "get_manual_metrics": {
      const from = dayBefore(today(), days - 1);
      const rows = await manualBetween(userId, from, today());
      return {
        result: { bp: rows.filter((r) => r.type === "bp"), glucose: rows.filter((r) => r.type === "glucose"), waist: rows.filter((r) => r.type === "waist"), workouts: await workoutsBetween(userId, from, today()) },
        step: `近 ${days} 天血压血糖与运动`, ref: { label: "手动记录", href: "/health/data#manual" },
      };
    }
```
（文件顶部 `import { manualBetween, workoutsBetween } from "../repo/manual";`）

在 `lib/server/export.ts`：`ExportType` 改为 `"body" | "meals" | "sleep" | "activity" | "manual"`；`buildSheets` 循环中追加：
```ts
    if (t === "manual") {
      const rows = await manualBetween(userId, from, to);
      const label: Record<string, string> = { bp: "血压", glucose: "血糖", waist: "腰围" };
      const value = (r: ManualRow) => (r.type === "bp" ? `${r.v1}/${r.v2} mmHg` : r.type === "glucose" ? `${r.v1} mmol/L` : `${r.v1} 厘米`);
      out.push({ name: "血压血糖腰围", header: ["时间", "类型", "数值", "备注"], rows: rows.map((r) => [r.measuredAt, label[r.type]!, value(r), r.context ?? ""]) });
      const ws = await workoutsBetween(userId, from, to);
      out.push({ name: "手动运动", header: ["日期", "类型", "时长(分钟)", "消耗(千卡)"], rows: ws.map((w) => [w.date, w.kind, w.minutes, w.kcal]) });
    }
```
（顶部 `import { manualBetween, workoutsBetween, type ManualRow } from "./repo/manual";`）
`app/api/export/route.ts` 中 `z.enum(["body", "meals", "sleep", "activity"])` 改为 `z.enum(["body", "meals", "sleep", "activity", "manual"])`。

- [x] **Step 4：界面**

- `app/data/DataClient.tsx`：移植原型 `../toolbox/prototype/v2/health/data.html` 中的二期内容——页头「记录」按钮打开 `.menu`（血压 / 血糖 / 腰围 / 运动），四个录入 `Sheet`（字段与原型相同，保存分别调 `POST /api/manual`、`POST /api/workouts`）；新增 `#manual` 分区「手动记录」（`GET /api/manual` 与 `GET /api/workouts` 当前范围内的记录，按时间倒序列表，每行可删除）；`?sheet=manual` 时自动打开血压面板；导出面板勾选项追加「血压血糖腰围」（`manual`）。
- `components/RecordSheet.tsx`：`ITEMS` 在「导入数据」前追加 `{ href: "/data?sheet=manual", label: "血压血糖", icon: "pulse" }`。

- [x] **Step 5：运行测试并手动验收**

Run: `pnpm test tests/manual-tools.test.ts`
Expected: PASS。

手动：记录面板「血压血糖」直达血压面板；保存后「手动记录」分区出现；记一次运动后今日页「活动消耗」增加、剩余热量相应增加；问答「我最近血压怎么样」引用记录；导出含两张新工作表。三宽度检查。

- [x] **检查点：** `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 4：家人共享

**Files:**
- Create: `lib/server/repo/shares.ts`、`app/api/family/route.ts`、`app/api/family/[id]/route.ts`、`app/api/family/view/[ownerId]/route.ts`、`app/family/page.tsx`、`app/family/FamilyClient.tsx`
- Modify: `lib/server/toolbox.ts`（追加 `lookupUser`）、`tests/helpers/fake-toolbox.ts`（支持 lookup）、`app/me/MeClient.tsx`（追加「家人共享」行）
- Test: `tests/family.test.ts`

**Interfaces:**
- Produces：
  - `lookupUser(username: string): Promise<{ userId: number; username: string; nickname: string } | null>`
  - `type Scope = "body" | "meals" | "sleep" | "activity" | "manual"`；`type ShareRow = { id: number; ownerId: number; viewerId: number; viewerUsername: string; viewerNickname: string; ownerNickname: string; alias: string; scopes: Scope[] }`
  - `createShare(owner: Me, viewer: { userId; username; nickname }, alias: string, scopes: Scope[]): Promise<number>`（同一对已存在则更新称呼与范围）；`updateShareScopes(ownerId, id, scopes)`；`deleteShare(ownerId, id)`（只能删自己分享出去的）；`sharesOut(ownerId)`、`sharesIn(viewerId)`；`shareFor(ownerId, viewerId): Promise<ShareRow | null>`
  - `familyView(ownerId: number, scopes: Scope[], date: string)`：按范围返回 `{ date, weight?, body?, meals?: { count, kcal }, sleep?, activity?, manual?: { bp?: ManualRow; glucose?: ManualRow } }`（未授权的类别不出现在结果里）
  - 接口：`GET /api/family` → `{ outgoing: ShareRow[], incoming: ShareRow[] }`；`POST /api/family { username, alias, scopes }` → 201 `{id}`（找不到用户 404 `USER_NOT_FOUND`；不能分享给自己 400 `SELF`）；`PATCH /api/family/:id { scopes }` → 204；`DELETE /api/family/:id` → 204；`GET /api/family/view/:ownerId` → 对方今日概览（无授权 404）

- [x] **Step 1：扩展假百宝箱**

在 `tests/helpers/fake-toolbox.ts` 的 `Opts` 增加 `lookup?: Record<string, { userId: number; username: string; nickname: string }>`，并在请求处理里增加：
```ts
    if (req.url === "/api/internal/users/lookup") {
      const u = opts.lookup?.[body.username];
      return u ? send(200, u) : send(404, { code: "USER_NOT_FOUND" });
    }
```

- [x] **Step 2：写失败测试**

`tests/family.test.ts`：
```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { GET as list, POST as create } from "@/app/api/family/route";
import { DELETE as remove } from "@/app/api/family/[id]/route";
import { GET as view } from "@/app/api/family/view/[ownerId]/route";
import { upsertWeight } from "@/lib/server/repo/weights";
import { upsertSleep } from "@/lib/server/repo/metrics";
import { today } from "@/lib/server/time";

const ZM = { userId: 1, username: "zm", nickname: "张明", role: "user" as const };
const LX = { userId: 2, username: "linxiao", nickname: "林晓", role: "user" as const };
const r = (tok: string, m: string, body?: unknown) => new Request("http://x", { method: m, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
let close: () => Promise<void>;

beforeEach(async () => {
  await resetDb();
  close = (await startFakeToolbox({ users: { z: ZM, l: LX }, lookup: { linxiao: { userId: 2, username: "linxiao", nickname: "林晓" } } })).close;
  await upsertWeight(1, today(), 75.6);
  await upsertSleep(1, today(), { totalMin: 538 }, null);
});
afterEach(() => close());

describe("家人共享", () => {
  it("分享后对方只能看到授权的类别", async () => {
    expect((await create(r("z", "POST", { username: "linxiao", alias: "老婆", scopes: ["body"] }))).status).toBe(201);
    const incoming = (await (await list(r("l", "GET"))).json()).incoming;
    expect(incoming[0]).toMatchObject({ ownerId: 1, ownerNickname: "张明", scopes: ["body"] });
    const v = await (await view(r("l", "GET"), { params: Promise.resolve({ ownerId: "1" }) })).json();
    expect(v.weight).toEqual({ date: today(), kg: 75.6 });
    expect(v.sleep).toBeUndefined();
  });

  it("未授权查看 404；停止分享后失效；不能分享给自己；找不到用户 404", async () => {
    expect((await view(r("l", "GET"), { params: Promise.resolve({ ownerId: "1" }) })).status).toBe(404);
    const { id } = await (await create(r("z", "POST", { username: "linxiao", alias: "老婆", scopes: ["body", "sleep"] }))).json();
    expect((await remove(r("l", "DELETE"), { params: Promise.resolve({ id: String(id) }) })).status).toBe(404);
    expect((await remove(r("z", "DELETE"), { params: Promise.resolve({ id: String(id) }) })).status).toBe(204);
    expect((await view(r("l", "GET"), { params: Promise.resolve({ ownerId: "1" }) })).status).toBe(404);
    expect((await create(r("z", "POST", { username: "zm", alias: "我", scopes: ["body"] }))).status).toBe(400);
    expect((await create(r("z", "POST", { username: "nobody", alias: "x", scopes: ["body"] }))).status).toBe(404);
  });
});
```

注意：分享给自己的校验要在 `lookupUser` 之前用当前用户名比较（假服务的 lookup 里没有 `zm`）。

- [x] **Step 3：运行确认失败**

Run: `pnpm test tests/family.test.ts`
Expected: FAIL。

- [x] **Step 4：实现**

在 `lib/server/toolbox.ts` 追加：
```ts
export async function lookupUser(username: string): Promise<{ userId: number; username: string; nickname: string } | null> {
  const res = await fetch(`${env().TOOLBOX_INTERNAL_URL}/api/internal/users/lookup`, { method: "POST", headers: headers(), body: JSON.stringify({ username }) }).catch(() => null);
  if (!res) throw new HttpError(502, "TOOLBOX_UNAVAILABLE");
  return res.ok ? res.json() : null;
}
```

`lib/server/repo/shares.ts`：
```ts
import type { ResultSetHeader } from "mysql2";
import { database } from "../db";
import type { Me } from "../toolbox";
import { latestWeight } from "./weights";
import { latestBody, sleepSeries, activityOfDay } from "./metrics";
import { mealsOfDay } from "./meals";
import { manualBetween } from "./manual";
import { addDays, today as todayStr } from "../time";

export type Scope = "body" | "meals" | "sleep" | "activity" | "manual";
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
  if (scopes.includes("meals")) { const m = await mealsOfDay(ownerId, date); out.meals = { count: m.length, kcal: m.reduce((s, x) => s + x.totals.kcal, 0) }; }
  if (scopes.includes("sleep")) out.sleep = (await sleepSeries(ownerId, todayStr(addDays(new Date(`${date}T12:00:00+08:00`), -1)), date)).at(-1) ?? null;
  if (scopes.includes("activity")) out.activity = await activityOfDay(ownerId, date);
  if (scopes.includes("manual")) {
    const rows = await manualBetween(ownerId, todayStr(addDays(new Date(`${date}T12:00:00+08:00`), -6)), date);
    out.manual = { bp: rows.filter((r) => r.type === "bp").at(-1) ?? null, glucose: rows.filter((r) => r.type === "glucose").at(-1) ?? null };
  }
  return out;
}
```

`app/api/family/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { lookupUser } from "@/lib/server/toolbox";
import { createShare, sharesIn, sharesOut } from "@/lib/server/repo/shares";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Scopes = z.array(z.enum(["body", "meals", "sleep", "activity", "manual"])).min(1);
const Body = z.object({ username: z.string().trim().min(1).max(20), alias: z.string().trim().min(1).max(16), scopes: Scopes });

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ outgoing: await sharesOut(me.userId), incoming: await sharesIn(me.userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    if (p.data.username === me.username) throw new HttpError(400, "SELF");
    const viewer = await lookupUser(p.data.username);
    if (!viewer) throw new HttpError(404, "USER_NOT_FOUND");
    return json({ id: await createShare(me, viewer, p.data.alias, p.data.scopes) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/family/[id]/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { deleteShare, updateShareScopes } from "@/lib/server/repo/shares";
import { errorResponse, HttpError } from "@/lib/server/errors";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ scopes: z.array(z.enum(["body", "meals", "sleep", "activity", "manual"])).min(1) });

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    if (!(await updateShareScopes(me.userId, Number((await params).id), p.data.scopes))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    if (!(await deleteShare(me.userId, Number((await params).id)))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/family/view/[ownerId]/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { familyView, shareFor } from "@/lib/server/repo/shares";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function GET(req: Request, { params }: { params: Promise<{ ownerId: string }> }) {
  try {
    const me = await requireUser(req);
    const s = await shareFor(Number((await params).ownerId), me.userId);
    if (!s) throw new HttpError(404, "NOT_FOUND");
    return json(await familyView(s.ownerId, s.scopes));
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 5：界面**

`app/family/page.tsx`：`pageUser("/family")`，渲染 `<Shell active="me" title="家人共享" back={{ href: "/me", label: "我的" }} actions={<button className="btn btn-fill btn-sm">添加家人</button>}>` + `<FamilyClient />`。
`FamilyClient` 移植自 `../toolbox/prototype/v2/health/family.html`（已删说明小字）：顶部 `family.svg` + 「和家人一起看健康数据」；「我分享给」列表（称呼、@用户名、可见类别小标签、「停止分享」→ `DELETE`；点行打开范围编辑 `Sheet` → `PATCH`）；「分享给我的」列表（点行打开只读概览 `Sheet`，`GET /api/family/view/:ownerId`，按返回的类别渲染：血压（`manual.bp`，收缩压 ≥ 140 或舒张压 ≥ 90 时数字用橙色）、体重、步数、饮食热量、睡眠时长）；「添加家人」`Sheet`：对方用户名、称呼、五个类别勾选，错误码 `USER_NOT_FOUND` 显示「没有这个用户名」、`SELF` 显示「不能分享给自己」。
`app/me/MeClient.tsx`：在「数据」分组后新增「更多」分组，首行「家人共享」→ `/family`，副标题为已分享人数与被分享人数。

- [x] **Step 6：运行测试并手动验收**

Run: `pnpm test tests/family.test.ts`
Expected: PASS。

手动：两个浏览器（或无痕窗口）分别登录两个账号，A 分享给 B 只勾「体重体脂」，B 在「分享给我的」只看到体重与身体成分；A 停止分享后 B 刷新看不到。三宽度检查。

- [x] **检查点：** `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 5：食谱推荐

**Files:**
- Create: `lib/server/repo/recipes.ts`、`lib/server/recipes.ts`、`app/api/recipes/route.ts`、`app/api/recipes/use/route.ts`
- Modify: `app/food/FoodClient.tsx`（追加「食谱」页签）、`app/TodayClient.tsx`（追加「下一餐吃什么」卡片）
- Test: `tests/recipes.test.ts`

**Interfaces:**
- Produces：
  - `type Recipe = { id: string; name: string; kcal: number; proteinG: number; carbG: number; fatG: number; note: string; ingredients: string; steps: string[]; items: Array<{ name: string; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number }> }`（`id` 为 `r1`…`r3`）
  - `nextMealType(hour: number): MealType`（10 点前推荐午餐，15 点前推荐晚餐，21 点前推荐加餐，其余推荐明天早餐）
  - `generateRecipes(userId, date, mealType): Promise<Recipe[]>`：输入今日剩余热量与营养缺口、近 30 天最常吃的 15 道菜（`listDishes` 按使用次数）、近 7 天吃过的菜名（避免重复），输出 2–3 个方案；Zod 校验 `items` 合计热量与 `kcal` 偏差 ≤ 15%，否则视为不合格
  - `getRecipes(userId, date, mealType)` / `saveRecipes(...)`（`recipe_cache`）
  - 接口：`GET /api/recipes?meal=` → `{ mealType, date, recipes }`（缺省 `meal` 时用 `nextMealType`；当天该餐次已缓存直接返回）；`POST /api/recipes?meal=` → 重新生成；`POST /api/recipes/use { date, mealType, recipeId }` → 用缓存的 `items` 调 `createSavedMeal`（`source: "manual"`、`edited: false`，不写入我的菜品）→ `{ mealId }`

- [x] **Step 1：写失败测试**

`tests/recipes.test.ts`：
```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { saveProfile } from "@/lib/server/repo/profile";
import { saveGoal } from "@/lib/server/repo/goal";
import { upsertWeight } from "@/lib/server/repo/weights";
import { nextMealType } from "@/lib/server/recipes";
import { GET, POST } from "@/app/api/recipes/route";
import { POST as use } from "@/app/api/recipes/use/route";
import { mealsOfDay } from "@/lib/server/repo/meals";
import { today } from "@/lib/server/time";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const OUT = { recipes: [
  { name: "番茄牛腩 + 半碗杂粮饭", kcal: 472, proteinG: 34, carbG: 48, fatG: 15, note: "你上周做过 2 次", ingredients: "牛腩 150g、番茄 2 个、杂粮饭 90g", steps: ["牛腩焯水", "加番茄炖 60 分钟"], items: [{ name: "番茄牛腩", grams: 250, kcalPer100g: 147, proteinPer100g: 12, carbPer100g: 4, fatPer100g: 6 }, { name: "杂粮饭", grams: 90, kcalPer100g: 116, proteinPer100g: 2.8, carbPer100g: 24.5, fatPer100g: 0.6 }] },
  { name: "清蒸鲈鱼 + 蒜蓉菠菜", kcal: 300, proteinG: 38, carbG: 8, fatG: 10, note: "高蛋白", ingredients: "鲈鱼 300g、菠菜 200g", steps: ["鲈鱼蒸 8 分钟"], items: [{ name: "清蒸鲈鱼", grams: 200, kcalPer100g: 105, proteinPer100g: 18.6, carbPer100g: 0, fatPer100g: 3.4 }, { name: "蒜蓉菠菜", grams: 200, kcalPer100g: 45, proteinPer100g: 2.6, carbPer100g: 4.5, fatPer100g: 1.8 }] },
] };
let f: Awaited<ReturnType<typeof startFakeToolbox>>;
const req = (m: string, url = "http://x/api/recipes?meal=dinner", body?: unknown) => new Request(url, { method: m, headers: { cookie: "tb_session=t", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

beforeEach(async () => {
  await resetDb();
  f = await startFakeToolbox({ users: { t: ME }, chat: () => ({ content: JSON.stringify(OUT) }) });
  await saveProfile(7, { sex: "male", birthday: "2002-05-20", heightCm: 173, activity: 1.375, kcalOverride: null, waterOverride: null });
  await saveGoal(7, { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
  await upsertWeight(7, today(), 75.6);
});
afterEach(() => f.close());

describe("食谱推荐", () => {
  it.each([[8, "lunch"], [12, "dinner"], [18, "snack"], [22, "breakfast"]])("%i 点推荐 %s", (h, t) => expect(nextMealType(h)).toBe(t));

  it("当天同餐次只生成一次，刷新时重新生成", async () => {
    const body = await (await GET(req("GET"))).json();
    expect(body.recipes.map((r: any) => r.id)).toEqual(["r1", "r2"]);
    await GET(req("GET"));
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(1);
    await POST(req("POST"));
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(2);
  });

  it("记为晚餐写入一条已保存的餐食", async () => {
    await GET(req("GET"));
    const res = await use(req("POST", "http://x/api/recipes/use", { date: today(), mealType: "dinner", recipeId: "r1" }));
    expect(res.status).toBe(201);
    const meals = await mealsOfDay(7, today());
    expect(meals[0]!.items.map((i) => i.name)).toEqual(["番茄牛腩", "杂粮饭"]);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/recipes.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`lib/server/repo/recipes.ts`：
```ts
import { database } from "../db";
import type { MealType } from "@/lib/calc/meal-type";
import type { Recipe } from "../recipes";

export async function getRecipes(userId: number, date: string, mealType: MealType): Promise<Recipe[] | null> {
  const [rows] = await database().query<any[]>("SELECT content FROM recipe_cache WHERE user_id = ? AND date = ? AND meal_type = ?", [userId, date, mealType]);
  return rows[0] ? (typeof rows[0].content === "string" ? JSON.parse(rows[0].content) : rows[0].content) : null;
}

export async function saveRecipes(userId: number, date: string, mealType: MealType, recipes: Recipe[]) {
  await database().query("INSERT INTO recipe_cache (user_id, date, meal_type, content) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE content = VALUES(content), generated_at = CURRENT_TIMESTAMP", [userId, date, mealType, JSON.stringify(recipes)]);
}
```

`lib/server/recipes.ts`：
```ts
import { z } from "zod";
import { aiChat } from "./toolbox";
import { HttpError } from "./errors";
import { loadToday } from "./today";
import { listDishes } from "./repo/dishes";
import { mealsBetween } from "./repo/meals";
import { addDays, today as todayStr } from "./time";
import { MEAL_LABEL, type MealType } from "@/lib/calc/meal-type";

const Item = z.object({ name: z.string().min(1).max(32), grams: z.number().int().min(1).max(2000), kcalPer100g: z.number().min(0).max(900), proteinPer100g: z.number().min(0).max(100), carbPer100g: z.number().min(0).max(100), fatPer100g: z.number().min(0).max(100) });
const RecipeOut = z.object({
  name: z.string().min(1).max(40), kcal: z.number().int().min(50).max(2000), proteinG: z.number().min(0), carbG: z.number().min(0), fatG: z.number().min(0),
  note: z.string().max(40), ingredients: z.string().min(1).max(200), steps: z.array(z.string().min(1).max(80)).min(1).max(8), items: z.array(Item).min(1).max(6),
}).refine((r) => { const k = r.items.reduce((s, i) => s + (i.kcalPer100g * i.grams) / 100, 0); return Math.abs(k - r.kcal) <= r.kcal * 0.15; }, "热量与食材合计不一致");
const Out = z.object({ recipes: z.array(RecipeOut).min(2).max(3) });

export type Recipe = z.infer<typeof RecipeOut> & { id: string };

export function nextMealType(hour: number): MealType {
  if (hour < 10) return "lunch";
  if (hour < 15) return "dinner";
  if (hour < 21) return "snack";
  return "breakfast";
}

export async function generateRecipes(userId: number, date: string, mealType: MealType): Promise<Recipe[]> {
  const t = await loadToday(userId, date);
  const favorites = (await listDishes(userId)).slice(0, 15).map((d) => d.name);
  const recent = [...new Set((await mealsBetween(userId, todayStr(addDays(new Date(`${date}T12:00:00+08:00`), -6)), date)).flatMap((m) => m.items.map((i) => i.name)))];
  const gap = t.budget ? { leftKcal: t.leftKcal, proteinG: Math.max(0, t.budget.proteinG - t.eaten.protein), carbG: Math.max(0, t.budget.carbG - t.eaten.carb), fatG: Math.max(0, t.budget.fatG - t.eaten.fat) } : null;
  const out = await aiChat(userId, {
    purpose: "text", responseFormat: "json", maxTokens: 1800,
    messages: [
      { role: "system", content: `你是家常菜营养师。为「${MEAL_LABEL[mealType]}」推荐 2–3 个方案，家里能做、食材好买。优先用用户常吃的菜，避免和最近 7 天重复太多；热量不超过剩余热量，优先补营养缺口。每个方案给：name、kcal（整数）、proteinG、carbG、fatG、note（一句话理由，不超过 20 字）、ingredients（用料）、steps（2–6 步做法）、items（组成食物：name、grams、每 100 克 kcalPer100g/proteinPer100g/carbPer100g/fatPer100g，合计热量要与 kcal 一致）。只输出 JSON：{"recipes":[...]}` },
      { role: "user", content: JSON.stringify({ gap, favorites, recent }) },
    ],
  });
  try {
    return Out.parse(JSON.parse(out.content)).recipes.map((r, i) => ({ ...r, id: `r${i + 1}` }));
  } catch {
    throw new HttpError(502, "AI_BAD_OUTPUT");
  }
}
```

`app/api/recipes/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { generateRecipes, nextMealType } from "@/lib/server/recipes";
import { getRecipes, saveRecipes } from "@/lib/server/repo/recipes";
import { addDays, today } from "@/lib/server/time";
import { MEAL_TYPES, type MealType } from "@/lib/calc/meal-type";
import { errorResponse, json } from "@/lib/server/errors";

function target(req: Request) {
  const hour = Number(new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "numeric", hour12: false }).format(new Date()));
  const q = new URL(req.url).searchParams.get("meal") as MealType | null;
  const mealType = q && MEAL_TYPES.includes(q) ? q : nextMealType(hour);
  // 晚上推荐的是明天早餐
  const date = !q && mealType === "breakfast" && hour >= 21 ? today(addDays(new Date(), 1)) : today();
  return { mealType, date };
}

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const { mealType, date } = target(req);
    let recipes = await getRecipes(me.userId, date, mealType);
    if (!recipes) { recipes = await generateRecipes(me.userId, today(), mealType); await saveRecipes(me.userId, date, mealType, recipes); }
    return json({ mealType, date, recipes });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const { mealType, date } = target(req);
    const recipes = await generateRecipes(me.userId, today(), mealType);
    await saveRecipes(me.userId, date, mealType, recipes);
    return json({ mealType, date, recipes });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/recipes/use/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { getRecipes } from "@/lib/server/repo/recipes";
import { createSavedMeal } from "@/lib/server/repo/meals";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]), recipeId: z.string().regex(/^r[1-3]$/) });

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    const r = (await getRecipes(me.userId, p.data.date, p.data.mealType))?.find((x) => x.id === p.data.recipeId);
    if (!r) throw new HttpError(404, "NOT_FOUND");
    const mealId = await createSavedMeal(me.userId, { date: p.data.date, mealType: p.data.mealType, items: r.items.map((i) => ({ ...i, source: "manual" as const, dishId: null, edited: false, pickedFromLibrary: false })) });
    return json({ mealId }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
```
注意：`writeItems` 会把 `source === "manual"` 的项写入我的菜品。本接口需要不写入：在 `ConfirmItem` 里增加可选字段 `fromRecipe?: boolean`，`writeItems` 中自动沉淀的条件改为 `!dishId && !i.fromRecipe && (i.edited || i.source === "manual")`，本接口传 `fromRecipe: true`。补一条断言到测试「记为晚餐」：`expect(await listDishes(7)).toHaveLength(0)`（顶部 `import { listDishes } from "@/lib/server/repo/dishes";`）。

- [x] **Step 4：界面**

- `app/food/FoodClient.tsx`：顶部 `.seg` 改为「记录 / 我的菜品 / 食谱」，支持 `#recipes`。食谱页签移植自 `../toolbox/prototype/v2/health/food.html` 的食谱部分：分区标题「{餐次}」+「还可以吃 N 千卡」，2–3 个方案卡（碗形线条图标、名称、热量与三大营养素、`note`、「用料与做法」可展开、「记为{餐次}」按钮 → `POST /api/recipes/use`，成功后按钮变「已记录」并禁用）；底部「换一批」→ `POST /api/recipes`；加载中显示两个骨架卡片；失败显示「推荐暂时生成不了」+「重试」。
- `app/TodayClient.tsx`：右栏「建议」之后新增「{餐次}吃什么」卡片（`GET /api/recipes`，展示第一个方案：名称、热量 · 蛋白质 · `note`，右侧「记为{餐次}」按钮），标题行右侧「更多」→ `/food#recipes`；失败时整卡不显示。

- [x] **Step 5：运行测试并手动验收**

Run: `pnpm test tests/recipes.test.ts tests/meals.test.ts`
Expected: 全部 PASS。

手动：今日页出现「晚餐吃什么」（时间不同餐次不同）；点「记为晚餐」后今日页晚餐出现记录；饮食页「食谱」页签可换一批；三宽度检查。

- [x] **检查点：** `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 6：健康周报

**Files:**
- Create: `lib/calc/week.ts`、`lib/server/repo/weekly.ts`、`lib/server/weekly.ts`、`app/api/weekly/route.ts`、`app/weekly/page.tsx`、`app/weekly/WeeklyClient.tsx`
- Modify: `app/data/DataClient.tsx`（顶部追加「健康周报」入口行）、`app/me/MeClient.tsx`（「更多」分组追加「健康周报」）
- Test: `tests/weekly.test.ts`

**Interfaces:**
- Produces：
  - `weekStart(date: string): string`（所在周周一）；`weekDays(start: string): string[]`（7 天）
  - `type WeekStats = { start: string; end: string; recordedDays: number; avgKcal: number | null; budgetKcal: number | null; daily: Array<{ date: string; kcal: number }>; weightStart: number | null; weightEnd: number | null; weightChange: number | null; avgSleepMin: number | null; avgBedTime: string | null; avgSteps: number | null; workoutMinutes: number }`
  - `computeWeekStats(userId, start): Promise<WeekStats>`（程序计算，不用 AI）
  - `generateWeekNotes(userId, stats: WeekStats, prev: WeekStats | null): Promise<Array<{ title: string; detail: string }>>`（3–4 条，最后一条为「下周先做一件事」）
  - `GET /api/weekly?week=YYYY-MM-DD`（任一天，缺省本周）→ `{ stats, prevStats, notes, generatedOn, isCurrentWeek }`：已有缓存且（不是本周，或 `generatedOn` 为今天）直接返回；否则重新计算与生成并缓存

- [x] **Step 1：写失败测试**

`tests/weekly.test.ts`：
```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { weekDays, weekStart } from "@/lib/calc/week";
import { computeWeekStats } from "@/lib/server/weekly";
import { upsertWeight } from "@/lib/server/repo/weights";
import { upsertSleep, mergeActivity } from "@/lib/server/repo/metrics";
import { createSavedMeal } from "@/lib/server/repo/meals";
import { GET } from "@/app/api/weekly/route";

const item = (kcal: number) => ({ name: "饭", grams: 100, kcalPer100g: kcal, proteinPer100g: 0, carbPer100g: 0, fatPer100g: 0, source: "manual" as const, dishId: null, edited: false, pickedFromLibrary: false, fromRecipe: true });

describe("自然周", () => {
  it("周一为一周开始", () => {
    expect(weekStart("2026-11-28")).toBe("2026-11-23");
    expect(weekStart("2026-11-23")).toBe("2026-11-23");
    expect(weekDays("2026-11-23")).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
  });
});

describe("周报", () => {
  let f: Awaited<ReturnType<typeof startFakeToolbox>>;
  beforeEach(async () => {
    await resetDb();
    f = await startFakeToolbox({ users: { t: { userId: 7, username: "zm", nickname: "张明", role: "user" } }, chat: () => ({ content: JSON.stringify({ items: [{ title: "减重节奏刚好", detail: "一周降 0.5 公斤。" }, { title: "睡得越来越晚", detail: "平均 02:32 入睡。" }, { title: "下周先做一件事", detail: "1 点前放下手机。" }] }) }) });
  });
  afterEach(() => f.close());

  it("程序计算统计值", async () => {
    await upsertWeight(7, "2026-11-23", 76.1);
    await upsertWeight(7, "2026-11-28", 75.6);
    await createSavedMeal(7, { date: "2026-11-23", mealType: "lunch", items: [item(1800)] });
    await createSavedMeal(7, { date: "2026-11-24", mealType: "lunch", items: [item(1600)] });
    await upsertSleep(7, "2026-11-23", { totalMin: 420, bedTime: "02:00" }, null);
    await upsertSleep(7, "2026-11-24", { totalMin: 480, bedTime: "03:00" }, null);
    await mergeActivity(7, "2026-11-23", { steps: 6000 }, null);
    const s = await computeWeekStats(7, "2026-11-23");
    expect(s).toMatchObject({ start: "2026-11-23", end: "2026-11-29", recordedDays: 2, avgKcal: 1700, weightStart: 76.1, weightEnd: 75.6, weightChange: -0.5, avgSleepMin: 450, avgBedTime: "02:30", avgSteps: 6000 });
    expect(s.daily).toHaveLength(7);
  });

  it("过去的周只生成一次", async () => {
    const req = () => new Request("http://x/api/weekly?week=2026-11-16", { headers: { cookie: "tb_session=t" } });
    const b = await (await GET(req())).json();
    expect(b.notes).toHaveLength(3);
    expect(b.isCurrentWeek).toBe(false);
    await GET(req());
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(1);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/weekly.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`lib/calc/week.ts`：
```ts
const toUtc = (d: string) => { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return Date.UTC(y, m - 1, dd); };
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function weekStart(date: string): string {
  const t = toUtc(date);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // 周一=0
  return fmt(t - dow * 86_400_000);
}

export function weekDays(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => fmt(toUtc(start) + i * 86_400_000));
}
```

`lib/server/repo/weekly.ts`：
```ts
import { database } from "../db";

export async function getWeekly(userId: number, start: string) {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(generated_on, '%Y-%m-%d') AS g, stats, notes FROM weekly_reports WHERE user_id = ? AND week_start = ?", [userId, start]);
  const p = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
  return rows[0] ? { generatedOn: rows[0].g as string, stats: p(rows[0].stats), notes: p(rows[0].notes) } : null;
}

export async function saveWeekly(userId: number, start: string, generatedOn: string, stats: unknown, notes: unknown) {
  await database().query(
    "INSERT INTO weekly_reports (user_id, week_start, generated_on, stats, notes) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE generated_on = VALUES(generated_on), stats = VALUES(stats), notes = VALUES(notes)",
    [userId, start, generatedOn, JSON.stringify(stats), JSON.stringify(notes)],
  );
}
```

`lib/server/weekly.ts`：
```ts
import { z } from "zod";
import { aiChat } from "./toolbox";
import { HttpError } from "./errors";
import { weightSeries } from "./repo/weights";
import { mealsBetween } from "./repo/meals";
import { activitySeries, sleepSeries } from "./repo/metrics";
import { workoutsBetween } from "./repo/manual";
import { loadToday } from "./today";
import { weekDays } from "@/lib/calc/week";

export type WeekStats = {
  start: string; end: string; recordedDays: number; avgKcal: number | null; budgetKcal: number | null; daily: Array<{ date: string; kcal: number }>;
  weightStart: number | null; weightEnd: number | null; weightChange: number | null; avgSleepMin: number | null; avgBedTime: string | null; avgSteps: number | null; workoutMinutes: number;
};
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

function avgClock(ts: string[]): string | null {
  if (!ts.length) return null;
  const m = ts.map((t) => { const [h, mm] = t.split(":").map(Number) as [number, number]; return (h < 12 ? h + 24 : h) * 60 + mm; });
  const a = Math.round(m.reduce((x, y) => x + y, 0) / m.length) % 1440;
  return `${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

export async function computeWeekStats(userId: number, start: string): Promise<WeekStats> {
  const days = weekDays(start);
  const end = days[6]!;
  const meals = await mealsBetween(userId, start, end);
  const daily = days.map((d) => ({ date: d, kcal: meals.filter((m) => m.date === d).reduce((s, m) => s + m.totals.kcal, 0) }));
  const recorded = daily.filter((d) => d.kcal > 0);
  const w = await weightSeries(userId, start, end);
  const sleeps = await sleepSeries(userId, start, end);
  const acts = await activitySeries(userId, start, end);
  const t = await loadToday(userId, end);
  return {
    start, end, recordedDays: recorded.length, avgKcal: avg(recorded.map((d) => d.kcal)), budgetKcal: t.budget?.kcal ?? null, daily,
    weightStart: w[0]?.kg ?? null, weightEnd: w.at(-1)?.kg ?? null, weightChange: w.length >= 2 ? Math.round((w.at(-1)!.kg - w[0]!.kg) * 10) / 10 : null,
    avgSleepMin: avg(sleeps.map((s) => s.totalMin)), avgBedTime: avgClock(sleeps.map((s) => s.bedTime).filter((x): x is string => !!x)),
    avgSteps: avg(acts.map((a) => a.steps).filter((x): x is number => x != null)),
    workoutMinutes: (await workoutsBetween(userId, start, end)).reduce((s, x) => s + x.minutes, 0),
  };
}

const Out = z.object({ items: z.array(z.object({ title: z.string().min(2).max(20), detail: z.string().min(4).max(120) })).min(3).max(4) });

export async function generateWeekNotes(userId: number, stats: WeekStats, prev: WeekStats | null) {
  const out = await aiChat(userId, {
    purpose: "text", responseFormat: "json", maxTokens: 800,
    messages: [
      { role: "system", content: "你是用户的私人健康顾问。根据本周与上周数据写 3–4 条周报要点：每条短标题（不超过 12 字）+ 一句具体说明（引用数字、与上周对比）。最后一条标题固定为「下周先做一件事」，只给一件最容易做到的事。语气平实，不用感叹号。只输出 JSON：{\"items\":[{\"title\":\"\",\"detail\":\"\"}]}" },
      { role: "user", content: JSON.stringify({ thisWeek: stats, lastWeek: prev }) },
    ],
  });
  try {
    return Out.parse(JSON.parse(out.content)).items;
  } catch {
    throw new HttpError(502, "AI_BAD_OUTPUT");
  }
}
```

`app/api/weekly/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { computeWeekStats, generateWeekNotes } from "@/lib/server/weekly";
import { getWeekly, saveWeekly } from "@/lib/server/repo/weekly";
import { weekStart, weekDays } from "@/lib/calc/week";
import { addDays, today } from "@/lib/server/time";
import { errorResponse, json } from "@/lib/server/errors";

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const q = new URL(req.url).searchParams.get("week");
    const now = today();
    const start = weekStart(q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : now);
    const isCurrentWeek = start === weekStart(now);
    const prevStart = weekStart(today(addDays(new Date(`${start}T12:00:00+08:00`), -7)));
    const prevStats = await computeWeekStats(me.userId, prevStart);
    const cached = await getWeekly(me.userId, start);
    if (cached && (!isCurrentWeek || cached.generatedOn === now)) return json({ ...cached, prevStats, isCurrentWeek, days: weekDays(start) });
    const stats = await computeWeekStats(me.userId, start);
    const notes = await generateWeekNotes(me.userId, stats, prevStats.recordedDays ? prevStats : null);
    await saveWeekly(me.userId, start, now, stats, notes);
    return json({ stats, prevStats, notes, generatedOn: now, isCurrentWeek, days: weekDays(start) });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：界面**

`app/weekly/page.tsx`：`pageUser("/weekly")`，`<Shell active="data" title="健康周报" back={{ href: "/data", label: "数据" }}>` + `<WeeklyClient />`。
`WeeklyClient` 移植自 `../toolbox/prototype/v2/health/weekly.html`：周切换（‹ M月D日 – M月D日 ›，不能切到未来周；本周标题旁小字「本周至今」）；概览四格（平均摄入 vs 预算差、体重变化、平均睡眠与平均入睡、日均步数，与上周比较的升降用绿 / 橙）；每日摄入柱图（`BarChart`，`line` 为预算）；「这周怎么样」要点列表（`notes`）；底部「问问这份周报」→ `/ask?q=帮我解读 M月D日那一周的周报`。加载中显示骨架；`AI_BAD_OUTPUT` 时只显示统计部分，要点区显示「要点暂时生成不了」+「重试」。
`app/data/DataClient.tsx` 顶部（范围切换下方）追加分组行「健康周报」（副标题本周日期范围与体重变化）→ `/weekly`；`MeClient` 「更多」分组追加「健康周报」行。

- [x] **Step 5：运行测试并手动验收**

Run: `pnpm test tests/weekly.test.ts`
Expected: PASS。

手动：数据页 → 健康周报，切换到上一周、再回本周；同一天重复打开不重复调用 AI（百宝箱后台调用记录不增加）；三宽度检查。

- [x] **检查点：** `pnpm test`、`pnpm typecheck`、`pnpm build` 全部通过。（不提交）

---

## 自查记录

- 设计文档二期范围：手动运动（任务 2、3，计入预算）、血压 / 血糖 / 腰围（任务 2、3）、食谱推荐与首页今日推荐（任务 5）、家人授权只读查看（任务 1、4）、AI 健康周报（任务 6）全部覆盖。
- 修改一期代码的位置都已写明：`today.ts` 的 `burnKcal`、`meals.ts` 的 `ConfirmItem.fromRecipe` 与自动沉淀条件、`ask/tools.ts`、`export.ts`、`RecordSheet.tsx`、`DataClient.tsx`、`MeClient.tsx`、`TodayClient.tsx`、`FoodClient.tsx`。
- 类型一致：`Scope`、`ShareRow`、`ManualRow`、`Workout`、`Recipe`、`WeekStats` 定义后引用一致；`fromRecipe` 在任务 5 引入，任务 6 测试使用前已存在。
