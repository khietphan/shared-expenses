<!-- nexxo-fp: 37ecd0cf -->
# shared-expenses

A small fintech web app for splitting group expenses. People sign in with an emailed one-time code, create groups, log what they spend, see each member's net balance, get a short "who pays whom" plan, and record settlements. Correct money handling is the focus: integer minor units, deterministic rounding, idempotent writes and an append-only record of every change.

Single Next.js (App Router, TypeScript) app on Postgres, deployed on Vercel with open signup. Built for the Nexxo Technical Lead test, mostly by AI agents under the rules in [AGENTS.md](./AGENTS.md).

## Scope

In scope (v1 core):

- Passwordless email sign-in (6-digit code), sessions, display name.
- Groups with one currency each (USD, EUR, GBP, JPY, VND), invite links, membership.
- Expenses with equal or exact splits; settlements; voids.
- Derived balances, simplified settlement plan, group activity feed (audit events).
- Idempotent money writes; append-only records.

Out of scope (v1): multi-currency/FX, percentage/share splits, editing records (correct by void + re-enter), real payment rails (settlements are recorded, not executed), notifications, member removal.

## Setup

Prerequisites: Node.js 22, pnpm, Docker (local Postgres runs in a container).

One-time: copy dev defaults (includes `EMAIL_TRANSPORT=console`).

```sh
cp .env.example .env
```

Then the one command:

```sh
pnpm i && pnpm dev:local
```

`pnpm dev:local` runs `docker compose up -d --wait db`, then `pnpm db:migrate` (drizzle-kit migrate), then `next dev`. With `EMAIL_TRANSPORT=console` the sign-in code is printed in the terminal running the dev server (development only).

### Scripts

| Script | Purpose |
|---|---|
| `pnpm dev` | `next dev` |
| `pnpm dev:local` | start Postgres, migrate, run the app |
| `pnpm build` / `pnpm start` | production build / server |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript check |
| `pnpm test` | all Vitest projects (`vitest run --passWithNoTests`) |
| `pnpm test:unit` / `pnpm test:int` | unit / integration project only |
| `pnpm e2e` | Playwright smoke test |
| `pnpm check:fp` | fingerprint compliance check |
| `pnpm db:generate` / `pnpm db:migrate` | drizzle-kit generate / migrate |

Integration and e2e tests need `DATABASE_URL_TEST`; the integration setup refuses any database whose name does not end in `_test` (e.g. `app_test`).

## Architecture

One deployable, one database, no queue, no cache, no middleware. Money logic lives in pure, framework-free modules; route handlers are thin.

| Layer | Path | Depends on |
|---|---|---|
| Domain (pure) | `src/domain/` | nothing |
| DB (schema, client, migrations) | `src/db/`, `drizzle/` | - |
| Services | `src/server/` | domain, db, mailer |
| HTTP (route handlers + guards) | `src/app/api/`, `src/server/http/` | services |
| UI (pages, components) | `src/app/`, `src/components/` | services (read), HTTP (write) |

- **Reads** happen in server components that call services directly.
- **Writes** (every one, including joining a group) are client-side `fetch` POSTs to JSON route handlers. The client can then send an `Idempotency-Key` and retry, and errors render uniformly. Server actions were rejected because they cannot carry custom headers.
- `withApi` wraps handlers in order: origin check, session (401), membership (404), raw body read + hash, zod validation (400), idempotency transaction, handler. Not every step runs on every route:
  - `opts.public` skips session and membership. Only `POST /api/auth/request-code` and `POST /api/auth/verify` use it, so sign-in works with no session; the origin check, body read and validation still apply.
  - The membership check is optional per route.
  - The idempotency transaction runs only when `opts.idempotent` is set (expenses, settlements, voids).
- Everything runs on the Node.js runtime (no edge runtime, no DB access in middleware), so `node:crypto` and `pg` are available.
- DB access: `pg` (node-postgres) with `drizzle-orm/node-postgres`, module-scope `Pool` with `max: 3`. Same driver in Docker, CI and Neon.
- Money columns are `bigint` via a `money` drizzle custom type; reading a value above `Number.MAX_SAFE_INTEGER` throws instead of losing precision.

Full design: [design.md](./specs/shared-expenses/design.md).

## Key decisions

- **Code-only OTP, no magic link.** Mail scanners prefetch links and silently consume them, and a second secret doubles the auth surface.
- **Key-first idempotency.** Inside one transaction the handler first runs `INSERT INTO idempotency_keys ... ON CONFLICT DO NOTHING RETURNING`. The winner does the work and stores the response; a concurrent request with the same key waits, then replays the stored response (or gets 422 if the body hash differs). Business errors roll everything back, so only 2xx responses are stored. Keys are scoped to (user, endpoint), endpoint being method + concrete path.
- **Derived balances.** Balances are recomputed from immutable records on every read (groups are small); there is no running total that can drift. No SQL `SUM` over money; aggregation happens in `computeBalances`.
- **Append-only records.** A `forbid_mutation()` trigger rejects UPDATE, DELETE and TRUNCATE on expenses, shares, settlements, voids and audit events (UPDATE/DELETE on groups, which also makes currency immutable). Corrections are new records: a void references the original, with a unique constraint allowing at most one void per record (second void is 409).
- **The database is the last line of defence.** Unique constraints, composite foreign keys (payer, participants and void targets must belong to the same group), `CHECK`s and the triggers hold even if application code is wrong.
- **Settlement plan.** Greedy: repeatedly match the largest debtor with the largest creditor (ties by ascending member id), transfer the smaller absolute balance. At most `max(0, non-zero members - 1)` transfers (R5.6).

## Authentication and cryptography

Method: passwordless email one-time code. A visitor submits an email, receives a single-use 6-digit code (valid 10 minutes), and verifies it. An unknown email creates the account on first successful verify. Responses to a code request are identical whether or not the account exists. Emails are trimmed and lower-cased before any lookup, rate-limit count or account creation.

| Primitive | Where | Why |
|---|---|---|
| `crypto.randomInt(0, 1_000_000)`, zero-padded | 6-digit code | CSPRNG, uniform (no modulo bias) |
| HMAC-SHA-256 keyed with `AUTH_SECRET` over `requestId:code` | code digest stored in `login_requests` | A 6-digit code has only 10^6 values. An unkeyed hash would be brute-forced offline almost instantly from a DB leak; the server secret prevents that. |
| `crypto.timingSafeEqual` | comparing code digests | Constant-time comparison (R1.13) |
| `crypto.randomBytes(32)`, base64url | session token (256 bits) | Unguessable |
| SHA-256 of the session token | stored in `sessions.token_hash` | The token has 256 bits of entropy, so a fast unkeyed hash is enough: it cannot be brute-forced, and a DB leak does not reveal usable tokens |
| `crypto.randomBytes(16)`, base64url; SHA-256 stored | invite token (128 bits), expires after 7 days | Same reasoning as sessions |
| `crypto.randomUUID()` | client `Idempotency-Key`, a new one each time a form opens, reused on retry (R7.9, R7.10) | Random v4 UUID so keys don't collide; the server rejects a key that is not a UUID with 400 (R7.2) |
| SHA-256 of the raw request body bytes | `idempotency_keys.request_hash` | Detects a reused key with a different payload (422). Hashes the bytes from `arrayBuffer()` before UTF-8 decoding, so byte-distinct bodies never hash equal. |
| No argon2/bcrypt | - | There are no passwords to hash |

Code lifecycle limits:

- A new request for an email invalidates every earlier unused request for it.
- 5 wrong codes invalidate that request (attempts are reserved atomically on exactly one row, so 20 parallel wrong guesses still leave attempts at most 5).
- 10 wrong codes per email within 1 hour return 429 (counted from `login_failures` rows by submission time).
- More than 5 requests per email or 20 per client IP in 15 minutes return 429.
- Request (invalidate earlier codes + insert) and verify each run in their own transaction, both first taking the same per-email `pg_advisory_xact_lock`, so concurrent requests cannot leave two active codes.

Session cookie `sid`:

| Flag | Value |
|---|---|
| `HttpOnly` | yes |
| `Secure` | in production |
| `SameSite` | `Lax` |
| `Path` | `/` |
| `Max-Age` | 2592000 (30 days) |

## Secrets and session storage

| What | Stored where | Form |
|---|---|---|
| Sign-in code | `login_requests.code_hmac` | HMAC-SHA-256 digest only, never the code |
| Session token | browser cookie `sid`; `sessions.token_hash` | cookie holds the token, DB holds its SHA-256 |
| Invite token | in the invite URL; `invites.token_hash` | DB holds SHA-256 only |
| Idempotent response | `idempotency_keys.response_body` | only for 2xx |

- Env vars: `AUTH_SECRET` (32 random bytes, keys the code HMAC), `APP_ORIGIN`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `DATABASE_URL_TEST`, `EMAIL_TRANSPORT`, `RESEND_API_KEY`, `EMAIL_FROM`. Env vars are read lazily inside functions, never at module scope, so `next build` runs without secrets. Dev defaults live in `.env.example`; no real secrets are committed.
- Codes are never logged or returned in production. The `console` transport prints codes for development only; the mailer throws when `VERCEL_ENV === 'production'` and the transport is not `resend`. The `resend` transport never logs codes.
- Sessions expire after 30 days (`created_at` older than 30 days is unauthenticated) and sign-out revokes server-side (`revoked_at`).
- CSRF: every state-changing request must carry an `Origin` header matching the app origin (`APP_ORIGIN`, plus `https://$VERCEL_URL`), else 403. GET and HEAD never change state.
- Open-redirect protection: `safeNext(next)` resolves `new URL(next, APP_ORIGIN)` and only honours it when the origin matches the app origin (so `/\evil.example`, `//evil.example` and `https://evil.example` fall back to `/`).
- Client IP comes from `x-real-ip`, else the first `x-forwarded-for` entry. Deployment assumption: Vercel overwrites `X-Forwarded-For`, so clients cannot spoof it.
- Errors never reveal whether an email exists and never include stack traces; server logs carry a request id, never request bodies or codes.

## Trade-offs

- **Targeted lockout (accepted, R1.10/R1.11).** Because limits are per email, an attacker who knows a victim's email can burn that email's attempts or request quota and lock the victim out of sign-in for up to an hour. Accepted: the alternative (no limits) lets anyone brute-force a 10^6 code space. Documented, not mitigated.
- **Best-effort rate-limit counts.** The 15-minute request counts are DB counts and can be exceeded slightly under concurrent bursts. The hard bound is the per-request 5-attempt cap, which is reserved atomically.
- **HIGH advisories do not block.** CI reports HIGH dependency/Trivy findings but only CRITICAL findings (and any detected secret) fail the build, so a transitive advisory with no fix cannot halt delivery.
- **One currency per group, no FX.** Currency is fixed at creation.
- **No editing.** Mistakes are voided and re-entered; any member can void any expense or settlement in the group. History is never erased.
- **Settlements are records only.** No real money moves.

## CI

Both workflows run on GitHub-hosted `ubuntu-latest` runners (free for public repos, ephemeral VMs), so there is no runner setup.

- **`ci.yml`** (push/PR on `master`): `postgres:16` service, then lint, typecheck, build, test (unit + integration), `playwright install --with-deps chromium`, e2e (report uploaded on failure), `pnpm check:fp`, and on PRs `scripts/check-commit-trailers.sh origin/<base>..HEAD`.
- **`security.yml`** (push/PR on `master` plus weekly cron `0 0 * * 0`):
  - Report (never fails): `pnpm audit --audit-level=high` and Trivy filesystem scan (vuln + secret, HIGH and CRITICAL) go to the step summary and a single PR comment, skipped for fork PRs (read-only token).
  - Gate (fails the job): `pnpm audit --audit-level=critical`, Trivy vuln CRITICAL, Trivy secret at any severity.
- Hardening: third-party actions pinned to full commit SHAs (tag in a comment); no repository secrets (test env values are dummies); `pull_request_target` and `workflow_run` are never used; no job guard, so every PR including Dependabot runs both workflows.
- Shared setup: `.github/actions/setup-node-pnpm/action.yml` (pnpm, Node 22 with pnpm cache, `pnpm install --frozen-lockfile`).

## Testing and agent evaluations

The suites below are the evaluations used to check the agent-written code. Integration tests run against real Postgres (`app_test`): `globalSetup` refuses a database whose name does not end in `_test`, drops and recreates the schema, and runs migrations. Route handlers are tested by calling the exported handlers with `Request` objects. Property tests use fast-check (balances always sum to zero; equal splits differ by at most one unit; the plan zeroes all balances within the transfer bound).

| Suite | Covers |
|---|---|
| [src/domain/money.test.ts](./src/domain/money.test.ts) | amount parsing edge table, formatting |
| [src/domain/split.test.ts](./src/domain/split.test.ts) | equal and exact split allocation |
| [src/domain/balances.test.ts](./src/domain/balances.test.ts) | balance computation, zero-sum property |
| [src/domain/plan.test.ts](./src/domain/plan.test.ts) | settlement plan, tie-breaks, transfer bound |
| [src/db/money-type.test.ts](./src/db/money-type.test.ts) | `fromDbInt` overflow guard |
| [src/server/auth/require-user.test.ts](./src/server/auth/require-user.test.ts) | `safeNext` open-redirect cases |
| [src/server/mailer.test.ts](./src/server/mailer.test.ts) | production transport guard, file/console transports |
| [src/components/idempotency-key.test.ts](./src/components/idempotency-key.test.ts) | client key reuse on retry, new key after success |
| [scripts/check-fingerprints.test.mjs](./scripts/check-fingerprints.test.mjs) | fingerprint and trailer checks on a temp git repo |
| [tests/integration/db.test.ts](./tests/integration/db.test.ts) | append-only triggers, composite FKs, one void per record |
| [tests/integration/http.test.ts](./tests/integration/http.test.ts) | origin, session, membership, idempotency replay/422/parallel |
| [tests/integration/auth.test.ts](./tests/integration/auth.test.ts) | rate limits, lockout, code invalidation, parallel wrong codes |
| [tests/integration/groups.test.ts](./tests/integration/groups.test.ts) | currencies, invites, join, expiry |
| [tests/integration/ledger.test.ts](./tests/integration/ledger.test.ts) | splits, settlements, voids, balances, audit events, concurrency |
| [tests/e2e/smoke.spec.ts](./tests/e2e/smoke.spec.ts) | two-user flow: sign up to zero balances and void |

### Compliance checks

- **Fingerprint rule:** every created or edited file carries `nexxo-fp: <hash>` on its first line (after a shebang), where the hash is the first 8 hex chars of SHA-256 of `<candidate code>:<path from repo root>`. `scripts/fp.sh <path>` prints the expected value; `scripts/check-fingerprints.mjs` (`pnpm check:fp`) fails on any non-exempt tracked file with a missing or wrong fingerprint. JSON, lockfiles, images and `LICENSE` are exempt.
- **Commit trailer rule:** the last line of every commit message is `Agent: <tool> / <model>`. `scripts/check-commit-trailers.sh <range>` fails otherwise (merge commits ignored).

## Agent log

Per [AGENTS.md](./AGENTS.md), each agent task adds one new file to [agent-log/](./agent-log/), named `<YYYYMMDD-HHMMSS UTC>-<short-task-name>.md`, recording the tool and model, the task given, files changed, and how the work was verified (commands and results). Agents never edit each other's logs.

## Where I stepped in

> **TODO (human):** describe where you intervened in the agents' work.

## Prompt-injection note

> **TODO (human):** record the prompt-injection note found on the brief page. It is not in the repository or the spec files, so it was not reproduced here.

## Specs

- [Requirements](./specs/shared-expenses/requirements.md)
- [Design](./specs/shared-expenses/design.md)
- [Tasks](./specs/shared-expenses/tasks.md)

## Deployment prerequisites

Deploy is manual (not a code task). Needed:

- A domain verified in Resend (required to email arbitrary recipients).
- A Neon Postgres database.
- Vercel env vars: `DATABASE_URL` (Neon pooled URL), `DATABASE_URL_UNPOOLED` (used by migrations; they take a session-level advisory lock that is unsafe through PgBouncer transaction mode), `AUTH_SECRET` (32 random bytes), `APP_ORIGIN`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_TRANSPORT=resend`.
- `vercel-build` is `drizzle-kit migrate && next build`, so the first deploy migrates the database.

## License

MIT, see [LICENSE](./LICENSE).
