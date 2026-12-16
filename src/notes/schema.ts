import { z } from "zod";

const title = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1).max(200));

const body = z.string().max(50_000);

export const noteSchema = z.object({
  title,
  body,
});

export const notePatchSchema = z
  .object({
    title: title.optional(),
    body: body.optional(),
    updatedAt: z.string().datetime(),
  })
  .refine((value) => value.title !== undefined || value.body !== undefined, {
    message: "Enter a title or a body.",
  });
