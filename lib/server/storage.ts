import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "./env";
import { HttpError } from "./errors";

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const TYPE: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function saveImage(userId: number, file: Blob): Promise<string> {
  const ext = EXT[file.type];
  if (!ext || file.size === 0 || file.size > MAX_IMAGE_BYTES) throw new HttpError(400, "BAD_IMAGE");
  const now = new Date();
  const rel = `${userId}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${crypto.randomUUID()}.${ext}`;
  const abs = path.resolve(env().UPLOAD_DIR, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, Buffer.from(await file.arrayBuffer()));
  return rel;
}

export async function readImage(userId: number, rel: string): Promise<{ data: Buffer; type: string } | null> {
  const parts = rel.split("/");
  if (parts[0] !== String(userId) || parts.some((p) => p === ".." || p === "")) return null;
  const type = TYPE[rel.split(".").pop() ?? ""];
  if (!type) return null;
  try {
    return { data: await fs.readFile(path.resolve(env().UPLOAD_DIR, rel)), type };
  } catch {
    return null;
  }
}

export async function imageDataUrl(userId: number, rel: string): Promise<string> {
  const img = await readImage(userId, rel);
  if (!img) throw new HttpError(404, "NOT_FOUND");
  return `data:${img.type};base64,${img.data.toString("base64")}`;
}
