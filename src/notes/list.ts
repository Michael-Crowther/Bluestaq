import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { notes } from "../db/schema";
import { errorBody } from "../http/error";
import { membershipFor } from "../teams/access";
import { noteColumns, type NoteRecord } from "./record";
import { noteListSchema } from "./schema";

const notFound = errorBody("NOT_FOUND", "Not found.");

type ListResult =
  | { status: 200; body: { notes: NoteRecord[] } }
  | { status: 400; body: ReturnType<typeof errorBody> }
  | { status: 404; body: ReturnType<typeof errorBody> };

export async function listNotes(
  db: AppDatabase,
  userId: string,
  teamId: string,
  query: { limit?: string; q?: string } = {},
): Promise<ListResult> {
  const membership = await membershipFor(db, userId, teamId);
  if (!membership) {
    return { status: 404, body: notFound };
  }

  const parsed = noteListSchema.safeParse({
    ...(query.limit !== undefined ? { limit: query.limit } : {}),
    ...(query.q !== undefined ? { q: query.q } : {}),
  });
  if (!parsed.success) {
    return {
      status: 400,
      body: errorBody("VALIDATION", parsed.error.issues[0]?.message ?? "Check the list query."),
    };
  }

  const filters = [eq(notes.teamId, teamId)];
  const title = titleSearch(parsed.data.q);
  if (title) {
    filters.push(title);
  }

  const rows = await db
    .select(noteColumns)
    .from(notes)
    .where(and(...filters))
    .orderBy(desc(notes.updatedAt), desc(notes.id))
    .limit(parsed.data.limit);
  return { status: 200, body: { notes: rows } };
}

function titleSearch(q: string | undefined): SQL | undefined {
  if (!q) {
    return undefined;
  }
  const pattern = `%${q.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
  return sql`${notes.title} ILIKE ${pattern} ESCAPE '\\'`;
}
