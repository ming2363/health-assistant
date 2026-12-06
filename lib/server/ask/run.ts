import { aiChatStream, aiModels } from "../toolbox";
import { HttpError } from "../errors";
import { addMessage, historyForModel, renameIfDefault } from "../repo/chat";
import { parseSse } from "./sse";
import { runTool, TOOLS } from "./tools";
import { today } from "../time";

const MAX_ROUNDS = 5;
// 流式中途出错最多换几个模型
const MAX_SWITCHES = 2;
const SYSTEM = `你是用户的私人健康助手。回答前先用工具查他自己的数据，再结合通用健康知识回答。
查不到用户数据时，按一般情况给出建议，并说明是一般性建议。
要求：引用具体数字和日期；口语化、简洁，分 1–3 段；不编造没查到的数据；症状或指标明显异常时直接建议就医；不使用 Markdown 符号；今天是 {today}。`;

const enc = new TextEncoder();
const event = (name: string, data: unknown) => enc.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
const TOOL_FAIL = { error: "暂时查不到" };

export type ThinkingLevel = "off" | "low" | "medium" | "high";
export function thinkingExtra(level: ThinkingLevel = "off"): { enable_thinking: boolean; reasoning_effort?: "low" | "medium" | "high" } {
  return level === "off" ? { enable_thinking: false } : { enable_thinking: true, reasoning_effort: level };
}

export function askStream(userId: number, sessionId: number, question: string, model?: string, thinking: ThinkingLevel = "off"): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async start(ctrl) {
      const steps: string[] = [];
      const refs: Array<{ label: string; href: string }> = [];
      let answer = "";
      try {
        const history = await historyForModel(sessionId);
        await addMessage(sessionId, "user", question);
        await renameIfDefault(sessionId, question);
        const base: any[] = [{ role: "system", content: SYSTEM.replace("{today}", today()) }, ...history, { role: "user", content: question }];
        let messages = base;
        let round = 0;
        let cur = model;
        let switches = 0;
        // 换模型：取列表里当前模型的下一个（只有一个时还是它）
        const nextModel = async () => { const list = await aiModels("text", userId); const i = list.findIndex((m) => m.model === cur); return (list[(i + 1) % list.length] ?? list[0])?.model; };
        while (true) {
          const calls = new Map<number, { id: string; name: string; arguments: string }>();
          try {
            const { stream, model: used } = await aiChatStream(userId, { purpose: "text", model: cur, messages, tools: round < MAX_ROUNDS ? TOOLS : undefined, extra: thinkingExtra(thinking) });
            cur = used || cur;
            for await (const d of parseSse(stream)) {
              if (d.reasoning) ctrl.enqueue(event("reasoning", { text: d.reasoning }));
              if (d.content) { answer += d.content; ctrl.enqueue(event("delta", { text: d.content })); }
              for (const t of d.toolCalls ?? []) {
                const c = calls.get(t.index) ?? { id: "", name: "", arguments: "" };
                calls.set(t.index, { id: t.id ?? c.id, name: t.name ?? c.name, arguments: c.arguments + (t.arguments ?? "") });
              }
            }
          } catch {
            // 流中途断开：换模型重做。保留已查到的工具结果，只重做回答；最多换两次
            if (switches >= MAX_SWITCHES) throw new HttpError(502, "AI_UNAVAILABLE");
            switches++;
            cur = await nextModel();
            if (answer.length > 0) { ctrl.enqueue(event("reset", {})); answer = ""; }
            continue;
          }
          if (!calls.size) break;
          const list = [...calls.values()];
          messages = [...messages, { role: "assistant", content: null, tool_calls: list.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })) }];
          for (const c of list) {
            // 工具出错不中断回答，把「暂时查不到」交给模型
            let r: Awaited<ReturnType<typeof runTool>>;
            try { r = await runTool(userId, c.name, c.arguments); } catch { r = { result: TOOL_FAIL, step: "", ref: { label: "", href: "" } }; }
            if (r.step) {
              if (!steps.includes(r.step)) { steps.push(r.step); ctrl.enqueue(event("step", { label: r.step })); }
              if (!refs.some((x) => x.href === r.ref.href)) refs.push(r.ref);
            }
            messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(r.result) });
          }
          round++;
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
