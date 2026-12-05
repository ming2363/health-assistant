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
        reasoning: typeof d.reasoning_content === "string" ? d.reasoning_content : typeof d.reasoning === "string" ? d.reasoning : undefined,
        toolCalls: d.tool_calls?.map((t: any) => ({ index: t.index, id: t.id, name: t.function?.name, arguments: t.function?.arguments })),
      };
    }
  }
}
