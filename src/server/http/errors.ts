// nexxo-fp: 53360dc1
import { ZodError } from "zod";
import { ValidationError } from "@/domain/money";

export { ValidationError };

export class Unauthenticated extends Error {
  readonly status = 401;
  readonly code = "unauthenticated";
}

export class ForbiddenOrigin extends Error {
  readonly status = 403;
  readonly code = "forbidden_origin";
}

export class NotFound extends Error {
  readonly status = 404;
  readonly code = "not_found";
}

export class AlreadyVoided extends Error {
  readonly status = 409;
  readonly code = "already_voided";
}

export class IdempotencyMismatch extends Error {
  readonly status = 422;
  readonly code = "idempotency_mismatch";
}

export class RateLimited extends Error {
  readonly status = 429;
  readonly code = "rate_limited";
}

export class InvalidCode extends Error {
  readonly status = 400;
  readonly code = "invalid_code";
}

function validation(message: string): Response {
  return Response.json({ error: "validation", message }, { status: 400 });
}

export function errorResponse(err: unknown): Response | null {
  if (
    err instanceof Unauthenticated ||
    err instanceof ForbiddenOrigin ||
    err instanceof NotFound ||
    err instanceof AlreadyVoided ||
    err instanceof IdempotencyMismatch ||
    err instanceof RateLimited ||
    err instanceof InvalidCode
  ) {
    return Response.json({ error: err.code }, { status: err.status });
  }
  if (err instanceof ValidationError) return validation(err.message);
  if (err instanceof ZodError) {
    const issue = err.issues[0];
    if (!issue) return validation("Invalid request");
    const path = issue.path.join(".");
    return validation(path ? `${path}: ${issue.message}` : issue.message);
  }
  return null;
}
