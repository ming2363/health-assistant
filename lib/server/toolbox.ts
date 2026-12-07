import crypto from "node:crypto";
import { env } from "./env";
import { HttpError } from "./errors";

export type Me = { userId: number; username: string; nickname: string; role: "admin" | "user" };
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ChatReq = { purpose: "text" | "vision" | "search"; model?: string; messages: unknown[]; tools?: unknown[]; toolChoice?: unknown; responseFormat?: "json" | "text"; maxTokens?: number; extra?: { enable_thinking?: boolean; reasoning_effort?: "low" | "medium" | "high" | "max" } };

const cache = new Map<string, { me: Me | null; at: number }>();
const TTL = 60_000;

function headers(json = true): Record<string, string> {
  const e = env();
  return { ...(json ? { "content-type": "application/json" } : {}), "x-app-code": e.TOOLBOX_APP_CODE, "x-app-secret": e.TOOLBOX_APP_SECRET };
}

async function call(path: string, init: RequestInit): Promise<Response> {
  const res = await fetch(`${env().TOOLBOX_INTERNAL_URL}${path}`, init).catch(() => null);
  if (!res) throw new HttpError(502, "AI_UNAVAILABLE");
  if (res.status === 429) throw new HttpError(429, (await res.json().catch(() => ({}))).code ?? "GLOBAL_BUDGET_EXCEEDED");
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

export async function lookupUser(username: string): Promise<{ userId: number; username: string; nickname: string } | null> {
  const res = await fetch(`${env().TOOLBOX_INTERNAL_URL}/api/internal/users/lookup`, { method: "POST", headers: headers(), body: JSON.stringify({ username }) }).catch(() => null);
  if (!res) throw new HttpError(502, "TOOLBOX_UNAVAILABLE");
  return res.ok ? res.json() : null;
}

export function clearAuthCache() {
  cache.clear();
}

// 埋点转发到百宝箱：失败静默，不影响页面使用
export async function reportEvents(userId: number | null, events: unknown): Promise<void> {
  await fetch(`${env().TOOLBOX_INTERNAL_URL}/api/internal/events`, { method: "POST", headers: headers(), body: JSON.stringify({ userId, events }) }).catch(() => {});
}

function chatBody(userId: number, r: ChatReq, stream: boolean) {
  // 健康小助手的场景不需要深度思考，默认关闭；显式传入 extra 时以传入为准
  return JSON.stringify({ userId, purpose: r.purpose, ...(r.model ? { model: r.model } : {}), messages: r.messages, tools: r.tools, tool_choice: r.toolChoice, responseFormat: r.responseFormat ?? "text", maxTokens: r.maxTokens, stream, extra: r.extra ?? { enable_thinking: false } });
}

export async function aiChat(userId: number, r: ChatReq): Promise<{ content: string; toolCalls: ToolCall[]; model: string }> {
  const res = await call("/api/internal/ai/chat", { method: "POST", headers: headers(), body: chatBody(userId, r, false) });
  const j = await res.json();
  return { content: j.content ?? "", toolCalls: j.toolCalls ?? [], model: j.model ?? r.model ?? "" };
}

export async function aiChatStream(userId: number, r: ChatReq): Promise<{ stream: ReadableStream<Uint8Array>; model: string }> {
  const res = await call("/api/internal/ai/chat", { method: "POST", headers: headers(), body: chatBody(userId, r, true) });
  return { stream: res.body!, model: res.headers.get("x-ai-model") ?? r.model ?? "" };
}

const modelCache = new Map<string, { at: number; models: ModelOption[] }>();
const MODEL_TTL = 5 * 60_000;
export type ModelOption = { model: string; label: string; isDefault: boolean };

// 某用途可选的模型列表，缓存 5 分钟；出错返回空数组。带 userId 时由百宝箱按普通用户白名单过滤
export async function aiModels(purpose: "text" | "vision" | "search", userId?: number): Promise<ModelOption[]> {
  const key = `${purpose}:${userId ?? "all"}`;
  const hit = modelCache.get(key);
  if (hit && Date.now() - hit.at < MODEL_TTL) return hit.models;
  let models: ModelOption[] = [];
  try {
    const res = await fetch(`${env().TOOLBOX_INTERNAL_URL}/api/internal/ai/models?purpose=${purpose}${userId ? `&userId=${userId}` : ""}`, { headers: headers() });
    if (res.ok) models = ((await res.json()).models ?? []) as ModelOption[];
  } catch { /* 取不到列表按没有备选处理 */ }
  modelCache.set(key, { at: Date.now(), models });
  return models;
}

export function clearModelCache() {
  modelCache.clear();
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
