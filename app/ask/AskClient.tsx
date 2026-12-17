"use client";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ASK_FILE_ACCEPT, MAX_ASK_FILES, MAX_ASK_IMAGES } from "@/lib/ask-limits";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { VoiceButton } from "@/components/VoiceButton";
import { api } from "@/components/api";
import { readEvents } from "@/components/sse-client";
import { Sheet } from "@/components/Sheet";
import { Icon } from "@/components/Icons";
import { Shell } from "@/components/Shell";
import { ModelPicker } from "@/components/ModelPicker";
import { ThinkingPicker, type ThinkingLevel } from "@/components/ThinkingPicker";
import { DraftCard, type Draft } from "./DraftCard";
import { usePhotoPicker } from "@/components/PhotoPicker";
import { uploadAskFiles, uploadAskImages } from "@/components/compress";
import { pdfToImages, pdfToText } from "@/components/pdf-to-images";
import "./ask.css";

type Ref = { label: string; href: string };
type MsgFile = { p: string; name: string };
type Msg = { id?: number; tmp?: number; role: "user" | "assistant"; content: string; reasoning?: string; steps: string[]; refs: Ref[]; error?: string; question?: string; drafts?: Draft[]; opts?: string[] | null; qText?: string; images?: string[] | null; files?: MsgFile[] | null };
type Session = { id: number; title: string; updatedAt: string };

const fileUrl = (p: string) => `/health/api/files/${p.split("/").map(encodeURIComponent).join("/")}`;

const HOT = ["我最近睡得怎么样", "按现在的速度多久到目标", "今天晚饭吃什么合适", "体脂率 24.4% 算高吗"];
const toolIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M4 5.5h16v10.5H9.5L5 19.5V16H4z" /><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" strokeWidth={2.4} /></svg>;
const arrow = <svg viewBox="0 0 7 12" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M1 1l5 5-5 5" /></svg>;
const del = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>;

// SSE 事件应用到那条 AI 消息：首次提问与断线续传共用
function applyAskEvent(e: { event: string; data: any }, patchAi: (p: (m: Msg) => Partial<Msg>) => void) {
  if (e.event === "step") patchAi((m) => ({ steps: [...m.steps, e.data.label] }));
  else if (e.event === "reasoning") patchAi((m) => ({ reasoning: (m.reasoning ?? "") + e.data.text }));
  else if (e.event === "delta") patchAi((m) => ({ content: m.content + e.data.text }));
  else if (e.event === "reset") patchAi(() => ({ content: "", reasoning: "" }));
  else if (e.event === "refs") patchAi(() => ({ refs: e.data }));
  else if (e.event === "draft") patchAi((m) => ({ drafts: [...(m.drafts ?? []), e.data] }));
  else if (e.event === "question") patchAi(() => ({ opts: e.data.options ?? [], qText: e.data.question }));
  else if (e.event === "done") patchAi((m) => ({ id: e.data.messageId, content: m.content || m.qText || "" }));
  else if (e.event === "error") patchAi(() => ({ error: e.data.code, content: "" }));
}

// 标记与样式移植自 prototype/v2/health/ask.html
export function AskClient({ initialQ, initialImgs = [] }: { initialQ: string; initialImgs?: string[] }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [thinking, setThinking] = useState<ThinkingLevel>("off");
  const [imgs, setImgs] = useState<string[]>(initialImgs);
  const [docFiles, setDocFiles] = useState<MsgFile[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [upBusy, setUpBusy] = useState(false);
  const [upErr, setUpErr] = useState("");
  const tmpSeq = useRef(0);
  // 开发模式严格模式下挂载副作用会执行两次，用它保证初始提问只发一次
  const initialAsked = useRef(false);
  // 跟随滚动：用户停在底部时新回复自动下滚；往上翻看历史时不打断
  const stick = useRef(true);
  // 断线续传所需的实时状态：进行中的流（可中止）、忙标记、当前会话
  const liveRef = useRef<{ sid: number; tmp: number; ctrl: AbortController; q: string } | null>(null);
  const resumeRef = useRef<Promise<void> | null>(null);
  const busyRef = useRef(false);
  const currentRef = useRef<number | null>(null);
  busyRef.current = busy;
  currentRef.current = current;
  const patchAiOf = (tmp: number) => (p: (m: Msg) => Partial<Msg>) => setMessages((xs) => xs.map((m) => (m.tmp === tmp ? { ...m, ...p(m) } : m)));
  useEffect(() => {
    const onScroll = () => { stick.current = document.documentElement.scrollHeight - window.scrollY - window.innerHeight < 120; };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => { if (stick.current) window.scrollTo({ top: document.documentElement.scrollHeight }); }, [messages]);

  async function addImgs(files: FileList) {
    if (upBusy) return;
    setUpBusy(true); setUpErr("");
    try {
      const paths = await uploadAskImages(Array.from(files), MAX_ASK_IMAGES - imgs.length);
      setImgs((xs) => [...xs, ...paths].slice(0, MAX_ASK_IMAGES));
    } catch { setUpErr("图片上传失败，请重试"); } finally { setUpBusy(false); }
  }
  const { openPicker, pickerEl } = usePhotoPicker((files) => void addImgs(files), true);

  // 附件文件：PDF 有文字层就提文本，扫描件转图片走视觉识别；其余原样上传由服务器提取
  async function addFiles(list: FileList) {
    if (upBusy) return;
    setUpBusy(true); setUpErr("");
    try {
      const out: MsgFile[] = [];
      const newImgs: string[] = [];
      let imgRoom = MAX_ASK_IMAGES - imgs.length;
      for (const f of Array.from(list)) {
        if (/\.pdf$/i.test(f.name)) {
          const text = await pdfToText(f).catch(() => "");
          if (text.length >= 50) {
            if (docFiles.length + out.length >= MAX_ASK_FILES) break;
            out.push(...await uploadAskFiles([new File([text], f.name.replace(/\.pdf$/i, ".txt"), { type: "text/plain" })], 1));
          } else if (imgRoom > 0) {
            const pages = (await pdfToImages(f)).map((b, i) => new File([b], `${f.name}-${i + 1}.jpg`, { type: "image/jpeg" }));
            const ps = await uploadAskImages(pages, imgRoom);
            newImgs.push(...ps); imgRoom -= ps.length;
          }
        } else {
          if (docFiles.length + out.length >= MAX_ASK_FILES) break;
          out.push(...await uploadAskFiles([f], 1));
        }
      }
      if (out.length) setDocFiles((xs) => [...xs, ...out].slice(0, MAX_ASK_FILES));
      if (newImgs.length) setImgs((xs) => [...xs, ...newImgs].slice(0, MAX_ASK_IMAGES));
    } catch { setUpErr("文件上传失败，请重试"); } finally { setUpBusy(false); }
  }

  async function loadSessions(active?: number | null, keepView = false) {
    const r = await api<{ sessions: Session[] }>("/api/ask/sessions");
    setSessions(r.sessions);
    if (keepView) return;
    const id = active !== undefined ? active : r.sessions[0]?.id ?? null;
    setCurrent(id);
    if (id) {
      const msgs = (await api<{ messages: Msg[] }>(`/api/ask/sessions/${id}`)).messages;
      setMessages(msgs);
      // 最后一条是提问却没回答：可能上次退出时回答还在后台跑，尝试续传
      const last = msgs.at(-1);
      if (last?.role === "user") void resume(id, undefined, last.content);
    } else setMessages([]);
  }
  // 带 ?q= 进入：先拉会话列表（不切换当前视图），再新建会话提问；否则直接打开最近的会话
  useEffect(() => {
    void loadSessions(undefined, !!initialQ).then(() => { if (initialQ && !initialAsked.current) { initialAsked.current = true; void ask(initialQ, true); } });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function newChat() {
    setCurrent(null); setMessages([]); setListOpen(false);
    if (typeof location !== "undefined") history.replaceState(null, "", location.pathname);
  }
  async function pick(id: number) {
    setListOpen(false);
    setCurrent(id);
    stick.current = true;
    const msgs = (await api<{ messages: Msg[] }>(`/api/ask/sessions/${id}`)).messages;
    setMessages(msgs);
    const last = msgs.at(-1);
    if (last?.role === "user") void resume(id, undefined, last.content);
  }
  async function removeSession(id: number) {
    await api(`/api/ask/sessions/${id}`, { method: "DELETE" });
    await loadSessions(current === id ? null : current);
  }
  // 草稿确认/取消后就地更新那条消息里的卡片状态
  function setDraftDone(id: number, status: Draft["status"]) {
    setMessages((xs) => xs.map((m) => m.drafts?.some((d) => d.id === id) ? { ...m, drafts: m.drafts.map((d) => (d.id === id ? { ...d, status } : d)) } : m));
  }
  async function ask(raw: string, fresh = false, retryMsg?: Msg) {
    // 重试：沿用它前面那条用户消息的图片/文件，而不是输入框里待发的附件
    const rIdx = retryMsg ? messages.indexOf(retryMsg) : -1;
    const retryUser = rIdx > 0 ? messages.slice(0, rIdx).reverse().find((x) => x.role === "user") : undefined;
    const sendImgs = retryMsg ? retryUser?.images ?? [] : imgs;
    const sendFiles = retryMsg ? retryUser?.files ?? [] : docFiles;
    const q = raw.trim() || (sendImgs.length ? "帮我识别图片里的健康数据" : sendFiles.length ? "帮我分析文件里的健康数据" : "");
    if (!q || busy) return;
    stick.current = true;
    setBusy(true); setInput(""); setImgs([]); setDocFiles([]); setUpErr("");
    if (typeof location !== "undefined" && location.search) history.replaceState(null, "", location.pathname);
    // 重试：沿用它所在的那条会话，不新建
    let sid = retryMsg ? current : fresh ? null : current;
    const tmp = ++tmpSeq.current;
    // 只更新本次提问创建的那条 AI 消息，避免并发加载会话时打到别的消息上
    const patchAi = patchAiOf(tmp);
    try {
      if (!sid) {
        sid = (await api<{ id: number }>("/api/ask/sessions", { method: "POST" })).id;
        setCurrent(sid);
        if (fresh) setMessages([]);
      }
      // 重试：替换那条失败的 AI 消息，不重复追加用户气泡
      const next: Msg[] = retryMsg ? messages.filter((x) => x !== retryMsg) : fresh || !current ? [] : messages;
      setMessages(retryMsg ? next : [...next, { role: "user", content: q, steps: [], refs: [], images: sendImgs, files: sendFiles }]);
      const ai: Msg = { tmp, role: "assistant", content: "", steps: [], refs: [], question: q };
      setMessages((xs) => [...xs, ai]);
      const ctrl = new AbortController();
      liveRef.current = { sid, tmp, ctrl, q };
      const res = await fetch(`/health/api/ask/sessions/${sid}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: q, ...(model ? { model } : {}), thinking, ...(sendImgs.length ? { images: sendImgs } : {}), ...(sendFiles.length ? { files: sendFiles } : {}), ...(retryMsg ? { retry: true } : {}) }), credentials: "same-origin", signal: ctrl.signal });
      // 该会话已有运行在跑（如另一标签页发起）：回滚本次未落库的提问、还原输入，接上在跑的回答
      if (res.status === 409) {
        setMessages(retryMsg ? messages : next);
        if (!retryMsg) { setInput(q); setImgs(sendImgs); setDocFiles(sendFiles); }
        setUpErr("上一条回答还在生成中，请稍候再发");
        await resume(sid);
        return;
      }
      if (!res.ok) throw new Error();
      try {
        let finished = false;
        for await (const e of readEvents(res)) {
          applyAskEvent(e, patchAi);
          if (e.event === "done" || e.event === "error") finished = true;
          if (e.event === "error") break;
        }
        // 连接被中间层正常关闭但没收到终止事件：回答可能还在后台跑，按断线续传
        if (!finished) { await resume(sid, tmp, q); return; }
      } catch {
        // 切后台/断网导致连接断开：回答仍在服务器后台跑，改走续传接口接回来
        await resume(sid, tmp, q);
        return;
      }
      const r = await api<{ sessions: Session[] }>("/api/ask/sessions");
      setSessions(r.sessions);
    } catch {
      // 请求刚发出就被中止（如立刻切后台）：运行可能已在服务器启动，同样走续传
      if (sid && liveRef.current?.tmp === tmp && liveRef.current.ctrl.signal.aborted) { await resume(sid, tmp, q); return; }
      patchAi(() => ({ error: "FAILED", content: "" }));
    } finally {
      if (liveRef.current?.tmp === tmp) liveRef.current = null;
      setBusy(false);
    }
  }

  // 续传：重放后台运行已发事件并接着直播；idle 表示运行已结束，改读数据库落库消息
  // 已有续传在跑时共享同一个 Promise，调用方 await 到的就是真实完成时机
  function resume(sid: number, tmp?: number, q = ""): Promise<void> {
    if (resumeRef.current) return resumeRef.current;
    const p = doResume(sid, tmp, q).finally(() => { resumeRef.current = null; });
    resumeRef.current = p;
    return p;
  }
  async function doResume(sid: number, tmp?: number, q = "") {
    const t = tmp ?? ++tmpSeq.current;
    const patchAi = patchAiOf(t);
    setBusy(true);
    try {
      // fails：连续无进展的断线次数；total：总重连上限，防止异常情况下无限重连
      let fails = 0, total = 0;
      while (total++ < 10) {
        const ctrl = new AbortController();
        liveRef.current = { sid, tmp: t, ctrl, q };
        let started = false;
        let progressed = false;
        try {
          const res = await fetch(`/health/api/ask/sessions/${sid}/stream`, { credentials: "same-origin", signal: ctrl.signal });
          if (!res.ok) throw new Error();
          let idle = false, terminal = false;
          for await (const e of readEvents(res)) {
            if (e.event === "idle") { idle = true; break; }
            progressed = true;
            if (!started) {
              started = true;
              // 事件从头重放：已有占位消息先清空避免与半截内容叠加；按 tmp 去重防止重试时追加重复气泡；会话已切走时不动当前视图
              if (currentRef.current === sid) {
                if (tmp !== undefined) patchAi(() => ({ content: "", reasoning: "", steps: [], refs: [], drafts: [], error: undefined, question: q }));
                else setMessages((xs) => (xs.some((m) => m.tmp === t)
                  ? xs.map((m) => (m.tmp === t ? { ...m, content: "", reasoning: "", steps: [], refs: [], drafts: [], error: undefined, question: q } : m))
                  : [...xs, { tmp: t, role: "assistant", content: "", steps: [], refs: [], question: q }]));
              }
            }
            applyAskEvent(e, patchAi);
            if (e.event === "done" || e.event === "error") terminal = true;
            if (e.event === "error") break;
          }
          if (idle) {
            const msgs = (await api<{ messages: Msg[] }>(`/api/ask/sessions/${sid}`)).messages;
            const last = msgs.at(-1);
            // 只有提问没有回答（如服务重启导致运行丢失）：给出可重试的失败气泡；会话已切走时不覆盖当前视图
            if (currentRef.current === sid) setMessages(last?.role === "user" ? [...msgs, { role: "assistant", content: "", steps: [], refs: [], error: "FAILED", question: last.content }] : msgs);
            return;
          }
          if (terminal) {
            const r = await api<{ sessions: Session[] }>("/api/ask/sessions");
            setSessions(r.sessions);
            return;
          }
          // 连接被中间层正常关闭但没收到终止事件：按断线重连
          fails = progressed ? 0 : fails + 1;
          if (fails >= 3) break;
        } catch {
          // 连接又断了（如再次切后台回来）：重连续传；本次已有进展则不计入连续失败
          fails = progressed ? 1 : fails + 1;
          if (fails >= 3) break;
        }
      }
      patchAi(() => ({ error: "FAILED", content: "" }));
    } finally {
      if (liveRef.current?.tmp === t) liveRef.current = null;
      setBusy(false);
    }
  }

  // 回到前台：连接可能已被浏览器挂起——中止旧连接触发续传；空闲时检查是否有未答完的提问
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      const live = liveRef.current;
      if (live) { live.ctrl.abort(); return; }
      const sid = currentRef.current;
      if (sid && !busyRef.current) void resume(sid);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); void ask(input); }
  // 重试：用同一个问题再问一次，不新建会话
  function retry(m: Msg) { void ask(m.question ?? "", false, current ? m : undefined); }

  const chatting = messages.length > 0;
  const SessionList = (
    <div className="group">
      {sessions.map((s) => (
        <button type="button" key={s.id} className={`sess-item${s.id === current ? " active" : ""}`} onClick={() => void pick(s.id)}>
          <span className="s-top"><span className="s-title">{s.title}</span><span className="s-time">{s.updatedAt.slice(5, 10)}</span></span>
          <span className="s-sub">{s.updatedAt}</span>
          <span className="sess-del" role="button" aria-label="删除会话" onClick={(e) => { e.stopPropagation(); void removeSession(s.id); }}>{del}</span>
        </button>
      ))}
      {!sessions.length && <div className="state-box"><div className="st-sub">还没有会话</div></div>}
    </div>
  );

  useEffect(() => { document.body.classList.toggle("chatting", chatting); return () => document.body.classList.remove("chatting"); }, [chatting]);
  useEffect(() => {
    if (!zoom) return;
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") setZoom(null); };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [zoom]);

  return (
    <Shell active="ask" title="问答" navRight={<><button type="button" className="icon-btn mobile-sess-btn" aria-label="新对话" onClick={newChat}><Icon name="plus" size={20} /></button><button type="button" className="icon-btn mobile-sess-btn" aria-label="会话列表" onClick={() => setListOpen(true)}><Icon name="ask" size={20} /></button></>} actions={<button type="button" className="btn btn-gray btn-sm" onClick={newChat}>新对话</button>}>
      <div className="wrap">
        <div className="ask-layout">
          <div className="session-panel"><div className="group"><div className="sess-head"><h2>会话列表</h2><button type="button" className="text-btn" style={{ padding: 0, fontSize: 14, fontWeight: 600 }} onClick={newChat}>+ 新对话</button></div>{SessionList}</div></div>
          <div className="stack">
            <div className="ask-bar-wrap">
              {(imgs.length > 0 || docFiles.length > 0 || upBusy || upErr) && (
                <div className="ask-imgs">
                  {imgs.map((p) => (
                    <span className="ask-img" key={p}>
                      <img src={fileUrl(p)} alt="待提问图片" />
                      <button type="button" aria-label="移除图片" onClick={() => setImgs((xs) => xs.filter((x) => x !== p))}>×</button>
                    </span>
                  ))}
                  {docFiles.map((f) => (
                    <span className="ask-file" key={f.p}>
                      <Icon name="file" size={14} /><span className="af-name">{f.name}</span>
                      <button type="button" aria-label="移除文件" onClick={() => setDocFiles((xs) => xs.filter((x) => x.p !== f.p))}>×</button>
                    </span>
                  ))}
                  {upBusy && <span className="ask-img up">上传中…</span>}
                  {upErr && <span className="ask-img-err">{upErr}</span>}
                </div>
              )}
              <form className="ask-box" onSubmit={submit}>
                <Icon name="search" />
                <input placeholder="问问健康助手…" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} />
                <button type="button" className="icon-btn ask-attach" aria-label="添加图片" disabled={busy || upBusy || imgs.length >= MAX_ASK_IMAGES} onClick={openPicker}><Icon name="camera" size={20} /></button>
                <button type="button" className="icon-btn ask-attach" aria-label="添加文件" disabled={busy || upBusy || docFiles.length >= MAX_ASK_FILES} onClick={() => fileRef.current?.click()}><Icon name="file" size={20} /></button>
                <input ref={fileRef} type="file" accept={ASK_FILE_ACCEPT} multiple className="hidden" onChange={(e) => { if (e.target.files?.length) void addFiles(e.target.files); e.target.value = ""; }} />
                <VoiceButton onText={(t) => setInput((s) => (s ? `${s}，${t}` : t))} />
                <button type="submit" className="btn btn-fill" disabled={busy || upBusy || (!input.trim() && !imgs.length && !docFiles.length)}>发送</button>
              </form>
              <div className="ask-controls">
                <ModelPicker purpose="text" value={model} onChange={setModel} />
                <ThinkingPicker value={thinking} onChange={setThinking} />
              </div>
            </div>
            {!chatting ? (
              <section className="group empty-ask">
                <div className="empty-illus"><img src="/health/illus/ask.svg" alt="健康问答插画" /></div>
                <div><h2>结合你的健康数据回答</h2></div>
                <div className="empty-hot"><div className="hot-label">常问问题</div><div className="hot-q hot-q-grid">{HOT.map((q) => <button type="button" key={q} onClick={() => void ask(q)}>{q}</button>)}</div></div>
              </section>
            ) : (
              <div className="chat-stream">
                {messages.map((m, i) => m.role === "user" ? (
                  <div className="msg-user" key={i}>
                    {!!m.images?.length && <div className="msg-imgs">{m.images.map((p) => <button type="button" key={p} aria-label="查看大图" onClick={() => setZoom(fileUrl(p))}><img src={fileUrl(p)} alt="提问图片" /></button>)}</div>}
                    {!!m.files?.length && <div className="msg-files">{m.files.map((f) => <span className="msg-file" key={f.p}><Icon name="file" size={14} /><span className="mf-name">{f.name}</span></span>)}</div>}
                    <div className="bubble">{m.content}</div>
                  </div>
                ) : (
                  <article className="msg-ai" key={i}>
                    {m.steps.length > 0 && <div className="tool-step">{toolIcon}<span>查看了：{m.steps.join("、")}</span></div>}
                    {m.reasoning && (
                      <details className="think-box">
                        <summary>{busy && i === messages.length - 1 && !m.content ? "思考中…" : "思考过程"}</summary>
                        <div className="think-body">{m.reasoning}</div>
                      </details>
                    )}
                    {"error" in m ? (
                      <div className="ai-body">{m.error === "GLOBAL_BUDGET_EXCEEDED" ? "今日 AI 额度已用完" : "没有答完"}<button type="button" className="text-btn" style={{ marginLeft: 12 }} onClick={() => retry(m)}>重试</button></div>
                    ) : (
                      <>
                        <div className="ai-body md"><Markdown remarkPlugins={[remarkGfm]}>{m.content}</Markdown>{busy && i === messages.length - 1 && <span className="ai-cursor" />}</div>
                        {m.drafts?.map((d) => <DraftCard key={d.id} draft={d} onDone={(s) => setDraftDone(d.id, s)} />)}
                        {!!m.opts?.length && (
                          <div className={`q-opts${messages[i + 1] ? " answered" : ""}`}>
                            {m.opts.map((o) => (
                              <button type="button" key={o} className={`q-opt${messages[i + 1]?.content === o ? " on" : ""}`} disabled={!!messages[i + 1] || busy} onClick={() => void ask(o)}>{o}</button>
                            ))}
                          </div>
                        )}
                        {m.refs.length > 0 && <div className="ref-foot"><span className="ref-k">依据</span>{m.refs.map((r) => <Link className="ref-link" key={r.href} href={r.href.replace(/^\/health(?=\/)/, "")}>{r.label}{arrow}</Link>)}</div>}
                      </>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <Sheet open={listOpen} onClose={() => setListOpen(false)} title="会话列表" left={<button className="text-btn" onClick={newChat}>新对话</button>} right={<button className="text-btn" onClick={() => setListOpen(false)}>关闭</button>}>
        {SessionList}
      </Sheet>
      {pickerEl}
      {zoom && <div className="img-zoom" role="dialog" aria-modal="true" aria-label="查看大图" onClick={() => setZoom(null)}><img src={zoom} alt="大图" /></div>}
    </Shell>
  );
}
