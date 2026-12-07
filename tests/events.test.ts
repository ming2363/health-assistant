import { afterEach, describe, expect, it } from "vitest";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { POST } from "@/app/api/events/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
let close: () => Promise<void>;
afterEach(() => close());

const req = (cookie: string | null, body: unknown) =>
  new Request("http://x/health/api/events", { method: "POST", headers: { ...(cookie ? { cookie } : {}), "content-type": "application/json" }, body: JSON.stringify(body) });
const EV = { events: [{ name: "click", path: "/health/ask", label: "发送" }] };

describe("埋点转发", () => {
  it("登录用户带身份转发到百宝箱", async () => {
    const f = await startFakeToolbox({ users: { tok: ME } });
    close = f.close;
    const r = await POST(req("tb_session=tok", EV));
    expect(r.status).toBe(204);
    const call = f.calls.find((c) => c.path === "/api/internal/events")!;
    expect(call.body).toMatchObject({ userId: 7, events: EV.events });
  });

  it("未登录匿名转发；非法报文不转发", async () => {
    const f = await startFakeToolbox({ users: {} });
    close = f.close;
    expect((await POST(req(null, EV))).status).toBe(204);
    expect((await POST(req(null, { nope: 1 }))).status).toBe(204);
    const calls = f.calls.filter((c) => c.path === "/api/internal/events");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.userId).toBeNull();
  });
});
