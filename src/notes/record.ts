import { notes } from "../db/schema";

export type NoteRecord = {
  id: string;
  teamId: string;
  authorId: string;
  title: string;
  body: string;
  createdAt: Date;
  updatedAt: Date;
};

export const noteColumns = {
  id: notes.id,
  teamId: notes.teamId,
  authorId: notes.authorId,
  title: notes.title,
  body: notes.body,
  createdAt: notes.createdAt,
  updatedAt: notes.updatedAt,
};
