import fs from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { readImage, saveImage } from "@/lib/server/storage";

afterAll(() => fs.rm("./data/test-uploads", { recursive: true, force: true }));
const jpg = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });

describe("图片存储", () => {
  it("按用户分目录保存，只有本人能读", async () => {
    const p = await saveImage(7, jpg());
    expect(p).toMatch(/^7\/\d{4}\/\d{2}\/[0-9a-f-]+\.jpg$/);
    expect((await readImage(7, p))?.type).toBe("image/jpeg");
    expect(await readImage(8, p)).toBeNull();
    expect(await readImage(7, "7/../8/x.jpg")).toBeNull();
  });

  it("拒绝非图片与超大文件", async () => {
    await expect(saveImage(7, new Blob(["x"], { type: "text/plain" }))).rejects.toMatchObject({ code: "BAD_IMAGE" });
    await expect(saveImage(7, new Blob([Buffer.alloc(3 * 1024 * 1024 + 1)], { type: "image/jpeg" }))).rejects.toMatchObject({ code: "BAD_IMAGE" });
  });
});
