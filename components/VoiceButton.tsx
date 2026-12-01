"use client";
import { useRef, useState } from "react";
import { downsample, encodeWav } from "@/lib/client/wav";

const MAX_MS = 60_000;

// 按住说话：松开后把录音转成 16 kHz WAV 上传，转成文字回填；失败时按钮短暂显示原因
export function VoiceButton({ onText }: { onText: (t: string) => void }) {
  const [state, setState] = useState<"idle" | "rec" | "busy">("idle");
  const [hint, setHint] = useState("");
  const ctxRef = useRef<AudioContext | null>(null);
  const nodeRef = useRef<AudioNode | null>(null);
  const pullRef = useRef<(() => Promise<void>) | null>(null);
  const srcRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunks = useRef<Float32Array[]>([]);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 授权期间已松手：拿到权限后立即停止并丢弃
  const released = useRef(false);
  // 是否正在录音：stop / finish 读这个值，不读渲染闭包里的 state（定时器触发时 state 还是 idle）
  const recording = useRef(false);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showHint(text: string) {
    setHint(text);
    setState("idle");
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHint(""), 2000);
  }

  function teardown() {
    recording.current = false;
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    pullRef.current = null;
    nodeRef.current?.disconnect();
    nodeRef.current = null;
    srcRef.current?.disconnect();
    srcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  async function start() {
    if (state !== "idle") return;
    released.current = false;
    // iOS 只允许在用户操作中启动 AudioContext，所以在这里同步创建
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const actx = ctxRef.current ?? new Ctor();
    ctxRef.current = actx;
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { showHint("没听清"); return; }
    if (released.current) { stream.getTracks().forEach((t) => t.stop()); return; }
    streamRef.current = stream;
    if (actx.state === "suspended") await actx.resume().catch(() => {});
    const src = actx.createMediaStreamSource(stream);
    srcRef.current = src;
    chunks.current = [];
    if (actx.audioWorklet) {
      try {
        await actx.audioWorklet.addModule("/health/recorder-worklet.js");
        const node = new AudioWorkletNode(actx, "recorder-processor");
        // Safari 只驱动接到 destination 的节点；处理器不写输出，等于静音
        node.connect(actx.destination);
        nodeRef.current = node;
        // 结束时从 Worklet 拉取全部缓存
        pullRef.current = () => new Promise<void>((resolve) => {
          node.port.onmessage = (e) => { chunks.current.push(e.data as Float32Array); resolve(); };
          node.port.postMessage("pull");
        });
      } catch {
        // Worklet 加载失败时退回 ScriptProcessorNode
        const proc = actx.createScriptProcessor(4096, 1, 1);
        proc.onaudioprocess = (e) => chunks.current.push(e.inputBuffer.getChannelData(0).slice());
        proc.connect(actx.destination);
        nodeRef.current = proc;
        pullRef.current = null;
      }
    } else {
      const proc = actx.createScriptProcessor(4096, 1, 1);
      proc.onaudioprocess = (e) => chunks.current.push(e.inputBuffer.getChannelData(0).slice());
      proc.connect(actx.destination);
      nodeRef.current = proc;
      pullRef.current = null;
    }
    src.connect(nodeRef.current);
    // 授权或加载 Worklet 期间已松手：直接丢弃
    if (released.current) { teardown(); return; }
    recording.current = true;
    stopTimer.current = setTimeout(() => { released.current = true; stop(); }, MAX_MS);
    setState("rec");
  }

  async function finish() {
    if (!recording.current) return;
    // 先标记结束再等数据：触屏松手会连发 pointerup 和 pointerleave，避免第二次也进来
    recording.current = false;
    const rate = ctxRef.current?.sampleRate ?? 48000;
    if (pullRef.current) await pullRef.current();
    const all = chunks.current;
    teardown();
    if (!all.length) { setState("idle"); return; }
    setState("busy");
    const merged = new Float32Array(all.reduce((n, a) => n + a.length, 0));
    let o = 0;
    for (const a of all) { merged.set(a, o); o += a.length; }
    const form = new FormData();
    form.set("file", encodeWav(downsample(merged, rate)), "voice.wav");
    const res = await fetch("/health/api/asr", { method: "POST", body: form }).catch(() => null);
    if (res?.status === 429) return showHint("今日 AI 额度已用完");
    const text = res?.ok ? String((await res.json().catch(() => ({}))).text ?? "").trim() : "";
    if (!text) return showHint("没听清");
    setState("idle");
    onText(text);
  }
  function stop() {
    released.current = true;
    if (!recording.current) return;
    void finish();
  }

  return (
    <button type="button" className="voice-trigger btn btn-gray btn-sm" style={{ touchAction: "none" }} onPointerDown={() => void start()} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop} disabled={state === "busy"}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>
      <span>{hint || (state === "rec" ? "松开结束" : state === "busy" ? "识别中" : "按住说话")}</span>
    </button>
  );
}
