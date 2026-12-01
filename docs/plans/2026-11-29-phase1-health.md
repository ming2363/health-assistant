# 健康小助手（health-assistant）一期实现计划

> **给执行代理：** 必须使用子技能 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 按任务逐个执行。步骤用复选框（`- [ ]`）跟踪。

**目标：** 实现健康小助手一期：健康档案与按天数设定的目标、热量预算、饮食记录（拍照 / 文字 / 语音，AI 识别 + 我的菜品向量匹配）、体重、喝水、健康数据导入（体重体脂、睡眠、步数运动、心率血氧压力）、数据趋势、首页总体建议、健康问答（工具调用 + 流式）、数据导出（Excel / CSV）、百宝箱首页卡片。

**架构：** 独立 Next.js 16 项目，`basePath: '/health'`，与百宝箱同域部署。自身不做登录：每个请求读 `tb_session` Cookie，调百宝箱 `/api/internal/auth/verify` 换身份（内存缓存 60 秒）；所有大模型调用走百宝箱内部 AI 网关。纯计算放 `lib/calc/`（前后端共用、可单测），数据访问放 `lib/server/repo/`，AI 相关流程放 `lib/server/{recognize,import,ask}/`。图片存服务器磁盘，按用户隔离读取。

**技术栈：** Node.js ≥ 24、pnpm、Next.js 16.3.x、React 19、TypeScript 5.9、Zod 4、Vitest 3、mysql2 3.x、exceljs 4.x。

**依据：** `docs/01-system-design.md`（第 2–9 节，含 5.1–5.7）；百宝箱 `../toolbox/docs/01-system-design.md` 第 3.2 节接入协议；界面以 `../toolbox/prototype/v2/health/` 为准；百宝箱一期计划 `../toolbox/docs/plans/2026-11-29-phase1-toolbox.md`（内部接口字段）。

**前置条件：** 百宝箱一期计划任务 1–10 已完成（数据库容器、内部接口可用），并在百宝箱后台为 `health` 重置过应用凭证。

## 全局约束

- 目录约定同百宝箱：根目录 `app/`、`components/`、`lib/`、`db/`、`scripts/`、`tests/`，别名 `@/*`。`basePath: '/health'`，本机端口 3001，数据库 `health`（测试库 `health_test`），与百宝箱共用 3307 端口的 MySQL 容器。
- 代码注释、界面文案、文档一律简体中文；界面不写预告流程、解释后果的说明小字；不用 emoji；界面上不出现「小米」「米家」「截图」字样，导入功能叫「健康数据导入」。
- 样式复制 `../toolbox/prototype/v2/assets/ios.css`；品牌色 `#D0312D`；375 / 768 / 1440 三个宽度显示正常、无横向滚动。
- 手机底部标签栏：「今日 / 饮食 / 记录（中间突出红色圆形按钮）/ 问答 / 数据」；「我的」从今日页右上角头像进入；电脑侧栏顶部红色「记录」按钮。
- 热量预算由程序计算：Mifflin-St Jeor（男 `10w+6.25h−5a+5`，女 `−161`）；活动系数 1.2 / 1.375 / 1.55 / 1.725；每周减重 = (当前体重 − 目标体重) ÷ 剩余天数 × 7；每日缺口 = 每周减重 × 7700 ÷ 7；预算下限男 1500、女 1200；蛋白质 1.2g/kg；脂肪 = 预算 × 25% ÷ 9；碳水 = 剩余热量 ÷ 4；喝水 = 体重 × 30ml 取整到 50。
- 餐次按时间预选：早 4–10、午 10–15、晚 15–21、其余加餐。
- 营养按每 100g 存储，展示值 = 每100g值 × 克数 ÷ 100。
- 拍照识别的菜品候选：图片向量与本人「我的菜品」参考图做余弦相似度，取前 3 个且相似度 ≥ 0.75 的候选交给视觉模型确认；每道菜参考图最多 10 张。
- 图片前端压缩：最长边 1280px、JPEG 质量 0.8；单张上传上限 3MB；存 `UPLOAD_DIR/{userId}/{yyyy}/{mm}/{uuid}.jpg`。
- 问答单次最多 5 轮工具调用。
- 所有查询带 `user_id` 条件。
- **Git：用户规定未经明确要求不得执行 `git add`/`git commit`/`git push`。** 每个任务结尾的「检查点」只运行测试和类型检查，不做提交。

## 文件结构

```
health-assistant/
  package.json  tsconfig.json  next.config.ts  vitest.config.ts  .env.example
  db/migrations/001_init.sql
  scripts/migrate.mjs                    # 与百宝箱相同
  lib/calc/        budget.ts  goal.ts  nutrition.ts  meal-type.ts  format.ts
  lib/server/      env.ts  db.ts  time.ts  errors.ts
                   toolbox.ts            # 调百宝箱内部接口（会话校验 / AI）
                   auth.ts               # requireUser（接口）/ pageUser（页面）
                   storage.ts            # 图片存取
                   repo/profile.ts  repo/goal.ts  repo/weights.ts  repo/water.ts
                   repo/meals.ts  repo/dishes.ts  repo/metrics.ts  repo/chat.ts  repo/advice.ts
                   today.ts              # 今日页 / 首页卡片聚合
                   recognize/cosine.ts  recognize/meal.ts
                   import/health-image.ts
                   ask/tools.ts  ask/sse.ts  ask/run.ts
                   advice.ts  export.ts
  app/             layout.tsx  ios.css  page.tsx(今日)  meal/  food/  ask/  data/  import/  me/  onboarding/
                   api/**/route.ts
  components/      Shell.tsx  RecordSheet.tsx  Sheet.tsx  Icons.tsx  LineChart.tsx  BarChart.tsx  Ring.tsx
                   compress.ts（客户端图片压缩） VoiceButton.tsx
  tests/           helpers/env.ts  helpers/db.ts  helpers/fake-toolbox.ts  *.test.ts
```

---

### 任务 1：项目脚手架、数据表与百宝箱客户端

**Files:**
- Create: `package.json`、`tsconfig.json`、`next.config.ts`、`vitest.config.ts`、`.env.example`、`db/migrations/001_init.sql`、`scripts/migrate.mjs`、`lib/server/env.ts`、`lib/server/db.ts`、`lib/server/time.ts`、`lib/server/errors.ts`、`lib/server/toolbox.ts`、`lib/server/auth.ts`、`tests/helpers/env.ts`、`tests/helpers/db.ts`、`tests/helpers/fake-toolbox.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Produces:
  - `database()`、`today()`、`addDays()`、`HttpError`、`json()`、`errorResponse()`：与百宝箱同名同实现（从 `../toolbox/lib/server/{db,time,errors}.ts` 复制；`env.ts` 见下）。
  - `type Me = { userId: number; username: string; nickname: string; role: "admin" | "user" }`
  - `verifyToken(token: string): Promise<Me | null>`（调百宝箱，60 秒内存缓存，键为令牌 SHA-256）
  - `aiChat(userId: number, req: { purpose: "text" | "vision"; messages: unknown[]; tools?: unknown[]; toolChoice?: unknown; responseFormat?: "json" | "text"; maxTokens?: number }): Promise<{ content: string; toolCalls: ToolCall[] }>`，`type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } }`
  - `aiChatStream(userId, req): Promise<ReadableStream<Uint8Array>>`（百宝箱返回的 SSE 原样）
  - `aiEmbed(userId: number, inputs: Array<{ text: string } | { image: string }>): Promise<number[][]>`
  - `aiAsr(userId: number, file: Blob, filename: string): Promise<string>`
  - 以上 AI 函数在百宝箱返回 429 时抛 `HttpError(429, <百宝箱返回的 code>)`，其他非 2xx 抛 `HttpError(502, "AI_UNAVAILABLE")`
  - `requireUser(req: Request): Promise<Me>`（无 Cookie 或无效抛 `HttpError(401, "UNAUTHORIZED")`）
  - `pageUser(): Promise<Me>`（服务端组件用；未登录时 `redirect` 到 `/login?redirect=/health/...`，用 `headers()` 取 host 拼绝对地址，避免被 basePath 前缀）
  - 测试工具：`startFakeToolbox(opts?: { users?: Record<string, Me>; chat?: (body: any) => any; stream?: (body: any) => string[]; embed?: (body: any) => number[][]; asr?: () => string }): Promise<{ url: string; calls: Array<{ path: string; body: any }>; close(): Promise<void> }>`

- [x] **Step 1：配置文件**

`package.json`：
```json
{
  "name": "health-assistant",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "next dev -p 3001",
    "build": "next build",
    "start": "next start -p 3001",
    "migrate": "node --env-file=.env scripts/migrate.mjs",
    "migrate:test": "node --env-file=.env.test scripts/migrate.mjs",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "exceljs": "^4.4.0",
    "mysql2": "^3.24.4",
    "next": "16.3.6",
    "react": "^19.3.0",
    "react-dom": "^19.3.0",
    "zod": "4.6.5"
  },
  "devDependencies": {
    "@types/node": "^24.13.6",
    "@types/react": "^19.3.0",
    "@types/react-dom": "^19.3.0",
    "typescript": "5.9.2",
    "vitest": "3.2.4"
  }
}
```
`tsconfig.json`、`vitest.config.ts`：从百宝箱复制（`vitest.config.ts` 的 `setupFiles` 同样指向 `tests/helpers/env.ts`、`fileParallelism: false`）。
`scripts/migrate.mjs`：从百宝箱复制。

`next.config.ts`：
```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  basePath: "/health",
  poweredByHeader: false,
  serverExternalPackages: ["exceljs"],
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};

export default nextConfig;
```

`.env.example`（复制为 `.env` 与 `.env.test`；测试库 `MYSQL_DATABASE=health_test`，`.env.test` 的 `TOOLBOX_APP_SECRET` 填任意非空值如 `test`，`TOOLBOX_INTERNAL_URL` 在测试中由假服务覆盖）：
```
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3307
MYSQL_USER=root
MYSQL_PASSWORD=devpass
MYSQL_DATABASE=health
TOOLBOX_INTERNAL_URL=http://localhost:3000
TOOLBOX_APP_CODE=health
TOOLBOX_APP_SECRET=
UPLOAD_DIR=./data/uploads
```

`lib/server/env.ts`：
```ts
import { z } from "zod";

const schema = z.object({
  MYSQL_HOST: z.string().min(1),
  MYSQL_PORT: z.coerce.number().default(3306),
  MYSQL_USER: z.string().min(1),
  MYSQL_PASSWORD: z.string().default(""),
  MYSQL_DATABASE: z.string().min(1),
  TOOLBOX_INTERNAL_URL: z.string().url(),
  TOOLBOX_APP_CODE: z.string().min(1),
  TOOLBOX_APP_SECRET: z.string().min(1),
  UPLOAD_DIR: z.string().default("./data/uploads"),
});
export type Env = z.infer<typeof schema>;

// 测试会在运行中修改 TOOLBOX_INTERNAL_URL，因此不缓存
export function env(): Env {
  return schema.parse(process.env);
}
```

- [x] **Step 2：一期数据表**

`db/migrations/001_init.sql`：
```sql
CREATE TABLE profiles (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  sex ENUM('male','female') NOT NULL,
  birthday DATE NOT NULL,
  height_cm DECIMAL(5,1) NOT NULL,
  activity_level DECIMAL(4,3) NOT NULL,
  kcal_budget_override INT NULL,
  water_goal_override INT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE goals (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  start_date DATE NOT NULL,
  start_weight DECIMAL(5,1) NOT NULL,
  target_weight DECIMAL(5,1) NOT NULL,
  plan_days INT UNSIGNED NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE weights (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  weight_kg DECIMAL(5,1) NOT NULL,
  source ENUM('manual','import') NOT NULL DEFAULT 'manual',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_date (user_id, date)
);

CREATE TABLE water_logs (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  ml INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_date (user_id, date)
);

CREATE TABLE dishes (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(32) NOT NULL,
  portion_grams INT UNSIGNED NOT NULL,
  kcal_per100g DECIMAL(6,1) NOT NULL,
  protein_per100g DECIMAL(5,1) NOT NULL DEFAULT 0,
  carb_per100g DECIMAL(5,1) NOT NULL DEFAULT 0,
  fat_per100g DECIMAL(5,1) NOT NULL DEFAULT 0,
  source ENUM('photo','auto') NOT NULL,
  use_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_name (user_id, name)
);

CREATE TABLE dish_images (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  dish_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  image_path VARCHAR(255) NOT NULL,
  embedding JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user (user_id),
  KEY idx_dish (dish_id)
);

CREATE TABLE meals (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  meal_type ENUM('breakfast','lunch','dinner','snack') NOT NULL,
  photo_path VARCHAR(255) NULL,
  photo_embedding JSON NULL,
  input_text VARCHAR(500) NULL,
  status ENUM('recognizing','pending_confirm','failed','saved') NOT NULL,
  fail_reason VARCHAR(32) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_user_date (user_id, date)
);

CREATE TABLE meal_items (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  meal_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(32) NOT NULL,
  grams INT UNSIGNED NOT NULL,
  kcal_per100g DECIMAL(6,1) NOT NULL,
  protein_per100g DECIMAL(5,1) NOT NULL DEFAULT 0,
  carb_per100g DECIMAL(5,1) NOT NULL DEFAULT 0,
  fat_per100g DECIMAL(5,1) NOT NULL DEFAULT 0,
  source ENUM('ai','dish','manual') NOT NULL,
  dish_id BIGINT UNSIGNED NULL,
  edited TINYINT(1) NOT NULL DEFAULT 0,
  KEY idx_meal (meal_id)
);

CREATE TABLE body_compositions (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  measured_at DATETIME NOT NULL,
  data JSON NOT NULL,
  source ENUM('import','manual') NOT NULL DEFAULT 'import',
  image_path VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_date (user_id, date)
);

CREATE TABLE sleeps (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  total_min INT UNSIGNED NOT NULL,
  data JSON NOT NULL,
  source ENUM('import','manual') NOT NULL DEFAULT 'import',
  image_path VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_date (user_id, date)
);

CREATE TABLE activities (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  data JSON NOT NULL,
  source ENUM('import','manual') NOT NULL DEFAULT 'import',
  image_path VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_date (user_id, date)
);

CREATE TABLE advice_cache (
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  content JSON NOT NULL,
  generated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, date)
);

CREATE TABLE chat_sessions (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_user (user_id, updated_at)
);

CREATE TABLE chat_messages (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  session_id BIGINT UNSIGNED NOT NULL,
  role ENUM('user','assistant') NOT NULL,
  content TEXT NOT NULL,
  steps JSON NULL,
  data_refs JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_session (session_id)
);
```
说明：`body_compositions.data`、`sleeps.data`、`activities.data` 存识别出的字段（键名见任务 11 的 Zod 结构），只把查询要用的 `date`、`total_min` 单独成列。

- [x] **Step 3：百宝箱客户端与鉴权**

`lib/server/toolbox.ts`：
```ts
import crypto from "node:crypto";
import { env } from "./env";
import { HttpError } from "./errors";

export type Me = { userId: number; username: string; nickname: string; role: "admin" | "user" };
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ChatReq = { purpose: "text" | "vision"; messages: unknown[]; tools?: unknown[]; toolChoice?: unknown; responseFormat?: "json" | "text"; maxTokens?: number };

const cache = new Map<string, { me: Me | null; at: number }>();
const TTL = 60_000;

function headers(json = true): Record<string, string> {
  const e = env();
  return { ...(json ? { "content-type": "application/json" } : {}), "x-app-code": e.TOOLBOX_APP_CODE, "x-app-secret": e.TOOLBOX_APP_SECRET };
}

async function call(path: string, init: RequestInit): Promise<Response> {
  const res = await fetch(`${env().TOOLBOX_INTERNAL_URL}${path}`, init).catch(() => null);
  if (!res) throw new HttpError(502, "AI_UNAVAILABLE");
  if (res.status === 429) throw new HttpError(429, (await res.json().catch(() => ({}))).code ?? "USER_QUOTA_EXCEEDED");
  if (!res.ok) throw new HttpError(502, "AI_UNAVAILABLE");
  return res;
}

// 会话校验：结果缓存 60 秒，减少每个请求都去百宝箱
export async function verifyToken(token: string): Promise<Me | null> {
  const key = crypto.createHash("sha256").update(token).digest("hex");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.me;
  const res = await fetch(`${env().TOOLBOX_INTERNAL_URL}/api/internal/auth/verify`, { method: "POST", headers: headers(), body: JSON.stringify({ sessionToken: token }) }).catch(() => null);
  const me: Me | null = res?.ok ? await res.json() : null;
  if (res && (res.ok || res.status === 401)) cache.set(key, { me, at: Date.now() });
  return me;
}

export function clearAuthCache() {
  cache.clear();
}

function chatBody(userId: number, r: ChatReq, stream: boolean) {
  return JSON.stringify({ userId, purpose: r.purpose, messages: r.messages, tools: r.tools, tool_choice: r.toolChoice, responseFormat: r.responseFormat ?? "text", maxTokens: r.maxTokens, stream });
}

export async function aiChat(userId: number, r: ChatReq): Promise<{ content: string; toolCalls: ToolCall[] }> {
  const res = await call("/api/internal/ai/chat", { method: "POST", headers: headers(), body: chatBody(userId, r, false) });
  const j = await res.json();
  return { content: j.content ?? "", toolCalls: j.toolCalls ?? [] };
}

export async function aiChatStream(userId: number, r: ChatReq): Promise<ReadableStream<Uint8Array>> {
  const res = await call("/api/internal/ai/chat", { method: "POST", headers: headers(), body: chatBody(userId, r, true) });
  return res.body!;
}

export async function aiEmbed(userId: number, inputs: Array<{ text: string } | { image: string }>): Promise<number[][]> {
  const res = await call("/api/internal/ai/embed", { method: "POST", headers: headers(), body: JSON.stringify({ userId, inputs }) });
  return (await res.json()).vectors;
}

export async function aiAsr(userId: number, file: Blob, filename: string): Promise<string> {
  const form = new FormData();
  form.set("userId", String(userId));
  form.set("file", file, filename);
  const res = await call("/api/internal/ai/asr", { method: "POST", headers: headers(false), body: form });
  return (await res.json()).text;
}
```

`lib/server/auth.ts`：
```ts
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { HttpError } from "./errors";
import { verifyToken, type Me } from "./toolbox";

function readToken(req: Request): string | null {
  const m = /(?:^|;\s*)tb_session=([^;]+)/.exec(req.headers.get("cookie") ?? "");
  return m ? decodeURIComponent(m[1]!) : null;
}

export async function requireUser(req: Request): Promise<Me> {
  const token = readToken(req);
  const me = token ? await verifyToken(token) : null;
  if (!me) throw new HttpError(401, "UNAUTHORIZED");
  return me;
}

// 页面用：未登录跳百宝箱登录页（绝对地址，避免被 basePath 加上 /health 前缀）
export async function pageUser(currentPath: string): Promise<Me> {
  const token = (await cookies()).get("tb_session")?.value;
  const me = token ? await verifyToken(token) : null;
  if (me) return me;
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "http";
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  redirect(`${proto}://${host}/login?redirect=${encodeURIComponent(`/health${currentPath}`)}`);
}
```

- [x] **Step 4：测试工具**

`tests/helpers/env.ts`：
```ts
import { loadEnvFile } from "node:process";
loadEnvFile(".env.test");
process.env.UPLOAD_DIR = "./data/test-uploads";
```

`tests/helpers/db.ts`：
```ts
import { database } from "@/lib/server/db";

const TABLES = ["profiles", "goals", "weights", "water_logs", "dishes", "dish_images", "meals", "meal_items", "body_compositions", "sleeps", "activities", "advice_cache", "chat_sessions", "chat_messages"];

export async function resetDb() {
  for (const t of TABLES) await database().query(`DELETE FROM ${t}`);
}
```

`tests/helpers/fake-toolbox.ts`：
```ts
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Me } from "@/lib/server/toolbox";
import { clearAuthCache } from "@/lib/server/toolbox";

type Opts = {
  users?: Record<string, Me>;
  chat?: (body: any) => { content?: string; toolCalls?: unknown[] } | { status: number; code: string };
  stream?: (body: any) => string[];
  embed?: (body: any) => number[][];
  asr?: () => string;
};

// 假百宝箱：只实现健康小助手用到的内部接口；启动后把 TOOLBOX_INTERNAL_URL 指向自己
export async function startFakeToolbox(opts: Opts = {}) {
  const calls: Array<{ path: string; body: any }> = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: any = raw;
    try { body = JSON.parse(raw); } catch { /* multipart */ }
    calls.push({ path: req.url ?? "", body });
    const send = (status: number, data: unknown) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(data)); };
    if (req.url === "/api/internal/auth/verify") {
      const me = opts.users?.[body.sessionToken];
      return me ? send(200, me) : send(401, { code: "UNAUTHORIZED" });
    }
    if (req.url === "/api/internal/ai/chat") {
      if (body.stream && opts.stream) {
        res.setHeader("content-type", "text/event-stream");
        for (const line of opts.stream(body)) res.write(`data: ${line}\n\n`);
        return res.end("data: [DONE]\n\n");
      }
      const out = opts.chat?.(body) ?? { content: "" };
      if ("status" in out) return send(out.status, { code: out.code });
      return send(200, { content: out.content ?? "", toolCalls: out.toolCalls ?? [], usage: { inputTokens: 1, outputTokens: 1 } });
    }
    if (req.url === "/api/internal/ai/embed") return send(200, { vectors: opts.embed?.(body) ?? body.inputs.map(() => [1, 0, 0]) });
    if (req.url === "/api/internal/ai/asr") return send(200, { text: opts.asr?.() ?? "" });
    send(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  process.env.TOOLBOX_INTERNAL_URL = `http://127.0.0.1:${port}`;
  clearAuthCache();
  return { url: process.env.TOOLBOX_INTERNAL_URL, calls, close: () => new Promise<void>((r) => server.close(() => r())) };
}
```

- [x] **Step 5：写鉴权测试**

`tests/auth.test.ts`：
```ts
import { afterEach, describe, expect, it } from "vitest";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { requireUser } from "@/lib/server/auth";
import { aiChat } from "@/lib/server/toolbox";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
let close: () => Promise<void>;
afterEach(() => close());

describe("鉴权与百宝箱客户端", () => {
  it("有效 Cookie 返回身份，60 秒内不重复校验", async () => {
    const f = await startFakeToolbox({ users: { tok: ME } });
    close = f.close;
    const req = () => new Request("http://x/health/api", { headers: { cookie: "a=1; tb_session=tok" } });
    expect(await requireUser(req())).toEqual(ME);
    await requireUser(req());
    expect(f.calls.filter((c) => c.path === "/api/internal/auth/verify").length).toBe(1);
  });

  it("无 Cookie 或无效抛 401", async () => {
    const f = await startFakeToolbox({ users: {} });
    close = f.close;
    await expect(requireUser(new Request("http://x"))).rejects.toMatchObject({ status: 401 });
    await expect(requireUser(new Request("http://x", { headers: { cookie: "tb_session=bad" } }))).rejects.toMatchObject({ status: 401 });
  });

  it("AI 额度用完透传 429 错误码", async () => {
    const f = await startFakeToolbox({ chat: () => ({ status: 429, code: "GLOBAL_BUDGET_EXCEEDED" }) });
    close = f.close;
    await expect(aiChat(7, { purpose: "text", messages: [] })).rejects.toMatchObject({ status: 429, code: "GLOBAL_BUDGET_EXCEEDED" });
  });
});
```

- [x] **Step 6：迁移并运行测试**

```bash
pnpm install
pnpm migrate && pnpm migrate:test
pnpm test tests/auth.test.ts
```
Expected：迁移输出 `已执行 001_init.sql`；3 个用例 PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 2：热量预算、目标进度与营养计算（纯函数）

**Files:**
- Create: `lib/calc/budget.ts`、`lib/calc/goal.ts`、`lib/calc/nutrition.ts`、`lib/calc/meal-type.ts`、`lib/calc/format.ts`
- Test: `tests/calc.test.ts`

**Interfaces:**
- Produces：
  - `type Sex = "male" | "female"`；`ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 }`
  - `ageOn(birthday: string, date: string): number`
  - `bmr(sex: Sex, weightKg: number, heightCm: number, age: number): number`（保留 2 位小数）
  - `planBudget(i: { sex: Sex; birthday: string; heightCm: number; activity: number; currentWeight: number; targetWeight: number; remainingDays: number; date: string; kcalOverride?: number | null; waterOverride?: number | null }): Budget`，`type Budget = { age: number; bmr: number; tdee: number; weeklyLossKg: number; deficit: number; kcal: number; kcalAuto: number; proteinG: number; fatG: number; carbG: number; waterMl: number; waterAuto: number }`（`tdee`、`deficit`、`kcalAuto` 取整；`kcal` = 覆盖值或 `kcalAuto`；`weeklyLossKg` 保留 2 位）
  - `goalProgress(g: { startDate: string; startWeight: number; targetWeight: number; planDays: number }, currentWeight: number, today: string): { passedDays: number; remainingDays: number; lostKg: number; percent: number; endDate: string }`（`percent` 0–100 取整，`remainingDays` 最小 0）
  - `scale(per100: number, grams: number): number`（保留 1 位）；`itemTotals(items: Array<{ grams: number; kcal_per100g: number; protein_per100g: number; carb_per100g: number; fat_per100g: number }>): { kcal: number; protein: number; carb: number; fat: number }`（kcal 取整，其余 1 位）
  - `type MealType = "breakfast" | "lunch" | "dinner" | "snack"`；`MEAL_LABEL: Record<MealType, string>`；`mealTypeAt(hour: number): MealType`
  - `formatMinutes(min: number): string`（如 538 → `8时58分`）

- [x] **Step 1：写失败测试**

`tests/calc.test.ts`：
```ts
import { describe, expect, it } from "vitest";
import { ageOn, bmr, planBudget } from "@/lib/calc/budget";
import { goalProgress } from "@/lib/calc/goal";
import { itemTotals, scale } from "@/lib/calc/nutrition";
import { mealTypeAt } from "@/lib/calc/meal-type";
import { formatMinutes } from "@/lib/calc/format";

describe("热量预算", () => {
  it("年龄按生日计算", () => {
    expect(ageOn("1996-05-15", "2026-05-14")).toBe(29);
    expect(ageOn("1996-05-15", "2026-05-15")).toBe(30);
  });

  it("Mifflin-St Jeor", () => {
    expect(bmr("male", 80, 175, 30)).toBe(1748.75);
    expect(bmr("female", 60, 165, 30)).toBe(1320.25);
  });

  it("按剩余天数计算每周减重与预算（男 30 岁 175cm 80kg 轻度，140 天减 10kg）", () => {
    const b = planBudget({ sex: "male", birthday: "1996-05-15", heightCm: 175, activity: 1.375, currentWeight: 80, targetWeight: 70, remainingDays: 140, date: "2026-11-28" });
    expect(b.tdee).toBe(2405);
    expect(b.weeklyLossKg).toBe(0.5);
    expect(b.deficit).toBe(550);
    expect(b.kcalAuto).toBe(1855);
    expect(b.proteinG).toBe(96);
    expect(b.fatG).toBe(52);
    expect(b.carbG).toBe(252);
    expect(b.waterMl).toBe(2400);
  });

  it("下限、维持体重与手动覆盖", () => {
    const f = planBudget({ sex: "female", birthday: "1996-01-01", heightCm: 158, activity: 1.2, currentWeight: 52, targetWeight: 45, remainingDays: 30, date: "2026-11-28" });
    expect(f.kcalAuto).toBe(1200);
    const keep = planBudget({ sex: "male", birthday: "1996-01-01", heightCm: 175, activity: 1.375, currentWeight: 70, targetWeight: 72, remainingDays: 100, date: "2026-11-28" });
    expect(keep.deficit).toBe(0);
    const o = planBudget({ sex: "male", birthday: "1996-01-01", heightCm: 175, activity: 1.375, currentWeight: 80, targetWeight: 70, remainingDays: 140, date: "2026-11-28", kcalOverride: 1700, waterOverride: 2000 });
    expect([o.kcal, o.waterMl]).toEqual([1700, 2000]);
  });
});

describe("目标进度", () => {
  it("第 58 天、已减 4.4、完成 44%", () => {
    const p = goalProgress({ startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 }, 75.6, "2026-11-28");
    expect(p).toEqual({ passedDays: 58, remainingDays: 82, lostKg: 4.4, percent: 44, endDate: "2027-02-18" });
  });

  it("体重反弹时已减为 0；超期剩余为 0", () => {
    const p = goalProgress({ startDate: "2026-01-01", startWeight: 80, targetWeight: 70, planDays: 30 }, 81, "2026-11-28");
    expect([p.lostKg, p.percent, p.remainingDays]).toEqual([0, 0, 0]);
  });
});

describe("营养与餐次", () => {
  it("按克数换算并合计", () => {
    expect(scale(110, 225)).toBe(247.5);
    expect(itemTotals([
      { grams: 225, kcal_per100g: 110, protein_per100g: 5.2, carb_per100g: 15.1, fat_per100g: 3 },
      { grams: 50, kcal_per100g: 156, protein_per100g: 12.6, carb_per100g: 2.1, fat_per100g: 10.5 },
    ])).toEqual({ kcal: 326, protein: 18, carb: 35.0, fat: 12.0 });
  });

  it.each([[5, "breakfast"], [10, "lunch"], [14, "lunch"], [15, "dinner"], [21, "snack"], [2, "snack"]])("%i 点 → %s", (h, t) => {
    expect(mealTypeAt(h)).toBe(t);
  });

  it("分钟格式化", () => {
    expect(formatMinutes(538)).toBe("8时58分");
    expect(formatMinutes(45)).toBe("45分");
  });
});
```

说明：`tdee` = 1748.75 × 1.375 = 2404.53 → 取整 2405；`kcalAuto` = 2405 − 550 = 1855；碳水 = (1855 − 96×4 − 51.53×9)/4 = 251.9 → 252，脂肪 = 1855×0.25/9 = 51.5 → 52。

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/calc.test.ts`
Expected: FAIL，找不到模块。

- [x] **Step 3：实现**

`lib/calc/budget.ts`：
```ts
export type Sex = "male" | "female";
export const ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 } as const;
export const ACTIVITY_LABEL: Record<number, string> = { 1.2: "久坐", 1.375: "轻度活动", 1.55: "中度活动", 1.725: "高强度活动" };

export type Budget = { age: number; bmr: number; tdee: number; weeklyLossKg: number; deficit: number; kcal: number; kcalAuto: number; proteinG: number; fatG: number; carbG: number; waterMl: number; waterAuto: number };

export function ageOn(birthday: string, date: string): number {
  const [by, bm, bd] = birthday.split("-").map(Number) as [number, number, number];
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

export function bmr(sex: Sex, w: number, h: number, age: number): number {
  const v = 10 * w + 6.25 * h - 5 * age + (sex === "male" ? 5 : -161);
  return Math.round(v * 100) / 100;
}

// 每周减重按剩余天数动态计算：体重变化后预算自动调整
export function planBudget(i: {
  sex: Sex; birthday: string; heightCm: number; activity: number; currentWeight: number; targetWeight: number;
  remainingDays: number; date: string; kcalOverride?: number | null; waterOverride?: number | null;
}): Budget {
  const age = ageOn(i.birthday, i.date);
  const b = bmr(i.sex, i.currentWeight, i.heightCm, age);
  const tdee = Math.round(b * i.activity);
  const toLose = Math.max(0, i.currentWeight - i.targetWeight);
  const weekly = toLose > 0 ? Math.round((toLose / Math.max(1, i.remainingDays)) * 7 * 100) / 100 : 0;
  const deficit = Math.round((weekly * 7700) / 7);
  const floor = i.sex === "male" ? 1500 : 1200;
  const kcalAuto = Math.max(tdee - deficit, floor);
  const kcal = i.kcalOverride ?? kcalAuto;
  const proteinG = Math.round(1.2 * i.currentWeight);
  const fat = (kcal * 0.25) / 9;
  const carbG = Math.max(0, Math.round((kcal - proteinG * 4 - fat * 9) / 4));
  const waterAuto = Math.round((i.currentWeight * 30) / 50) * 50;
  return { age, bmr: b, tdee, weeklyLossKg: weekly, deficit, kcal, kcalAuto, proteinG, fatG: Math.round(fat), carbG, waterMl: i.waterOverride ?? waterAuto, waterAuto };
}
```

`lib/calc/goal.ts`：
```ts
const DAY = 86_400_000;
const toUtc = (d: string) => { const [y, m, dd] = d.split("-").map(Number) as [number, number, number]; return Date.UTC(y, m - 1, dd); };
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function goalProgress(g: { startDate: string; startWeight: number; targetWeight: number; planDays: number }, currentWeight: number, today: string) {
  const passedDays = Math.round((toUtc(today) - toUtc(g.startDate)) / DAY);
  const remainingDays = Math.max(0, g.planDays - passedDays);
  const lostKg = Math.max(0, Math.round((g.startWeight - currentWeight) * 10) / 10);
  const total = Math.max(0.1, g.startWeight - g.targetWeight);
  const percent = Math.min(100, Math.round((lostKg / total) * 100));
  return { passedDays, remainingDays, lostKg, percent, endDate: fmt(toUtc(g.startDate) + g.planDays * DAY) };
}
```

`lib/calc/nutrition.ts`：
```ts
export function scale(per100: number, grams: number): number {
  return Math.round(((per100 * grams) / 100) * 10) / 10;
}

type Item = { grams: number; kcal_per100g: number; protein_per100g: number; carb_per100g: number; fat_per100g: number };
const r1 = (n: number) => Math.round(n * 10) / 10;

export function itemTotals(items: Item[]) {
  let kcal = 0, protein = 0, carb = 0, fat = 0;
  for (const i of items) {
    kcal += (i.kcal_per100g * i.grams) / 100;
    protein += (i.protein_per100g * i.grams) / 100;
    carb += (i.carb_per100g * i.grams) / 100;
    fat += (i.fat_per100g * i.grams) / 100;
  }
  return { kcal: Math.round(kcal), protein: r1(protein), carb: r1(carb), fat: r1(fat) };
}
```

`lib/calc/meal-type.ts`：
```ts
export type MealType = "breakfast" | "lunch" | "dinner" | "snack";
export const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner", "snack"];
export const MEAL_LABEL: Record<MealType, string> = { breakfast: "早餐", lunch: "午餐", dinner: "晚餐", snack: "加餐" };

export function mealTypeAt(hour: number): MealType {
  if (hour >= 4 && hour < 10) return "breakfast";
  if (hour >= 10 && hour < 15) return "lunch";
  if (hour >= 15 && hour < 21) return "dinner";
  return "snack";
}
```

`lib/calc/format.ts`：
```ts
export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h}时${m}分` : `${m}分`;
}
```

- [x] **Step 4：运行确认通过**

Run: `pnpm test tests/calc.test.ts`
Expected: 全部 PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 3：档案、目标、体重、喝水仓储与接口

**Files:**
- Create: `lib/server/repo/profile.ts`、`lib/server/repo/goal.ts`、`lib/server/repo/weights.ts`、`lib/server/repo/water.ts`、`app/api/profile/route.ts`、`app/api/goal/route.ts`、`app/api/weights/route.ts`、`app/api/water/route.ts`、`app/api/water/[id]/route.ts`
- Test: `tests/profile-api.test.ts`

**Interfaces:**
- Produces：
  - `type Profile = { sex: Sex; birthday: string; heightCm: number; activity: number; kcalOverride: number | null; waterOverride: number | null }`
  - `getProfile(userId): Promise<Profile | null>`；`saveProfile(userId, p: Profile): Promise<void>`
  - `type Goal = { startDate: string; startWeight: number; targetWeight: number; planDays: number }`；`getGoal(userId)`；`saveGoal(userId, g: Goal)`
  - `upsertWeight(userId, date: string, kg: number, source: "manual" | "import")`；`latestWeight(userId): Promise<{ date: string; kg: number } | null>`；`weightSeries(userId, from: string, to: string): Promise<Array<{ date: string; kg: number }>>`
  - `addWater(userId, date, ml): Promise<number>`（返回记录 id）；`deleteWater(userId, id)`；`waterOfDay(userId, date): Promise<{ total: number; logs: Array<{ id: number; ml: number; time: string }> }>`
  - 接口：`GET /api/profile` → `{profile, goal}`；`PUT /api/profile`（体：Profile）→ 204；`PUT /api/goal`（体：Goal）→ 204；`POST /api/weights {date, kg}` → 204；`POST /api/water {ml}` → `{id}`；`DELETE /api/water/:id` → 204
  - 建档（引导页提交）用 `PUT /api/profile` + `PUT /api/goal` + `POST /api/weights` 三次请求。

- [x] **Step 1：写失败测试**

`tests/profile-api.test.ts`：
```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { GET as getProfile, PUT as putProfile } from "@/app/api/profile/route";
import { PUT as putGoal } from "@/app/api/goal/route";
import { POST as postWeight } from "@/app/api/weights/route";
import { POST as postWater } from "@/app/api/water/route";
import { DELETE as delWater } from "@/app/api/water/[id]/route";
import { latestWeight } from "@/lib/server/repo/weights";
import { waterOfDay } from "@/lib/server/repo/water";
import { today } from "@/lib/server/time";

const A = { userId: 1, username: "a", nickname: "A", role: "user" as const };
const B = { userId: 2, username: "b", nickname: "B", role: "user" as const };
const r = (tok: string, method: string, body?: unknown) => new Request("http://x/health/api", { method, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
let close: () => Promise<void>;
beforeEach(async () => { await resetDb(); close = (await startFakeToolbox({ users: { ta: A, tb: B } })).close; });
afterEach(() => close());

describe("档案、目标、体重、喝水", () => {
  it("保存并读取档案与目标", async () => {
    expect((await putProfile(r("ta", "PUT", { sex: "male", birthday: "1996-05-15", heightCm: 175, activity: 1.375, kcalOverride: null, waterOverride: null }))).status).toBe(204);
    expect((await putGoal(r("ta", "PUT", { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 }))).status).toBe(204);
    const body = await (await getProfile(r("ta", "GET"))).json();
    expect(body.profile).toMatchObject({ sex: "male", heightCm: 175, activity: 1.375 });
    expect(body.goal).toEqual({ startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
  });

  it("同一天体重覆盖", async () => {
    await postWeight(r("ta", "POST", { date: "2026-11-28", kg: 75.8 }));
    await postWeight(r("ta", "POST", { date: "2026-11-28", kg: 75.6 }));
    expect(await latestWeight(1)).toEqual({ date: "2026-11-28", kg: 75.6 });
  });

  it("喝水只能删自己的记录", async () => {
    const { id } = await (await postWater(r("ta", "POST", { ml: 250 }))).json();
    expect((await delWater(r("tb", "DELETE"), { params: Promise.resolve({ id: String(id) }) })).status).toBe(404);
    expect((await waterOfDay(1, today())).total).toBe(250);
    expect((await delWater(r("ta", "DELETE"), { params: Promise.resolve({ id: String(id) }) })).status).toBe(204);
    expect((await waterOfDay(1, today())).total).toBe(0);
  });

  it("参数越界返回 400", async () => {
    expect((await postWeight(r("ta", "POST", { date: "2026-11-28", kg: 500 }))).status).toBe(400);
    expect((await postWater(r("ta", "POST", { ml: 0 }))).status).toBe(400);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/profile-api.test.ts`
Expected: FAIL。

- [x] **Step 3：实现仓储**

`lib/server/repo/profile.ts`：
```ts
import { database } from "../db";
import type { Sex } from "@/lib/calc/budget";

export type Profile = { sex: Sex; birthday: string; heightCm: number; activity: number; kcalOverride: number | null; waterOverride: number | null };

export async function getProfile(userId: number): Promise<Profile | null> {
  const [rows] = await database().query<any[]>("SELECT sex, DATE_FORMAT(birthday, '%Y-%m-%d') AS birthday, height_cm, activity_level, kcal_budget_override, water_goal_override FROM profiles WHERE user_id = ?", [userId]);
  const r = rows[0];
  return r ? { sex: r.sex, birthday: r.birthday, heightCm: Number(r.height_cm), activity: Number(r.activity_level), kcalOverride: r.kcal_budget_override, waterOverride: r.water_goal_override } : null;
}

export async function saveProfile(userId: number, p: Profile) {
  await database().query(
    `INSERT INTO profiles (user_id, sex, birthday, height_cm, activity_level, kcal_budget_override, water_goal_override) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE sex = VALUES(sex), birthday = VALUES(birthday), height_cm = VALUES(height_cm), activity_level = VALUES(activity_level),
       kcal_budget_override = VALUES(kcal_budget_override), water_goal_override = VALUES(water_goal_override)`,
    [userId, p.sex, p.birthday, p.heightCm, p.activity, p.kcalOverride, p.waterOverride],
  );
}
```

`lib/server/repo/goal.ts`：
```ts
import { database } from "../db";

export type Goal = { startDate: string; startWeight: number; targetWeight: number; planDays: number };

export async function getGoal(userId: number): Promise<Goal | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(start_date, '%Y-%m-%d') AS d, start_weight, target_weight, plan_days FROM goals WHERE user_id = ?", [userId]);
  const r = rows[0];
  return r ? { startDate: r.d, startWeight: Number(r.start_weight), targetWeight: Number(r.target_weight), planDays: r.plan_days } : null;
}

export async function saveGoal(userId: number, g: Goal) {
  await database().query(
    `INSERT INTO goals (user_id, start_date, start_weight, target_weight, plan_days) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE start_date = VALUES(start_date), start_weight = VALUES(start_weight), target_weight = VALUES(target_weight), plan_days = VALUES(plan_days)`,
    [userId, g.startDate, g.startWeight, g.targetWeight, g.planDays],
  );
}
```

`lib/server/repo/weights.ts`：
```ts
import { database } from "../db";

export async function upsertWeight(userId: number, date: string, kg: number, source: "manual" | "import" = "manual") {
  await database().query(
    "INSERT INTO weights (user_id, date, weight_kg, source) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE weight_kg = VALUES(weight_kg), source = VALUES(source)",
    [userId, date, kg, source],
  );
}

export async function latestWeight(userId: number): Promise<{ date: string; kg: number } | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, weight_kg FROM weights WHERE user_id = ? ORDER BY date DESC LIMIT 1", [userId]);
  return rows[0] ? { date: rows[0].date, kg: Number(rows[0].weight_kg) } : null;
}

export async function weightSeries(userId: number, from: string, to: string) {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, weight_kg FROM weights WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date", [userId, from, to]);
  return rows.map((r) => ({ date: r.date as string, kg: Number(r.weight_kg) }));
}
```

`lib/server/repo/water.ts`：
```ts
import type { ResultSetHeader } from "mysql2";
import { database } from "../db";

export async function addWater(userId: number, date: string, ml: number): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO water_logs (user_id, date, ml) VALUES (?, ?, ?)", [userId, date, ml]);
  return r.insertId;
}

export async function deleteWater(userId: number, id: number): Promise<boolean> {
  const [r] = await database().query<ResultSetHeader>("DELETE FROM water_logs WHERE id = ? AND user_id = ?", [id, userId]);
  return r.affectedRows > 0;
}

export async function waterOfDay(userId: number, date: string) {
  const [rows] = await database().query<any[]>("SELECT id, ml, DATE_FORMAT(created_at, '%H:%i') AS time FROM water_logs WHERE user_id = ? AND date = ? ORDER BY id DESC", [userId, date]);
  return { total: rows.reduce((s, r) => s + r.ml, 0), logs: rows.map((r) => ({ id: r.id, ml: r.ml, time: r.time })) };
}
```

- [x] **Step 4：实现接口**

`app/api/profile/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { getProfile, saveProfile } from "@/lib/server/repo/profile";
import { getGoal } from "@/lib/server/repo/goal";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Body = z.object({
  sex: z.enum(["male", "female"]),
  birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  heightCm: z.number().min(100).max(230),
  activity: z.union([z.literal(1.2), z.literal(1.375), z.literal(1.55), z.literal(1.725)]),
  kcalOverride: z.number().int().min(800).max(5000).nullable(),
  waterOverride: z.number().int().min(500).max(6000).nullable(),
});

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ profile: await getProfile(me.userId), goal: await getGoal(me.userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PUT(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    await saveProfile(me.userId, p.data);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/goal/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { saveGoal } from "@/lib/server/repo/goal";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Body = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startWeight: z.number().min(25).max(300),
  targetWeight: z.number().min(25).max(300),
  planDays: z.number().int().min(7).max(1000),
});

export async function PUT(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    await saveGoal(me.userId, p.data);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/weights/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { upsertWeight } from "@/lib/server/repo/weights";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), kg: z.number().min(25).max(300) });

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    await upsertWeight(me.userId, p.data.date, Math.round(p.data.kg * 10) / 10, "manual");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/water/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { addWater } from "@/lib/server/repo/water";
import { today } from "@/lib/server/time";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Body = z.object({ ml: z.number().int().min(10).max(2000) });

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ id: await addWater(me.userId, today(), p.data.ml) });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/water/[id]/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { deleteWater } from "@/lib/server/repo/water";
import { errorResponse, HttpError } from "@/lib/server/errors";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    if (!(await deleteWater(me.userId, Number((await params).id)))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 5：运行确认通过**

Run: `pnpm test tests/profile-api.test.ts`
Expected: 4 个用例 PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 4：图片存储与读取

**Files:**
- Create: `lib/server/storage.ts`、`app/api/files/[...p]/route.ts`
- Test: `tests/storage.test.ts`

**Interfaces:**
- Produces：
  - `MAX_IMAGE_BYTES = 3 * 1024 * 1024`
  - `saveImage(userId: number, file: Blob): Promise<string>`：只接受 `image/jpeg`、`image/png`、`image/webp`，超限或类型不对抛 `HttpError(400, "BAD_IMAGE")`；返回相对路径 `{userId}/{yyyy}/{mm}/{uuid}.{ext}`
  - `readImage(userId: number, relPath: string): Promise<{ data: Buffer; type: string } | null>`（路径首段不是本人 userId、含 `..` 时返回 null）
  - `imageDataUrl(userId, relPath): Promise<string>`（给视觉模型用，读不到抛 `HttpError(404)`）
  - 接口：`GET /api/files/{userId}/{yyyy}/{mm}/{name}` → 图片（他人或不存在 404）

- [x] **Step 1：写失败测试**

`tests/storage.test.ts`：
```ts
import fs from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { readImage, saveImage } from "@/lib/server/storage";

afterAll(() => fs.rm("./data/test-uploads", { recursive: true, force: true }));
const jpg = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });

describe("图片存储", () => {
  it("按用户分目录保存，只有本人能读", async () => {
    const p = await saveImage(7, jpg());
    expect(p).toMatch(/^7\/\d{4}\/\d{2}\/[0-9a-f-]+\.jpg$/);
    expect((await readImage(7, p))?.type).toBe("image/jpeg");
    expect(await readImage(8, p)).toBeNull();
    expect(await readImage(7, "7/../8/x.jpg")).toBeNull();
  });

  it("拒绝非图片与超大文件", async () => {
    await expect(saveImage(7, new Blob(["x"], { type: "text/plain" }))).rejects.toMatchObject({ code: "BAD_IMAGE" });
    await expect(saveImage(7, new Blob([Buffer.alloc(3 * 1024 * 1024 + 1)], { type: "image/jpeg" }))).rejects.toMatchObject({ code: "BAD_IMAGE" });
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/storage.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`lib/server/storage.ts`：
```ts
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "./env";
import { HttpError } from "./errors";

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const TYPE: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function saveImage(userId: number, file: Blob): Promise<string> {
  const ext = EXT[file.type];
  if (!ext || file.size === 0 || file.size > MAX_IMAGE_BYTES) throw new HttpError(400, "BAD_IMAGE");
  const now = new Date();
  const rel = `${userId}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${crypto.randomUUID()}.${ext}`;
  const abs = path.resolve(env().UPLOAD_DIR, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, Buffer.from(await file.arrayBuffer()));
  return rel;
}

export async function readImage(userId: number, rel: string): Promise<{ data: Buffer; type: string } | null> {
  const parts = rel.split("/");
  if (parts[0] !== String(userId) || parts.some((p) => p === ".." || p === "")) return null;
  const type = TYPE[rel.split(".").pop() ?? ""];
  if (!type) return null;
  try {
    return { data: await fs.readFile(path.resolve(env().UPLOAD_DIR, rel)), type };
  } catch {
    return null;
  }
}

export async function imageDataUrl(userId: number, rel: string): Promise<string> {
  const img = await readImage(userId, rel);
  if (!img) throw new HttpError(404, "NOT_FOUND");
  return `data:${img.type};base64,${img.data.toString("base64")}`;
}
```

`app/api/files/[...p]/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { readImage } from "@/lib/server/storage";
import { errorResponse, HttpError } from "@/lib/server/errors";

export async function GET(req: Request, { params }: { params: Promise<{ p: string[] }> }) {
  try {
    const me = await requireUser(req);
    const img = await readImage(me.userId, (await params).p.join("/"));
    if (!img) throw new HttpError(404, "NOT_FOUND");
    return new Response(new Uint8Array(img.data), { headers: { "content-type": img.type, "cache-control": "private, max-age=31536000, immutable" } });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：运行确认通过**

Run: `pnpm test tests/storage.test.ts`
Expected: PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 5：我的菜品仓储、向量匹配与接口

**Files:**
- Create: `lib/server/recognize/cosine.ts`、`lib/server/repo/dishes.ts`、`app/api/dishes/route.ts`、`app/api/dishes/[id]/route.ts`、`app/api/dishes/[id]/images/route.ts`、`app/api/dishes/[id]/images/[imageId]/route.ts`、`app/api/dishes/estimate/route.ts`
- Test: `tests/dishes.test.ts`

**Interfaces:**
- Consumes: `saveImage`、`imageDataUrl`、`aiEmbed`、`aiChat`。
- Produces：
  - `cosine(a: number[], b: number[]): number`；`topMatches(query: number[], pool: Array<{ dishId: number; vector: number[] }>, k: number, min: number): Array<{ dishId: number; score: number }>`（同一道菜取最高分，按分数降序）
  - `type Dish = { id: number; name: string; portionGrams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number; source: "photo" | "auto"; useCount: number; images: Array<{ id: number; path: string }> }`
  - `listDishes(userId, q?: string): Promise<Dish[]>`（按 use_count 降序）；`getDish(userId, id)`；`createDish(userId, d: Omit<Dish, "id" | "useCount" | "images" | "source"> & { source: "photo" | "auto" }): Promise<number>`；`updateDish(userId, id, patch)`；`deleteDish(userId, id)`（同时删参考图记录）
  - `upsertAutoDish(userId, item: { name; grams; kcalPer100g; proteinPer100g; carbPer100g; fatPer100g }): Promise<number>`（同名存在则更新营养与一份克数，不改 source）
  - `incrementUse(userId, dishIds: number[])`
  - `addDishImage(userId, dishId, path, embedding: number[] | null): Promise<number>`（超过 10 张时删除最早一张）；`deleteDishImage(userId, imageId)`
  - `embeddingPool(userId): Promise<Array<{ dishId: number; vector: number[] }>>`
  - `MATCH_MIN_SCORE = 0.75`、`MATCH_TOP_K = 3`、`MAX_DISH_IMAGES = 10`
  - 接口：`GET /api/dishes?q=` → `{dishes}`；`POST /api/dishes`（multipart：`name`、`portionGrams`、`kcalPer100g`、`proteinPer100g`、`carbPer100g`、`fatPer100g`、`photos`(1–3 张)）→ `{id}`（每张图先存盘再调 `aiEmbed` 取向量，向量失败时 embedding 存 null 不阻断保存）；`PATCH /api/dishes/:id`（JSON 营养字段）→ 204；`DELETE /api/dishes/:id` → 204；`POST /api/dishes/:id/images`（multipart `photo`）→ `{imageId}`；`DELETE /api/dishes/:id/images/:imageId` → 204；`POST /api/dishes/estimate`（multipart：`name`、`photo?`）→ `{kcalPer100g, proteinPer100g, carbPer100g, fatPer100g}`（营养估算按钮）

- [x] **Step 1：写失败测试**

`tests/dishes.test.ts`：
```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { cosine, topMatches } from "@/lib/server/recognize/cosine";
import { addDishImage, createDish, embeddingPool, listDishes, upsertAutoDish } from "@/lib/server/repo/dishes";
import { POST as createDishApi } from "@/app/api/dishes/route";
import { database } from "@/lib/server/db";

describe("余弦相似度", () => {
  it("计算与取前 K", () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    const pool = [{ dishId: 1, vector: [1, 0] }, { dishId: 1, vector: [0.9, 0.1] }, { dishId: 2, vector: [0.8, 0.6] }, { dishId: 3, vector: [0, 1] }];
    expect(topMatches([1, 0], pool, 3, 0.75).map((m) => m.dishId)).toEqual([1, 2]);
  });
});

describe("我的菜品", () => {
  const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
  let close: () => Promise<void>;
  beforeEach(async () => { await resetDb(); close = (await startFakeToolbox({ users: { t: ME }, embed: () => [[0.1, 0.2, 0.3]] })).close; });
  afterEach(() => close());

  it("自动沉淀同名更新、不重复", async () => {
    await upsertAutoDish(7, { name: "牛肉面", grams: 450, kcalPer100g: 110, proteinPer100g: 5.2, carbPer100g: 15.1, fatPer100g: 3 });
    await upsertAutoDish(7, { name: "牛肉面", grams: 300, kcalPer100g: 105, proteinPer100g: 5, carbPer100g: 15, fatPer100g: 3 });
    const d = await listDishes(7);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ name: "牛肉面", portionGrams: 300, kcalPer100g: 105, source: "auto" });
  });

  it("参考图最多 10 张，超出删最早的", async () => {
    const id = await createDish(7, { name: "小米粥", portionGrams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "photo" });
    for (let i = 0; i < 11; i++) await addDishImage(7, id, `7/2026/11/${i}.jpg`, [i, 1]);
    const [rows] = await database().query<any[]>("SELECT image_path FROM dish_images WHERE dish_id = ? ORDER BY id", [id]);
    expect(rows).toHaveLength(10);
    expect(rows[0].image_path).toBe("7/2026/11/1.jpg");
    expect((await embeddingPool(7)).length).toBe(10);
    expect(await embeddingPool(8)).toEqual([]);
  });

  it("拍照建库：保存图片并写入向量", async () => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ name: "番茄炒蛋", portionGrams: "200", kcalPer100g: "118", proteinPer100g: "6.2", carbPer100g: "5.4", fatPer100g: "8.1" })) form.set(k, v);
    form.append("photos", new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }), "a.jpg");
    const res = await createDishApi(new Request("http://x/health/api/dishes", { method: "POST", headers: { cookie: "tb_session=t" }, body: form }));
    expect(res.status).toBe(201);
    const pool = await embeddingPool(7);
    expect(pool[0]!.vector).toEqual([0.1, 0.2, 0.3]);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/dishes.test.ts`
Expected: FAIL。

- [x] **Step 3：实现相似度与仓储**

`lib/server/recognize/cosine.ts`：
```ts
export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { dot += a[i]! * b[i]!; na += a[i]! ** 2; nb += b[i]! ** 2; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// 个人菜品库规模小（几百道），内存暴力计算即可
export function topMatches(query: number[], pool: Array<{ dishId: number; vector: number[] }>, k: number, min: number) {
  const best = new Map<number, number>();
  for (const p of pool) {
    const s = cosine(query, p.vector);
    if (s >= min && s > (best.get(p.dishId) ?? -1)) best.set(p.dishId, s);
  }
  return [...best.entries()].map(([dishId, score]) => ({ dishId, score })).sort((a, b) => b.score - a.score).slice(0, k);
}
```

`lib/server/repo/dishes.ts`：
```ts
import type { ResultSetHeader } from "mysql2";
import { database } from "../db";

export const MATCH_MIN_SCORE = 0.75;
export const MATCH_TOP_K = 3;
export const MAX_DISH_IMAGES = 10;

export type Dish = {
  id: number; name: string; portionGrams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number;
  source: "photo" | "auto"; useCount: number; images: Array<{ id: number; path: string }>;
};
type NewDish = Omit<Dish, "id" | "useCount" | "images">;

const toDish = (r: any, images: Array<{ id: number; path: string }>): Dish => ({
  id: r.id, name: r.name, portionGrams: r.portion_grams, kcalPer100g: Number(r.kcal_per100g), proteinPer100g: Number(r.protein_per100g),
  carbPer100g: Number(r.carb_per100g), fatPer100g: Number(r.fat_per100g), source: r.source, useCount: r.use_count, images,
});

async function imagesOf(userId: number, ids: number[]) {
  if (!ids.length) return new Map<number, Array<{ id: number; path: string }>>();
  const [rows] = await database().query<any[]>("SELECT id, dish_id, image_path FROM dish_images WHERE user_id = ? AND dish_id IN (?) ORDER BY id", [userId, ids]);
  const m = new Map<number, Array<{ id: number; path: string }>>();
  for (const r of rows) m.set(r.dish_id, [...(m.get(r.dish_id) ?? []), { id: r.id, path: r.image_path }]);
  return m;
}

export async function listDishes(userId: number, q?: string): Promise<Dish[]> {
  const [rows] = await database().query<any[]>("SELECT * FROM dishes WHERE user_id = ? AND name LIKE ? ORDER BY use_count DESC, id DESC", [userId, `%${q ?? ""}%`]);
  const imgs = await imagesOf(userId, rows.map((r) => r.id));
  return rows.map((r) => toDish(r, imgs.get(r.id) ?? []));
}

export async function getDish(userId: number, id: number): Promise<Dish | null> {
  const [rows] = await database().query<any[]>("SELECT * FROM dishes WHERE user_id = ? AND id = ?", [userId, id]);
  if (!rows[0]) return null;
  return toDish(rows[0], (await imagesOf(userId, [id])).get(id) ?? []);
}

export async function createDish(userId: number, d: NewDish): Promise<number> {
  const [r] = await database().query<ResultSetHeader>(
    "INSERT INTO dishes (user_id, name, portion_grams, kcal_per100g, protein_per100g, carb_per100g, fat_per100g, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [userId, d.name, d.portionGrams, d.kcalPer100g, d.proteinPer100g, d.carbPer100g, d.fatPer100g, d.source],
  );
  return r.insertId;
}

export async function updateDish(userId: number, id: number, p: Partial<Omit<NewDish, "source">>) {
  const map: Record<string, string> = { name: "name", portionGrams: "portion_grams", kcalPer100g: "kcal_per100g", proteinPer100g: "protein_per100g", carbPer100g: "carb_per100g", fatPer100g: "fat_per100g" };
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of Object.entries(map)) {
    const v = (p as Record<string, unknown>)[k];
    if (v !== undefined) { sets.push(`${col} = ?`); vals.push(v); }
  }
  if (sets.length) await database().query(`UPDATE dishes SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`, [...vals, id, userId]);
}

export async function deleteDish(userId: number, id: number) {
  await database().query("DELETE FROM dish_images WHERE dish_id = ? AND user_id = ?", [id, userId]);
  await database().query("DELETE FROM dishes WHERE id = ? AND user_id = ?", [id, userId]);
}

export async function upsertAutoDish(userId: number, i: { name: string; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number }): Promise<number> {
  const [r] = await database().query<ResultSetHeader>(
    `INSERT INTO dishes (user_id, name, portion_grams, kcal_per100g, protein_per100g, carb_per100g, fat_per100g, source) VALUES (?, ?, ?, ?, ?, ?, ?, 'auto')
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), portion_grams = VALUES(portion_grams), kcal_per100g = VALUES(kcal_per100g),
       protein_per100g = VALUES(protein_per100g), carb_per100g = VALUES(carb_per100g), fat_per100g = VALUES(fat_per100g)`,
    [userId, i.name, i.grams, i.kcalPer100g, i.proteinPer100g, i.carbPer100g, i.fatPer100g],
  );
  return r.insertId;
}

export async function incrementUse(userId: number, dishIds: number[]) {
  if (dishIds.length) await database().query("UPDATE dishes SET use_count = use_count + 1 WHERE user_id = ? AND id IN (?)", [userId, dishIds]);
}

export async function addDishImage(userId: number, dishId: number, path: string, embedding: number[] | null): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO dish_images (dish_id, user_id, image_path, embedding) VALUES (?, ?, ?, ?)", [dishId, userId, path, embedding ? JSON.stringify(embedding) : null]);
  const [rows] = await database().query<any[]>("SELECT id FROM dish_images WHERE dish_id = ? AND user_id = ? ORDER BY id DESC LIMIT 100 OFFSET ?", [dishId, userId, MAX_DISH_IMAGES]);
  if (rows.length) await database().query("DELETE FROM dish_images WHERE id IN (?)", [rows.map((x) => x.id)]);
  return r.insertId;
}

export async function deleteDishImage(userId: number, imageId: number) {
  await database().query("DELETE FROM dish_images WHERE id = ? AND user_id = ?", [imageId, userId]);
}

export async function embeddingPool(userId: number) {
  const [rows] = await database().query<any[]>("SELECT dish_id, embedding FROM dish_images WHERE user_id = ? AND embedding IS NOT NULL", [userId]);
  return rows.map((r) => ({ dishId: r.dish_id as number, vector: (typeof r.embedding === "string" ? JSON.parse(r.embedding) : r.embedding) as number[] }));
}
```

- [x] **Step 4：实现接口**

`app/api/dishes/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { addDishImage, createDish, listDishes } from "@/lib/server/repo/dishes";
import { imageDataUrl, saveImage } from "@/lib/server/storage";
import { aiEmbed } from "@/lib/server/toolbox";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Fields = z.object({
  name: z.string().trim().min(1).max(32),
  portionGrams: z.coerce.number().int().min(1).max(3000),
  kcalPer100g: z.coerce.number().min(0).max(900),
  proteinPer100g: z.coerce.number().min(0).max(100),
  carbPer100g: z.coerce.number().min(0).max(100),
  fatPer100g: z.coerce.number().min(0).max(100),
});

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ dishes: await listDishes(me.userId, new URL(req.url).searchParams.get("q") ?? undefined) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const form = await req.formData();
    const p = Fields.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
    const photos = form.getAll("photos").filter((v): v is File => v instanceof Blob);
    if (!p.success || photos.length < 1 || photos.length > 3) throw new HttpError(400, "INVALID_INPUT");
    const id = await createDish(me.userId, { ...p.data, source: "photo" });
    for (const f of photos) {
      const path = await saveImage(me.userId, f);
      const vec = await aiEmbed(me.userId, [{ image: await imageDataUrl(me.userId, path) }]).then((v) => v[0] ?? null).catch(() => null);
      await addDishImage(me.userId, id, path, vec);
    }
    return json({ id }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/dishes/[id]/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { deleteDish, getDish, updateDish } from "@/lib/server/repo/dishes";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Patch = z.object({
  name: z.string().trim().min(1).max(32).optional(), portionGrams: z.number().int().min(1).max(3000).optional(),
  kcalPer100g: z.number().min(0).max(900).optional(), proteinPer100g: z.number().min(0).max(100).optional(),
  carbPer100g: z.number().min(0).max(100).optional(), fatPer100g: z.number().min(0).max(100).optional(),
});
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    const p = Patch.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    if (!(await getDish(me.userId, id))) throw new HttpError(404, "NOT_FOUND");
    await updateDish(me.userId, id, p.data);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    await deleteDish(me.userId, Number((await params).id));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/dishes/[id]/images/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { addDishImage, getDish } from "@/lib/server/repo/dishes";
import { imageDataUrl, saveImage } from "@/lib/server/storage";
import { aiEmbed } from "@/lib/server/toolbox";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const dishId = Number((await params).id);
    if (!(await getDish(me.userId, dishId))) throw new HttpError(404, "NOT_FOUND");
    const photo = (await req.formData()).get("photo");
    if (!(photo instanceof Blob)) throw new HttpError(400, "INVALID_INPUT");
    const path = await saveImage(me.userId, photo);
    const vec = await aiEmbed(me.userId, [{ image: await imageDataUrl(me.userId, path) }]).then((v) => v[0] ?? null).catch(() => null);
    return json({ imageId: await addDishImage(me.userId, dishId, path, vec) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/dishes/[id]/images/[imageId]/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { deleteDishImage } from "@/lib/server/repo/dishes";
import { errorResponse } from "@/lib/server/errors";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; imageId: string }> }) {
  try {
    const me = await requireUser(req);
    await deleteDishImage(me.userId, Number((await params).imageId));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/dishes/estimate/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { aiChat } from "@/lib/server/toolbox";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Out = z.object({ kcalPer100g: z.number().min(0).max(900), proteinPer100g: z.number().min(0).max(100), carbPer100g: z.number().min(0).max(100), fatPer100g: z.number().min(0).max(100) });

// 建菜品时的「估算」按钮：按菜名（可带照片）估算每 100g 营养
export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const form = await req.formData();
    const name = String(form.get("name") ?? "").trim();
    if (!name) throw new HttpError(400, "INVALID_INPUT");
    const photo = form.get("photo");
    const content: unknown[] = [{ type: "text", text: `家常菜「${name}」按中国常见做法，估算每 100 克的热量(千卡)、蛋白质、碳水、脂肪(克)。只输出 JSON：{"kcalPer100g":数字,"proteinPer100g":数字,"carbPer100g":数字,"fatPer100g":数字}` }];
    if (photo instanceof Blob && photo.size > 0) content.push({ type: "image_url", image_url: { url: `data:${photo.type};base64,${Buffer.from(await photo.arrayBuffer()).toString("base64")}` } });
    const out = await aiChat(me.userId, { purpose: photo instanceof Blob ? "vision" : "text", messages: [{ role: "user", content }], responseFormat: "json", maxTokens: 200 });
    const p = Out.safeParse(JSON.parse(out.content || "{}"));
    if (!p.success) throw new HttpError(502, "AI_BAD_OUTPUT");
    return json(p.data);
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 5：运行确认通过**

Run: `pnpm test tests/dishes.test.ts`
Expected: 全部 PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 6：餐食识别流程（拍照 / 文字 + 菜品匹配）

**Files:**
- Create: `lib/server/recognize/meal.ts`、`lib/server/repo/meals.ts`、`app/api/meals/recognize/route.ts`
- Test: `tests/recognize.test.ts`

**Interfaces:**
- Consumes: 任务 4、5；`aiChat`、`aiEmbed`。
- Produces：
  - `RecognizedItem = { name: string; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number; source: "ai" | "dish"; dishId: number | null }`
  - `AiOutput`（Zod）：`{ items: Array<{ name: string(1–32); grams: int 1–3000; kcalPer100g: 0–900; proteinPer100g: 0–100; carbPer100g: 0–100; fatPer100g: 0–100; dishId?: number | null }> }`，`items` 1–12 项
  - `recognizeMeal(userId: number, input: { photoPath: string | null; text: string | null }): Promise<{ items: RecognizedItem[]; embedding: number[] | null }>`：
    1. 有照片：`aiEmbed` 取照片向量 → `topMatches(…, MATCH_TOP_K, MATCH_MIN_SCORE)` 得候选 → 视觉模型输入：照片 + 每个候选的一张参考图与名称、id
    2. 只有文字：文字模型输入：文字 + 本人使用次数前 30 道菜的「id: 名称」清单
    3. 模型输出经 `AiOutput` 校验；带合法 `dishId`（属于候选或清单）的项用菜品库的名称与营养值覆盖，`grams` 缺省用菜品的一份克数，`source: "dish"`；其余 `source: "ai"`
    4. 校验失败抛 `HttpError(502, "AI_BAD_OUTPUT")`
  - `createMealDraft(userId, { date, mealType, photoPath, text }): Promise<number>`（status=`recognizing`）；`markMeal(userId, mealId, status: "pending_confirm" | "failed", failReason?: string, embedding?: number[] | null)`；`getMeal(userId, mealId)`
  - 接口 `POST /api/meals/recognize`（multipart：`date`、`mealType`、`text?`、`photo?`；`photo` 与 `text` 至少一个；也可传 `mealId` 表示对失败草稿重试，此时沿用原照片和文字）→ 200 `{ mealId, status: "pending_confirm", items }` 或 200 `{ mealId, status: "failed", failReason: "QUOTA" | "FAILED" }`（照片和文字都已保留在草稿里）

- [x] **Step 1：写失败测试**

`tests/recognize.test.ts`：
```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { addDishImage, createDish } from "@/lib/server/repo/dishes";
import { recognizeMeal } from "@/lib/server/recognize/meal";
import { POST } from "@/app/api/meals/recognize/route";
import { saveImage } from "@/lib/server/storage";
import { database } from "@/lib/server/db";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const jpg = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
let fake: Awaited<ReturnType<typeof startFakeToolbox>>;
afterEach(() => fake.close());
beforeEach(resetDb);

async function porridge() {
  const id = await createDish(7, { name: "小米粥", portionGrams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "photo" });
  await addDishImage(7, id, await saveImage(7, jpg()), [1, 0, 0]);
  return id;
}

describe("餐食识别", () => {
  it("照片命中我的菜品时用库里的名称与营养", async () => {
    const dishId = await porridge();
    fake = await startFakeToolbox({
      embed: () => [[0.99, 0.05, 0]],
      chat: () => ({ content: JSON.stringify({ items: [{ name: "粥", grams: 280, kcalPer100g: 60, proteinPer100g: 2, carbPer100g: 12, fatPer100g: 1, dishId }, { name: "水煮鸡蛋", grams: 55, kcalPer100g: 143, proteinPer100g: 13.3, carbPer100g: 1.1, fatPer100g: 8.8 }] }) }),
    });
    const r = await recognizeMeal(7, { photoPath: await saveImage(7, jpg()), text: null });
    expect(r.items[0]).toMatchObject({ name: "小米粥", grams: 280, kcalPer100g: 46, source: "dish", dishId });
    expect(r.items[1]).toMatchObject({ name: "水煮鸡蛋", source: "ai", dishId: null });
    const prompt = JSON.stringify(fake.calls.find((c) => c.path === "/api/internal/ai/chat")!.body.messages);
    expect(prompt).toContain(`${dishId}: 小米粥`);
    expect(fake.calls.find((c) => c.path === "/api/internal/ai/chat")!.body.purpose).toBe("vision");
  });

  it("相似度不够时不给候选；模型乱填 dishId 被忽略", async () => {
    await porridge();
    fake = await startFakeToolbox({
      embed: () => [[0, 1, 0]],
      chat: () => ({ content: JSON.stringify({ items: [{ name: "牛肉面", grams: 450, kcalPer100g: 110, proteinPer100g: 5.2, carbPer100g: 15.1, fatPer100g: 3, dishId: 999 }] }) }),
    });
    const r = await recognizeMeal(7, { photoPath: await saveImage(7, jpg()), text: null });
    expect(r.items[0]).toMatchObject({ name: "牛肉面", source: "ai", dishId: null });
  });

  it("纯文字走文字模型并附菜品清单", async () => {
    await porridge();
    fake = await startFakeToolbox({ chat: () => ({ content: JSON.stringify({ items: [{ name: "x", grams: 1, kcalPer100g: 1, proteinPer100g: 0, carbPer100g: 0, fatPer100g: 0 }] }) }) });
    await recognizeMeal(7, { photoPath: null, text: "一碗小米粥" });
    const body = fake.calls.find((c) => c.path === "/api/internal/ai/chat")!.body;
    expect(body.purpose).toBe("text");
    expect(JSON.stringify(body.messages)).toContain("小米粥");
  });

  it("输出不合格抛 AI_BAD_OUTPUT", async () => {
    fake = await startFakeToolbox({ chat: () => ({ content: JSON.stringify({ items: [{ name: "x", grams: 100, kcalPer100g: 1200 }] }) }) });
    await expect(recognizeMeal(7, { photoPath: null, text: "x" })).rejects.toMatchObject({ code: "AI_BAD_OUTPUT" });
  });

  it("接口：额度用完时草稿标记失败并保留文字", async () => {
    fake = await startFakeToolbox({ users: { t: ME }, chat: () => ({ status: 429, code: "USER_QUOTA_EXCEEDED" }) });
    const form = new FormData();
    form.set("date", "2026-11-28"); form.set("mealType", "dinner"); form.set("text", "一碗米饭");
    const body = await (await POST(new Request("http://x", { method: "POST", headers: { cookie: "tb_session=t" }, body: form }))).json();
    expect(body).toMatchObject({ status: "failed", failReason: "QUOTA" });
    const [rows] = await database().query<any[]>("SELECT input_text, status FROM meals WHERE id = ?", [body.mealId]);
    expect(rows[0]).toEqual({ input_text: "一碗米饭", status: "failed" });
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/recognize.test.ts`
Expected: FAIL。

- [x] **Step 3：实现识别**

`lib/server/recognize/meal.ts`：
```ts
import { z } from "zod";
import { aiChat, aiEmbed } from "../toolbox";
import { HttpError } from "../errors";
import { imageDataUrl } from "../storage";
import { embeddingPool, getDish, listDishes, MATCH_MIN_SCORE, MATCH_TOP_K, type Dish } from "../repo/dishes";
import { topMatches } from "./cosine";

export type RecognizedItem = { name: string; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number; source: "ai" | "dish"; dishId: number | null };

export const AiOutput = z.object({
  items: z.array(z.object({
    name: z.string().trim().min(1).max(32),
    grams: z.number().int().min(1).max(3000).optional(),
    kcalPer100g: z.number().min(0).max(900),
    proteinPer100g: z.number().min(0).max(100),
    carbPer100g: z.number().min(0).max(100),
    fatPer100g: z.number().min(0).max(100),
    dishId: z.number().int().nullable().optional(),
  })).min(1).max(12),
});

const RULES = `你是营养师。识别这一餐里的每种食物，按中国常见做法估算克数和每 100 克营养。
要求：中文菜名；识别不出的不要编造；同一种食物只列一次。
如果某种食物就是下面「我的菜品」里的某一道，填它的 dishId，否则 dishId 为 null。
只输出 JSON：{"items":[{"name":"菜名","grams":整数,"kcalPer100g":数字,"proteinPer100g":数字,"carbPer100g":数字,"fatPer100g":数字,"dishId":数字或null}]}`;

export async function recognizeMeal(userId: number, input: { photoPath: string | null; text: string | null }) {
  let embedding: number[] | null = null;
  let known: Dish[] = [];
  const content: unknown[] = [];

  if (input.photoPath) {
    const photo = await imageDataUrl(userId, input.photoPath);
    embedding = (await aiEmbed(userId, [{ image: photo }]).catch(() => [null]))[0] ?? null;
    if (embedding) {
      for (const m of topMatches(embedding, await embeddingPool(userId), MATCH_TOP_K, MATCH_MIN_SCORE)) {
        const d = await getDish(userId, m.dishId);
        if (d) known.push(d);
      }
    }
    content.push({ type: "text", text: `${RULES}\n我的菜品：${known.length ? known.map((d) => `${d.id}: ${d.name}`).join("；") : "无"}${input.text ? `\n用户补充：${input.text}` : ""}` });
    content.push({ type: "text", text: "这一餐的照片：" }, { type: "image_url", image_url: { url: photo } });
    for (const d of known) {
      if (d.images[0]) content.push({ type: "text", text: `参考图：${d.id}: ${d.name}` }, { type: "image_url", image_url: { url: await imageDataUrl(userId, d.images[0].path) } });
    }
  } else {
    known = (await listDishes(userId)).slice(0, 30);
    content.push({ type: "text", text: `${RULES}\n我的菜品：${known.length ? known.map((d) => `${d.id}: ${d.name}`).join("；") : "无"}\n用户描述：${input.text}` });
  }

  const out = await aiChat(userId, { purpose: input.photoPath ? "vision" : "text", messages: [{ role: "user", content }], responseFormat: "json", maxTokens: 1200 });
  let parsed: z.infer<typeof AiOutput>;
  try {
    parsed = AiOutput.parse(JSON.parse(out.content));
  } catch {
    throw new HttpError(502, "AI_BAD_OUTPUT");
  }

  const byId = new Map(known.map((d) => [d.id, d]));
  const items: RecognizedItem[] = parsed.items.map((i) => {
    const d = i.dishId != null ? byId.get(i.dishId) : undefined;
    if (d) return { name: d.name, grams: i.grams ?? d.portionGrams, kcalPer100g: d.kcalPer100g, proteinPer100g: d.proteinPer100g, carbPer100g: d.carbPer100g, fatPer100g: d.fatPer100g, source: "dish", dishId: d.id };
    return { name: i.name, grams: i.grams ?? 100, kcalPer100g: i.kcalPer100g, proteinPer100g: i.proteinPer100g, carbPer100g: i.carbPer100g, fatPer100g: i.fatPer100g, source: "ai", dishId: null };
  });
  return { items, embedding };
}
```

`lib/server/repo/meals.ts`（本任务先写草稿相关函数，任务 7 追加保存与查询）：
```ts
import type { ResultSetHeader } from "mysql2";
import { database } from "../db";
import type { MealType } from "@/lib/calc/meal-type";

export async function createMealDraft(userId: number, d: { date: string; mealType: MealType; photoPath: string | null; text: string | null }): Promise<number> {
  const [r] = await database().query<ResultSetHeader>(
    "INSERT INTO meals (user_id, date, meal_type, photo_path, input_text, status) VALUES (?, ?, ?, ?, ?, 'recognizing')",
    [userId, d.date, d.mealType, d.photoPath, d.text],
  );
  return r.insertId;
}

export async function markMeal(userId: number, mealId: number, status: "recognizing" | "pending_confirm" | "failed", failReason: string | null = null, embedding: number[] | null = null) {
  await database().query(
    "UPDATE meals SET status = ?, fail_reason = ?, photo_embedding = COALESCE(?, photo_embedding) WHERE id = ? AND user_id = ?",
    [status, failReason, embedding ? JSON.stringify(embedding) : null, mealId, userId],
  );
}

export async function getMeal(userId: number, mealId: number) {
  const [rows] = await database().query<any[]>("SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, meal_type, photo_path, photo_embedding, input_text, status FROM meals WHERE id = ? AND user_id = ?", [mealId, userId]);
  const r = rows[0];
  if (!r) return null;
  return { id: r.id as number, date: r.date as string, mealType: r.meal_type as MealType, photoPath: r.photo_path as string | null, text: r.input_text as string | null, status: r.status as string,
    embedding: r.photo_embedding ? ((typeof r.photo_embedding === "string" ? JSON.parse(r.photo_embedding) : r.photo_embedding) as number[]) : null };
}
```

`app/api/meals/recognize/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { saveImage } from "@/lib/server/storage";
import { recognizeMeal } from "@/lib/server/recognize/meal";
import { createMealDraft, getMeal, markMeal } from "@/lib/server/repo/meals";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Fields = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]),
  text: z.string().trim().max(500).optional(),
  mealId: z.coerce.number().int().positive().optional(),
});

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const form = await req.formData();
    const f = Fields.safeParse({ date: form.get("date"), mealType: form.get("mealType"), text: form.get("text") || undefined, mealId: form.get("mealId") || undefined });
    if (!f.success) throw new HttpError(400, "INVALID_INPUT");
    let mealId: number;
    let photoPath: string | null;
    let text: string | null;
    if (f.data.mealId) {
      const m = await getMeal(me.userId, f.data.mealId);
      if (!m || m.status === "saved") throw new HttpError(404, "NOT_FOUND");
      ({ id: mealId, photoPath, text } = m);
      await markMeal(me.userId, mealId, "recognizing");
    } else {
      const photo = form.get("photo");
      photoPath = photo instanceof Blob && photo.size > 0 ? await saveImage(me.userId, photo) : null;
      text = f.data.text || null;
      if (!photoPath && !text) throw new HttpError(400, "INVALID_INPUT");
      mealId = await createMealDraft(me.userId, { date: f.data.date, mealType: f.data.mealType, photoPath, text });
    }
    try {
      const r = await recognizeMeal(me.userId, { photoPath, text });
      await markMeal(me.userId, mealId, "pending_confirm", null, r.embedding);
      return json({ mealId, status: "pending_confirm", items: r.items });
    } catch (e) {
      const quota = e instanceof HttpError && e.status === 429;
      await markMeal(me.userId, mealId, "failed", quota ? "QUOTA" : "FAILED");
      return json({ mealId, status: "failed", failReason: quota ? "QUOTA" : "FAILED" });
    }
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：运行确认通过**

Run: `pnpm test tests/recognize.test.ts`
Expected: 5 个用例 PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 7：保存餐食、自动沉淀菜品、按日查询与删除

**Files:**
- Modify: `lib/server/repo/meals.ts`（追加 `saveMealItems`、`mealsOfDay`、`mealsBetween`、`deleteMeal`、`createSavedMeal`）
- Create: `app/api/meals/route.ts`、`app/api/meals/[id]/route.ts`、`app/api/meals/[id]/confirm/route.ts`
- Test: `tests/meals.test.ts`

**Interfaces:**
- Produces：
  - `ConfirmItem = { name: string; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number; source: "ai" | "dish" | "manual"; dishId: number | null; edited: boolean; pickedFromLibrary: boolean }`
  - `confirmMeal(userId, mealId, items: ConfirmItem[]): Promise<void>`：写入明细、状态改 `saved`；`edited || source === "manual"` 且非库中菜品的项 → `upsertAutoDish`；所有 `dishId` → `incrementUse`；餐食有照片且某项 `pickedFromLibrary` 为真 → 把这张照片（复用草稿里的照片向量）追加为该菜品参考图
  - `createSavedMeal(userId, { date, mealType, items: ConfirmItem[] }): Promise<number>`（从我的菜品直接选，不调用 AI）
  - `type MealView = { id: number; date: string; mealType: MealType; time: string; photoPath: string | null; items: Array<{ name: string; grams: number; kcal: number; protein: number; carb: number; fat: number; source: string }>; totals: { kcal: number; protein: number; carb: number; fat: number } }`
  - `mealsOfDay(userId, date): Promise<MealView[]>`（只含 `saved`）；`mealsBetween(userId, from, to): Promise<MealView[]>`；`deleteMeal(userId, id)`
  - 接口：`GET /api/meals?date=` 或 `?from=&to=` → `{meals}`；`POST /api/meals {date, mealType, items}` → `{id}`；`POST /api/meals/:id/confirm {items}` → 204；`DELETE /api/meals/:id` → 204

- [x] **Step 1：写失败测试**

`tests/meals.test.ts`：
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { createDish, embeddingPool, listDishes } from "@/lib/server/repo/dishes";
import { confirmMeal, createMealDraft, createSavedMeal, markMeal, mealsOfDay, deleteMeal } from "@/lib/server/repo/meals";

const base = { kcalPer100g: 110, proteinPer100g: 5, carbPer100g: 15, fatPer100g: 3, dishId: null, edited: false, pickedFromLibrary: false };

describe("保存餐食", () => {
  beforeEach(resetDb);

  it("改过的与手动加的进我的菜品，原样的不进", async () => {
    const id = await createMealDraft(7, { date: "2026-11-28", mealType: "lunch", photoPath: null, text: "x" });
    await confirmMeal(7, id, [
      { ...base, name: "牛肉面", grams: 225, source: "ai", edited: true },
      { ...base, name: "卤蛋", grams: 50, source: "ai" },
      { ...base, name: "辣椒油", grams: 10, source: "manual" },
    ]);
    expect((await listDishes(7)).map((d) => d.name).sort()).toEqual(["牛肉面", "辣椒油"]);
    const [m] = await mealsOfDay(7, "2026-11-28");
    expect(m!.totals.kcal).toBe(Math.round((110 * 285) / 100));
    expect(m!.items).toHaveLength(3);
  });

  it("从库中手动选择的菜品：使用次数 +1，照片追加为参考图", async () => {
    const dishId = await createDish(7, { name: "小米粥", portionGrams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "photo" });
    const id = await createMealDraft(7, { date: "2026-11-28", mealType: "breakfast", photoPath: "7/2026/11/p.jpg", text: null });
    await markMeal(7, id, "pending_confirm", null, [0.5, 0.5, 0]);
    await confirmMeal(7, id, [{ ...base, name: "小米粥", grams: 300, kcalPer100g: 46, source: "dish", dishId, pickedFromLibrary: true }]);
    expect((await listDishes(7))[0]!.useCount).toBe(1);
    expect(await embeddingPool(7)).toEqual([{ dishId, vector: [0.5, 0.5, 0] }]);
  });

  it("从我的菜品直接记录，不经过 AI；只能删自己的", async () => {
    const id = await createSavedMeal(7, { date: "2026-11-28", mealType: "snack", items: [{ ...base, name: "苹果", grams: 220, kcalPer100g: 52, source: "dish" }] });
    expect(await mealsOfDay(7, "2026-11-28")).toHaveLength(1);
    expect(await mealsOfDay(8, "2026-11-28")).toHaveLength(0);
    await deleteMeal(8, id);
    expect(await mealsOfDay(7, "2026-11-28")).toHaveLength(1);
    await deleteMeal(7, id);
    expect(await mealsOfDay(7, "2026-11-28")).toHaveLength(0);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/meals.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

在 `lib/server/repo/meals.ts` 追加：
```ts
import { addDishImage, getDish, incrementUse, upsertAutoDish } from "./dishes";
import { itemTotals, scale } from "@/lib/calc/nutrition";

export type ConfirmItem = { name: string; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number; source: "ai" | "dish" | "manual"; dishId: number | null; edited: boolean; pickedFromLibrary: boolean };

async function writeItems(userId: number, mealId: number, items: ConfirmItem[]) {
  await database().query("DELETE FROM meal_items WHERE meal_id = ?", [mealId]);
  for (const i of items) {
    let dishId = i.dishId;
    if (!dishId && (i.edited || i.source === "manual")) {
      dishId = await upsertAutoDish(userId, { name: i.name, grams: i.grams, kcalPer100g: i.kcalPer100g, proteinPer100g: i.proteinPer100g, carbPer100g: i.carbPer100g, fatPer100g: i.fatPer100g });
    }
    await database().query(
      "INSERT INTO meal_items (meal_id, name, grams, kcal_per100g, protein_per100g, carb_per100g, fat_per100g, source, dish_id, edited) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [mealId, i.name, i.grams, i.kcalPer100g, i.proteinPer100g, i.carbPer100g, i.fatPer100g, i.source, dishId, i.edited ? 1 : 0],
    );
  }
  await incrementUse(userId, items.map((i) => i.dishId).filter((x): x is number => x != null));
}

export async function confirmMeal(userId: number, mealId: number, items: ConfirmItem[]) {
  const meal = await getMeal(userId, mealId);
  if (!meal) throw new Error("NOT_FOUND");
  await writeItems(userId, mealId, items);
  await database().query("UPDATE meals SET status = 'saved', fail_reason = NULL WHERE id = ? AND user_id = ?", [mealId, userId]);
  // 用户从库里选中的菜品：把这张照片追加为参考图，越用越准
  if (meal.photoPath) {
    for (const i of items) {
      if (i.pickedFromLibrary && i.dishId && (await getDish(userId, i.dishId))) await addDishImage(userId, i.dishId, meal.photoPath, meal.embedding);
    }
  }
}

export async function createSavedMeal(userId: number, d: { date: string; mealType: MealType; items: ConfirmItem[] }): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO meals (user_id, date, meal_type, status) VALUES (?, ?, ?, 'saved')", [userId, d.date, d.mealType]);
  await writeItems(userId, r.insertId, d.items);
  return r.insertId;
}

export type MealView = {
  id: number; date: string; mealType: MealType; time: string; photoPath: string | null;
  items: Array<{ name: string; grams: number; kcal: number; protein: number; carb: number; fat: number; source: string }>;
  totals: { kcal: number; protein: number; carb: number; fat: number };
};

export async function mealsBetween(userId: number, from: string, to: string): Promise<MealView[]> {
  const [meals] = await database().query<any[]>(
    "SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, meal_type, DATE_FORMAT(created_at, '%H:%i') AS time, photo_path FROM meals WHERE user_id = ? AND status = 'saved' AND date BETWEEN ? AND ? ORDER BY date, FIELD(meal_type,'breakfast','lunch','dinner','snack'), id",
    [userId, from, to],
  );
  if (!meals.length) return [];
  const [items] = await database().query<any[]>("SELECT * FROM meal_items WHERE meal_id IN (?) ORDER BY id", [meals.map((m) => m.id)]);
  return meals.map((m) => {
    const its = items.filter((i) => i.meal_id === m.id).map((i) => ({ ...i, kcal_per100g: Number(i.kcal_per100g), protein_per100g: Number(i.protein_per100g), carb_per100g: Number(i.carb_per100g), fat_per100g: Number(i.fat_per100g) }));
    return {
      id: m.id, date: m.date, mealType: m.meal_type, time: m.time, photoPath: m.photo_path,
      items: its.map((i) => ({ name: i.name, grams: i.grams, kcal: Math.round(scale(i.kcal_per100g, i.grams)), protein: scale(i.protein_per100g, i.grams), carb: scale(i.carb_per100g, i.grams), fat: scale(i.fat_per100g, i.grams), source: i.source })),
      totals: itemTotals(its),
    };
  });
}

export function mealsOfDay(userId: number, date: string) {
  return mealsBetween(userId, date, date);
}

export async function deleteMeal(userId: number, id: number) {
  const [r] = await database().query<ResultSetHeader>("DELETE FROM meals WHERE id = ? AND user_id = ?", [id, userId]);
  if (r.affectedRows) await database().query("DELETE FROM meal_items WHERE meal_id = ?", [id]);
}
```

接口共用的明细校验写在 `app/api/meals/schema.ts`：
```ts
import { z } from "zod";

export const ItemSchema = z.object({
  name: z.string().trim().min(1).max(32),
  grams: z.number().int().min(1).max(3000),
  kcalPer100g: z.number().min(0).max(900),
  proteinPer100g: z.number().min(0).max(100).default(0),
  carbPer100g: z.number().min(0).max(100).default(0),
  fatPer100g: z.number().min(0).max(100).default(0),
  source: z.enum(["ai", "dish", "manual"]),
  dishId: z.number().int().positive().nullable().default(null),
  edited: z.boolean().default(false),
  pickedFromLibrary: z.boolean().default(false),
});
export const ItemsSchema = z.array(ItemSchema).min(1).max(20);
```

`app/api/meals/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { createSavedMeal, mealsBetween } from "@/lib/server/repo/meals";
import { errorResponse, HttpError, json } from "@/lib/server/errors";
import { ItemsSchema } from "./schema";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.object({ date: Day, mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]), items: ItemsSchema });

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const sp = new URL(req.url).searchParams;
    const from = Day.safeParse(sp.get("date") ?? sp.get("from"));
    const to = Day.safeParse(sp.get("date") ?? sp.get("to"));
    if (!from.success || !to.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ meals: await mealsBetween(me.userId, from.data, to.data) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ id: await createSavedMeal(me.userId, p.data) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/meals/[id]/confirm/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { confirmMeal, getMeal } from "@/lib/server/repo/meals";
import { errorResponse, HttpError } from "@/lib/server/errors";
import { ItemsSchema } from "../../schema";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    const p = z.object({ items: ItemsSchema }).safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    if (!(await getMeal(me.userId, id))) throw new HttpError(404, "NOT_FOUND");
    await confirmMeal(me.userId, id, p.data.items);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/meals/[id]/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { deleteMeal } from "@/lib/server/repo/meals";
import { errorResponse } from "@/lib/server/errors";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    await deleteMeal(me.userId, Number((await params).id));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：运行确认通过**

Run: `pnpm test tests/meals.test.ts tests/recognize.test.ts`
Expected: 全部 PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 8：语音转文字转发

**Files:**
- Create: `app/api/asr/route.ts`
- Test: `tests/asr.test.ts`

**Interfaces:**
- Produces: `POST /api/asr`（multipart：`file`，≤ 5MB）→ `{ text }`

- [x] **Step 1：写失败测试**

`tests/asr.test.ts`：
```ts
import { afterEach, describe, expect, it } from "vitest";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { POST } from "@/app/api/asr/route";

let close: () => Promise<void>;
afterEach(() => close());

describe("语音转文字", () => {
  it("带上用户 id 转发给百宝箱", async () => {
    const f = await startFakeToolbox({ users: { t: { userId: 7, username: "zm", nickname: "张明", role: "user" } }, asr: () => "一碗小米粥，一个煮鸡蛋" });
    close = f.close;
    const form = new FormData();
    form.set("file", new Blob([Buffer.from("webm")], { type: "audio/webm" }), "voice.webm");
    const res = await POST(new Request("http://x", { method: "POST", headers: { cookie: "tb_session=t" }, body: form }));
    expect(await res.json()).toEqual({ text: "一碗小米粥，一个煮鸡蛋" });
    expect(f.calls.some((c) => c.path === "/api/internal/ai/asr")).toBe(true);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/asr.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`app/api/asr/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { aiAsr } from "@/lib/server/toolbox";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const file = (await req.formData()).get("file");
    if (!(file instanceof Blob) || file.size === 0 || file.size > 5 * 1024 * 1024) throw new HttpError(400, "INVALID_INPUT");
    return json({ text: await aiAsr(me.userId, file, (file as File).name || "voice.webm") });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：运行确认通过**

Run: `pnpm test tests/asr.test.ts`
Expected: PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 9：健康指标仓储（身体成分、睡眠、活动）与数据页接口

**Files:**
- Create: `lib/server/repo/metrics.ts`、`app/api/metrics/route.ts`
- Test: `tests/metrics.test.ts`

**Interfaces:**
- Produces：
  - `BodyData = { weightKg: number; bmi?: number; bodyFatPct?: number; bodyScore?: number; waterKg?: number; fatKg?: number; boneKg?: number; proteinKg?: number; muscleKg?: number; skeletalMuscleKg?: number; fatFreeKg?: number; muscleRatePct?: number; waterPct?: number; proteinPct?: number; bonePct?: number; visceralFat?: number; bmrKcal?: number; waistHipRatio?: number; bodyAge?: number; heartRate?: number }`
  - `SleepData = { totalMin: number; score?: number; bedTime?: string; wakeTime?: string; deepMin?: number; lightMin?: number; remMin?: number; awakeCount?: number; awakeMin?: number; efficiencyPct?: number; avgHr?: number; avgSpo2?: number; avgResp?: number }`
  - `ActivityData = { steps?: number; activeKcal?: number; distanceKm?: number; exerciseMin?: number; restingHr?: number; avgHr?: number; avgSpo2?: number; avgStress?: number }`
  - `upsertBody(userId, date, measuredAt: string, data: BodyData, imagePath: string | null)`；`latestBody(userId)`；
  - `upsertSleep(userId, date, data: SleepData, imagePath)`；`sleepSeries(userId, from, to): Promise<Array<{ date: string } & SleepData>>`；
  - `mergeActivity(userId, date, data: ActivityData, imagePath)`（同一天已有记录时合并字段：步数页与心率页分别导入互不覆盖）；`activitySeries(userId, from, to)`；`activityOfDay(userId, date)`
  - `GET /api/metrics?range=week|month|year` → `{ range: { from, to }, weights, goal, body, sleeps, activities }`（week = 近 7 天，month = 近 30 天，year = 近 365 天）

- [x] **Step 1：写失败测试**

`tests/metrics.test.ts`：
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { activityOfDay, latestBody, mergeActivity, sleepSeries, upsertBody, upsertSleep } from "@/lib/server/repo/metrics";

describe("健康指标", () => {
  beforeEach(resetDb);

  it("身体成分同日覆盖，取最新", async () => {
    await upsertBody(7, "2026-11-27", "2026-11-27 08:00:00", { weightKg: 75.8, bodyFatPct: 24.5 }, null);
    await upsertBody(7, "2026-11-28", "2026-11-28 12:47:00", { weightKg: 75.6, bodyFatPct: 24.4, bmi: 26.2 }, "7/a.jpg");
    await upsertBody(7, "2026-11-28", "2026-11-28 12:47:00", { weightKg: 75.6, bodyFatPct: 24.3, bmi: 26.2 }, "7/b.jpg");
    expect(await latestBody(7)).toMatchObject({ date: "2026-11-28", data: { bodyFatPct: 24.3 } });
  });

  it("睡眠按日期区间查询", async () => {
    await upsertSleep(7, "2026-11-28", { totalMin: 538, score: 81, bedTime: "03:07" }, null);
    const s = await sleepSeries(7, "2026-11-22", "2026-11-28");
    expect(s).toEqual([{ date: "2026-11-28", totalMin: 538, score: 81, bedTime: "03:07" }]);
  });

  it("活动同日合并字段", async () => {
    await mergeActivity(7, "2026-11-28", { steps: 6842, activeKcal: 286 }, null);
    await mergeActivity(7, "2026-11-28", { restingHr: 61, avgSpo2: 95 }, null);
    expect(await activityOfDay(7, "2026-11-28")).toEqual({ steps: 6842, activeKcal: 286, restingHr: 61, avgSpo2: 95 });
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/metrics.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`lib/server/repo/metrics.ts`：
```ts
import { database } from "../db";

export type BodyData = { weightKg: number; bmi?: number; bodyFatPct?: number; bodyScore?: number; waterKg?: number; fatKg?: number; boneKg?: number; proteinKg?: number; muscleKg?: number; skeletalMuscleKg?: number; fatFreeKg?: number; muscleRatePct?: number; waterPct?: number; proteinPct?: number; bonePct?: number; visceralFat?: number; bmrKcal?: number; waistHipRatio?: number; bodyAge?: number; heartRate?: number };
export type SleepData = { totalMin: number; score?: number; bedTime?: string; wakeTime?: string; deepMin?: number; lightMin?: number; remMin?: number; awakeCount?: number; awakeMin?: number; efficiencyPct?: number; avgHr?: number; avgSpo2?: number; avgResp?: number };
export type ActivityData = { steps?: number; activeKcal?: number; distanceKm?: number; exerciseMin?: number; restingHr?: number; avgHr?: number; avgSpo2?: number; avgStress?: number };

const parse = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

export async function upsertBody(userId: number, date: string, measuredAt: string, data: BodyData, imagePath: string | null) {
  await database().query(
    "INSERT INTO body_compositions (user_id, date, measured_at, data, image_path) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE measured_at = VALUES(measured_at), data = VALUES(data), image_path = VALUES(image_path)",
    [userId, date, measuredAt, JSON.stringify(data), imagePath],
  );
}

export async function latestBody(userId: number): Promise<{ date: string; measuredAt: string; data: BodyData } | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, DATE_FORMAT(measured_at, '%Y-%m-%d %H:%i') AS m, data FROM body_compositions WHERE user_id = ? ORDER BY date DESC LIMIT 1", [userId]);
  return rows[0] ? { date: rows[0].date, measuredAt: rows[0].m, data: parse<BodyData>(rows[0].data) } : null;
}

export async function upsertSleep(userId: number, date: string, data: SleepData, imagePath: string | null) {
  await database().query(
    "INSERT INTO sleeps (user_id, date, total_min, data, image_path) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE total_min = VALUES(total_min), data = VALUES(data), image_path = VALUES(image_path)",
    [userId, date, data.totalMin, JSON.stringify(data), imagePath],
  );
}

export async function sleepSeries(userId: number, from: string, to: string): Promise<Array<{ date: string } & SleepData>> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, data FROM sleeps WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date", [userId, from, to]);
  return rows.map((r) => ({ date: r.date, ...parse<SleepData>(r.data) }));
}

export async function activityOfDay(userId: number, date: string): Promise<ActivityData | null> {
  const [rows] = await database().query<any[]>("SELECT data FROM activities WHERE user_id = ? AND date = ?", [userId, date]);
  return rows[0] ? parse<ActivityData>(rows[0].data) : null;
}

// 同一天分别导入步数页与心率页时字段合并，不互相覆盖
export async function mergeActivity(userId: number, date: string, data: ActivityData, imagePath: string | null) {
  const merged = { ...((await activityOfDay(userId, date)) ?? {}), ...data };
  await database().query(
    "INSERT INTO activities (user_id, date, data, image_path) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), image_path = COALESCE(VALUES(image_path), image_path)",
    [userId, date, JSON.stringify(merged), imagePath],
  );
}

export async function activitySeries(userId: number, from: string, to: string): Promise<Array<{ date: string } & ActivityData>> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, data FROM activities WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date", [userId, from, to]);
  return rows.map((r) => ({ date: r.date, ...parse<ActivityData>(r.data) }));
}
```

`app/api/metrics/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { activitySeries, latestBody, sleepSeries } from "@/lib/server/repo/metrics";
import { weightSeries } from "@/lib/server/repo/weights";
import { getGoal } from "@/lib/server/repo/goal";
import { addDays, today } from "@/lib/server/time";
import { errorResponse, json } from "@/lib/server/errors";

const DAYS: Record<string, number> = { week: 7, month: 30, year: 365 };

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const n = DAYS[new URL(req.url).searchParams.get("range") ?? "week"] ?? 7;
    const to = today();
    const from = today(addDays(new Date(), -(n - 1)));
    return json({
      range: { from, to },
      weights: await weightSeries(me.userId, from, to),
      goal: await getGoal(me.userId),
      body: await latestBody(me.userId),
      sleeps: await sleepSeries(me.userId, from, to),
      activities: await activitySeries(me.userId, from, to),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：运行确认通过**

Run: `pnpm test tests/metrics.test.ts`
Expected: PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 10：今日聚合与百宝箱首页卡片

**Files:**
- Create: `lib/server/today.ts`、`app/api/today/route.ts`、`app/api/widget/today/route.ts`
- Test: `tests/today.test.ts`

**Interfaces:**
- Consumes: 任务 2、3、7、9 的函数。
- Produces：
  - `type Today = { date: string; hasProfile: boolean; budget: Budget | null; goal: (Goal & ReturnType<typeof goalProgress>) | null; currentWeight: { date: string; kg: number } | null; eaten: { kcal; protein; carb; fat }; burnKcal: number; leftKcal: number; meals: MealView[]; water: { total; logs; goal: number }; body: BodyData | null; sleep: (SleepData & { date: string }) | null; activity: ActivityData | null }`
  - `loadToday(userId: number, date?: string): Promise<Today>`：剩余天数用 `goalProgress(...).remainingDays`（为 0 时按 1 计算避免除零）；`leftKcal = budget.kcal + burnKcal − eaten.kcal`（未建档时 budget 为 null、leftKcal 为 0）；`sleep` 取当天或前一天
  - `GET /api/today` → `Today`
  - `GET /api/widget/today` → 卡片协议 `{ title: "今日健康", link: "/health", items: [{ label: "还可以吃", value: leftKcal, unit: "千卡" }, { label: "体重", value: kg, unit: "公斤" }, { label: "睡眠", value: "8时58分" }, { label: "喝水", value: total, unit: "毫升", target: goal }] }`；未建档时 `items: []`

- [x] **Step 1：写失败测试**

`tests/today.test.ts`：
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { saveProfile } from "@/lib/server/repo/profile";
import { saveGoal } from "@/lib/server/repo/goal";
import { upsertWeight } from "@/lib/server/repo/weights";
import { addWater } from "@/lib/server/repo/water";
import { createSavedMeal } from "@/lib/server/repo/meals";
import { mergeActivity, upsertSleep } from "@/lib/server/repo/metrics";
import { loadToday } from "@/lib/server/today";

describe("今日聚合", () => {
  beforeEach(resetDb);

  it("未建档时 hasProfile 为 false", async () => {
    const t = await loadToday(7, "2026-11-28");
    expect(t.hasProfile).toBe(false);
    expect(t.budget).toBeNull();
  });

  it("预算、已吃、活动消耗、剩余、睡眠、喝水", async () => {
    await saveProfile(7, { sex: "male", birthday: "2002-05-20", heightCm: 173, activity: 1.375, kcalOverride: null, waterOverride: null });
    await saveGoal(7, { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
    await upsertWeight(7, "2026-11-28", 75.6);
    await createSavedMeal(7, { date: "2026-11-28", mealType: "breakfast", items: [{ name: "小米粥", grams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "dish", dishId: null, edited: false, pickedFromLibrary: false }] });
    await mergeActivity(7, "2026-11-28", { steps: 6842, activeKcal: 286 }, null);
    await upsertSleep(7, "2026-11-28", { totalMin: 538, score: 81 }, null);
    await addWater(7, "2026-11-28", 250);
    const t = await loadToday(7, "2026-11-28");
    expect(t.goal).toMatchObject({ passedDays: 58, remainingDays: 82, lostKg: 4.4 });
    expect(t.eaten.kcal).toBe(138);
    expect(t.burnKcal).toBe(286);
    expect(t.leftKcal).toBe(t.budget!.kcal + 286 - 138);
    expect(t.water.total).toBe(250);
    expect(t.water.goal).toBe(t.budget!.waterMl);
    expect(t.sleep?.totalMin).toBe(538);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/today.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`lib/server/today.ts`：
```ts
import { planBudget, type Budget } from "@/lib/calc/budget";
import { goalProgress } from "@/lib/calc/goal";
import { getProfile } from "./repo/profile";
import { getGoal, type Goal } from "./repo/goal";
import { latestWeight } from "./repo/weights";
import { waterOfDay } from "./repo/water";
import { mealsOfDay, type MealView } from "./repo/meals";
import { activityOfDay, latestBody, sleepSeries, type ActivityData, type BodyData, type SleepData } from "./repo/metrics";
import { addDays, today as todayStr } from "./time";

export type Today = {
  date: string; hasProfile: boolean; budget: Budget | null; goal: (Goal & ReturnType<typeof goalProgress>) | null;
  currentWeight: { date: string; kg: number } | null; eaten: { kcal: number; protein: number; carb: number; fat: number };
  burnKcal: number; leftKcal: number; meals: MealView[]; water: { total: number; logs: Array<{ id: number; ml: number; time: string }>; goal: number };
  body: BodyData | null; sleep: (SleepData & { date: string }) | null; activity: ActivityData | null;
};

export async function loadToday(userId: number, date: string = todayStr()): Promise<Today> {
  const [profile, goal, weight, meals, water, activity, body] = await Promise.all([
    getProfile(userId), getGoal(userId), latestWeight(userId), mealsOfDay(userId, date), waterOfDay(userId, date), activityOfDay(userId, date), latestBody(userId),
  ]);
  const yesterday = todayStr(addDays(new Date(`${date}T12:00:00+08:00`), -1));
  const sleeps = await sleepSeries(userId, yesterday, date);
  const eaten = meals.reduce((s, m) => ({ kcal: s.kcal + m.totals.kcal, protein: s.protein + m.totals.protein, carb: s.carb + m.totals.carb, fat: s.fat + m.totals.fat }), { kcal: 0, protein: 0, carb: 0, fat: 0 });
  const burnKcal = activity?.activeKcal ?? 0;
  const progress = goal && weight ? { ...goal, ...goalProgress(goal, weight.kg, date) } : null;
  const budget = profile && goal && weight
    ? planBudget({ sex: profile.sex, birthday: profile.birthday, heightCm: profile.heightCm, activity: profile.activity, currentWeight: weight.kg, targetWeight: goal.targetWeight, remainingDays: Math.max(1, progress!.remainingDays), date, kcalOverride: profile.kcalOverride, waterOverride: profile.waterOverride })
    : null;
  return {
    date, hasProfile: !!budget, budget, goal: progress, currentWeight: weight, eaten, burnKcal,
    leftKcal: budget ? budget.kcal + burnKcal - eaten.kcal : 0, meals,
    water: { ...water, goal: budget?.waterMl ?? 0 }, body: body?.data ?? null, sleep: sleeps.at(-1) ?? null, activity,
  };
}
```

`app/api/today/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { loadToday } from "@/lib/server/today";
import { errorResponse, json } from "@/lib/server/errors";

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json(await loadToday(me.userId));
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/widget/today/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { loadToday } from "@/lib/server/today";
import { formatMinutes } from "@/lib/calc/format";
import { errorResponse, json } from "@/lib/server/errors";

// 百宝箱首页「今日摘要」卡片协议
export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const t = await loadToday(me.userId);
    const items = t.hasProfile ? [
      { label: "还可以吃", value: Math.max(0, t.leftKcal), unit: "千卡" },
      ...(t.currentWeight ? [{ label: "体重", value: t.currentWeight.kg, unit: "公斤" }] : []),
      ...(t.sleep ? [{ label: "睡眠", value: formatMinutes(t.sleep.totalMin) }] : []),
      { label: "喝水", value: t.water.total, unit: "毫升", target: t.water.goal },
    ] : [];
    return json({ title: "今日健康", link: "/health", items });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：运行确认通过**

Run: `pnpm test tests/today.test.ts`
Expected: PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 11：健康数据导入（识别 + 确认入库）

**Files:**
- Create: `lib/server/import/health-image.ts`、`app/api/import/recognize/route.ts`、`app/api/import/confirm/route.ts`
- Test: `tests/import.test.ts`

**Interfaces:**
- Consumes: `saveImage`、`imageDataUrl`、`aiChat`、任务 3/9 的写入函数。
- Produces：
  - `ImportResult`（Zod 判别联合，键 `type`）：
    - `{ type: "weight_report"; measuredAt: "YYYY-MM-DD HH:mm"; fields: BodyData }`（`weightKg` 必填）
    - `{ type: "sleep"; date: "YYYY-MM-DD"; fields: SleepData }`（`totalMin` 必填）
    - `{ type: "activity"; date; fields: ActivityData }`（步数 / 运动页）
    - `{ type: "heart"; date; fields: ActivityData }`（心率 / 血氧 / 压力页）
    - `{ type: "unknown" }`
  - `recognizeHealthImage(userId, imagePath): Promise<Exclude<ImportResult, { type: "unknown" }>>`（`unknown` 或校验失败抛 `HttpError(422, "NOT_RECOGNIZED")`）
  - `saveImport(userId, item: ImportResult & { imagePath: string }): Promise<void>`：`weight_report` → `upsertWeight(date, weightKg, "import")` + `upsertBody`；`sleep` → `upsertSleep`（日期为起床那天）；`activity`/`heart` → `mergeActivity`
  - 接口：`POST /api/import/recognize`（multipart `image`）→ 200 `{ imagePath, result }` 或 422 `{ code: "NOT_RECOGNIZED", imagePath }`（图已保存，前端可「手动填写」）；`POST /api/import/confirm { items: Array<ImportResult & { imagePath }> }` → 204

- [x] **Step 1：写失败测试**

`tests/import.test.ts`：
```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { recognizeHealthImage, saveImport } from "@/lib/server/import/health-image";
import { saveImage } from "@/lib/server/storage";
import { latestWeight } from "@/lib/server/repo/weights";
import { activityOfDay, latestBody, sleepSeries } from "@/lib/server/repo/metrics";

const jpg = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
let close: () => Promise<void>;
beforeEach(resetDb);
afterEach(() => close());

describe("健康数据导入", () => {
  it("识别体重报告并入库（体重 + 身体成分）", async () => {
    close = (await startFakeToolbox({ chat: () => ({ content: JSON.stringify({ type: "weight_report", measuredAt: "2026-11-28 12:47", fields: { weightKg: 75.6, bmi: 26.2, bodyFatPct: 24.4, bodyScore: 80, muscleKg: 54.3, visceralFat: 11, bmrKcal: 1606, bodyAge: 24, heartRate: 87 } }) }) })).close;
    const path = await saveImage(7, jpg());
    const r = await recognizeHealthImage(7, path);
    expect(r.type).toBe("weight_report");
    await saveImport(7, { ...r, imagePath: path });
    expect(await latestWeight(7)).toEqual({ date: "2026-11-28", kg: 75.6 });
    expect((await latestBody(7))?.data).toMatchObject({ bodyFatPct: 24.4, bmrKcal: 1606 });
  });

  it("睡眠与心率页入库", async () => {
    close = (await startFakeToolbox({})).close;
    await saveImport(7, { type: "sleep", date: "2026-11-28", fields: { totalMin: 538, score: 81, bedTime: "03:07", wakeTime: "12:09", deepMin: 102 }, imagePath: "7/s.jpg" });
    await saveImport(7, { type: "heart", date: "2026-11-28", fields: { restingHr: 61, avgSpo2: 95 }, imagePath: "7/h.jpg" });
    expect((await sleepSeries(7, "2026-11-28", "2026-11-28"))[0]).toMatchObject({ totalMin: 538, deepMin: 102 });
    expect(await activityOfDay(7, "2026-11-28")).toEqual({ restingHr: 61, avgSpo2: 95 });
  });

  it("认不出或缺必填字段抛 NOT_RECOGNIZED", async () => {
    close = (await startFakeToolbox({ chat: () => ({ content: JSON.stringify({ type: "unknown" }) }) })).close;
    await expect(recognizeHealthImage(7, await saveImage(7, jpg()))).rejects.toMatchObject({ code: "NOT_RECOGNIZED" });
    await close();
    close = (await startFakeToolbox({ chat: () => ({ content: JSON.stringify({ type: "sleep", date: "2026-11-28", fields: { score: 81 } }) }) })).close;
    await expect(recognizeHealthImage(7, await saveImage(7, jpg()))).rejects.toMatchObject({ code: "NOT_RECOGNIZED" });
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/import.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`lib/server/import/health-image.ts`：
```ts
import { z } from "zod";
import { aiChat } from "../toolbox";
import { HttpError } from "../errors";
import { imageDataUrl } from "../storage";
import { upsertWeight } from "../repo/weights";
import { mergeActivity, upsertBody, upsertSleep } from "../repo/metrics";

const num = (min: number, max: number) => z.number().min(min).max(max).optional();
const Date_ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Time = z.string().regex(/^\d{2}:\d{2}$/).optional();

const Body = z.object({
  weightKg: z.number().min(25).max(300), bmi: num(10, 60), bodyFatPct: num(2, 70), bodyScore: num(0, 100),
  waterKg: num(5, 150), fatKg: num(0, 200), boneKg: num(0, 10), proteinKg: num(0, 50), muscleKg: num(5, 150), skeletalMuscleKg: num(5, 100), fatFreeKg: num(10, 200),
  muscleRatePct: num(10, 100), waterPct: num(10, 100), proteinPct: num(5, 40), bonePct: num(1, 10), visceralFat: num(1, 60), bmrKcal: num(500, 4000),
  waistHipRatio: num(0.4, 1.5), bodyAge: num(10, 100), heartRate: num(30, 220),
});
const Sleep = z.object({
  totalMin: z.number().int().min(30).max(1200), score: num(0, 100), bedTime: Time, wakeTime: Time, deepMin: num(0, 900), lightMin: num(0, 900), remMin: num(0, 900),
  awakeCount: num(0, 50), awakeMin: num(0, 600), efficiencyPct: num(0, 100), avgHr: num(30, 200), avgSpo2: num(70, 100), avgResp: num(5, 40),
});
const Activity = z.object({
  steps: num(0, 100000), activeKcal: num(0, 5000), distanceKm: num(0, 200), exerciseMin: num(0, 1440),
  restingHr: num(30, 200), avgHr: num(30, 220), avgSpo2: num(70, 100), avgStress: num(0, 100),
});

export const ImportResult = z.discriminatedUnion("type", [
  z.object({ type: z.literal("weight_report"), measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), fields: Body }),
  z.object({ type: z.literal("sleep"), date: Date_, fields: Sleep }),
  z.object({ type: z.literal("activity"), date: Date_, fields: Activity }),
  z.object({ type: z.literal("heart"), date: Date_, fields: Activity }),
  z.object({ type: z.literal("unknown") }),
]);
export type ImportResult = z.infer<typeof ImportResult>;

const PROMPT = `识别这张健康类 App 页面的类型并提取数值，只输出 JSON。
类型：
- weight_report（体脂秤体重报告）：{"type":"weight_report","measuredAt":"YYYY-MM-DD HH:mm","fields":{"weightKg":数字,"bmi","bodyFatPct","bodyScore","waterKg","fatKg","boneKg","proteinKg","muscleKg","skeletalMuscleKg","fatFreeKg","muscleRatePct","waterPct","proteinPct","bonePct","visceralFat","bmrKcal","waistHipRatio","bodyAge","heartRate"}}
- sleep（睡眠日视图，date 用起床那天）：{"type":"sleep","date":"YYYY-MM-DD","fields":{"totalMin":总分钟,"score","bedTime":"HH:mm","wakeTime":"HH:mm","deepMin","lightMin","remMin","awakeCount","awakeMin","efficiencyPct","avgHr","avgSpo2","avgResp"}}
- activity（步数与运动）：{"type":"activity","date":"YYYY-MM-DD","fields":{"steps","activeKcal","distanceKm","exerciseMin"}}
- heart（心率 / 血氧 / 压力）：{"type":"heart","date":"YYYY-MM-DD","fields":{"restingHr","avgHr","avgSpo2","avgStress"}}
- 都不是：{"type":"unknown"}
规则：只填图中明确出现的数值，没出现的字段省略；「标准体重」「体重控制」等建议性内容不提取；百分比只填数字；年份缺失时用今年。`;

export async function recognizeHealthImage(userId: number, imagePath: string) {
  const out = await aiChat(userId, {
    purpose: "vision", responseFormat: "json", maxTokens: 800,
    messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: await imageDataUrl(userId, imagePath) } }] }],
  });
  let r: ImportResult;
  try {
    r = ImportResult.parse(JSON.parse(out.content));
  } catch {
    throw new HttpError(422, "NOT_RECOGNIZED");
  }
  if (r.type === "unknown") throw new HttpError(422, "NOT_RECOGNIZED");
  return r;
}

export async function saveImport(userId: number, item: ImportResult & { imagePath: string }) {
  switch (item.type) {
    case "weight_report": {
      const date = item.measuredAt.slice(0, 10);
      await upsertWeight(userId, date, item.fields.weightKg, "import");
      await upsertBody(userId, date, `${item.measuredAt}:00`, item.fields, item.imagePath);
      return;
    }
    case "sleep":
      return upsertSleep(userId, item.date, item.fields, item.imagePath);
    case "activity":
    case "heart":
      return mergeActivity(userId, item.date, item.fields, item.imagePath);
    default:
      throw new HttpError(400, "INVALID_INPUT");
  }
}
```

`app/api/import/recognize/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { saveImage } from "@/lib/server/storage";
import { recognizeHealthImage } from "@/lib/server/import/health-image";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const image = (await req.formData()).get("image");
    if (!(image instanceof Blob)) throw new HttpError(400, "INVALID_INPUT");
    const imagePath = await saveImage(me.userId, image);
    try {
      return json({ imagePath, result: await recognizeHealthImage(me.userId, imagePath) });
    } catch (e) {
      if (e instanceof HttpError && (e.status === 422 || e.status === 429)) return json({ code: e.code, imagePath }, { status: e.status });
      throw e;
    }
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/import/confirm/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { ImportResult, saveImport } from "@/lib/server/import/health-image";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Body = z.object({ items: z.array(z.intersection(ImportResult, z.object({ imagePath: z.string().min(1) }))).min(1).max(20) });

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    for (const item of p.data.items) {
      if (!item.imagePath.startsWith(`${me.userId}/`)) throw new HttpError(400, "INVALID_INPUT");
      await saveImport(me.userId, item);
    }
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：用两张样例图调试提示词（真实模型）**

在百宝箱后台配置好 `vision` 路由后：
```bash
pnpm dev
```
在导入页（任务 19 完成后）或用 `curl` 带 Cookie 上传 `docs/samples/mijia-scale-weight.jpg` 与 `docs/samples/mi-fitness-sleep.jpg`，核对识别结果与设计文档 5.1 节列出的数值一致（体重 75.6、BMI 26.2、体脂率 24.4、身体得分 80、肌肉量 54.3…；睡眠 538 分钟、评分 81、03:07 入睡、12:09 起床、深睡 102 分钟…）。不一致时只调整 `PROMPT` 文案，重新跑本任务测试。

- [x] **Step 5：运行确认通过**

Run: `pnpm test tests/import.test.ts`
Expected: 3 个用例 PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 12：首页总体建议（每日缓存）

**Files:**
- Create: `lib/server/repo/advice.ts`、`lib/server/advice.ts`、`app/api/advice/route.ts`
- Test: `tests/advice.test.ts`

**Interfaces:**
- Consumes: `aiChat`；任务 13 的 `buildHealthSnapshot`（本任务先在 `lib/server/ask/tools.ts` 中实现该函数，见 Step 3）。
- Produces：
  - `type AdviceItem = { title: string; detail: string }`；`getAdvice(userId, date): Promise<{ items: AdviceItem[]; generatedAt: string } | null>`；`saveAdvice(userId, date, items)`
  - `generateAdvice(userId: number, date: string): Promise<AdviceItem[]>`（3–5 条，Zod 校验，失败抛 `HttpError(502, "AI_BAD_OUTPUT")`）
  - `GET /api/advice` → 当天已缓存直接返回；未缓存时生成并缓存 → `{ items, generatedAt }`；未建档返回 `{ items: [], generatedAt: null }`
  - `POST /api/advice` → 强制重新生成 → `{ items, generatedAt }`

- [x] **Step 1：写失败测试**

`tests/advice.test.ts`：
```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { saveProfile } from "@/lib/server/repo/profile";
import { saveGoal } from "@/lib/server/repo/goal";
import { upsertWeight } from "@/lib/server/repo/weights";
import { GET, POST } from "@/app/api/advice/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const ADV = { items: [{ title: "入睡太晚了", detail: "近 7 天平均 02:32 入睡。" }, { title: "减重速度正常", detail: "每周约 0.5 公斤。" }, { title: "晚餐补点碳水", detail: "今天碳水只到 55%。" }] };
let f: Awaited<ReturnType<typeof startFakeToolbox>>;
const req = (m: string) => new Request("http://x", { method: m, headers: { cookie: "tb_session=t" } });

beforeEach(async () => {
  await resetDb();
  f = await startFakeToolbox({ users: { t: ME }, chat: () => ({ content: JSON.stringify(ADV) }) });
  await saveProfile(7, { sex: "male", birthday: "2002-05-20", heightCm: 173, activity: 1.375, kcalOverride: null, waterOverride: null });
  await saveGoal(7, { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
  await upsertWeight(7, "2026-11-28", 75.6);
});
afterEach(() => f.close());

describe("总体建议", () => {
  it("当天只生成一次，刷新时重新生成", async () => {
    expect((await (await GET(req("GET"))).json()).items).toHaveLength(3);
    await GET(req("GET"));
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(1);
    await POST(req("POST"));
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(2);
  });

  it("提示词里带上用户的真实数据", async () => {
    await GET(req("GET"));
    const prompt = JSON.stringify(f.calls.find((c) => c.path === "/api/internal/ai/chat")!.body.messages);
    expect(prompt).toContain("75.6");
    expect(prompt).toContain("70");
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/advice.test.ts`
Expected: FAIL。

- [x] **Step 3：实现数据快照（供建议与问答共用）**

`lib/server/ask/tools.ts`（本任务先写 `buildHealthSnapshot` 与几个查询函数，任务 13 在同一文件追加工具定义）：
```ts
import { getProfile } from "../repo/profile";
import { getGoal } from "../repo/goal";
import { latestWeight, weightSeries } from "../repo/weights";
import { activitySeries, latestBody, sleepSeries } from "../repo/metrics";
import { mealsBetween } from "../repo/meals";
import { addDays, today } from "../time";
import { goalProgress } from "@/lib/calc/goal";
import { formatMinutes } from "@/lib/calc/format";

const dayBefore = (date: string, n: number) => today(addDays(new Date(`${date}T12:00:00+08:00`), -n));
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
// 把 "HH:mm" 入睡时间折算为相对午夜的分钟（凌晨记为 24 点之后）再求平均
const avgBedTime = (ts: string[]) => {
  if (!ts.length) return null;
  const mins = ts.map((t) => { const [h, m] = t.split(":").map(Number) as [number, number]; return (h < 12 ? h + 24 : h) * 60 + m; });
  const a = Math.round(mins.reduce((x, y) => x + y, 0) / mins.length) % (24 * 60);
  return `${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
};

export async function weightTrend(userId: number, days: number, date = today()) {
  const s = await weightSeries(userId, dayBefore(date, days - 1), date);
  return { days, points: s, change: s.length >= 2 ? Math.round((s.at(-1)!.kg - s[0]!.kg) * 10) / 10 : null };
}

export async function sleepSummary(userId: number, days: number, date = today()) {
  const s = await sleepSeries(userId, dayBefore(date, days - 1), date);
  return {
    days, nights: s.length, avgTotal: avg(s.map((x) => x.totalMin)) != null ? formatMinutes(Math.round(avg(s.map((x) => x.totalMin))!)) : null,
    avgBedTime: avgBedTime(s.map((x) => x.bedTime).filter((x): x is string => !!x)), avgScore: avg(s.map((x) => x.score).filter((x): x is number => x != null)),
    lastNight: s.at(-1) ?? null,
  };
}

export async function activitySummary(userId: number, days: number, date = today()) {
  const s = await activitySeries(userId, dayBefore(date, days - 1), date);
  return { days, avgSteps: avg(s.map((x) => x.steps).filter((x): x is number => x != null)), avgActiveKcal: avg(s.map((x) => x.activeKcal).filter((x): x is number => x != null)), avgRestingHr: avg(s.map((x) => x.restingHr).filter((x): x is number => x != null)), avgSpo2: avg(s.map((x) => x.avgSpo2).filter((x): x is number => x != null)), days_: s };
}

export async function nutritionSummary(userId: number, days: number, date = today()) {
  const meals = await mealsBetween(userId, dayBefore(date, days - 1), date);
  const byDay = new Map<string, { kcal: number; protein: number; carb: number; fat: number }>();
  for (const m of meals) {
    const d = byDay.get(m.date) ?? { kcal: 0, protein: 0, carb: 0, fat: 0 };
    byDay.set(m.date, { kcal: d.kcal + m.totals.kcal, protein: d.protein + m.totals.protein, carb: d.carb + m.totals.carb, fat: d.fat + m.totals.fat });
  }
  const v = [...byDay.values()];
  return { days, recordedDays: v.length, avgKcal: avg(v.map((x) => x.kcal)), avgProtein: avg(v.map((x) => x.protein)), avgCarb: avg(v.map((x) => x.carb)), avgFat: avg(v.map((x) => x.fat)) };
}

// 建议与问答共用的数据快照：小体量、只含汇总
export async function buildHealthSnapshot(userId: number, date = today()) {
  const [profile, goal, weight, body] = await Promise.all([getProfile(userId), getGoal(userId), latestWeight(userId), latestBody(userId)]);
  return {
    date, profile, goal: goal && weight ? { ...goal, ...goalProgress(goal, weight.kg, date) } : goal, currentWeight: weight,
    weight30: await weightTrend(userId, 30, date), body: body?.data ?? null,
    sleep7: await sleepSummary(userId, 7, date), activity7: await activitySummary(userId, 7, date), nutrition7: await nutritionSummary(userId, 7, date),
  };
}
```

- [x] **Step 4：实现建议**

`lib/server/repo/advice.ts`：
```ts
import { database } from "../db";

export type AdviceItem = { title: string; detail: string };

export async function getAdvice(userId: number, date: string) {
  const [rows] = await database().query<any[]>("SELECT content, DATE_FORMAT(generated_at, '%Y-%m-%d %H:%i') AS at FROM advice_cache WHERE user_id = ? AND date = ?", [userId, date]);
  return rows[0] ? { items: (typeof rows[0].content === "string" ? JSON.parse(rows[0].content) : rows[0].content) as AdviceItem[], generatedAt: rows[0].at as string } : null;
}

export async function saveAdvice(userId: number, date: string, items: AdviceItem[]) {
  await database().query("INSERT INTO advice_cache (user_id, date, content) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE content = VALUES(content), generated_at = CURRENT_TIMESTAMP", [userId, date, JSON.stringify(items)]);
}
```

`lib/server/advice.ts`：
```ts
import { z } from "zod";
import { aiChat } from "./toolbox";
import { HttpError } from "./errors";
import { buildHealthSnapshot } from "./ask/tools";
import type { AdviceItem } from "./repo/advice";

const Out = z.object({ items: z.array(z.object({ title: z.string().min(2).max(20), detail: z.string().min(4).max(120) })).min(3).max(5) });

export async function generateAdvice(userId: number, date: string): Promise<AdviceItem[]> {
  const snap = await buildHealthSnapshot(userId, date);
  const out = await aiChat(userId, {
    purpose: "text", responseFormat: "json", maxTokens: 800,
    messages: [
      { role: "system", content: "你是用户的私人健康顾问。根据数据给 3–5 条建议：每条一个短标题（不超过 12 个字）和一句具体说明（引用数据里的数字，告诉他下一步做什么）。语气平实，不说空话，不用感叹号。指标明显异常时直接建议就医。只输出 JSON：{\"items\":[{\"title\":\"\",\"detail\":\"\"}]}" },
      { role: "user", content: `我的数据：${JSON.stringify(snap)}` },
    ],
  });
  try {
    return Out.parse(JSON.parse(out.content)).items;
  } catch {
    throw new HttpError(502, "AI_BAD_OUTPUT");
  }
}
```

`app/api/advice/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { getProfile } from "@/lib/server/repo/profile";
import { getAdvice, saveAdvice } from "@/lib/server/repo/advice";
import { generateAdvice } from "@/lib/server/advice";
import { today } from "@/lib/server/time";
import { errorResponse, json } from "@/lib/server/errors";

async function fresh(userId: number) {
  const date = today();
  await saveAdvice(userId, date, await generateAdvice(userId, date));
  return getAdvice(userId, date);
}

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    if (!(await getProfile(me.userId))) return json({ items: [], generatedAt: null });
    return json((await getAdvice(me.userId, today())) ?? (await fresh(me.userId)));
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    return json(await fresh(me.userId));
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 5：运行确认通过**

Run: `pnpm test tests/advice.test.ts`
Expected: PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 13：健康问答（工具调用 + 流式 + 多会话）

**Files:**
- Modify: `lib/server/ask/tools.ts`（追加工具定义与执行）
- Create: `lib/server/ask/sse.ts`、`lib/server/ask/run.ts`、`lib/server/repo/chat.ts`、`app/api/ask/sessions/route.ts`、`app/api/ask/sessions/[id]/route.ts`、`app/api/ask/sessions/[id]/messages/route.ts`
- Test: `tests/ask.test.ts`

**Interfaces:**
- Produces：
  - `TOOLS`：OpenAI 工具定义数组，名称 `get_profile`、`get_weight_trend{days}`、`get_body_composition`、`get_sleep{days}`、`get_activity{days}`、`get_meals{days}`、`get_nutrition_summary{days}`（`days` 1–90，默认 7）
  - `runTool(userId, name, argsJson): Promise<{ result: unknown; step: string; ref: { label: string; href: string } }>`（`step` 如「近 7 天睡眠」，`ref.href` 指向 `/health/data#sleep` 等）
  - `parseSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<{ content?: string; toolCalls?: Array<{ index: number; id?: string; name?: string; arguments?: string }> }>`
  - `askStream(userId, sessionId, question): ReadableStream<Uint8Array>`：向浏览器推送 SSE 事件：`event: step` `{label}`、`event: delta` `{text}`、`event: refs` `[{label, href}]`、`event: done` `{messageId}`、`event: error` `{code}`；最多 5 轮工具调用；结束后把用户问题与助手回答（含 steps、refs）写入 `chat_messages`，首个问题作为会话标题（截取 20 字）
  - 仓储：`createSession(userId, title): Promise<number>`、`listSessions(userId)`、`getMessages(userId, sessionId)`（他人会话返回 null）、`addMessage(sessionId, role, content, steps?, refs?)`、`deleteSession(userId, id)`、`historyForModel(userId, sessionId, limit = 10)`
  - 接口：`GET /api/ask/sessions` → `{sessions}`；`POST /api/ask/sessions` → `{id}`；`GET /api/ask/sessions/:id` → `{messages}`；`DELETE /api/ask/sessions/:id` → 204；`POST /api/ask/sessions/:id/messages {text}` → `text/event-stream`

- [x] **Step 1：写失败测试**

`tests/ask.test.ts`：
```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { upsertSleep } from "@/lib/server/repo/metrics";
import { today } from "@/lib/server/time";
import { POST as createSessionApi } from "@/app/api/ask/sessions/route";
import { GET as getSessionApi } from "@/app/api/ask/sessions/[id]/route";
import { POST as ask } from "@/app/api/ask/sessions/[id]/messages/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const OTHER = { userId: 8, username: "o", nickname: "O", role: "user" as const };
let f: Awaited<ReturnType<typeof startFakeToolbox>>;
let round = 0;
const req = (tok: string, m: string, body?: unknown) => new Request("http://x", { method: m, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

beforeEach(async () => {
  await resetDb();
  round = 0;
  // 用当天日期，保证落在「近 7 天」窗口内
  await upsertSleep(7, today(), { totalMin: 538, score: 81, bedTime: "03:07" }, null);
  f = await startFakeToolbox({
    users: { t: ME, o: OTHER },
    // 第 1 轮：要求调用 get_sleep；第 2 轮：基于工具结果给出回答
    stream: (body) => {
      round++;
      if (round === 1) return [JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_sleep", arguments: "" } }] } }] }), JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "{\"days\":7}" } }] } }] })];
      const toolMsg = body.messages.find((m: any) => m.role === "tool");
      return [JSON.stringify({ choices: [{ delta: { content: toolMsg.content.includes("03:07") ? "你昨晚 03:07 入睡，" : "没数据" } }] }), JSON.stringify({ choices: [{ delta: { content: "建议提前到 1 点前。" } }] })];
    },
  });
});
afterEach(() => f.close());

describe("健康问答", () => {
  it("调用工具取数后流式回答，并保存消息", async () => {
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "我最近睡得怎么样" }), params(id))).text();
    expect(text).toContain("event: step");
    expect(text).toContain("近 7 天睡眠");
    expect(text).toContain("你昨晚 03:07 入睡，");
    expect(text).toContain("event: refs");
    expect(text).toContain("event: done");
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages.map((m: any) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[1].content).toBe("你昨晚 03:07 入睡，建议提前到 1 点前。");
    expect(messages[1].refs[0].href).toBe("/health/data#sleep");
  });

  it("不能访问别人的会话", async () => {
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    expect((await getSessionApi(req("o", "GET"), params(id))).status).toBe(404);
    expect((await ask(req("o", "POST", { text: "x" }), params(id))).status).toBe(404);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/ask.test.ts`
Expected: FAIL。

- [x] **Step 3：会话仓储**

`lib/server/repo/chat.ts`：
```ts
import type { ResultSetHeader } from "mysql2";
import { database } from "../db";

type Ref = { label: string; href: string };
const parse = <T>(v: unknown, d: T): T => (v == null ? d : typeof v === "string" ? JSON.parse(v) : (v as T));

export async function createSession(userId: number, title: string): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO chat_sessions (user_id, title) VALUES (?, ?)", [userId, title]);
  return r.insertId;
}

export async function listSessions(userId: number) {
  const [rows] = await database().query<any[]>("SELECT id, title, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i') AS at FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 50", [userId]);
  return rows.map((r) => ({ id: r.id as number, title: r.title as string, updatedAt: r.at as string }));
}

export async function ownsSession(userId: number, id: number) {
  const [rows] = await database().query<any[]>("SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?", [id, userId]);
  return rows.length > 0;
}

export async function getMessages(userId: number, sessionId: number) {
  if (!(await ownsSession(userId, sessionId))) return null;
  const [rows] = await database().query<any[]>("SELECT id, role, content, steps, data_refs FROM chat_messages WHERE session_id = ? ORDER BY id", [sessionId]);
  return rows.map((r) => ({ id: r.id as number, role: r.role as "user" | "assistant", content: r.content as string, steps: parse<string[]>(r.steps, []), refs: parse<Ref[]>(r.data_refs, []) }));
}

export async function addMessage(sessionId: number, role: "user" | "assistant", content: string, steps: string[] = [], refs: Ref[] = []): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO chat_messages (session_id, role, content, steps, data_refs) VALUES (?, ?, ?, ?, ?)", [sessionId, role, content, JSON.stringify(steps), JSON.stringify(refs)]);
  await database().query("UPDATE chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [sessionId]);
  return r.insertId;
}

export async function renameIfDefault(sessionId: number, title: string) {
  await database().query("UPDATE chat_sessions SET title = ? WHERE id = ? AND title = '新的对话'", [title.slice(0, 20), sessionId]);
}

export async function deleteSession(userId: number, id: number) {
  if (!(await ownsSession(userId, id))) return;
  await database().query("DELETE FROM chat_messages WHERE session_id = ?", [id]);
  await database().query("DELETE FROM chat_sessions WHERE id = ?", [id]);
}

export async function historyForModel(sessionId: number, limit = 10) {
  const [rows] = await database().query<any[]>("SELECT role, content FROM chat_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?", [sessionId, limit]);
  return rows.reverse().map((r) => ({ role: r.role, content: r.content }));
}
```

- [x] **Step 4：工具定义与执行**

在 `lib/server/ask/tools.ts` 追加：
```ts
import { latestBody as latestBodyRepo } from "../repo/metrics";

const daysParam = { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 90, description: "最近多少天，默认 7" } } };
export const TOOLS = [
  { type: "function", function: { name: "get_profile", description: "健康档案、减重目标与进度、当前体重", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "get_weight_trend", description: "最近 N 天体重变化", parameters: daysParam } },
  { type: "function", function: { name: "get_body_composition", description: "最近一次体脂秤测量的身体成分（体脂率、肌肉量、内脏脂肪、基础代谢等）", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "get_sleep", description: "最近 N 天睡眠：平均时长、平均入睡时间、评分、昨晚分期", parameters: daysParam } },
  { type: "function", function: { name: "get_activity", description: "最近 N 天步数、活动消耗、静息心率、血氧、压力", parameters: daysParam } },
  { type: "function", function: { name: "get_meals", description: "最近 N 天每一餐吃了什么（按天列出）", parameters: daysParam } },
  { type: "function", function: { name: "get_nutrition_summary", description: "最近 N 天平均每日热量与三大营养素", parameters: daysParam } },
];

const clampDays = (args: string) => { try { const d = Number(JSON.parse(args || "{}").days ?? 7); return Math.min(90, Math.max(1, Math.round(d) || 7)); } catch { return 7; } };

export async function runTool(userId: number, name: string, args: string) {
  const days = clampDays(args);
  switch (name) {
    case "get_profile": {
      const s = await buildHealthSnapshot(userId);
      return { result: { profile: s.profile, goal: s.goal, currentWeight: s.currentWeight }, step: "健康档案与目标", ref: { label: "我的档案", href: "/health/me" } };
    }
    case "get_weight_trend":
      return { result: await weightTrend(userId, days), step: `近 ${days} 天体重`, ref: { label: `近 ${days} 天体重`, href: "/health/data#weight" } };
    case "get_body_composition":
      return { result: await latestBodyRepo(userId), step: "最近一次身体成分", ref: { label: "身体成分", href: "/health/data#body" } };
    case "get_sleep":
      return { result: await sleepSummary(userId, days), step: `近 ${days} 天睡眠`, ref: { label: `近 ${days} 天睡眠`, href: "/health/data#sleep" } };
    case "get_activity":
      return { result: await activitySummary(userId, days), step: `近 ${days} 天活动与心率`, ref: { label: "活动与心率", href: "/health/data#heart" } };
    case "get_meals": {
      const meals = await mealsBetween(userId, dayBefore(today(), days - 1), today());
      return { result: meals.map((m) => ({ date: m.date, meal: m.mealType, foods: m.items.map((i) => `${i.name} ${i.grams}g`), kcal: m.totals.kcal })), step: `近 ${days} 天饮食记录`, ref: { label: "饮食记录", href: "/health/food" } };
    }
    case "get_nutrition_summary":
      return { result: await nutritionSummary(userId, days), step: `近 ${days} 天营养摄入`, ref: { label: "饮食记录", href: "/health/food" } };
    default:
      return { result: { error: "未知工具" }, step: "查询", ref: { label: "数据", href: "/health/data" } };
  }
}
```

- [x] **Step 5：SSE 解析与问答主流程**

`lib/server/ask/sse.ts`：
```ts
// 解析 OpenAI 兼容流：逐块产出文本增量与工具调用增量
export async function* parseSse(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(chunk, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const data = line.startsWith("data:") ? line.slice(5).trim() : "";
      if (!data || data === "[DONE]") continue;
      let j: any;
      try { j = JSON.parse(data); } catch { continue; }
      const d = j.choices?.[0]?.delta;
      if (!d) continue;
      yield {
        content: typeof d.content === "string" ? d.content : undefined,
        toolCalls: d.tool_calls?.map((t: any) => ({ index: t.index, id: t.id, name: t.function?.name, arguments: t.function?.arguments })),
      };
    }
  }
}
```

`lib/server/ask/run.ts`：
```ts
import { aiChatStream } from "../toolbox";
import { HttpError } from "../errors";
import { addMessage, historyForModel, renameIfDefault } from "../repo/chat";
import { parseSse } from "./sse";
import { runTool, TOOLS } from "./tools";
import { today } from "../time";

const MAX_ROUNDS = 5;
const SYSTEM = `你是用户的私人健康助手。回答前先用工具查他自己的数据，再结合通用健康知识回答。
要求：引用具体数字和日期；口语化、简洁，分 1–3 段；不编造没查到的数据；症状或指标明显异常时直接建议就医；今天是 ${"{today}"}。`;

const enc = new TextEncoder();
const event = (name: string, data: unknown) => enc.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);

export function askStream(userId: number, sessionId: number, question: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async start(ctrl) {
      const steps: string[] = [];
      const refs: Array<{ label: string; href: string }> = [];
      let answer = "";
      try {
        const history = await historyForModel(sessionId);
        await addMessage(sessionId, "user", question);
        await renameIfDefault(sessionId, question);
        const messages: any[] = [{ role: "system", content: SYSTEM.replace("{today}", today()) }, ...history, { role: "user", content: question }];
        for (let round = 0; round <= MAX_ROUNDS; round++) {
          const calls = new Map<number, { id: string; name: string; arguments: string }>();
          const stream = await aiChatStream(userId, { purpose: "text", messages, tools: round < MAX_ROUNDS ? TOOLS : undefined });
          for await (const d of parseSse(stream)) {
            if (d.content) { answer += d.content; ctrl.enqueue(event("delta", { text: d.content })); }
            for (const t of d.toolCalls ?? []) {
              const c = calls.get(t.index) ?? { id: "", name: "", arguments: "" };
              calls.set(t.index, { id: t.id ?? c.id, name: t.name ?? c.name, arguments: c.arguments + (t.arguments ?? "") });
            }
          }
          if (!calls.size) break;
          const list = [...calls.values()];
          messages.push({ role: "assistant", content: null, tool_calls: list.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })) });
          for (const c of list) {
            const r = await runTool(userId, c.name, c.arguments);
            if (!steps.includes(r.step)) { steps.push(r.step); ctrl.enqueue(event("step", { label: r.step })); }
            if (!refs.some((x) => x.href === r.ref.href)) refs.push(r.ref);
            messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(r.result) });
          }
        }
        ctrl.enqueue(event("refs", refs));
        const id = await addMessage(sessionId, "assistant", answer, steps, refs);
        ctrl.enqueue(event("done", { messageId: id }));
      } catch (e) {
        ctrl.enqueue(event("error", { code: e instanceof HttpError ? e.code : "FAILED" }));
      } finally {
        ctrl.close();
      }
    },
  });
}
```

- [x] **Step 6：接口**

`app/api/ask/sessions/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { createSession, listSessions } from "@/lib/server/repo/chat";
import { errorResponse, json } from "@/lib/server/errors";

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ sessions: await listSessions(me.userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ id: await createSession(me.userId, "新的对话") }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/ask/sessions/[id]/route.ts`：
```ts
import { requireUser } from "@/lib/server/auth";
import { deleteSession, getMessages } from "@/lib/server/repo/chat";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    const messages = await getMessages(me.userId, Number((await params).id));
    if (!messages) throw new HttpError(404, "NOT_FOUND");
    return json({ messages });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    await deleteSession(me.userId, Number((await params).id));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
```

`app/api/ask/sessions/[id]/messages/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { ownsSession } from "@/lib/server/repo/chat";
import { askStream } from "@/lib/server/ask/run";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Body = z.object({ text: z.string().trim().min(1).max(500) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    if (!(await ownsSession(me.userId, id))) throw new HttpError(404, "NOT_FOUND");
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    return new Response(askStream(me.userId, id, p.data.text), { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", "x-accel-buffering": "no" } });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 7：运行确认通过**

Run: `pnpm test tests/ask.test.ts`
Expected: 2 个用例 PASS。

- [x] **检查点：** `pnpm test` 全部 PASS，`pnpm typecheck` 无错误。（不提交）

---

### 任务 14：数据导出（Excel / CSV）

**Files:**
- Create: `lib/server/export.ts`、`app/api/export/route.ts`
- Test: `tests/export.test.ts`

**Interfaces:**
- Produces：
  - `type ExportType = "body" | "meals" | "sleep" | "activity"`（一期四类；二期追加 `manual`，三期追加 `checkup`）
  - `buildSheets(userId, types: ExportType[], from: string, to: string): Promise<Array<{ name: string; header: string[]; rows: Array<Array<string | number>> }>>`
  - `toXlsx(sheets): Promise<Buffer>`（exceljs，每类一个工作表）；`toCsv(sheets): string`（UTF-8 BOM，每类一段：类别名一行、表头一行、数据行，段间空一行）
  - `GET /api/export?types=body,meals&range=30|90|all&format=xlsx|csv` → 文件下载（`content-disposition: attachment; filename*=UTF-8''健康数据_YYYYMMDD.xlsx`）；`all` 从 `2000-01-01` 起

- [x] **Step 1：写失败测试**

`tests/export.test.ts`：
```ts
import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { upsertWeight } from "@/lib/server/repo/weights";
import { upsertBody, upsertSleep } from "@/lib/server/repo/metrics";
import { createSavedMeal } from "@/lib/server/repo/meals";
import { buildSheets, toCsv, toXlsx } from "@/lib/server/export";

describe("数据导出", () => {
  beforeEach(async () => {
    await resetDb();
    await upsertWeight(7, "2026-11-28", 75.6);
    await upsertBody(7, "2026-11-28", "2026-11-28 12:47:00", { weightKg: 75.6, bodyFatPct: 24.4, bmi: 26.2 }, null);
    await upsertSleep(7, "2026-11-28", { totalMin: 538, score: 81 }, null);
    await createSavedMeal(7, { date: "2026-11-28", mealType: "breakfast", items: [{ name: "小米粥", grams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "dish", dishId: null, edited: false, pickedFromLibrary: false }] });
  });

  it("Excel 每类一个工作表", async () => {
    const sheets = await buildSheets(7, ["body", "meals", "sleep"], "2026-11-01", "2026-11-30");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await toXlsx(sheets));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["体重体脂", "饮食", "睡眠"]);
    expect(wb.getWorksheet("体重体脂")!.getRow(2).values).toEqual(expect.arrayContaining(["2026-11-28", 75.6, 24.4, 26.2]));
    expect(wb.getWorksheet("饮食")!.getRow(2).values).toEqual(expect.arrayContaining(["2026-11-28", "早餐", "小米粥", 300, 138]));
  });

  it("CSV 带 BOM 且分段", async () => {
    const csv = toCsv(await buildSheets(7, ["body", "sleep"], "2026-11-01", "2026-11-30"));
    expect(csv.startsWith("﻿体重体脂\n")).toBe(true);
    expect(csv).toContain("\n\n睡眠\n");
  });

  it("只导出本人数据", async () => {
    const sheets = await buildSheets(8, ["body"], "2026-11-01", "2026-11-30");
    expect(sheets[0]!.rows).toEqual([]);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/export.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`lib/server/export.ts`：
```ts
import ExcelJS from "exceljs";
import { database } from "./db";
import { mealsBetween } from "./repo/meals";
import { activitySeries, sleepSeries, type BodyData } from "./repo/metrics";
import { MEAL_LABEL } from "@/lib/calc/meal-type";

export type ExportType = "body" | "meals" | "sleep" | "activity";
type Sheet = { name: string; header: string[]; rows: Array<Array<string | number>> };
const v = (x: number | string | undefined | null) => (x == null ? "" : x);

async function bodySheet(userId: number, from: string, to: string): Promise<Sheet> {
  const [rows] = await database().query<any[]>(
    `SELECT DATE_FORMAT(w.date, '%Y-%m-%d') AS date, w.weight_kg, b.data FROM weights w
       LEFT JOIN body_compositions b ON b.user_id = w.user_id AND b.date = w.date
      WHERE w.user_id = ? AND w.date BETWEEN ? AND ? ORDER BY w.date`,
    [userId, from, to],
  );
  return {
    name: "体重体脂", header: ["日期", "体重(公斤)", "体脂率(%)", "BMI", "肌肉量(公斤)", "内脏脂肪等级", "基础代谢(千卡)"],
    rows: rows.map((r) => { const d: Partial<BodyData> = r.data ? (typeof r.data === "string" ? JSON.parse(r.data) : r.data) : {}; return [r.date, Number(r.weight_kg), v(d.bodyFatPct), v(d.bmi), v(d.muscleKg), v(d.visceralFat), v(d.bmrKcal)]; }),
  };
}

export async function buildSheets(userId: number, types: ExportType[], from: string, to: string): Promise<Sheet[]> {
  const out: Sheet[] = [];
  for (const t of types) {
    if (t === "body") out.push(await bodySheet(userId, from, to));
    if (t === "meals") {
      const meals = await mealsBetween(userId, from, to);
      out.push({ name: "饮食", header: ["日期", "餐次", "食物", "克数", "热量(千卡)", "蛋白质(克)", "碳水(克)", "脂肪(克)"],
        rows: meals.flatMap((m) => m.items.map((i) => [m.date, MEAL_LABEL[m.mealType], i.name, i.grams, i.kcal, i.protein, i.carb, i.fat])) });
    }
    if (t === "sleep") {
      const s = await sleepSeries(userId, from, to);
      out.push({ name: "睡眠", header: ["日期", "总时长(分钟)", "评分", "入睡", "起床", "深睡(分钟)", "浅睡(分钟)", "快速眼动(分钟)", "平均心率", "平均血氧(%)"],
        rows: s.map((x) => [x.date, x.totalMin, v(x.score), v(x.bedTime), v(x.wakeTime), v(x.deepMin), v(x.lightMin), v(x.remMin), v(x.avgHr), v(x.avgSpo2)]) });
    }
    if (t === "activity") {
      const a = await activitySeries(userId, from, to);
      out.push({ name: "运动与心率", header: ["日期", "步数", "活动消耗(千卡)", "距离(公里)", "运动时长(分钟)", "静息心率", "平均血氧(%)", "平均压力"],
        rows: a.map((x) => [x.date, v(x.steps), v(x.activeKcal), v(x.distanceKm), v(x.exerciseMin), v(x.restingHr), v(x.avgSpo2), v(x.avgStress)]) });
    }
  }
  return out;
}

export async function toXlsx(sheets: Sheet[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.addRow(s.header).font = { bold: true };
    s.rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c) => (c.width = 14));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const cell = (x: string | number) => { const s = String(x); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCsv(sheets: Sheet[]): string {
  return "﻿" + sheets.map((s) => [s.name, s.header.map(cell).join(","), ...s.rows.map((r) => r.map(cell).join(","))].join("\n")).join("\n\n");
}
```

`app/api/export/route.ts`：
```ts
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { buildSheets, toCsv, toXlsx, type ExportType } from "@/lib/server/export";
import { addDays, today } from "@/lib/server/time";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Q = z.object({
  types: z.string().transform((s) => s.split(",")).pipe(z.array(z.enum(["body", "meals", "sleep", "activity"])).min(1)),
  range: z.enum(["30", "90", "all"]).default("30"),
  format: z.enum(["xlsx", "csv"]).default("xlsx"),
});

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const q = Q.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!q.success) throw new HttpError(400, "INVALID_INPUT");
    const to = today();
    const from = q.data.range === "all" ? "2000-01-01" : today(addDays(new Date(), -(Number(q.data.range) - 1)));
    const sheets = await buildSheets(me.userId, q.data.types as ExportType[], from, to);
    const name = `健康数据_${to.replaceAll("-", "")}.${q.data.format}`;
    const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
    if (q.data.format === "csv") return new Response(toCsv(sheets), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": disposition } });
    return new Response(new Uint8Array(await toXlsx(sheets)), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": disposition } });
  } catch (e) {
    return errorResponse(e);
  }
}
```

- [x] **Step 4：运行确认通过**

Run: `pnpm test tests/export.test.ts`
Expected: 3 个用例 PASS。

- [x] **检查点：** `pnpm test` 全部 PASS，`pnpm typecheck` 无错误。（不提交）

---

### 任务 15：界面外壳、记录面板、通用组件

**Files:**
- Create: `app/ios.css`（复制 `../toolbox/prototype/v2/assets/ios.css`）、`public/illus/*.svg`（复制 `../toolbox/prototype/v2/assets/illus/`）、`app/layout.tsx`、`components/Shell.tsx`、`components/RecordSheet.tsx`、`components/Sheet.tsx`、`components/Icons.tsx`、`components/NavbarScroll.tsx`、`components/Ring.tsx`、`components/LineChart.tsx`、`components/BarChart.tsx`、`components/compress.ts`、`components/VoiceButton.tsx`、`components/api.ts`
- Test: `tests/compress.test.ts`（纯函数部分）

**Interfaces:**
- Produces：
  - `<Shell active: "today" | "food" | "ask" | "data" | "me" | null; title; eyebrow?; back?: { href; label }; navRight?: ReactNode; actions?: ReactNode; withRail?: boolean>`：结构与 `../toolbox/prototype/v2/health/index.html` 一致——侧栏（品牌「健康小助手」、顶部红色「记录」按钮、今日 / 饮食 / 问答 / 数据 / 我的、底部「百宝箱」链接 `/`）；手机 `.tabbar` 五项，中间 `<a class="tab-center">` 内含 `.fab` 红色圆形加号；点「记录」打开 `RecordSheet`
  - `<RecordSheet open onClose />`：六个入口（拍照记一餐 `/meal?mode=photo`、说或写 `/meal?mode=text`、我的菜品 `/meal?mode=dish`、记体重（打开记体重面板，今日页处理 `?sheet=weight`）、导入数据 `/import`），样式 `.rec-grid`
  - `api<T>(path: string, init?: RequestInit): Promise<T>`：前端请求封装，自动加 `/health` 前缀；401 时跳 `/login?redirect=` 当前路径；非 2xx 抛 `{ status, code }`
  - `fitSize(w: number, h: number, max: number): { width: number; height: number }`（等比缩放到最长边 ≤ max）；`compressImage(file: File, max = 1280, quality = 0.8): Promise<Blob>`（canvas 转 JPEG）
  - `<VoiceButton onText={(t: string) => void} />`：按住录音（MediaRecorder，`audio/webm`），松开后上传 `/api/asr`，结果回调；按住期间按钮文字「松开结束」
  - `<Ring value max size stroke color label? center? />`、`<LineChart points: Array<{ x: string; y: number }> target?: number height? />`、`<BarChart bars: Array<{ x: string; y: number }> line?: number height? color? />`：纯 SVG，与原型图表样式一致

- [x] **Step 1：写失败测试**

`tests/compress.test.ts`：
```ts
import { describe, expect, it } from "vitest";
import { fitSize } from "@/components/compress";

describe("图片压缩尺寸", () => {
  it.each([[4032, 3024, 1280, 960], [3024, 4032, 960, 1280], [800, 600, 800, 600]])("%i×%i → %i×%i", (w, h, ew, eh) => {
    expect(fitSize(w, h, 1280)).toEqual({ width: ew, height: eh });
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/compress.test.ts`
Expected: FAIL。

- [x] **Step 3：实现通用前端工具**

`components/compress.ts`：
```ts
export function fitSize(w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

// 前端压缩：最长边 1280、JPEG 0.8，减少上传体积与模型 Token
export async function compressImage(file: File, max = 1280, quality = 0.8): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const { width, height } = fitSize(bmp.width, bmp.height, max);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("压缩失败"))), "image/jpeg", quality));
}
```

`components/api.ts`：
```ts
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/health${path}`, { credentials: "same-origin", ...init });
  if (res.status === 401) {
    location.href = `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;
    throw { status: 401, code: "UNAUTHORIZED" };
  }
  if (!res.ok) throw { status: res.status, code: (await res.json().catch(() => ({}))).code ?? "FAILED" };
  if (res.status === 204) return undefined as T;
  return res.json();
}
```

`components/VoiceButton.tsx`：
```tsx
"use client";
import { useRef, useState } from "react";

// 按住说话：松开后上传语音，转成文字回填
export function VoiceButton({ onText }: { onText: (t: string) => void }) {
  const [state, setState] = useState<"idle" | "rec" | "busy">("idle");
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  async function start() {
    if (state !== "idle") return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const r = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4" });
    chunks.current = [];
    r.ondataavailable = (e) => chunks.current.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setState("busy");
      const form = new FormData();
      form.set("file", new Blob(chunks.current, { type: r.mimeType }), r.mimeType.includes("mp4") ? "voice.m4a" : "voice.webm");
      const res = await fetch("/health/api/asr", { method: "POST", body: form }).catch(() => null);
      if (res?.ok) onText((await res.json()).text);
      setState("idle");
    };
    rec.current = r;
    r.start();
    setState("rec");
  }
  function stop() { if (rec.current?.state === "recording") rec.current.stop(); }

  return (
    <button type="button" className="voice-trigger btn btn-gray btn-sm" onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} disabled={state === "busy"}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>
      <span>{state === "rec" ? "松开结束" : state === "busy" ? "识别中" : "按住说话"}</span>
    </button>
  );
}
```

`components/Ring.tsx`：
```tsx
export function Ring({ value, max, size = 132, stroke = 12, color = "var(--red)", children }: { value: number; max: number; size?: number; stroke?: number; color?: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--fill)" strokeWidth={stroke} fill="none" />
        <circle className="fg" cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
      </svg>
      <div className="c">{children}</div>
    </div>
  );
}
```

`components/LineChart.tsx`：
```tsx
// 体重等折线图：自动 Y 轴范围，可画目标虚线；点按显示数值由父组件用 title 提示
export function LineChart({ points, target, height = 180, color = "var(--purple)" }: { points: Array<{ x: string; y: number }>; target?: number; height?: number; color?: string }) {
  const W = 600, H = height, P = 28;
  if (!points.length) return <div className="muted" style={{ padding: 24, textAlign: "center" }}>还没有数据</div>;
  const ys = points.map((p) => p.y).concat(target != null ? [target] : []);
  const min = Math.floor(Math.min(...ys) - 1), max = Math.ceil(Math.max(...ys) + 1);
  const sx = (i: number) => P + (points.length === 1 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (points.length - 1));
  const sy = (y: number) => H - P - ((y - min) / (max - min || 1)) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? "L" : "M"}${sx(i)},${sy(p.y)}`).join("");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img">
      {target != null && <><line x1={P} x2={W - P} y1={sy(target)} y2={sy(target)} stroke="var(--green)" strokeDasharray="4 4" /><text x={W - P} y={sy(target) - 4} textAnchor="end" fontSize="11" fill="var(--green)">目标 {target}</text></>}
      <path d={`${d}L${sx(points.length - 1)},${H - P}L${sx(0)},${H - P}Z`} fill={color} opacity={0.08} />
      <path d={d} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => <circle key={p.x} cx={sx(i)} cy={sy(p.y)} r={i === points.length - 1 ? 5 : 3} fill={color}><title>{`${p.x} ${p.y}`}</title></circle>)}
      <text x={P} y={H - 8} fontSize="11" fill="var(--label2)">{points[0]!.x.slice(5)}</text>
      <text x={W - P} y={H - 8} fontSize="11" fill="var(--label2)" textAnchor="end">{points.at(-1)!.x.slice(5)}</text>
    </svg>
  );
}
```

`components/BarChart.tsx`：
```tsx
export function BarChart({ bars, line, height = 160, color = "var(--teal)" }: { bars: Array<{ x: string; y: number }>; line?: number; height?: number; color?: string }) {
  const W = 600, H = height, P = 24;
  if (!bars.length) return <div className="muted" style={{ padding: 24, textAlign: "center" }}>还没有数据</div>;
  const max = Math.max(...bars.map((b) => b.y), line ?? 0) * 1.1 || 1;
  const bw = (W - 2 * P) / bars.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img">
      {bars.map((b, i) => { const h = ((H - 2 * P) * b.y) / max; return <rect key={b.x} x={P + i * bw + bw * 0.18} y={H - P - h} width={bw * 0.64} height={h} rx={5} fill={i === bars.length - 1 ? color : `color-mix(in srgb, ${color} 35%, white)`}><title>{`${b.x} ${b.y}`}</title></rect>; })}
      {line != null && <line x1={P} x2={W - P} y1={H - P - ((H - 2 * P) * line) / max} y2={H - P - ((H - 2 * P) * line) / max} stroke="var(--brand)" strokeDasharray="4 4" />}
    </svg>
  );
}
```

`components/Sheet.tsx`、`components/Icons.tsx`、`components/NavbarScroll.tsx`：从百宝箱计划任务 11 同名组件复制；`Icons.tsx` 增加 `today`（钟表）、`food`（刀叉）、`ask`（对话气泡）、`data`（折线）、`camera`、`mic`、`bowl`、`scale`、`image`、`pulse` 图标，SVG 路径从 `../toolbox/prototype/v2/assets/ios.js` 的 `REC` 数组与 `health/index.html` 侧栏原样复制。

- [x] **Step 4：Shell 与记录面板**

`components/RecordSheet.tsx`：
```tsx
"use client";
import Link from "next/link";
import { Sheet } from "./Sheet";
import { Icon } from "./Icons";

const ITEMS = [
  { href: "/meal?mode=photo", label: "拍照记一餐", icon: "camera", main: true },
  { href: "/meal?mode=text", label: "说或写", icon: "mic" },
  { href: "/meal?mode=dish", label: "我的菜品", icon: "bowl" },
  { href: "/?sheet=weight", label: "记体重", icon: "scale" },
  { href: "/import", label: "导入数据", icon: "image" },
] as const;

export function RecordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="记录" left={<span />} right={<button className="text-btn" onClick={onClose}>取消</button>}>
      <div className="rec-grid">
        {ITEMS.map((i) => (
          <Link key={i.href} href={i.href} className={"main" in i ? "main" : ""} onClick={onClose}>
            <span className="ri"><Icon name={i.icon} size={24} /></span>{i.label}
          </Link>
        ))}
      </div>
    </Sheet>
  );
}
```
（`Link` 的 `href` 会自动加 `/health` 前缀。）

`components/Shell.tsx`：
```tsx
"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Icon } from "./Icons";
import { NavbarScroll } from "./NavbarScroll";
import { RecordSheet } from "./RecordSheet";

type Active = "today" | "food" | "ask" | "data" | "me" | null;
const NAV = [
  { key: "today", href: "/", label: "今日", icon: "today" },
  { key: "food", href: "/food", label: "饮食", icon: "food" },
  { key: "ask", href: "/ask", label: "问答", icon: "ask" },
  { key: "data", href: "/data", label: "数据", icon: "data" },
  { key: "me", href: "/me", label: "我的", icon: "user" },
] as const;

export function Shell(props: { active: Active; title: string; eyebrow?: string; back?: { href: string; label: string }; navRight?: ReactNode; actions?: ReactNode; withRail?: boolean; children: ReactNode }) {
  const [rec, setRec] = useState(false);
  const tab = (k: string) => NAV.find((n) => n.key === k)!;
  return (
    <div className="shell">
      <NavbarScroll />
      <aside className="sidebar">
        <div className="sb-brand"><span className="sb-logo"><Icon name="heart" size={18} /></span><span className="sb-text">健康小助手</span></div>
        <button className="sb-cta" onClick={() => setRec(true)}><Icon name="plus" size={18} /><span className="sb-text">记录</span></button>
        {NAV.map((n) => <Link key={n.key} className={`sb-item${props.active === n.key ? " on" : ""}`} href={n.href}><Icon name={n.icon} /><span className="sb-text">{n.label}</span></Link>)}
        <a className="sb-item sb-foot" href="/"><Icon name="chevLeft" /><span className="sb-text muted">百宝箱</span></a>
      </aside>
      <main className={`main${props.withRail ? " with-rail" : ""}`}>
        <header className="navbar">
          {props.back ? <Link className="nb-back" href={props.back.href}><Icon name="chevLeft" size={19} />{props.back.label}</Link> : <a className="nb-back" href="/"><Icon name="chevLeft" size={19} />百宝箱</a>}
          <span className="nb-title">{props.title}</span>
          <div className="nb-right">{props.navRight}</div>
        </header>
        <div className="page-head">
          <div>{props.eyebrow && <div className="eyebrow">{props.eyebrow}</div>}<h1>{props.title}</h1></div>
          {props.actions && <div className="actions">{props.actions}</div>}
        </div>
        {props.children}
      </main>
      <nav className="tabbar">
        {(["today", "food"] as const).map((k) => <Link key={k} className={props.active === k ? "on" : ""} href={tab(k).href}><Icon name={tab(k).icon} size={25} />{tab(k).label}</Link>)}
        <a className="tab-center" href="#" onClick={(e) => { e.preventDefault(); setRec(true); }}><span className="fab"><Icon name="plus" size={26} /></span>记录</a>
        {(["ask", "data"] as const).map((k) => <Link key={k} className={props.active === k ? "on" : ""} href={tab(k).href}><Icon name={tab(k).icon} size={25} />{tab(k).label}</Link>)}
      </nav>
      <RecordSheet open={rec} onClose={() => setRec(false)} />
    </div>
  );
}
```
注意：`<a href="/">`（百宝箱）用原生 `<a>`，不用 `Link`，避免被加上 `/health` 前缀。`Icons.tsx` 需包含 `chevLeft`（`<path d="M15 18l-6-6 6-6" />`）。

`app/layout.tsx`：
```tsx
import "./ios.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = { title: "健康小助手", manifest: "/manifest.webmanifest" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#F7F7F8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
```
（`manifest` 指向百宝箱根路径的清单，整个域名一个桌面图标。）

- [x] **Step 5：运行测试**

Run: `pnpm test tests/compress.test.ts`
Expected: PASS。

- [x] **检查点：** `pnpm typecheck` 无错误。（不提交）

---

### 任务 16：引导建档页与「我的」页

**Files:**
- Create: `app/onboarding/page.tsx`、`app/onboarding/Wizard.tsx`、`app/me/page.tsx`、`app/me/MeClient.tsx`
- Test: 手动验收（计算逻辑已在任务 2 覆盖）

**Interfaces:**
- Consumes: `planBudget`、`ageOn`、`ACTIVITY_LABEL`（任务 2）；`GET/PUT /api/profile`、`PUT /api/goal`、`POST /api/weights`（任务 3）。

- [x] **Step 1：引导页**

`app/onboarding/page.tsx`：
```tsx
import { pageUser } from "@/lib/server/auth";
import { getProfile } from "@/lib/server/repo/profile";
import { getGoal } from "@/lib/server/repo/goal";
import { latestWeight } from "@/lib/server/repo/weights";
import { today } from "@/lib/server/time";
import { Shell } from "@/components/Shell";
import { Wizard } from "./Wizard";

export default async function OnboardingPage() {
  const me = await pageUser("/onboarding");
  const [profile, goal, weight] = await Promise.all([getProfile(me.userId), getGoal(me.userId), latestWeight(me.userId)]);
  return (
    <Shell active="me" title="健康档案" back={{ href: "/me", label: "我的" }}>
      <Wizard today={today()} initial={{ profile, goal, weight: weight?.kg ?? null }} />
    </Shell>
  );
}
```
`Wizard`（客户端组件）标记与样式移植自 `../toolbox/prototype/v2/health/onboarding.html`：一屏一问共 7 步——性别、生日（下方只读显示年龄）、身高、当前体重、活动量（久坐 / 轻度 / 中度 / 高强度，选项说明沿用原型）、目标体重、计划多少天达成（90 / 120 / 140 / 180 天，每项说明「每周约 x 公斤 · M月D日达成」，并支持「自定义天数」输入）；第 8 屏结果页用 `planBudget({ ..., remainingDays: planDays, date: today })` 实时展示 BMR、TDEE、缺口、每日预算、三大营养素与喝水目标。「完成」依次调用：
```ts
await api("/api/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ sex, birthday, heightCm, activity, kcalOverride: initial.profile?.kcalOverride ?? null, waterOverride: initial.profile?.waterOverride ?? null }) });
await api("/api/weights", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: today, kg: weight }) });
await api("/api/goal", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ startDate: initial.goal?.startDate ?? today, startWeight: initial.goal?.startWeight ?? weight, targetWeight, planDays }) });
location.href = "/health";
```
已有档案时各步预填现值（重新评估）。

- [x] **Step 2：「我的」页**

`app/me/page.tsx`：服务端取 `pageUser("/me")`、`getProfile`、`getGoal`、`latestWeight`、`listDishes`（数量），无档案时 `redirect` 到 `/onboarding`（同域相对路径，Next 会自动加 basePath）。渲染 `<Shell active="me" title="我的">` + `<MeClient …/>`。
`MeClient` 移植自 `../toolbox/prototype/v2/health/me.html`：
- 头部：昵称首字头像、昵称、「已记录 N 天 · 距目标还差 X 公斤」、「修改档案」→ `/onboarding`
- 健康档案分组（性别、生日（年龄）、身高、当前体重、活动量、目标体重、目标期限「N 天」+ 副标题「M月D日开始 · 每周约 x 公斤」），点行 → `/onboarding`
- 每日目标：热量预算（显示 `kcal`，标签「自动」；开关打开后可输入覆盖值，`PUT /api/profile` 写 `kcalOverride`，「恢复自动」写 null）、喝水目标同理（`waterOverride`）
- 数据：我的菜品（N 道）→ `/food#dishes`；健康数据导入 → `/import`；导出数据 → `/data?sheet=export`
- 「回到百宝箱」→ 原生 `<a href="/">`
（二期的「家人共享」「健康周报」、三期的「体检报告」行在对应计划中加入。）

- [x] **Step 3：手动验收**

`pnpm dev`（百宝箱也在运行），经 `http://localhost:3000/health/onboarding` 访问：
1. 完整走完 7 步，结果页数值与任务 2 测试的同输入一致（男、1996-05-15、175、80、轻度、70、140 天 → 预算 1855）。
2. 完成后跳到今日页（任务 17 前会 404 属正常），`/health/me` 显示刚填的档案。
3. 打开热量预算手动开关输入 1700 保存，刷新后仍为 1700；「恢复自动」后回到自动值。
4. 375 / 768 / 1440 三宽度检查。

- [x] **检查点：** `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 17：今日页

**Files:**
- Create: `app/page.tsx`、`app/TodayClient.tsx`、`app/today.css`
- Test: 手动验收

**Interfaces:**
- Consumes: `loadToday`（任务 10）、`GET/POST /api/advice`（任务 12）、`POST /api/water`、`DELETE /api/water/:id`、`POST /api/weights`、`PUT /api/goal`、`DELETE /api/meals/:id`。

- [x] **Step 1：服务端页面**

`app/page.tsx`：
```tsx
import { redirect } from "next/navigation";
import { pageUser } from "@/lib/server/auth";
import { loadToday } from "@/lib/server/today";
import { TodayClient } from "./TodayClient";
import "./today.css";

export default async function TodayPage() {
  const me = await pageUser("/");
  const t = await loadToday(me.userId);
  if (!t.hasProfile) redirect("/onboarding");
  return <TodayClient nickname={me.nickname} initial={t} />;
}
```

- [x] **Step 2：客户端页面**

`app/TodayClient.tsx` 移植自 `../toolbox/prototype/v2/health/index.html`（标记、类名、`<style>` 内容复制到 `app/today.css`），用 `Shell active="today" title="今日" eyebrow={日期如「11月28日 周六」} withRail navRight={<a className="me-btn mobile-only" href="/health/me">{昵称首字}</a>} actions={<><Link className="btn btn-gray btn-sm" href="/import">导入健康数据</Link></>}`；数据绑定：
- 问答入口 `.ask-hero`：表单提交跳 `/ask?q=`；电脑端显示 `.hot-q` 三条常问
- 目标进度卡：`initial.goal`（初始体重、目标体重、进度条宽度 `percent%`、文案「第 {passedDays} 天，已减 {lostKg} 公斤，还剩 {remainingDays} 天」）；编辑按钮打开目标 `Sheet`（开始日期、初始体重、目标体重、计划天数；输入时用 `goalProgress` 与 `planBudget` 实时显示「M月D日达成 · 每周约 x 公斤 · 每日预算约 N 千卡」），保存 `PUT /api/goal` 后 `router.refresh()`
- 能量卡：`Ring value={eaten.kcal} max={budget.kcal + burnKcal}`，中心「还可以吃 / {leftKcal} / 千卡」；三大营养素进度条（目标 `budget.proteinG/carbG/fatG`）；底栏「已吃 / 活动消耗 +burnKcal / 预算」
- 身体指标条：体重（`currentWeight`）、体脂率（`body.bodyFatPct`、副标题 BMI）、睡眠（`formatMinutes(sleep.totalMin)`、副标题「评分 · 入睡时间」）、步数（`activity.steps`、副标题活动消耗）、心率（`sleep.avgHr ?? activity.restingHr`、副标题血氧）；缺失的指标整格不显示；点击跳 `/data#weight` 等
- 饮食列表：四个餐次固定顺序；有记录的显示时间、线条图标（`data-i` 映射：早餐 sunrise、午餐 sun、晚餐 moon、加餐 cup）、食物名、合计热量，可展开明细（明细里「删除这条记录」→ `DELETE /api/meals/:id`）；空餐次右侧「记录」→ `/meal?meal=dinner`
- 右栏「建议」：客户端 `useEffect` 请求 `GET /api/advice`（加载中显示三行骨架灰条），渲染编号列表；底部「今天 HH:mm 更新 · 刷新」→ `POST /api/advice`；请求失败显示「建议暂时生成不了」+「重试」
- 右栏「喝水」：进度条（`water.total / water.goal`）、「+250」「+500」（`POST /api/water`）、「撤销」（删除 `water.logs[0]`）
- `?sheet=weight` 时打开记体重 `Sheet`（日期默认今天、体重默认 `currentWeight.kg`），保存 `POST /api/weights` 后 `router.refresh()`
- 二期才有的「晚餐吃什么」卡片本期不渲染

- [x] **Step 3：手动验收**

用引导页建好的档案访问 `http://localhost:3000/health`：
1. 目标卡、能量卡数值与 `/health/api/today` 返回一致。
2. 喝水 +250 / 撤销即时生效；记体重后目标进度与预算刷新。
3. 建议区首次加载调用一次 AI（百宝箱后台调用记录 +1），刷新页面不再调用；点「刷新」重新生成。
4. 375 / 768 / 1440 三宽度：手机底部中间红色「记录」按钮突出，点开记录面板六个入口可点；电脑侧栏顶部红色「记录」按钮；右栏在 ≥1280 时显示在右侧。

- [x] **检查点：** `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 18：记一餐页

**Files:**
- Create: `app/meal/page.tsx`、`app/meal/MealClient.tsx`、`app/meal/meal.css`
- Test: 手动验收

**Interfaces:**
- Consumes: `mealTypeAt`、`MEAL_LABEL`、`scale`、`itemTotals`；`compressImage`、`VoiceButton`；`POST /api/meals/recognize`、`POST /api/meals/:id/confirm`、`POST /api/meals`、`GET /api/dishes`。

- [x] **Step 1：页面**

`app/meal/page.tsx`：`pageUser("/meal")` 后渲染 `<MealClient today={today()} />`（`Shell active="food" title="记一餐" back={{ href: "/", label: "今日" }}`）。
`MealClient` 移植自 `../toolbox/prototype/v2/health/meal.html`（删除原型的「原型开关」菜单）。状态与交互：
- URL 参数 `mode=photo|text|dish`（默认 photo）、`meal=breakfast|lunch|dinner|snack`（默认 `mealTypeAt(new Date().getHours())`）、`date`（默认今天）
- 餐次 `.seg` 四个等宽；日期选择
- 拍照：手机文案「拍照」（`<input type="file" accept="image/*" capture="environment">`），电脑「选择图片」并支持拖拽；选中后 `compressImage` 并本地预览；补充说明输入框
- 文字：`textarea` + `<VoiceButton onText={(t) => setText((s) => s ? s + "，" + t : t)} />`
- 我的菜品：搜索框 + 列表（`GET /api/dishes?q=`，按使用次数），点选加入清单（`source: "dish"`、`dishId`、克数默认一份、`pickedFromLibrary: true`），不调用 AI
- 「识别」：`FormData`（`date`、`mealType`、`text`、`photo`）→ `POST /api/meals/recognize`；按钮变「识别中」并禁用
  - `status: "pending_confirm"`：右侧（电脑）/ 下方（手机）显示食物清单：名称（可改）、来源标记（`source === "dish"` 显示「我的菜品」，否则「估算」）、克数输入（改动即按 `scale(per100, grams)` 重算热量与营养，并把该项 `edited` 设为 true）、删除；「添加一项」打开手动填写面板（名称、克数、每 100 克热量必填，营养素可空，`source: "manual"`）；底部合计（`itemTotals`）
  - `status: "failed"`：清单区显示「识别失败」或（`failReason === "QUOTA"`）「今日 AI 额度已用完」，下面三个按钮「重试」（同一 `mealId` 再调识别接口）、「从我的菜品选」（切到菜品页签）、「手动填写」（打开手动面板）
- 「保存」：有 `mealId` 时 `POST /api/meals/:id/confirm {items}`，否则（纯菜品选择或纯手动）`POST /api/meals {date, mealType, items}`；成功后 `location.href = "/health"`
- 未识别时清单区显示「还没有识别结果」

- [x] **Step 2：手动验收**

1. 文字「一碗小米粥，一个煮鸡蛋」识别 → 改克数热量即时变化 → 保存后今日页早餐出现记录，剩余热量减少。
2. 先在「饮食 → 我的菜品」（任务 19）建一道带照片的「小米粥」，再拍同一碗粥识别，清单里该项显示「我的菜品」且热量用库里的数值。
3. 在百宝箱后台把自己的每日上限改成 1，识别显示「今日 AI 额度已用完」和三个按钮，照片仍在；改回上限后点「重试」成功。
4. 按住说话（需 HTTPS 或 localhost）录一句话，文字回填到输入框。
5. 375 / 768 / 1440 三宽度；电脑端左输入右结果。

- [x] **检查点：** `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 19：饮食页（记录 / 我的菜品）

**Files:**
- Create: `app/food/page.tsx`、`app/food/FoodClient.tsx`、`app/food/food.css`
- Test: 手动验收

**Interfaces:**
- Consumes: `GET /api/meals?from&to`、`DELETE /api/meals/:id`、`GET/POST /api/dishes`、`PATCH/DELETE /api/dishes/:id`、`POST/DELETE /api/dishes/:id/images[/:imageId]`、`POST /api/dishes/estimate`、`loadToday`（取当日预算）。

- [x] **Step 1：页面**

`app/food/page.tsx`：`pageUser("/food")`，服务端读近 14 天 `mealsBetween` 与 `loadToday().budget.kcal`，渲染 `<Shell active="food" title="饮食" actions={<><button data-open="addDish" className="btn btn-gray btn-sm">添加菜品</button><Link className="btn btn-fill btn-sm" href="/meal">记一餐</Link></>}>` + `<FoodClient …/>`。
`FoodClient` 移植自 `../toolbox/prototype/v2/health/food.html`，顶部 `.seg`「记录 / 我的菜品」（二期再加「食谱」），支持 `#records`、`#dishes` 直达：
- 记录：按天分组（今天、昨天、M月D日），每天标题行「{合计} / {预算} 千卡」；餐次行可展开明细；明细内「删除这条记录」；电脑端（≥1024）点选某天时右侧显示「当日明细」表格（该天所有食物）；底部「更早的记录」按钮再加载前 14 天
- 我的菜品：手机为分组列表（线条碗形图标 + 按名称固定色调、名称、「一份 N 克」、右侧每份热量与「N 张参考图」），电脑为 3 列网格；「添加菜品」面板：照片 1–3 张（`compressImage` 后预览）、名称、一份克数、每 100 克营养四项、「估算」按钮（`POST /api/dishes/estimate`，带第一张照片）；保存 `POST /api/dishes`（multipart）
- 点菜品打开编辑面板：参考图横向列表（可删 `DELETE …/images/:imageId`、可补拍 `POST …/images`）、营养可改（`PATCH`）、「删除菜品」（确认后 `DELETE`）；`source === "auto"` 的菜品无参考图时显示「补拍参考图」

- [x] **Step 2：手动验收**

1. 记录页能看到任务 18 保存的餐食，删除后今日页同步。
2. 新建菜品：拍 2 张照片 → 估算 → 保存，列表出现且显示「2 张参考图」；百宝箱后台出现 2 次 `embedding` 调用。
3. 编辑菜品、删除参考图、补拍参考图都生效。
4. 375 / 768 / 1440 三宽度。

- [x] **检查点：** `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 20：问答页

**Files:**
- Create: `app/ask/page.tsx`、`app/ask/AskClient.tsx`、`app/ask/ask.css`、`components/sse-client.ts`
- Test: `tests/sse-client.test.ts`

**Interfaces:**
- Produces：`readEvents(res: Response): AsyncGenerator<{ event: string; data: any }>`（浏览器端解析问答接口的 SSE 事件）
- Consumes: 任务 13 全部接口。

- [x] **Step 1：写失败测试**

`tests/sse-client.test.ts`：
```ts
import { describe, expect, it } from "vitest";
import { readEvents } from "@/components/sse-client";

describe("前端 SSE 事件解析", () => {
  it("按事件名与 JSON 数据产出，跨块拼接", async () => {
    const parts = ['event: step\ndata: {"label":"近 7 天睡眠"}\n\nevent: del', 'ta\ndata: {"text":"你好"}\n\n', 'event: done\ndata: {"messageId":3}\n\n'];
    const stream = new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(new TextEncoder().encode(p))); c.close(); } });
    const out = [];
    for await (const e of readEvents(new Response(stream))) out.push(e);
    expect(out).toEqual([{ event: "step", data: { label: "近 7 天睡眠" } }, { event: "delta", data: { text: "你好" } }, { event: "done", data: { messageId: 3 } }]);
  });
});
```

- [x] **Step 2：运行确认失败**

Run: `pnpm test tests/sse-client.test.ts`
Expected: FAIL。

- [x] **Step 3：实现**

`components/sse-client.ts`：
```ts
export async function* readEvents(res: Response): AsyncGenerator<{ event: string; data: any }> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? "message";
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (data) yield { event, data: JSON.parse(data) };
    }
  }
}
```

`app/ask/page.tsx`：`pageUser("/ask")`，渲染 `<Shell active="ask" title="问答">` + `<AskClient />`。
`AskClient` 移植自 `../toolbox/prototype/v2/health/ask.html`：
- 空会话：`ask.svg` 插画、标题「结合你的健康数据回答」、`.hot-q` 四条常问
- 提问：没有当前会话时先 `POST /api/ask/sessions` 取 `id`；再 `fetch('/health/api/ask/sessions/{id}/messages', { method: 'POST', body: JSON.stringify({ text }) })`，用 `readEvents` 处理：`step` → 在回答气泡上方追加一行灰色「查看了：…」（多个用顿号合并），`delta` → 逐字追加回答，`refs` → 回答底部「依据」链接胶囊，`done` → 结束，`error` → 气泡显示「这次没答上来」+「重试」（`USER_QUOTA_EXCEEDED`/`GLOBAL_BUDGET_EXCEEDED` 显示「今日 AI 额度已用完」）
- 对话开始后隐藏常问；手机端提问框固定在底部（`body.chatting` 样式同原型）
- 会话列表：电脑端左侧栏（`GET /api/ask/sessions`），手机端导航栏右侧按钮打开面板；「新的对话」；左滑或长按删除（电脑端悬停出现删除按钮）
- URL `?q=` 进入时自动新建会话并提问
- 「按住说话」使用 `VoiceButton`

- [x] **Step 4：运行测试并手动验收**

Run: `pnpm test tests/sse-client.test.ts`
Expected: PASS。

手动：在已有睡眠、体重数据的账号下问「我最近睡得怎么样」，看到「查看了：近 7 天睡眠」、逐字回答、依据链接可跳到数据页对应分区；刷新后会话列表保留；三宽度检查。

- [x] **检查点：** `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 21：数据页与导出面板

**Files:**
- Create: `app/data/page.tsx`、`app/data/DataClient.tsx`、`app/data/data.css`
- Test: 手动验收

**Interfaces:**
- Consumes: `GET /api/metrics?range=`、`GET /api/export`、`LineChart`、`BarChart`、`formatMinutes`。

- [x] **Step 1：页面**

`app/data/page.tsx`：`pageUser("/data")`，渲染 `<Shell active="data" title="数据" navRight={导出图标按钮 + 导入图标链接（mobile-only）} actions={<><button className="btn btn-gray btn-sm" (打开导出面板)>导出</button><Link className="btn btn-fill btn-sm" href="/import">导入健康数据</Link></>}>` + `<DataClient />`。
`DataClient` 移植自 `../toolbox/prototype/v2/health/data.html`（一期不含「健康周报」「体检报告」入口行与「手动记录」分区，它们分别在二期、三期计划加入）：
- 顶部 `.seg`「周 / 月 / 年」→ `GET /api/metrics?range=week|month|year`
- 分区（带锚点）：`#weight` 体重折线（`LineChart` + 目标虚线，标题行显示最新值与区间变化）；`#body` 身体成分（`body.data` 各字段，分组列表 / 电脑端紧凑网格，缺失字段不显示）；`#sleep` 睡眠（`BarChart` 每晚时长 + 最近一晚分期横条（深睡 / 浅睡 / 快速眼动 / 清醒，宽度按分钟占比）、评分、入睡—起床、效率）；`#steps` 步数柱状图（`activities.steps`）；`#heart` 心率、血氧与呼吸（最近一晚 `sleep.avgHr/avgSpo2/avgResp` + 近 7 天静息心率均值）
- 没有某类数据时该分区显示「还没有数据」+「导入健康数据」链接
- 页面加载时 `location.hash` 存在则滚动到对应分区
- 导出面板（`Sheet`，`?sheet=export` 时自动打开）：数据类别勾选（体重体脂 `body`、饮食 `meals`、睡眠 `sleep`、运动与心率 `activity`）、时间 `.seg`（近 30 天 / 近 90 天 / 全部）、格式 `.seg`（Excel / CSV）、「导出」按钮：
```ts
location.href = `/health/api/export?types=${types.join(",")}&range=${range}&format=${format}`;
```

- [x] **Step 2：手动验收**

1. 有导入数据时三个范围切换图表正确；锚点跳转正常。
2. 导出 Excel：用 Numbers / Excel 打开，每类一个工作表，表头中文；导出 CSV 用 Excel 打开中文不乱码。
3. 375 / 768 / 1440 三宽度。

- [x] **检查点：** `pnpm test`、`pnpm typecheck` 通过。（不提交）

---

### 任务 22：健康数据导入页

**Files:**
- Create: `app/import/page.tsx`、`app/import/ImportClient.tsx`、`app/import/import.css`
- Test: 手动验收

**Interfaces:**
- Consumes: `POST /api/import/recognize`、`POST /api/import/confirm`、`compressImage`。

- [x] **Step 1：页面**

`app/import/page.tsx`：`pageUser("/import")`，渲染 `<Shell active="data" title="健康数据导入" back={{ href: "/data", label: "数据" }}>` + `<ImportClient />`。
`ImportClient` 移植自 `../toolbox/prototype/v2/health/import.html`（删除「用示例图演示」按钮）：
- 初始：`import.svg` 插画、标题「体重、睡眠、运动、心率」、副标题「可一次选多张」、「从相册选择」按钮（`<input type="file" accept="image/*" multiple>`）
- 选图后逐张 `compressImage`（长截图最长边放宽到 2400：`compressImage(f, 2400, 0.85)`）并串行调用识别接口；左侧（电脑）/ 上方（手机）图片列表显示缩略图、类型（体重报告 / 睡眠 / 步数与运动 / 心率血氧）、日期、「已识别 N 个字段」或「识别中」或「没认出这张图」
- 选中某张显示识别结果：分组字段列表，每个字段数值可改（字段中文名对照：体重、BMI、体脂率、身体得分、体水分量、脂肪量、骨盐量、蛋白质量、肌肉量、骨骼肌量、去脂体重、肌肉率、身体水分、蛋白质率、骨盐率、内脏脂肪等级、基础代谢、推测腰臀比、身体年龄、心率；睡眠：总时长、评分、入睡、起床、深睡、浅睡、快速眼动、清醒次数、清醒时长、睡眠效率、平均心率、平均血氧、平均呼吸；活动：步数、活动消耗、距离、运动时长；心率：静息心率、平均心率、平均血氧、平均压力），日期可改
- 识别失败（422）的图：显示「没认出这张图」+「重试」（重新调用识别）+「手动填写」（选类型后出现该类型的空字段表单）；429 显示「今日 AI 额度已用完」
- 底部「导入 N 项」（只含识别成功或手动填写完整的）→ `POST /api/import/confirm` → 完成状态「已导入」+「回到今日」

- [x] **Step 2：手动验收**

1. 选 `docs/samples/` 两张样例图，识别结果与设计文档 5.1 节数值一致，改一个值后导入，数据页与今日页显示新值。
2. 选一张无关图片，显示「没认出这张图」，手动填写睡眠后可导入。
3. 375 / 768 / 1440 三宽度。

- [x] **检查点：** `pnpm test`、`pnpm typecheck`、`pnpm build` 全部通过。（不提交）

---

### 任务 23：端到端联调与上线前检查

**Files:**
- Create: `docs/RUNBOOK.md`（本机启动与联调步骤）
- Test: 联调清单

- [x] **Step 1：写运行手册**

`docs/RUNBOOK.md` 内容：
```markdown
# 本机运行

1. 打开 Docker Desktop；在 `../toolbox` 执行 `pnpm db:up`。
2. 两个项目分别 `pnpm install`、`pnpm migrate`、`pnpm migrate:test`。
3. 百宝箱：`pnpm create-admin <用户名> <密码> <昵称>`；`.env` 设置 `TB_MASTER_KEY`、`HEALTH_DEV_ORIGIN=http://localhost:3001`；`pnpm dev`。
4. 百宝箱后台「AI 网关」配置供应商与五个用途路由；「应用」重置 health 凭证，填入本项目 `.env` 的 `TOOLBOX_APP_SECRET`。
5. 本项目 `pnpm dev`；浏览器只访问 `http://localhost:3000`（健康小助手在 `/health`）。
6. 两个项目各自 `pnpm test`、`pnpm typecheck`。
```

- [ ] **Step 2：联调清单（逐项手动确认）**

1. 未登录访问 `http://localhost:3000/health` → 跳百宝箱登录页，登录后回到 `/health/onboarding`。
2. 建档 → 今日页 → 记一餐（拍照、文字、语音、我的菜品）→ 今日页数值变化。
3. 导入两张样例图 → 数据页、今日页指标出现。
4. 问答三个常问问题都能回答且引用数据；会话列表保留。
5. 导出 Excel、CSV 正常。
6. 百宝箱首页「今日摘要」显示健康小助手卡片（还可以吃、体重、睡眠、喝水）。
7. 百宝箱后台「调用记录」能看到 vision / text / embedding / asr 的调用与费用。
8. 用另一个账号登录，看不到第一个账号的任何数据与图片（直接访问第一个账号的图片地址返回 404）。
9. iPhone 与安卓「添加到主屏幕」，从桌面图标打开后在百宝箱与健康小助手之间切换不弹浏览器浮层（需部署到 HTTPS 域名后验证；本机阶段先在桌面浏览器手机模拟里验证布局）。

- [x] **检查点：** 两个项目 `pnpm test`、`pnpm typecheck`、`pnpm build` 全部通过。（不提交）

---

## 自查记录

- 设计文档覆盖：档案与按天数目标（任务 2、3、16）、预算（任务 2、10）、目标进度卡（任务 10、17）、饮食识别与我的菜品（任务 5–7、18、19）、语音（任务 8、15、18）、体重喝水（任务 3、17）、健康数据导入四类（任务 9、11、22）、总体建议（任务 12、17）、健康问答（任务 13、20）、数据导出（任务 14、21）、首页卡片（任务 10）、导航与记录按钮（任务 15）、外部 API 原则（全部 AI 经百宝箱网关、图片前端压缩、无向量库）。
- 二期 / 三期内容（食谱、家人共享、周报、手动指标与运动、体检报告）不在本计划，分别见 `2026-11-29-phase2-health.md`、`2026-11-29-phase3.md`。
- 类型一致性：`Me`、`Profile`、`Goal`、`Budget`、`Dish`、`ConfirmItem`、`MealView`、`BodyData`/`SleepData`/`ActivityData`、`ImportResult`、`Today` 在定义任务之后引用一致；内部接口字段与百宝箱计划任务 9 一致（`userId/purpose/messages/tools/tool_choice/responseFormat/maxTokens/stream`）。
