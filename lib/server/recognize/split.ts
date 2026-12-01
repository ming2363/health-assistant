export const MARK = "<<<JSON>>>";
const JSON_HEAD = '{"items"';
const HEADS = [MARK, JSON_HEAD];

// 扣住末尾可能是标记前缀的部分（如 <<<JS），等下一块再判断
const holdLen = (buf: string) => Math.max(0, ...HEADS.map((h) => { for (let k = Math.min(h.length - 1, buf.length); k > 0; k--) if (buf.slice(-k) === h.slice(0, k)) return k; return 0; }));

// 逐块喂入模型输出：标记之前的文字作为观察文字实时吐出，标记之后的累积为 JSON 文本
export function createSplitter() {
  let buf = "", thought = "", json = "", inJson = false;
  // headLen：从 JSON 文本里去掉的长度（标记本身去掉；直接写 JSON 时保留 {"items"）
  const cut = (i: number, headLen: number) => { thought += buf.slice(0, i); json += buf.slice(i + headLen); buf = ""; inJson = true; };
  return {
    push(chunk: string): string {
      buf += chunk;
      if (inJson) { json += buf; buf = ""; return ""; }
      for (const h of HEADS) {
        const i = buf.indexOf(h);
        if (i >= 0) { const out = buf.slice(0, i); cut(i, h === MARK ? h.length : 0); return out; }
      }
      const keep = holdLen(buf);
      const out = buf.slice(0, buf.length - keep);
      thought += out;
      buf = buf.slice(buf.length - keep);
      return out;
    },
    // 收尾：把扣住的文字吐出；返回完整观察文字和 JSON 文本
    end(): { thought: string; json: string } {
      if (!inJson) { thought += buf; buf = ""; }
      return { thought, json };
    },
  };
}
