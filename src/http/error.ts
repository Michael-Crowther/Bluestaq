export type ErrorCode =
  | "VALIDATION"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT";

export function errorBody(code: ErrorCode, message: string) {
  return { error: { code, message } };
}
