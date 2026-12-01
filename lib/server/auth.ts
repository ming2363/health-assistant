import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { HttpError } from "./errors";
import { verifyToken, type Me } from "./toolbox";

function readToken(req: Request): string | null {
  const m = /(?:^|;\s*)tb_session=([^;]+)/.exec(req.headers.get("cookie") ?? "");
  return m ? decodeURIComponent(m[1]!) : null;
}

export async function requireUser(req: Request): Promise<Me> {
  const token = readToken(req);
  const me = token ? await verifyToken(token) : null;
  if (!me) throw new HttpError(401, "UNAUTHORIZED");
  return me;
}

// 页面用：未登录跳百宝箱登录页（绝对地址，避免被 basePath 加上 /health 前缀）
export async function pageUser(currentPath: string): Promise<Me> {
  const token = (await cookies()).get("tb_session")?.value;
  const me = token ? await verifyToken(token) : null;
  if (me) return me;
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "http";
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  redirect(`${proto}://${host}/login?redirect=${encodeURIComponent(`/health${currentPath}`)}`);
}
