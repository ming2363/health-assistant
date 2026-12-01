// 模型偶尔仍会输出 Markdown，前端显示前去掉标记，保留换行
export function plainText(s: string): string {
  return s
    .replace(/\*\*|__/g, "")
    .replace(/(\*|_)([^*_]+)\1/g, "$2")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "");
}
