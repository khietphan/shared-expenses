<!-- nexxo-fp: bccfe48b -->
# Task 7: Email one-time-code auth (service, routes, pages)

- **Tool / model:** Claude Code / claude-opus-5-5 (dev-orchestrator lane w4-t7, using the task-developer, unit-test-developer, code-reviewer and git-developer sub-agents)
- **Task:** `specs/shared-expenses/tasks.md` task 7 (7.1–7.3), built against the CR text in tasks.md/design.md (per-email advisory lock, `login_failures` counted by submission time, consume rechecks validity)

## Files changed

- `src/server/auth/otp.ts`: `normalizeEmail`, `clientIp`, `requestCode`, `verifyCode`. On a mismatch the transaction returns a result instead of throwing, so the attempt count, the invalidation and the failure row all commit.
- `src/app/api/auth/request-code/route.ts`, `src/app/api/auth/verify/route.ts`, `src/app/api/auth/sign-out/route.ts`, `src/app/api/me/display-name/route.ts`
- `src/app/sign-in/page.tsx`, `src/app/sign-in/sign-in-form.tsx`, `src/app/welcome/page.tsx`, `src/app/welcome/display-name-form.tsx`
- `src/components/sign-out-button.tsx`, `src/app/layout.tsx` (header with sign-out when signed in)
- `src/server/auth/require-user.ts`: the `/welcome` redirect now carries `next`; `src/server/auth/require-user.test.ts` updated to match
- `tests/integration/auth.test.ts`
- `specs/shared-expenses/tasks.md`: task 7 ticked
- No migration: `login_failures` already existed in the schema.

## Verification

- An orchestrator check found the attempt-reservation subquery was missing the 10-minute window from design step 2; fixed before the first commit.
- Code review found no BLOCK issues. Two WARNs were fixed: sign-out navigated away even when the request failed, and the welcome step dropped `next`. A test NIT was also fixed: the cookie flags and the cleared cookie are now asserted. Three NITs were deferred to the README: the shared `unknown` IP bucket when no trusted header is present, a mail failure after the commit burning a request, and verify not revoking a previous session.
- `verify-build.sh` (build, typecheck, lint, test) passed with `DATABASE_URL_TEST=postgres://postgres:postgres@127.0.0.1:5432/app_w4t7_test`.
- `pnpm test`: 173 tests passed. That includes 16 auth integration cases: identical responses, normalization, the 5/email and 20/IP limits, 403 on a missing Origin, hashed codes, an earlier code invalidated, expiry, invalidation after 5 wrong codes, 429 after 10 wrong codes in an hour, 20 parallel wrong codes leaving attempts ≤ 5, 2 parallel correct codes giving 1 session, cookie flags, sign-out revocation, and the display name.
