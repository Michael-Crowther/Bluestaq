import type { AppDatabase } from "../db/client";
import { notes } from "../db/schema";
import { errorBody } from "../http/error";
import { membershipFor } from "../teams/access";
import { noteColumns, type NoteRecord } from "./record";
import { noteSchema } from "./schema";

const notFound = errorBody("NOT_FOUND", "Not found.");

type CreateResult =
  | { status: 201; body: { note: NoteRecord } }
  | { status: 400; body: ReturnType<typeof errorBody> }
  | { status: 404; body: ReturnType<typeof errorBody> };

export async function createNote(
  db: AppDatabase,
  userId: string,
  teamId: string,
  payload: unknown,
): Promise<CreateResult> {
  const membership = await membershipFor(db, userId, teamId);
  if (!membership) {
    return { status: 404, body: notFound };
  }

  const parsed = noteSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      status: 400,
      body: errorBody("VALIDATION", parsed.error.issues[0]?.message ?? "Enter a title and a body."),
    };
  }

  const [note] = await db
    .insert(notes)
    .values({
      teamId,
      authorId: userId,
      title: parsed.data.title,
      body: parsed.data.body,
    })
    .returning(noteColumns);
  if (!note) {
    throw new Error("Create note did not return a note");
  }
  return { status: 201, body: { note } };
}
