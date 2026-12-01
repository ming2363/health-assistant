import { afterEach, describe, expect, it } from "vitest";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { POST } from "@/app/api/asr/route";

let close: () => Promise<void>;
afterEach(() => close());

describe("语音转文字", () => {
  it("带上用户 id 转发给百宝箱", async () => {
    const f = await startFakeToolbox({ users: { t: { userId: 7, username: "zm", nickname: "张明", role: "user" } }, asr: () => "一碗小米粥，一个煮鸡蛋" });
    close = f.close;
    const form = new FormData();
    form.set("file", new Blob([Buffer.from("webm")], { type: "audio/webm" }), "voice.webm");
    const res = await POST(new Request("http://x", { method: "POST", headers: { cookie: "tb_session=t" }, body: form }));
    expect(await res.json()).toEqual({ text: "一碗小米粥，一个煮鸡蛋" });
    expect(f.calls.some((c) => c.path === "/api/internal/ai/asr")).toBe(true);
  });
});
