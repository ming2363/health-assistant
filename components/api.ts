export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/health${path}`, { credentials: "same-origin", ...init });
  if (res.status === 401) {
    location.href = `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;
    throw { status: 401, code: "UNAUTHORIZED" };
  }
  if (!res.ok) { const body = await res.json().catch(() => ({})); throw { status: res.status, code: body.code ?? "FAILED", ...body }; }
  if (res.status === 204) return undefined as T;
  return res.json();
}
