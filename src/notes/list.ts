import { desc, eq } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { notes } from "../db/schema";
import { errorBody } from "../http/error";
import { membershipFor } from "../teams/access";
import { noteColumns, type NoteRecord } from "./record";

const notFound = errorBody("NOT_FOUND", "Not found.");

type ListResult =
  | { status: 200; body: { notes: NoteRecord[] } }
  | { status: 404; body: ReturnType<typeof errorBody> };

export async function listNotes(db: AppDatabase, userId: string, teamId: string): Promise<ListResult> {
  const membership = await membershipFor(db, userId, teamId);
  if (!membership) {
    return { status: 404, body: notFound };
  }

  const rows = await db
    .select(noteColumns)
    .from(notes)
    .where(eq(notes.teamId, teamId))
    .orderBy(desc(notes.updatedAt), desc(notes.id));
  return { status: 200, body: { notes: rows } };
}
