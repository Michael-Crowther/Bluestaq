import { z } from "zod";

export const createTeamSchema = z.object({
  name: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(80)),
});

export const teamIdSchema = z.string().uuid();
