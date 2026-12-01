import { describe, expect, it } from "vitest";
import { downsample, encodeWav } from "@/lib/client/wav";

describe("16 kHz WAV", () => {
  it("downsample：48000 → 16000 按区间取平均，长度为 1/3", () => {
    // 三个一组：[0, 0.3, 0.6] → 0.3；[1, 1, 1] → 1；[-1, 0, 1] → 0
    const input = new Float32Array([0, 0.3, 0.6, 1, 1, 1, -1, 0, 1]);
    expect(downsample(input, 48000)).toEqual(new Float32Array([0.3, 1, 0]));
    expect(downsample(new Float32Array(48000), 48000)).toHaveLength(16000);
  });

  it("encodeWav：44 字节头 + 16 位小端 PCM，类型 audio/wav", async () => {
    const blob = encodeWav(new Float32Array([0, 1, -1, 0.5]));
    expect(blob.type).toBe("audio/wav");
    const buf = new Uint8Array(await blob.arrayBuffer());
    expect(buf).toHaveLength(44 + 8);
    const dv = new DataView(buf.buffer);
    expect(String.fromCharCode(...buf.subarray(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...buf.subarray(8, 12))).toBe("WAVE");
    expect(dv.getUint32(4, true)).toBe(36 + 8);
    expect(dv.getUint16(20, true)).toBe(1);        // PCM
    expect(dv.getUint16(22, true)).toBe(1);        // 单声道
    expect(dv.getUint32(24, true)).toBe(16000);    // 采样率
    expect(dv.getUint16(34, true)).toBe(16);       // 位深
    const pcm = new Int16Array(buf.buffer, 44);
    expect([...pcm]).toEqual([0, 32767, -32767, 16384]);
  });
});
