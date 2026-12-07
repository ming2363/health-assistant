import { verifyToken, reportEvents } from "@/lib/server/toolbox";

// 客户端埋点：解析会话后转发百宝箱统一落库；报文合法性由百宝箱校验
export async function POST(req: Request) {
  const m = /(?:^|;\s*)tb_session=([^;]+)/.exec(req.headers.get("cookie") ?? "");
  const me = m ? await verifyToken(decodeURIComponent(m[1]!)) : null;
  const body = await req.json().catch(() => null);
  if (body && Array.isArray(body.events)) await reportEvents(me?.userId ?? null, body.events.slice(0, 50));
  return new Response(null, { status: 204 });
}
