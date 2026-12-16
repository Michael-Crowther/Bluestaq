import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { notes } from "../db/schema";
import { errorBody } from "../http/error";
import { findNote } from "./find";
import { noteColumns, type NoteRecord } from "./record";
import { notePatchSchema } from "./schema";

const notFound = errorBody("NOT_FOUND", "Not found.");

type UpdateResult =
  | { status: 200; body: { note: NoteRecord } }
  | { status: 400; body: ReturnType<typeof errorBody> }
  | { status: 404; body: ReturnType<typeof errorBody> }
  | { status: 409; body: ReturnType<typeof errorBody> & { note: NoteRecord } };

export async function updateNote(
  db: AppDatabase,
  userId: string,
  teamId: string,
  noteId: string,
  payload: unknown,
  now: Date,
): Promise<UpdateResult> {
  const current = await findNote(db, userId, teamId, noteId);
  if (!current) {
    return { status: 404, body: notFound };
  }

  const parsed = notePatchSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: errorBody("VALIDATION", parsed.error.issues[0]?.message ?? "Enter a title or a body."),
    };
  }

  const sentAt = new Date(parsed.data.updatedAt);
  if (sentAt.getTime() !== current.updatedAt.getTime()) {
    return {
      status: 409,
      body: {
        ...errorBody("CONFLICT", "This note was updated. Reload it and try again."),
        note: current,
      },
    };
  }

  const [note] = await db
    .update(notes)
    .set({
      title: parsed.data.title ?? current.title,
      body: parsed.data.body ?? current.body,
      updatedAt: new Date(Math.max(now.getTime(), current.updatedAt.getTime() + 1)),
    })
    .where(and(eq(notes.id, noteId), eq(notes.teamId, teamId)))
    .returning(noteColumns);
  if (!note) {
    throw new Error("Update note did not return a note");
  }
  return { status: 200, body: { note } };
}
