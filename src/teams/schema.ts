import { z } from "zod";

export const createTeamSchema = z.object({
  name: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(80)),
});

export const uuidSchema = z.string().uuid();

export const teamIdSchema = uuidSchema;

export const memberEmailSchema = z.object({
  email: z
    .string()
    .transform((value) => value.trim().toLowerCase())
    .pipe(z.string().min(1)),
});
