import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { notes } from "../db/schema";
import { membershipFor } from "../teams/access";
import { uuidSchema } from "../teams/schema";
import { noteColumns, type NoteRecord } from "./record";

export async function findNote(
  db: AppDatabase,
  userId: string,
  teamId: string,
  noteId: string,
): Promise<NoteRecord | null> {
  const membership = await membershipFor(db, userId, teamId);
  if (!membership || !uuidSchema.safeParse(noteId).success) {
    return null;
  }

  const [note] = await db
    .select(noteColumns)
    .from(notes)
    .where(and(eq(notes.id, noteId), eq(notes.teamId, teamId)))
    .limit(1);
  return note ?? null;
}
