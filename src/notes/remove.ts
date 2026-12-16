import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { notes } from "../db/schema";
import { errorBody } from "../http/error";
import { findNote } from "./find";

const notFound = errorBody("NOT_FOUND", "Not found.");

export async function deleteNote(
  db: AppDatabase,
  userId: string,
  teamId: string,
  noteId: string,
): Promise<{ status: 204 } | { status: 404; body: typeof notFound }> {
  const current = await findNote(db, userId, teamId, noteId);
  if (!current) {
    return { status: 404, body: notFound };
  }

  await db.delete(notes).where(and(eq(notes.id, noteId), eq(notes.teamId, teamId)));
  return { status: 204 };
}
