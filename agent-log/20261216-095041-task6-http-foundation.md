<!-- nexxo-fp: 5283d439 -->
# Task 6: HTTP foundation, sessions, guards and idempotency

- **Tool / model:** Claude Code / claude-opus-5-5 (dev-orchestrator lane w3-t6, using the task-developer, unit-test-developer, code-reviewer and git-developer sub-agents)
- **Task:** `specs/shared-expenses/tasks.md` task 6 (6.1–6.4), built against the CR text in tasks.md/design.md

## Files changed

- `src/server/auth/session.ts`: session create/read/revoke, `sid` cookie helpers, `getSessionUser`
- `src/server/auth/require-user.ts`: `requireUser`, plus `safeNext` (origin comparison; also rejects normalized `//` and `/\` paths)
- `src/server/auth/require-user.test.ts`: unit tests
- `src/server/http/errors.ts`, `src/server/http/with-api.ts`, `src/server/http/idempotency.ts`, `src/server/membership.ts`
- `tests/integration/helpers.ts`, `tests/integration/http.test.ts`
- `specs/shared-expenses/tasks.md`: task 6 ticked

## Verification

- Code review of 6.1 found an open redirect: `/.//evil.example` and `/%2e//evil.example` normalize to a `//` path. A coordinator security review reported the same finding. Fixed in `fix(auth): reject protocol-relative safeNext targets`, with regression cases added.
- Code review of 6.2/6.3 found no issues.
- `verify-build.sh` (build, typecheck, lint, test) passed, with `DATABASE_URL_TEST=postgres://postgres:postgres@127.0.0.1:5432/app_w3_test`.
- `pnpm test`: 9 files, 158 tests passed. That includes 20 integration cases in `http.test.ts`: 403, 401 for no/expired/revoked session, 404, 400 for key and body errors, replay, 422 including a BOM-only byte difference, 10 parallel requests producing 1 row, rollback leaving no key row, and `opts.public`.
