import type { ResultSetHeader } from "mysql2";
import { database } from "../db";
import { draftsByMessage } from "../ask/drafts";

type Ref = { label: string; href: string };
export type MsgFile = { p: string; name: string };
const parse = <T>(v: unknown, d: T): T => (v == null ? d : typeof v === "string" ? JSON.parse(v) : (v as T));

export async function createSession(userId: number, title: string): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO chat_sessions (user_id, title) VALUES (?, ?)", [userId, title]);
  return r.insertId;
}

export async function listSessions(userId: number) {
  const [rows] = await database().query<any[]>("SELECT id, title, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i') AS at FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 50", [userId]);
  return rows.map((r) => ({ id: r.id as number, title: r.title as string, updatedAt: r.at as string }));
}

export async function ownsSession(userId: number, id: number) {
  const [rows] = await database().query<any[]>("SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?", [id, userId]);
  return rows.length > 0;
}

export async function getMessages(userId: number, sessionId: number) {
  if (!(await ownsSession(userId, sessionId))) return null;
  const [rows] = await database().query<any[]>("SELECT id, role, content, steps, data_refs, q_opts, images, files FROM chat_messages WHERE session_id = ? ORDER BY id", [sessionId]);
  const drafts = await draftsByMessage(rows.map((r) => r.id));
  return rows.map((r) => ({ id: r.id as number, role: r.role as "user" | "assistant", content: r.content as string, steps: parse<string[]>(r.steps, []), refs: parse<Ref[]>(r.data_refs, []), opts: parse<string[] | null>(r.q_opts, null), images: parse<string[] | null>(r.images, null), files: parse<MsgFile[] | null>(r.files, null), drafts: drafts.get(r.id) ?? [] }));
}

export async function addMessage(sessionId: number, role: "user" | "assistant", content: string, steps: string[] = [], refs: Ref[] = [], qopts: string[] | null = null, images: string[] | null = null, files: MsgFile[] | null = null): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO chat_messages (session_id, role, content, steps, data_refs, q_opts, images, files) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [sessionId, role, content, JSON.stringify(steps), JSON.stringify(refs), qopts ? JSON.stringify(qopts) : null, images ? JSON.stringify(images) : null, files ? JSON.stringify(files) : null]);
  await database().query("UPDATE chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [sessionId]);
  return r.insertId;
}

export async function renameIfDefault(sessionId: number, title: string) {
  await database().query("UPDATE chat_sessions SET title = ? WHERE id = ? AND title = '新的对话'", [title.slice(0, 20), sessionId]);
}

export async function deleteSession(userId: number, id: number) {
  if (!(await ownsSession(userId, id))) return;
  await database().query("DELETE FROM ask_drafts WHERE session_id = ?", [id]);
  await database().query("DELETE FROM chat_messages WHERE session_id = ?", [id]);
  await database().query("DELETE FROM chat_sessions WHERE id = ?", [id]);
}

export async function historyForModel(sessionId: number, limit = 10) {
  const [rows] = await database().query<any[]>("SELECT role, content FROM chat_messages WHERE session_id = ? ORDER BY id DESC LIMIT ?", [sessionId, limit]);
  return rows.reverse().map((r) => ({ role: r.role, content: r.content }));
}

export async function getSessionSummary(sessionId: number): Promise<{ summary: string | null; upto: number }> {
  const [rows] = await database().query<any[]>("SELECT summary, summary_upto FROM chat_sessions WHERE id = ?", [sessionId]);
  return { summary: rows[0]?.summary ?? null, upto: Number(rows[0]?.summary_upto ?? 0) };
}

export async function saveSessionSummary(sessionId: number, summary: string, upto: number) {
  await database().query("UPDATE chat_sessions SET summary = ?, summary_upto = ? WHERE id = ?", [summary, upto, sessionId]);
}

// 已滑出逐字窗口（最近 keep 条）且尚未摘要过的消息
export async function messagesForSummary(sessionId: number, upto: number, keep: number) {
  const [rows] = await database().query<any[]>(
    "SELECT id, role, content FROM chat_messages WHERE session_id = ? AND id > ? AND id <= COALESCE((SELECT id FROM chat_messages WHERE session_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?), 0) ORDER BY id",
    [sessionId, upto, sessionId, keep],
  );
  return rows as Array<{ id: number; role: "user" | "assistant"; content: string }>;
}
