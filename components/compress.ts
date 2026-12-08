export function fitSize(w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

// 长截图：只按宽度缩放，高度不限
export function fitWidth(w: number, h: number, maxWidth: number) {
  const k = Math.min(1, maxWidth / w);
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

// 8 段能覆盖的最大高度：每段 2400，相邻重叠 80
export const MAX_SLICE_HEIGHT = 8 * (2400 - 80) + 80;

// 长截图的目标尺寸：先按宽度缩放，高度超过 8 段上限时再等比缩小，保证全图都能切进 8 段
export function fitLongImage(w: number, h: number, maxWidth: number) {
  const base = fitWidth(w, h, maxWidth);
  if (base.height <= MAX_SLICE_HEIGHT) return base;
  const k = MAX_SLICE_HEIGHT / base.height;
  return { width: Math.round(base.width * k), height: MAX_SLICE_HEIGHT };
}

// 纵向切段：每段不超过 maxH，相邻重叠 overlap；最后一段不足 overlap 时并入前一段（最多超出 overlap）
export function sliceSegments(width: number, height: number, maxH = 2400, overlap = 80, maxSegments = 8) {
  const segs: Array<{ y: number; height: number }> = [];
  for (let y = 0; y < height && segs.length < maxSegments; y += maxH - overlap) {
    let h = Math.min(maxH, height - y);
    if (height - y - h < overlap) h = height - y;
    segs.push({ y, height: h });
    if (y + h >= height) break;
  }
  return segs;
}

// 按宽度压缩后切成多段 JPEG；单段超过 3MB 时降低质量重试一次
export async function compressByWidth(file: File, maxWidth = 1080, quality = 0.85): Promise<Blob[]> {
  const bmp = await createImageBitmap(file);
  const { width, height } = fitLongImage(bmp.width, bmp.height, maxWidth);
  const k = bmp.width / width;
  const toBlob = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("压缩失败"))), "image/jpeg", q));
  const out: Blob[] = [];
  // 每段直接从原图取对应区域画，不画全高的中间画布（iOS Safari 画布面积有上限）
  for (const seg of sliceSegments(width, height)) {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = seg.height;
    c.getContext("2d")!.drawImage(bmp, 0, Math.round(seg.y * k), bmp.width, Math.round(seg.height * k), 0, 0, width, seg.height);
    let blob = await toBlob(c, quality);
    if (blob.size > 3 * 1024 * 1024) blob = await toBlob(c, 0.6);
    out.push(blob);
  }
  return out;
}

// 前端压缩：最长边 1280、JPEG 0.8，减少上传体积与模型 Token
export async function compressImage(file: File, max = 1280, quality = 0.8): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const { width, height } = fitSize(bmp.width, bmp.height, max);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("压缩失败"))), "image/jpeg", quality));
}

// 问答附图上传：压缩后传 /api/ask/images，返回服务端路径（首页提问框与问答页共用）
export async function uploadAskImages(files: File[], room: number): Promise<string[]> {
  const list = files.filter((f) => f.type.startsWith("image/")).slice(0, room);
  if (!list.length) return [];
  const fd = new FormData();
  for (const f of list) fd.append("image", await compressImage(f), "ask.jpg");
  const res = await fetch("/health/api/ask/images", { method: "POST", body: fd, credentials: "same-origin" });
  if (!res.ok) throw new Error("上传失败");
  return ((await res.json()) as { paths: string[] }).paths;
}

// 问答附件上传：原样传 /api/ask/files，返回服务端路径与文件名
export async function uploadAskFiles(files: File[], room: number): Promise<Array<{ p: string; name: string }>> {
  const list = files.slice(0, room);
  if (!list.length) return [];
  const fd = new FormData();
  for (const f of list) fd.append("file", f, f.name);
  const res = await fetch("/health/api/ask/files", { method: "POST", body: fd, credentials: "same-origin" });
  if (!res.ok) throw new Error("上传失败");
  return ((await res.json()) as { files: Array<{ p: string; name: string }> }).files;
}
