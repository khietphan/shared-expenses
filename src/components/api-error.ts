// nexxo-fp: 0bd4dab9
export type ApiErrorBody = { error?: string; message?: string; requestId?: string };

// Turns a withApi error body into user-facing text; raw codes are never shown.
export function apiErrorMessage(body: ApiErrorBody, fallback: string): string {
  if (body.error === "validation" && body.message) return body.message;
  if (body.error === "rate_limited") return "Too many attempts, try again later";
  if (body.requestId) return `${fallback} (reference ${body.requestId})`;
  return fallback;
}
