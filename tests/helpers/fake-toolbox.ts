import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Me } from "@/lib/server/toolbox";
import { clearAuthCache, clearModelCache } from "@/lib/server/toolbox";

type Opts = {
  users?: Record<string, Me>;
  chat?: (body: any) => { content?: string; toolCalls?: unknown[] } | { status: number; code: string };
  stream?: (body: any) => string[];
  embed?: (body: any) => number[][] | { status: number; code: string };
  asr?: () => string;
  lookup?: Record<string, { userId: number; username: string; nickname: string }>;
  // 模型列表（按用途）；x-ai-model 默认 fake-model
  models?: Record<string, Array<{ model: string; label: string; isDefault: boolean }>>;
  model?: string;
  // 写了两块后断开
  cutStream?: (body: any, n: number) => boolean;
  // 流式请求直接返回错误状态码（如 429）
  streamStatus?: (body: any, n: number) => number | undefined;
  // 按模型名切流式输出：model → 文本块
  streamByModel?: Record<string, (body: any) => string[]>;
};

// 假百宝箱：只实现健康小助手用到的内部接口；启动后把 TOOLBOX_INTERNAL_URL 指向自己
export async function startFakeToolbox(opts: Opts = {}) {
  const calls: Array<{ path: string; body: any }> = [];
  let streamN = 0;
  const sockets = new Set<import("node:net").Socket>();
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
    const url = req.url ?? "";
    if (url.startsWith("/api/internal/ai/models?")) {
      const purpose = new URL(url, "http://x").searchParams.get("purpose") ?? "";
      return send(200, { models: opts.models?.[purpose] ?? [] });
    }
    if (req.url === "/api/internal/ai/chat") {
      if (body.stream && (opts.stream || opts.streamByModel)) {
        const n = ++streamN;
        const model = body.model ?? opts.model ?? opts.models?.[body.purpose as string]?.find((m) => m.isDefault)?.model ?? opts.models?.[body.purpose as string]?.[0]?.model ?? "fake-model";
        const st = opts.streamStatus?.(body, n);
        if (st) return send(st, { code: st === 429 ? "GLOBAL_BUDGET_EXCEEDED" : "UPSTREAM_ERROR" });
        res.setHeader("content-type", "text/event-stream");
        res.setHeader("x-ai-model", model);
        const lines = (opts.streamByModel?.[model] ?? opts.stream)!(body);
        for (const [i, line] of lines.entries()) {
          res.write(`data: ${line}\n\n`);
          // 先把这块刷到线上，再判断要不要断开
          await new Promise<void>((r) => setImmediate(r));
          if (i === 1 && opts.cutStream?.(body, n)) { res.destroy(); return; }
        }
        return res.end("data: [DONE]\n\n");
      }
      const out = opts.chat?.(body) ?? { content: "" };
      if ("status" in out) return send(out.status, { code: out.code });
      return send(200, { content: out.content ?? "", toolCalls: out.toolCalls ?? [], model: body.model ?? opts.model ?? "fake-model", usage: { inputTokens: 1, outputTokens: 1 } });
    }
    if (req.url === "/api/internal/ai/embed") {
      const out = opts.embed?.(body) ?? body.inputs.map(() => [1, 0, 0]);
      if (!Array.isArray(out)) return send(out.status, { code: out.code });
      return send(200, { vectors: out });
    }
    if (req.url === "/api/internal/ai/asr") return send(200, { text: opts.asr?.() ?? "" });
    if (req.url === "/api/internal/users/lookup") {
      const u = opts.lookup?.[body.username];
      return u ? send(200, u) : send(404, { code: "USER_NOT_FOUND" });
    }
    send(404, {});
  });
  server.on("connection", (s) => sockets.add(s));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  process.env.TOOLBOX_INTERNAL_URL = `http://127.0.0.1:${port}`;
  clearAuthCache();
  clearModelCache();
  return { url: process.env.TOOLBOX_INTERNAL_URL, calls, close: () => new Promise<void>((r) => { for (const s of sockets) s.destroy(); server.close(() => r()); }) };
}
