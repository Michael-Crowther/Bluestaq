import { z } from "zod";

export const signupSchema = z.object({
  email: z
    .string()
    .transform((value) => value.trim().toLowerCase())
    .pipe(z.string().email()),
  password: z.string().min(8),
  name: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(80)),
});
