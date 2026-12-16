<!-- nexxo-fp: cf1d057c -->
# Implementation Plan

Conventions for every task:

- Follow `AGENTS.md`: fingerprint each file (`scripts/fp.sh <path>` once task 2 lands; until then `printf '%s' "<code>:<path>" | shasum -a 256 | cut -c1-8`), write an `agent-log/` entry, end commits with `Agent: <tool> / <model>`.
- **Only task 1 edits `package.json` / `pnpm-lock.yaml`.** Every dependency is installed up front; if a later task truly needs a new package, stop and flag it instead of editing the lockfile.
- Write tests first where practical. Each PR must pass `lint`, `typecheck`, `build` and `test` on its own.
- Merge order: main lane and {11} first (agents verify `lint`/`typecheck`/`build`/`test` locally); lane {2} last, so its PR runs full CI + security over the whole codebase.
- Read env vars lazily inside functions; never throw at module scope (`next build` runs without secrets).
- Concurrent agents each use their own test database via `DATABASE_URL_TEST` (e.g. ~~`app_test_t7`, `app_test_t8`~~ `app_t7_test`, `app_t8_test` — CR: global setup requires the name to end in `_test`); global setup creates it if missing.
- Design reference: [design.md](./design.md).

- [x] 1. Project scaffold
  - Next.js (App Router, TypeScript strict, Node runtime) + Tailwind + ESLint; `package.json` with `"packageManager": "pnpm@10.x.y"` and scripts `dev`, `dev:local`, `build`, `start`, `lint`, `typecheck`, `test` (`vitest run --passWithNoTests`), `test:unit`, `test:int`, `e2e` (`playwright test --pass-with-no-tests`), `check:fp`, `db:generate`, `db:migrate`
  - Install every dependency now: `next`, `react`, `react-dom`, `zod`, `drizzle-orm`, `pg`, `resend`; dev: `drizzle-kit`, `@types/pg`, `@types/node`, `@types/react`, `vitest`, `fast-check`, `@playwright/test`, `tailwindcss`, `@tailwindcss/postcss`, `eslint`, `eslint-config-next`, `typescript`
  - Vitest config with two projects: `unit` (`src/**/*.test.ts`, `scripts/**/*.test.mjs`) and `integration` (`tests/integration/**`, `fileParallelism: false`, no globalSetup yet — task 5 wires it)
  - `docker-compose.yml` with `postgres:16` + init script creating `app_test`; `.env.example` with dev defaults (`EMAIL_TRANSPORT=console`, `AUTH_SECRET`, `APP_ORIGIN`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `DATABASE_URL_TEST`)
  - `dev:local` = `docker compose up -d --wait db && pnpm db:migrate && next dev`
  - `"vercel-build": "drizzle-kit migrate && next build"` so the first deploy migrates the database
  - Root layout, globals.css, placeholder `src/app/page.tsx`; MIT `LICENSE`; `.gitignore` (`.tmp/`, `next-env.d.ts`, `*.tsbuildinfo`, `playwright-report/`, `test-results/`)
  - _Requirements: 9.5, 9.7 (deploy itself is manual — see design References)_
  - _Depends: none_
  - _Files: package.json, pnpm-lock.yaml, tsconfig.json, next.config.ts, eslint.config.mjs, postcss.config.mjs, vitest.config.ts, docker-compose.yml, docker/init-test-db.sql, .env.example, .gitignore, LICENSE, src/app/layout.tsx, src/app/globals.css, src/app/page.tsx_

- [x] 2. Repository compliance scripts and CI workflows
  - [x] 2.1 Compliance scripts
    - `scripts/fp.sh <path>` prints the expected hash
    - `scripts/check-fingerprints.mjs`: `git ls-files`, skip `*.json`, lockfiles, images/binaries, `LICENSE`; first line after shebang must contain `nexxo-fp: <expected>`; print offenders with expected value; exit 1
    - `scripts/check-commit-trailers.sh <range>`: `git log --no-merges --format=%B <range>`; last non-empty line of each commit matches `^Agent: .+ / .+$` (GitHub's PR merge commit is ignored) (CR: commits authored by dependabot[bot] are skipped — they cannot carry the trailer and CI runs on Dependabot PRs)
    - `scripts/check-fingerprints.test.mjs` on a temp git repo (pass, missing, wrong hash, shebang, skipped types) plus a trailer-check case proving merge commits are ignored — runs in the vitest `unit` project
    - _Requirements: 9.1, 9.2_
  - [x] 2.2 CI workflow
    - `.github/actions/setup-node-pnpm/action.yml` (pnpm/action-setup → setup-node 22 with pnpm cache → `pnpm install --frozen-lockfile`)
    - ~~`.github/workflows/ci.yml`: `runs-on: [self-hosted, linux]`, `permissions: {contents: read}`, concurrency, `timeout-minutes: 20`; job `if:` = dependabot skip + fork guard; `postgres:16` service on a random host port with `DATABASE_URL_TEST`; steps lint → typecheck → build → test → `playwright install chromium` → `e2e` (+ report artifact on failure) → `check:fp` → commit trailers on PRs~~ (CR: obsolete — skip; replaced below)
    - `.github/workflows/ci.yml`: `runs-on: ubuntu-latest`, `permissions: {contents: read}`, concurrency, `timeout-minutes: 20`; ~~job `if:` = dependabot skip~~ no job `if:` (CR: Dependabot PRs must run the required checks); `postgres:16` service with `DATABASE_URL_TEST`; steps lint → typecheck → build → test → `playwright install --with-deps chromium` → `e2e` (+ report artifact on failure) → `check:fp` → commit trailers on PRs (CR: GitHub-hosted runners — free for public repos, ephemeral VMs)
    - All third-party actions pinned to full commit SHAs with the tag in a comment
    - _Requirements: 9.4, ~~11.6, 11.7~~ 11.8_
  - [x] 2.3 Security workflow
    - `.github/workflows/security.yml`: push/PR on `master` + weekly cron; `permissions: {contents: read, pull-requests: write}`; same runner/guard/concurrency (CR: now `ubuntu-latest`, ~~dependabot skip only~~ no job guard (CR: Dependabot guard dropped); PR comment steps add `github.event.pull_request.head.repo.full_name == github.repository` and `continue-on-error: true` (CR: Dependabot PR tokens are read-only))
    - Report steps (continue-on-error): `pnpm audit --audit-level=high`, Trivy fs `vuln,secret` CRITICAL+HIGH table → step summary + single PR comment (`<!-- security-scan-comment -->`, find-comment + create-or-update-comment, `if: always()`)
    - Gate steps: `pnpm audit --audit-level=critical`; Trivy `vuln` CRITICAL `exit-code: 1`; Trivy `secret` all severities `exit-code: 1`; `skip-dirs: node_modules,.next,.tmp`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, ~~11.6, 11.7~~ 11.8, 11.9_
  - _Depends: none_
  - _Files: scripts/, .github/_

- [x] 3. Domain: money and splits
  - [x] 3.1 `src/domain/money.ts` + tests
    - `CURRENCIES` (USD 2, EUR 2, GBP 2, JPY 0, VND 0); `parseAmount(input, exponent)` (regex, string → integer minor units, reject too many decimals / zero / > 1e9); `formatAmount`; `ValidationError`
    - Edge-case table tests: `"0"`, `"0.00"`, `"1.234"` (USD), `"1."`, `".5"`, `"-1"`, `"1e3"`, `" 1"`, full-width digits, 1e9 boundary, JPY with decimals
    - _Requirements: 3.2, 4.2, 4.3, 4.4, 4.5, 6.3, 9.3_
  - [x] 3.2 `src/domain/split.ts` + tests
    - `allocateEqual(total, participantIds)` (ascending id order, remainder one each, rejects empty); `validateExact(total, participantIds, shares)` (one per participant, positive, exact sum, no duplicates)
    - fast-check: equal allocation sums to total and shares differ by ≤ 1
    - _Requirements: 4.7, 4.8, 4.9, 4.10, 4.11, 4.12, 9.3_
  - _Depends: 1_
  - _Files: src/domain/money.ts, src/domain/money.test.ts, src/domain/split.ts, src/domain/split.test.ts_

- [x] 4. Domain: balances and settlement plan
  - `src/domain/balances.ts`: `computeBalances(memberIds, expenses, shares, settlements)` over already non-voided inputs (own input types)
  - `src/domain/plan.ts`: greedy largest debtor ↔ largest creditor, ties by ascending user id, transfer the smaller absolute amount
  - Tests: worked examples, tie-breaks; fast-check — balances of any generated group (both split types, settlements, voids filtered) sum to 0; applying the plan zeroes every balance in ~~≤ (non-zero members − 1)~~ ≤ max(0, non-zero members − 1) transfers (CR: all-zero balances → empty plan); same input → same plan
  - _Requirements: 5.1, 5.2, 5.3, 5.4, ~~5.5~~ 5.6, 9.3, 10.3_
  - _Depends: 1_
  - _Files: src/domain/balances.ts, src/domain/balances.test.ts, src/domain/plan.ts, src/domain/plan.test.ts_

- [x] 5. Database schema, client and append-only enforcement
  - [x] 5.1 Schema, client, ledger loader
    - `src/db/schema.ts` with all tables from design (composite FKs, `UNIQUE (group_id, id)`, voids `num_nonnulls` check + unique columns, currency/amount checks)
    - `src/db/money-type.ts`: `fromDbInt` (throws above `Number.MAX_SAFE_INTEGER`) + `money` customType; unit test `src/db/money-type.test.ts`
    - `src/db/client.ts` (`pg` Pool `max: 3`, `drizzle-orm/node-postgres`); `drizzle.config.ts` using `DATABASE_URL_UNPOOLED`
    - `src/db/active-ledger.ts`: `loadActiveLedger(db, groupIds)` → non-voided expenses, shares and settlements grouped by group (single source for balance inputs)
    - `pnpm db:generate` initial migration; prepend fingerprint to the SQL
    - _Requirements: 1.3, 3.3, 4.6, 4.14, 4.15, 5.1, 6.2, 10.3, 10.4_
  - [x] 5.2 Append-only trigger migration
    - Create with `pnpm drizzle-kit generate --custom --name append_only` (registers it in the journal), fill in SQL, prepend fingerprint: `forbid_mutation()`; row triggers (UPDATE/DELETE) + statement trigger (TRUNCATE) on expenses, expense_shares, settlements, voids, audit_events; UPDATE/DELETE on groups
    - _Requirements: 3.3, 8.2_
  - [x] 5.3 Test DB harness + constraint tests
    - `tests/setup/global-setup.ts`: require the `DATABASE_URL_TEST` db name to end in `_test`; connect to the server's `postgres` db and `CREATE DATABASE` if missing; drop `drizzle` + `public` schemas, recreate `public`, run `migrate()`
    - Wire it into the `integration` project in `vitest.config.ts` with `test.env = {DATABASE_URL: DATABASE_URL_TEST, AUTH_SECRET: 'test-secret-0123456789abcdef0123456789abcdef', APP_ORIGIN: 'http://localhost:3000', EMAIL_TRANSPORT: 'file'}`
    - `tests/integration/db.test.ts`: UPDATE/DELETE/TRUNCATE rejected on each append-only table; cross-group void/share/payer rejected by FKs; second void of the same expense rejected; group currency update rejected; `loadActiveLedger` excludes voided rows
    - _Requirements: 3.11, 4.6, 8.2, 9.3, 10.3, 10.4_
  - _Depends: 1_
  - _Files: src/db/, drizzle/, drizzle.config.ts, vitest.config.ts, tests/setup/global-setup.ts, tests/integration/db.test.ts_

- [x] 6. HTTP foundation, sessions, guards and idempotency
  - [x] 6.1 Sessions + page guard
    - `src/server/auth/session.ts`: create (32-byte token, SHA-256 stored), read from `Request` cookie header, 30-day expiry, revoke; cookie set/clear helpers for `NextResponse` (`HttpOnly`, `SameSite=Lax`, `Secure` in prod, `Max-Age`); `getSessionUser()` for server components via `cookies()`
    - `src/server/auth/require-user.ts`: `requireUser(path)` redirects to `/sign-in?next=` or `/welcome`; ~~`safeNext()` accepts only `^/(?!/)`~~ `safeNext()` resolves `new URL(next, APP_ORIGIN)` and accepts it only when the origin equals the app origin (CR: `/\evil.example` bypassed the regex); unit test `require-user.test.ts` (incl. `/\evil.example`, `//evil.example`)
    - _Requirements: 1.15, 2.1, 2.2, 2.3, 2.4, 2.5_
  - [x] 6.2 `withApi`, membership, errors
    - `src/server/http/errors.ts`: every class from design's Error Handling table up front (`Unauthenticated` 401, `ForbiddenOrigin` 403, `NotFound` 404, `AlreadyVoided` 409, `IdempotencyMismatch` 422, `RateLimited` 429, `InvalidCode` 400 `{error:"invalid_code"}`, `ValidationError` 400 re-exported) + status map; later tasks only import; `src/server/membership.ts`: `requireMember(db, groupId, userId)` → `NotFound`
    - `src/server/http/with-api.ts`: origin allow-list (`APP_ORIGIN`, `VERCEL_URL`), ~~absent/mismatched Origin → 403~~ mismatched Origin → 403, absent Origin → 403 except on GET/HEAD (CR: same-origin GET/HEAD omit Origin); session → 401 (skipped when `opts.public`, used by request-code/verify — CR: sign-in must work without a session); optional membership → 404; read raw body once ~~, SHA-256 hash~~ as `arrayBuffer()`, SHA-256 the bytes, then decode with a fatal `TextDecoder` (CR: hash bytes before decoding), zod parse → 400 (maps `ValidationError`); generic 500 with request id, never logging bodies
    - _Requirements: 2.6, 2.7, 3.10_
  - [x] 6.3 Idempotency
    - `src/server/http/idempotency.ts`: UUID check → 400; endpoint = method + concrete path; key-first `INSERT … ON CONFLICT DO NOTHING RETURNING` inside the transaction; owner runs handler then stores response; non-owner replays stored response or 422 on hash mismatch; business errors roll back so only 2xx are stored
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8_
  - [x] 6.4 Test helpers + integration tests
    - `tests/integration/helpers.ts`: `createUser`, `createSession`, `createGroupWithMembers` (direct DB inserts), `apiRequest()` builder with Origin + cookie
    - `tests/integration/http.test.ts` with a dummy idempotent handler: missing Origin → 403; no/expired/revoked session → 401; non-member → 404; missing/invalid key → 400; replay identical body; mismatch → 422; 10 parallel identical requests → 1 row, identical responses; failed handler leaves no key row
    - _Requirements: 2.4, 2.5, 2.6, 3.10, 7.2, 7.5, 7.6, 7.7, 7.8, 9.3_
  - _Depends: 3, 5_
  - _Files: src/server/auth/session.ts, src/server/auth/require-user.ts, src/server/auth/require-user.test.ts, src/server/membership.ts, src/server/http/, tests/integration/helpers.ts, tests/integration/http.test.ts_

- [ ] 7. Email one-time-code auth (service, routes, pages)
  - [ ] 7.1 Auth service
    - `src/server/auth/otp.ts`: `requestCode` (normalize email, DB-counted rate limits 5/email + 20/IP per 15 min, invalidate earlier + insert in one tx (CR: tx starts with the per-email `pg_advisory_xact_lock`), `randomInt` 6-digit code, HMAC-SHA-256 with `AUTH_SECRET`, identical response, send via mailer); `verifyCode` (wrong-code count ≥ 10/hour → 429, single-row attempt reservation, `timingSafeEqual`, invalidate at 5, atomic consume, upsert user, create session) (CR: whole verify in one tx under the same per-email advisory lock; wrong codes counted from `login_failures` rows by submission time; consume rechecks `invalidated_at IS NULL` and the 10-minute window); client IP from `x-real-ip` / first `x-forwarded-for`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 1.14_
  - [ ] 7.2 Routes + pages
    - `POST /api/auth/request-code`, `/api/auth/verify` (sets cookie), `/api/auth/sign-out` (clears cookie, revokes), `/api/me/display-name`; pages `/sign-in` (email → code, honours `safeNext`) and `/welcome`
    - `src/components/sign-out-button.tsx` (fetch → `/sign-in`), rendered in root `layout.tsx` header when signed in
    - _Requirements: 1.15, 2.5_
  - [ ] 7.3 Tests
    - Integration `tests/integration/auth.test.ts`: identical responses for known/unknown email; email normalization; rate limits → 429; earlier code invalid after new request; expiry; 5 wrong → request invalid; 10 wrong/hour → 429; 20 parallel wrong codes → attempts ≤ 5; 2 parallel correct → 1 session; new email creates user; codes stored hashed; sign-out revokes
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.13, 1.14, 2.5, 9.3_
  - _Depends: 6, 13_
  - _Files: src/server/auth/otp.ts, src/app/api/auth/, src/app/api/me/, src/app/sign-in/, src/app/welcome/, src/app/layout.tsx, src/components/sign-out-button.tsx, tests/integration/auth.test.ts_

- [ ] 8. Groups, invites and dashboard
  - [ ] 8.1 Groups service + routes
    - `src/server/groups.ts`: `createGroup` (+ first member + audit in one tx), `createInvite` (16-byte token, SHA-256 stored), `joinByInvite` (7-day expiry, `ON CONFLICT DO NOTHING`, audit only on insert, returns `{groupId}`), `listGroupsWithBalance` (via `loadActiveLedger` + `computeBalances`)
    - Routes: `POST /api/groups`, `POST /api/groups/[id]/invites`, `POST /api/invites/[token]/join`
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 8.1_
  - [ ] 8.2 Pages
    - Replace placeholder `src/app/page.tsx` with the dashboard (groups + formatted net balance, create-group form); `/invite/[token]` read-only page with Join button (client `fetch` → `router.push`), members redirected to group
    - _Requirements: 3.8, 3.9_
  - [ ] 8.3 Integration tests
    - `tests/integration/groups.test.ts`: unsupported currency → 400; invite join adds member + audit; re-join leaves membership unchanged; expired/unknown invite → 404; invite token stored hashed
    - _Requirements: 3.1, 3.2, 3.5, 3.6, 3.7, 3.8, 3.9, 8.1, 9.3_
  - _Depends: 3, 4, 6_
  - _Files: src/server/groups.ts, src/app/api/groups/route.ts, src/app/api/groups/[id]/invites/, src/app/api/invites/, src/app/page.tsx, src/app/invite/, src/components/create-group-form.tsx, src/components/join-button.tsx, tests/integration/groups.test.ts_

- [ ] 9. Ledger service and routes
  - `src/server/ledger.ts`: `createExpense` (parse amount, equal/exact split, expense + shares + audit in tx), `createSettlement`, `voidRecord` (`INSERT … ON CONFLICT DO NOTHING RETURNING` → `AlreadyVoided` 409), `getGroupView` (`loadActiveLedger` → balances + plan, voided flags, activity feed newest first); all lookups filtered by `group_id`
  - Idempotent routes: `POST /api/groups/[id]/expenses`, `/settlements`, `/voids`
  - `tests/integration/ledger.test.ts`: equal split remainder order; exact split invalid sums/zero shares/missing participant → 400; non-member payer → 400; cross-group id in void → 404; balances after expenses + settlements + void; parallel same-key expense → 1 row; parallel voids with different keys → one 201, one 409, one void row; same-key void retry → original 201; one audit event per write
  - _Requirements: 3.11, 4.1, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12, 4.13, 5.1, 5.3, 6.1, 6.2, 6.3, 7.1, 7.5, 7.7, 8.1, 8.3, 9.3, 10.1, 10.2, 10.3, 10.5_
  - _Depends: 3, 4, 6_
  - _Files: src/server/ledger.ts, src/app/api/groups/[id]/expenses/, src/app/api/groups/[id]/settlements/, src/app/api/groups/[id]/voids/, tests/integration/ledger.test.ts_

- [ ] 10. End-to-end smoke test
  - `playwright.config.ts`: `webServer` runs `next start` with `env` = `{DATABASE_URL: process.env.DATABASE_URL_TEST, AUTH_SECRET: <dummy 32 bytes>, EMAIL_TRANSPORT: 'file', APP_ORIGIN: 'http://localhost:3000'}`
  - `tests/e2e/global-setup.ts`: run drizzle `migrate()` against `DATABASE_URL_TEST` (idempotent) and clear `.tmp/outbox.jsonl`
  - `tests/e2e/smoke.spec.ts`: two users sign up via codes read from the outbox, create group, invite + join, add expense, check balances, record suggested settlement, balances reach zero, void an expense and see it in activity, sign out
  - _Requirements: 1.1, 2.5, 3.7, 4.16, 5.3, 6.4, 8.3, 10.6_
  - _Depends: 7, 8, 12_
  - _Files: playwright.config.ts, tests/e2e/_

- [x] 11. README
  - Scope, one-command setup (`pnpm i && pnpm dev:local`), architecture summary, key decisions (code-only OTP vs magic link, key-first idempotency, derived balances, append-only triggers), auth method + every crypto primitive and why (HMAC-SHA-256 codes, SHA-256 session/invite tokens, `randomInt`/`randomBytes`, `timingSafeEqual`, cookie flags), secrets/session storage, trade-offs (targeted lockout DoS, best-effort rate-limit counts, HIGH advisories non-blocking, no FX), ~~self-hosted runner + fork-approval setting~~ GitHub-hosted CI (CR), links to test suites as the agent evaluations, `agent-log/` explanation, "where I stepped in" placeholder, the prompt-injection note found on the brief page, deployment prerequisites
  - _Requirements: 9.6_
  - _Depends: none_
  - _Files: README.md_

- [ ] 12. Group page UI
  - `src/app/groups/[id]/page.tsx` (calls `requireUser`, then `requireMember` → `notFound()` for non-members, then `getGroupView`): balances, settlement plan with "Record this payment" (prefills settlement form), expense list with shares and voided state, settlements, activity feed, void buttons, invite-link button
  - `src/components/idempotency-key.ts` (pure: `initial()`, `onResult(state, status)` → keep key on network error/5xx, new key on 2xx/remount) + thin hook `use-idempotent-submit.ts` (Retry button on network error/5xx); `expense-form.tsx` (equal/exact), `settlement-form.tsx`, `void-button.tsx`, `invite-link-button.tsx`
  - Unit test `idempotency-key.test.ts` (node): same key across retries, new key after success/remount
  - _Requirements: 3.10, 4.16, 5.3, 6.4, 7.9, 7.10, 10.6_
  - _Depends: 8, 9_
  - _Files: src/app/groups/, src/components/idempotency-key.ts, src/components/idempotency-key.test.ts, src/components/use-idempotent-submit.ts, src/components/expense-form.tsx, src/components/settlement-form.tsx, src/components/void-button.tsx, src/components/invite-link-button.tsx_

- [x] 13. Mailer
  - `src/server/mailer.ts`: `resend` / `console` / `file` (`.tmp/outbox.jsonl`) transports; lazy guard throws when `VERCEL_ENV === 'production'` and transport ≠ `resend`; `resend` never logs codes
  - Unit test `src/server/mailer.test.ts`: guard throws in production with non-resend transport; file transport writes a line; console transport not selectable in production
  - _Requirements: 1.1, 1.16_
  - _Depends: 1_
  - _Files: src/server/mailer.ts, src/server/mailer.test.ts_
