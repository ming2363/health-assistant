import { aiChat } from "../toolbox";
import { getSessionSummary, saveSessionSummary, messagesForSummary } from "../repo/chat";

// 滚动摘要：会话超出逐字窗口（最近 10 条）后，把滑出的旧消息压缩进会话摘要，
// 下次提问随系统提示注入。回答完成后异步执行，失败不影响对话。
const KEEP = 10;
const MODEL = "deepseek-v4.1-flash-1017";

export async function updateSummary(userId: number, sessionId: number): Promise<void> {
  try {
    const { summary, upto } = await getSessionSummary(sessionId);
    const rows = await messagesForSummary(sessionId, upto, KEEP);
    if (!rows.length) return;
    const lines = rows.map((r) => `${r.role === "user" ? "用户" : "助手"}：${r.content}`).join("\n").slice(0, 12000);
    const r = await aiChat(userId, {
      purpose: "text", model: MODEL, maxTokens: 600,
      messages: [
        { role: "system", content: "把对话压缩成中文摘要，保留用户的身体数据、目标、饮食运动习惯、已确认的记录和重要结论，去掉寒暄。300字以内，直接输出摘要。" },
        { role: "user", content: (summary ? `已有摘要：${summary}\n\n新对话：\n` : "") + lines },
      ],
    });
    if (r.content.trim()) await saveSessionSummary(sessionId, r.content.trim().slice(0, 2000), rows[rows.length - 1]!.id);
  } catch (e) { console.error("会话滚动摘要失败", e); }
}
