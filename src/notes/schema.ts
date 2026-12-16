import { z } from "zod";

export const noteSchema = z.object({
  title: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(200)),
  body: z.string().max(50_000),
});
