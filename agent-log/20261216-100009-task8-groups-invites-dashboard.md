<!-- nexxo-fp: 638ed613 -->
# Task 8: Groups, invites and dashboard

- **Tool / model:** Claude Code / claude-opus-5-5 (dev-orchestrator lane w4-t8, using the task-developer, unit-test-developer, code-reviewer and git-developer sub-agents)
- **Task:** `specs/shared-expenses/tasks.md` task 8 (8.1–8.3)

## Files changed

- `src/server/groups.ts`: `createGroup` (group + first member + `group.created`/`member.joined` audit in one tx), `createInvite` (16-byte base64url token, SHA-256 stored), `findInvite`, `joinByInvite` (7-day expiry, `ON CONFLICT DO NOTHING`, audit only on insert), `listGroupsWithBalance` (`loadActiveLedger` + `computeBalances`)
- `src/app/api/groups/route.ts`, `src/app/api/groups/[id]/invites/route.ts`, `src/app/api/invites/[token]/join/route.ts`
- `src/app/page.tsx`: dashboard (groups + net balance, create-group form)
- `src/app/invite/[token]/page.tsx`: read-only invite page; members redirected to the group
- `src/components/create-group-form.tsx`, `src/components/join-button.tsx`
- `tests/integration/groups.test.ts`: 21 integration cases
- `specs/shared-expenses/tasks.md`: task 8 ticked

## Verification

- Code review: no BLOCK/WARN. Applied 3 NITs: currency options derived from `CURRENCIES`, 401 → `/sign-in?next=` redirect in both client components, settlement + voided-settlement cases for dashboard balances. Skipped NIT: moving the invite page's member lookup into the service (cosmetic).
- `verify-build.sh` (build, typecheck, lint, test) passed with `DATABASE_URL_TEST=postgres://postgres:postgres@127.0.0.1:5432/app_w4t8_test`.
- `pnpm test`: 10 files, 179 tests passed, including `groups.test.ts`: 201 create + audit, unsupported currency/blank name → 400, 401 without session, non-member invite → 404, token stored hashed, join adds member + one audit, re-join unchanged, unknown/expired (8-day) invite → 404, dashboard balances with expenses, settlements and voids.
- `/groups/[id]` (task 12) does not exist yet, so dashboard links and post-join redirects 404 until it lands.
