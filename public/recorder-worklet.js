// 录音 Worklet：把每块输入缓存在 port 里，主线程按需取走
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = [];
    this.port.onmessage = (e) => {
      if (e.data === "pull") {
        const flat = this.buf.length ? this.flatten(this.buf) : new Float32Array(0);
        this.port.postMessage(flat, [flat.buffer]);
        this.buf = [];
      }
    };
  }
  flatten(list) {
    const n = list.reduce((s, a) => s + a.length, 0);
    const out = new Float32Array(n);
    let o = 0;
    for (const a of list) { out.set(a, o); o += a.length; }
    return out;
  }
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (ch && ch.length) this.buf.push(ch.slice());
    return true;
  }
}
registerProcessor("recorder-processor", RecorderProcessor);
