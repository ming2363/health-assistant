import { aiChatStream, aiModels } from "../toolbox";
import { HttpError } from "../errors";
import { addMessage, getSessionSummary, historyForModel, renameIfDefault, type MsgFile } from "../repo/chat";
import { recallMemories, rememberTurn } from "./memory";
import { updateSummary } from "./summary";
import { extractFileText } from "./files";
import { parseSse } from "./sse";
import { buildHealthSnapshot, runTool, TOOLS } from "./tools";
import { WRITE_TOOLS, WRITE_TOOL_NAMES, runWriteTool } from "./write-tools";
import { attachDraftMessage, createDraft, parseOps } from "./drafts";
import { recognizeHealthImage, importToOps, type ImportResult } from "../import/health-image";
import { itemTotals } from "@/lib/calc/nutrition";
import { loadToday } from "../today";
import { DRAFT_GROUPS } from "@/lib/calc/draft-groups";
import { mealTypeAt } from "@/lib/calc/meal-type";
import { createMealDraft, getMeal } from "../repo/meals";
import { startRecognition, subscribe } from "../recognize/bus";
import { runRecognition } from "../recognize/pipeline";
import { today } from "../time";

const MAX_ROUNDS = 5;
// 流式中途出错最多换几个模型
const MAX_SWITCHES = 2;
const SYSTEM = `你是用户的私人健康助手。回答前先用工具查他自己的数据，再结合通用健康知识回答。
查不到用户数据时，按一般情况给出建议，并说明是一般性建议。
你还能帮用户记录数据：只要对话里出现可入库的身体数据——不管用户是主动要求记录，还是聊天中顺带提到、或粘贴的其他 AI 对话/文本里含有体重、体脂等身体成分、睡眠、血压、血糖、腰围、喝水、运动、步数、心率等数值——都主动用 propose_import 整理成草稿请用户确认，不用等用户开口说记录或导入。改减重目标用 propose_goal；删除已有记录先用查询工具拿到记录 id 再用 propose_delete。草稿要用户在界面确认后才生效，生成后简短提示用户核对确认即可，不要逐条复述数据，也不要重复调用写入工具。
缺少必要信息（如运动时长、日期、单位）无法准确记录时，用 ask_user 直接向用户提一个问题，并给 2-4 个快捷选项；确实必要才问，不要连环追问。
要求：引用具体数字和日期；口语化、简洁；不编造没查到的数据；症状或指标明显异常时直接建议就医；用 Markdown 组织回答：短段落、要点用列表、关键数字加粗、多项数据对比用表格，不堆空标题；今天是 {today}。`;

const enc = new TextEncoder();
const event = (name: string, data: unknown) => enc.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
const TOOL_FAIL = { error: "暂时查不到" };

export type ThinkingLevel = "off" | "low" | "medium" | "high";
export function thinkingExtra(level: ThinkingLevel = "off"): { enable_thinking: boolean; reasoning_effort?: "low" | "medium" | "high" } {
  return level === "off" ? { enable_thinking: false } : { enable_thinking: true, reasoning_effort: level };
}

export function askStream(userId: number, sessionId: number, question: string, model?: string, thinking: ThinkingLevel = "off", imagePaths?: string[], files?: MsgFile[], retry = false): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async start(ctrl) {
      const steps: string[] = [];
      const refs: Array<{ label: string; href: string }> = [];
      let answer = "";
      const draftIds: number[] = [];
      let qopts: string[] | null = null;
      let qText = "";
      try {
        const [history, mems, sess] = await Promise.all([historyForModel(sessionId), recallMemories(userId, question), getSessionSummary(sessionId)]);
        if (retry) {
          // 重试沿用已保存的那条用户消息（含图片/文件），不再重复落库；历史里去掉它，下面带识别注记重新拼入
          const last = history[history.length - 1];
          if (last?.role === "user" && last.content === question) history.pop();
        } else {
          await addMessage(sessionId, "user", question, [], [], null, imagePaths?.length ? imagePaths : null, files?.length ? files : null);
          await renameIfDefault(sessionId, question);
        }
        // 带图提问：每张图独立识别（多张图可能是不同页面，如两次运动），合并结果生成待确认草稿，再交给文字模型作答
        let imgNote = "";
        if (imagePaths?.length) {
          const step = "识别图片内容…";
          steps.push(step); ctrl.enqueue(event("step", { label: step }));
          const settled = await Promise.allSettled(imagePaths.map((p) => recognizeHealthImage(userId, p)));
          const mealPhotos: string[] = [];
          const items: ImportResult[] = [];
          let failed = 0;
          settled.forEach((s, i) => {
            if (s.status !== "fulfilled") { failed++; return; }
            if (s.value.some((v) => v.type === "meal")) mealPhotos.push(imagePaths[i]!);
            items.push(...s.value.filter((v) => v.type !== "meal"));
          });
          const notes: string[] = [];
          let mealOk = false;
          if (mealPhotos.length) {
            // 餐食照片：转记一餐同款识别管线（最多 3 张），等识别完成后结合身体信息分析，确认入口随回答给链接
            const photos = mealPhotos.slice(0, 3);
            const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
            const mealId = await createMealDraft(userId, { date: today(), mealType: mealTypeAt(hour), photoPath: photos[0]!, morePhotos: photos.slice(1), text: null });
            refs.push({ label: "去确认这一餐", href: `/meal?id=${mealId}` });
            const stageLabel: Record<string, string> = { look: "识别餐食内容…", match: "匹配食物库…", calc: "计算营养成分…" };
            const done = startRecognition(mealId, (emit) => runRecognition(userId, mealId, { photos, text: null }, emit));
            const unsub = subscribe(mealId, (e) => {
              if (e.type !== "stage" || e.state !== "start") return;
              const l = stageLabel[e.key];
              if (l && !steps.includes(l)) { steps.push(l); ctrl.enqueue(event("step", { label: l })); }
            });
            await done;
            unsub?.();
            const meal = await getMeal(userId, mealId);
            const mItems = (meal?.recognizeLog as { items?: Array<{ name: string; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number }> } | null)?.items;
            if (meal?.status === "pending_confirm" && mItems?.length) {
              mealOk = true;
              const totals = itemTotals(mItems.map((i) => ({ grams: i.grams, kcal_per100g: i.kcalPer100g, protein_per100g: i.proteinPer100g, carb_per100g: i.carbPer100g, fat_per100g: i.fatPer100g })));
              const ms = "餐食识别完成";
              steps.push(ms); ctrl.enqueue(event("step", { label: ms }));
              notes.push(`\n\n[系统已识别用户的餐食照片，食物清单与营养合计如下，回答下方已附确认入口链接。不要调用 propose_import，不要逐条复述清单]\n${JSON.stringify({ items: mItems.map((i) => ({ name: i.name, grams: i.grams })), totals })}`);
            } else {
              const ms = "餐食识别失败";
              steps.push(ms); ctrl.enqueue(event("step", { label: ms }));
              notes.push("\n\n[用户的餐食照片识别失败，回答下方已附餐食入口链接。如实告知用户识别失败，可点链接重试或改用文字描述；不要编造食物清单]");
            }
          }
          if (items.length) {
            const ops = parseOps(items.flatMap(importToOps));
            const id = await createDraft(userId, sessionId, "import", ops);
            draftIds.push(id);
            ctrl.enqueue(event("draft", { id, kind: "import", ops }));
            const ex = `提取了：${[...new Set(ops.map((o) => DRAFT_GROUPS[o.g as keyof typeof DRAFT_GROUPS]?.name ?? o.g))].join("、")}`;
            if (!steps.includes(ex)) { steps.push(ex); ctrl.enqueue(event("step", { label: ex })); }
            notes.push(`\n\n[系统已识别用户图片并生成待确认草稿，数据如下。草稿已存在，不要再调用 propose_import 重复生成]\n${JSON.stringify(items)}`);
          }
          if (!mealPhotos.length && !items.length) {
            const miss = "图片未识别到健康数据";
            if (!steps.includes(miss)) { steps.push(miss); ctrl.enqueue(event("step", { label: miss })); }
            notes.push("\n\n[系统已收到用户上传的图片，但未能从中识别出健康数据。如实告知用户识别失败（图片已收到，不要说没收到或没传过来），并尽力回答其文字问题；可建议图片清晰完整或改用文字描述]");
          } else if (failed) {
            const miss = `${failed} 张图片未识别到健康数据`;
            steps.push(miss); ctrl.enqueue(event("step", { label: miss }));
            notes.push(`\n\n[另有 ${failed} 张图片未识别出健康数据。简短告知用户哪部分没识别到，可建议图片清晰完整或用文字补充数值]`);
          }
          if (mealOk || items.length) {
            // 识别成功才注入身体信息、目标与近期趋势，要求先客观分析再提示确认记录
            const [t, s] = await Promise.all([loadToday(userId), buildHealthSnapshot(userId)]);
            const ctx = {
              profile: t.profile, goal: t.goal, currentWeight: t.currentWeight,
              budget: t.budget && { kcal: t.budget.kcal, proteinG: t.budget.proteinG, carbG: t.budget.carbG, fatG: t.budget.fatG },
              eatenToday: t.eaten, burnToday: t.burnKcal, leftKcal: t.leftKcal, waterToday: t.water.total,
              weight30: s.weight30, body: s.body, sleep7: s.sleep7, activity7: s.activity7, nutrition7: s.nutrition7,
              // 运动逐点曲线太大，只注入摘要
              workouts7: s.manual7.workouts.map((w) => ({ date: w.date, kind: w.kind, minutes: w.minutes, kcal: w.kcal })),
            };
            notes.push(`\n\n[用户身体信息与目标（今日实时，含近30天体重走势与近7天睡眠/活动/饮食/运动）：${JSON.stringify(ctx)}\n回答要求：先结合这些信息分析上面识别到的内容——不论是体重/身体成分、睡眠、运动还是餐食，都必须先给出一段客观分析，内容尽量充分、按识别到的指标逐项展开：体重对照近30天走势与减重速度；身体成分逐项点评（体脂率、肌肉量、内脏脂肪、基础代谢等）；睡眠对照近7天均值，分析时长、入睡时间、深睡、评分；运动对照近7天运动量，分析类型、时长、消耗、心率；餐食对照今日热量预算与近7天平均摄入，分析热量与三大营养素结构。每项给出改善/变差/持平的判断，引用具体数字和日期，并给出可执行建议；需要更多维度可用查询工具补查。只用上下文和工具查到的数据，查不到就明说没有，不编造不推测；客观中立，问题直说，不谄媚不迎合，不夸大进步。不要只复述识别结果或只提醒确认。最后再提醒用户核对确认记录]`);
          }
          imgNote = notes.join("");
        }
        // 附件文件：提取文本交给文字模型，含健康数据时按 SYSTEM 规则出确认草稿
        let fileNote = "";
        if (files?.length) {
          const parts: string[] = [];
          for (const f of files) {
            const step = `读取文件：${f.name}`;
            steps.push(step); ctrl.enqueue(event("step", { label: step }));
            try {
              const text = await extractFileText(userId, f.p);
              parts.push(`[用户上传了文件「${f.name}」，内容如下。结合对话回答；如含可入库的健康数据，按规则整理成草稿请用户确认]\n${text}`);
            } catch {
              parts.push(`[用户上传的文件「${f.name}」无法读取内容。如实告知用户，可改用文字粘贴或截图]`);
            }
          }
          fileNote = `\n\n${parts.join("\n\n")}`;
        }
        // 长期记忆与更早对话的滚动摘要随上下文注入；都以工具查到的实时数据为准
        const memNote = mems.length ? `\n\n[用户的长期记忆（历史对话沉淀，可能过时，以工具查到的实时数据为准）：${mems.join("；")}]` : "";
        const system = SYSTEM.replace("{today}", today()) + (sess.summary ? `\n\n本会话更早对话的摘要：${sess.summary}` : "");
        const base: any[] = [{ role: "system", content: system }, ...history, { role: "user", content: question + memNote + imgNote + fileNote }];
        let messages = base;
        let round = 0;
        let cur = model;
        let switches = 0;
        // 换模型：取列表里当前模型的下一个（只有一个时还是它）
        const nextModel = async () => { const list = await aiModels("text", userId); const i = list.findIndex((m) => m.model === cur); return (list[(i + 1) % list.length] ?? list[0])?.model; };
        while (true) {
          const calls = new Map<number, { id: string; name: string; arguments: string }>();
          try {
            const { stream, model: used } = await aiChatStream(userId, { purpose: "text", model: cur, messages, tools: round < MAX_ROUNDS ? [...TOOLS, ...WRITE_TOOLS] : undefined, extra: thinkingExtra(thinking) });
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
            // 写入类工具：只生成待确认草稿或提问，不直接落库
            if (WRITE_TOOL_NAMES.has(c.name)) {
              let w: Awaited<ReturnType<typeof runWriteTool>>;
              try { w = await runWriteTool(userId, sessionId, c.name, c.arguments); } catch { w = { result: TOOL_FAIL }; }
              if (w.draft) {
                draftIds.push(w.draft.id);
                ctrl.enqueue(event("draft", w.draft));
                if (w.draft.kind === "import") {
                  const step = `提取了：${[...new Set(w.draft.ops.map((o) => DRAFT_GROUPS[o.g as keyof typeof DRAFT_GROUPS]?.name ?? o.g))].join("、")}`;
                  if (!steps.includes(step)) { steps.push(step); ctrl.enqueue(event("step", { label: step })); }
                }
              }
              if (w.question) { qopts = w.question.options; qText = w.question.question; ctrl.enqueue(event("question", w.question)); }
              messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(w.result) });
              continue;
            }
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
        // ask_user 后模型没再输出正文时，用问题本身当回答
        if (!answer && qText) { answer = qText; ctrl.enqueue(event("delta", { text: qText })); }
        ctrl.enqueue(event("refs", refs));
        const id = await addMessage(sessionId, "assistant", answer, steps, refs, qopts);
        for (const d of draftIds) await attachDraftMessage(d, id);
        ctrl.enqueue(event("done", { messageId: id }));
        // 回答落库后异步沉淀长期记忆并滚动压缩旧消息，不阻塞用户
        void rememberTurn(userId, question, answer);
        void updateSummary(userId, sessionId);
      } catch (e) {
        ctrl.enqueue(event("error", { code: e instanceof HttpError ? e.code : "FAILED" }));
      } finally {
        ctrl.close();
      }
    },
  });
}
