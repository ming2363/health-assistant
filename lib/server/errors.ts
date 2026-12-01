// 业务错误：带 HTTP 状态码与错误码，统一转 JSON 响应
export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export function json(data: unknown, init: ResponseInit = {}): Response {
  return Response.json(data, init);
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return json({ code: e.code, message: e.message }, { status: e.status });
  console.error("未处理异常", e);
  return json({ code: "INTERNAL" }, { status: 500 });
}
