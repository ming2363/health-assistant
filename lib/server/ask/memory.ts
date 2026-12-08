import { env } from "../env";

// 长期记忆：Mem0 OSS（自托管）+ Qdrant。LLM/向量走本服务的 OpenAI 兼容 shim 转百宝箱网关，
// 记账归专用服务账号。QDRANT_URL 未配置时整体禁用，问答不受影响。
const COLLECTION = "health_memories";
const DIMS = 2560; // 网关 qwen3-vl-embedding 输出维度
const EXTRACT_MODEL = "deepseek-v4.1-flash-1017";

type MemoryClient = {
  search(query: string, config: { filters: { user_id: string }; topK: number }): Promise<{ results: Array<{ memory: string }> }>;
  add(messages: Array<{ role: string; content: string }>, config: { userId: string }): Promise<unknown>;
};

let inst: Promise<MemoryClient> | null = null;

export function memoryEnabled(): boolean {
  const e = env();
  return !!(e.QDRANT_URL && e.MEMORY_SECRET && e.MEMORY_USER_ID);
}

function client(): Promise<MemoryClient> {
  if (!inst) {
    inst = (async () => {
      process.env.MEM0_TELEMETRY = "false"; // 关闭遥测，须在模块加载前设置
      const { Memory } = await import("mem0ai/oss");
      const e = env();
      return new Memory({
        llm: { provider: "openai", config: { apiKey: e.MEMORY_SECRET, baseURL: e.MEMORY_LLM_BASE_URL, model: EXTRACT_MODEL } },
        embedder: { provider: "openai", config: { apiKey: e.MEMORY_SECRET, baseURL: e.MEMORY_LLM_BASE_URL, model: "qwen3-vl-embedding", embeddingDims: DIMS } },
        vectorStore: { provider: "qdrant", config: { url: e.QDRANT_URL, collectionName: COLLECTION, embeddingModelDims: DIMS } },
        disableHistory: true,
        customInstructions: "从健康助手对话中提取值得长期记住的用户信息：身体数据及变化（体重、体脂等）、健康目标、运动与饮食习惯、作息、偏好忌口、重要健康状况。忽略一次性寒暄、临时提问和助手给出的通用建议。用中文陈述句记录，带上日期或数值。",
      }) as unknown as MemoryClient;
    })().catch((e) => { inst = null; throw e; });
  }
  return inst;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("memory timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// 召回与当前问题相关的长期记忆；任何失败/超时都返回空，不影响回答
export async function recallMemories(userId: number, question: string): Promise<string[]> {
  if (!memoryEnabled()) return [];
  try {
    const m = await withTimeout(client(), 10_000);
    const r = await withTimeout(m.search(question, { filters: { user_id: String(userId) }, topK: 5 }), 6_000);
    return r.results.map((x) => x.memory).filter(Boolean);
  } catch (e) {
    console.error("长期记忆召回失败", e);
    return [];
  }
}

// 回答完成后异步沉淀记忆（fire-and-forget），失败静默
export async function rememberTurn(userId: number, question: string, answer: string): Promise<void> {
  if (!memoryEnabled() || !answer.trim()) return;
  try {
    const m = await client();
    await m.add(
      [{ role: "user", content: question.slice(0, 4000) }, { role: "assistant", content: answer.slice(0, 4000) }],
      { userId: String(userId) },
    );
  } catch (e) { console.error("长期记忆沉淀失败", e); }
}
