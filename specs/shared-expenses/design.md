<!-- nexxo-fp: 4385a062 -->
# Design Document

## Overview

Design for the Shared Expenses app specified in [requirements.md](./requirements.md). It is one Next.js (App Router, TypeScript) application deployed on Vercel, backed by Postgres (Neon in production, Docker locally), sending sign-in codes through Resend.

Guiding choices:

- **Simplest shape that is correct.** One deployable, one database, no queue, no cache, no middleware. Money logic lives in pure, framework-free modules that are exhaustively unit/property tested; route handlers are thin.
- **The database is the last line of defence.** Unique constraints, composite foreign keys, `CHECK`s and append-only triggers enforce invariants even if application code is wrong.
- **Derived, not mutated.** Balances are recomputed from the immutable records on every read (groups are small), so there is no running total that can drift.
- **Same code everywhere.** One DB driver (`pg`) with real interactive transactions in Docker, CI and Neon.

Out of scope (v1): multi-currency/FX, percentage/share splits, editing records (corrections = void + re-enter), real payment rails, notifications, member removal.

## Architecture

```mermaid
flowchart LR
  B["Browser (React client components)"] -->|"fetch JSON + Idempotency-Key"| RH["Route handlers /api/*"]
  B -->|"page requests"| P["Server components (pages)"]
  P --> SVC["Services (auth, groups, ledger)"]
  RH --> G["withApi: origin, session, membership, validation, idempotency"]
  G --> SVC
  SVC --> DOM["Pure domain: money, split, balances, plan"]
  SVC --> DB[("Postgres via pg + drizzle")]
  SVC --> M["Mailer (resend / console / file)"]
```

| Layer | Path | Depends on |
|---|---|---|
| Domain (pure) | `src/domain/` | nothing |
| DB (schema, client, migrations) | `src/db/`, `drizzle/` | — |
| Services | `src/server/` | domain, db, mailer |
| HTTP (route handlers + guards) | `src/app/api/`, `src/server/http/` | services |
| UI (pages, components) | `src/app/`, `src/components/` | services (read), HTTP (write) |

**Reads** happen in server components that call services directly. **Writes** — every one, including joining a group — are client-side `fetch` POSTs to JSON route handlers, so the client can send an `Idempotency-Key` and retry, and errors render uniformly. Server actions were rejected because they cannot carry custom headers and hide the retry semantics we need to demonstrate. All code runs on the Node.js runtime (no `runtime = 'edge'`, no DB access in middleware) so `node:crypto` and `pg` are available.

**DB client.** `pg` (node-postgres) + `drizzle-orm/node-postgres`. A module-scope `Pool` with `max: 3`. At runtime `DATABASE_URL` is Neon's pooled (`-pooler`) URL; `drizzle-kit migrate` uses `DATABASE_URL_UNPOOLED` (migrations take a session-level advisory lock, unsafe through PgBouncer transaction mode). Rejected: `neon-http` (no interactive transactions) and `neon-serverless` (needs a WebSocket proxy locally, so local and prod would diverge).

### Idempotent write flow (key first)

```mermaid
sequenceDiagram
  participant C as Client
  participant H as withApi
  participant DB as Postgres
  C->>H: POST /api/groups/g1/expenses with Idempotency-Key k
  H->>H: origin, session, membership, read raw body once, hash, validate
  H->>DB: BEGIN
  H->>DB: INSERT idempotency_keys ON CONFLICT DO NOTHING RETURNING key
  alt row returned, this request owns the key
    H->>DB: insert expense, shares, audit_event
    H->>DB: UPDATE idempotency_keys SET response
    H->>DB: COMMIT
    H-->>C: 201 created
  else no row, key already committed by another request
    H->>DB: SELECT stored row, ROLLBACK
    H-->>C: stored response, or 422 if request_hash differs
  end
```

The key is claimed **first** inside the transaction. Under `READ COMMITTED`, a concurrent `INSERT … ON CONFLICT DO NOTHING` with the same key **waits** for the in-flight owner: if the owner commits, the waiter gets no row and replays the stored response (R7.7, for voids too); if the owner rolls back, the waiter's insert succeeds and it proceeds as the owner. Any business error (400/404/409) rolls back the whole transaction, so no key row survives and only 2xx responses are ever stored (R7.8). No exception-driven branching on unique violations is needed for idempotency.

~~`withApi` reads `await req.text()` exactly once, computes `request_hash = SHA-256(raw bytes)` (R7.4), then `JSON.parse`s the same text for zod validation.~~ (CR: `req.text()` UTF-8-decodes — a leading BOM is dropped and invalid bytes become U+FFFD — so byte-distinct bodies could hash equal and replay instead of 422, R7.6)

`withApi` reads `await req.arrayBuffer()` exactly once, computes `request_hash = SHA-256(<those bytes>)` (R7.4), then decodes the same buffer with `new TextDecoder('utf-8', { fatal: true })` (invalid UTF-8 → 400) and `JSON.parse`s the text for zod validation. (CR: hash the original bytes before decoding)

## Components and Interfaces

### Domain — `src/domain/` (pure, no I/O)

- `money.ts`
  - `CURRENCIES: Record<'USD'|'EUR'|'GBP'|'JPY'|'VND', { exponent: 0 | 2 }>` (R3.2).
  - `parseAmount(input: string, exponent: number): number` — regex `^[0-9]+(\.[0-9]+)?$`, split on `.`, reject fraction longer than `exponent`, right-pad fraction, `Number.parseInt` the digit string; throws `ValidationError` on bad format, too many decimals, zero, or `> 1_000_000_000` (R4.2–R4.5).
  - `formatAmount(minor: number, currency): string` — string-based (pad + insert separator), no division.
- `split.ts`
  - `allocateEqual(total: number, participantIds: string[]): Share[]` — sort ids ascending, `base = Math.floor(total / n)`, first `total % n` get `base + 1` (R4.9). Integer ops only; rejects `n = 0` (R4.7).
  - `validateExact(total, participantIds, shares): Share[]` — exactly one share per participant, each positive, sum equals total (R4.10–R4.12).
- `balances.ts` — `computeBalances(memberIds, expenses, shares, settlements): Map<userId, number>`; inputs already exclude voided rows (R5.1).
- `plan.ts` — `settlementPlan(balances): Transfer[]`: greedy largest-debtor ↔ largest-creditor, ties by ascending user id, transfer `min(|debt|, credit)` (R5.3–R5.5; CR: R5.5 replaced by R5.6).

### DB — `src/db/`

- `money-type.ts`: `fromDbInt(v: string): number` — throws if the value exceeds `Number.MAX_SAFE_INTEGER` (R4.15) — and the `money` drizzle `customType` (dataType `bigint`): `fromDriver: (v: string) => fromDbInt(v)`, `toDriver: (n: number) => String(n)`. Every amount column uses it, so the overflow guard sits at the single driver boundary and everything above it is a safe JS `number` that JSON-serializes cleanly (R4.14, R4.15).
- `active-ledger.ts`: `loadActiveLedger(db, groupIds)` returns non-voided expenses, shares and settlements per group — the single source of balance inputs for the dashboard and group page (R5.1, R10.3).
- No SQL `SUM` over money (it returns `numeric` → string); aggregation happens in `computeBalances`.

### Auth service — `src/server/auth/`

- `requestCode(email, ip)`
  1. Normalize email (trim + lower-case, R1.2).
  2. Count `login_requests` for the email (> 5) and the IP (> 20) in the last 15 min → `RateLimited` (R1.11). Counts are best-effort under concurrent bursts; the per-request attempt cap below is the hard bound (documented in README).
  3. ~~In one transaction: `UPDATE login_requests SET invalidated_at = now()` for that email's unused requests (R1.8), then insert the new request (step 4).~~ (CR: two concurrent requests with no unused row both update zero rows and both insert, leaving two active codes)
  3. In one transaction: first `SELECT pg_advisory_xact_lock(hashtext('login:' || $email))` (serializes all sign-in writes for the normalized email, even when no row exists yet), then `UPDATE login_requests SET invalidated_at = now()` for that email's unused requests (R1.8), then insert the new request (step 4). (CR: per-email serialization)
  4. Code = `crypto.randomInt(0, 1_000_000)` zero-padded to 6 digits; store `HMAC-SHA-256(AUTH_SECRET, requestId + ":" + code)` (R1.5).
  5. Send via mailer. Always respond `200 {ok:true}` (R1.4).
- `verifyCode(email, code)` — all counters are atomic SQL:
  0. Steps 1–4 run in one transaction that first takes the same `pg_advisory_xact_lock(hashtext('login:' || $email))` as `requestCode`, so the email-wide count, the attempt reservation, the failure record and the consume are serialized per email and cannot interleave with a new sign-in request. (CR: concurrent verifications could each read 9 wrong codes before any reserved an attempt)
  1. ~~Wrong-code count: `SELECT COALESCE(SUM(attempts),0) - COUNT(consumed_at) AS wrong FROM login_requests WHERE email = $1 AND created_at > now() - interval '1 hour'` (cast with `Number()`, pg returns a string); `wrong >= 10` → 429 (R1.10). Correct codes don't count.~~ (CR: windowed on the request's `created_at`, not the submission time, so wrong codes submitted in the last hour against an older request were missed)
  1. Wrong-code count: `SELECT count(*) AS wrong FROM login_failures WHERE email = $1 AND created_at > now() - interval '1 hour'` (cast with `Number()`, pg returns a string); `wrong >= 10` → 429 (R1.10). Only mismatches insert a `login_failures` row (step 3), so correct codes don't count. (CR: count by submission time)
  2. Reserve an attempt on exactly one row: `UPDATE login_requests SET attempts = attempts + 1 WHERE id = (SELECT id FROM login_requests WHERE email = $1 AND consumed_at IS NULL AND invalidated_at IS NULL AND created_at > now() - interval '10 minutes' ORDER BY created_at DESC LIMIT 1) AND attempts < 5 RETURNING id, attempts, code_hmac` (R1.6, R1.8). No row → `invalid_code`.
  3. Compare digests with `crypto.timingSafeEqual` (R1.13). Mismatch → if `attempts = 5` set `invalidated_at` (R1.9); return `invalid_code`.
     - Mismatch also inserts `login_failures (email)` in the same transaction, recording the submission time for step 1. (CR: count by submission time)
  4. ~~Match → `UPDATE … SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL RETURNING id` (R1.7).~~ (CR: checked only `consumed_at`, so a request invalidated after reservation could still create a session) No row (lost a race) → `invalid_code`. Otherwise upsert user `ON CONFLICT (email)` (R1.3, R1.14) and create a session.
     - Match → `UPDATE … SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL AND created_at > now() - interval '10 minutes' RETURNING id` (R1.6–R1.8); no row → `invalid_code` as above. (CR: recheck validity when consuming)
- Sessions (`session.ts`): token = 32 random bytes, base64url (R2.1); store `SHA-256(token)` (R2.2); cookie `sid`: `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`, `Secure` in production (R2.3); `getSession()` rejects `created_at` older than 30 days or `revoked_at` set (R2.4); `signOut()` sets `revoked_at` (R2.5).
- `requireUser()` server helper, called at the top of each protected page (`/`, `/groups/[id]`, `/invite/[token]`): no session → redirect `/sign-in?next=<path>`; `display_name` null → redirect `/welcome` (R1.15). `/sign-in` and `/welcome` don't call it, so there is no redirect loop. ~~`next` is honoured only if it matches `^/(?!/)` (no open redirect).~~ (CR: `/\evil.example` passes that regex but the URL parser treats `\` as `/`, an open redirect) `safeNext(next)`: `u = new URL(next, APP_ORIGIN)`; honour it only if `u.origin === new URL(APP_ORIGIN).origin`, redirecting to `u.pathname + u.search + u.hash`; otherwise `/` (no open redirect). (CR: origin comparison)
- **Crypto rationale** (goes into README): a 6-digit code has only 10⁶ values, so an unkeyed hash would be brute-forced offline instantly from a DB leak; HMAC with a server secret prevents that. Session and invite tokens carry ≥ 128 bits of entropy, so a fast unkeyed SHA-256 suffices. No password hashing (argon2) because there are no passwords. Trade-off: an attacker can lock a victim out for an hour by burning attempts (R1.10/R1.11) — accepted and documented.
- **Client IP**: `x-real-ip`, else the first `x-forwarded-for` entry. Vercel's edge overwrites `X-Forwarded-For` to prevent spoofing (R1.12); documented as a deployment assumption.

### Mailer — `src/server/mailer.ts`

- `sendCode(email, code)`; transport from `EMAIL_TRANSPORT`: `resend` (prod), `console` (dev), `file` (tests/e2e: appends JSON lines to `.tmp/outbox.jsonl`).
- Guard evaluated lazily inside `getMailer()` (not at import, so `next build` is unaffected): if `VERCEL_ENV === 'production'` and transport ≠ `resend` → throw (R1.16). The `resend` transport never logs codes; no response ever contains one.

### Groups service — `src/server/groups.ts`

- `createGroup(userId, name, currency)` → group + first member + audit `group.created` and `member.joined` in one transaction (R3.1, R8.1). No code path updates `groups`; `forbid_mutation()` is attached to `groups` for `UPDATE`/`DELETE`, which also makes the currency immutable (R3.3).
- `createInvite(groupId, userId)` → 16 random bytes base64url; store `SHA-256(token)` (R3.4, R3.5).
- `joinByInvite(token, userId)` → unknown or older than 7 days → `NotFound` (R3.6); insert member `ON CONFLICT DO NOTHING`; audit only when a row was inserted; returns `{groupId}` either way (R3.7, R3.8).
- `listGroupsWithBalance(userId)` (R3.9).
- `requireMember(db, groupId, userId)` lives in `src/server/membership.ts` (shared by `withApi`, groups and ledger) → `NotFound` for non-members (R3.10).

### Ledger service — `src/server/ledger.ts`

- `createExpense(tx, ctx, input)`, `createSettlement(tx, ctx, input)`, `voidRecord(tx, ctx, {type, id})` — run inside the idempotency transaction, each writing its audit event in the same transaction (R4.13, R8.1). Lookups by record id always filter by `group_id` → `NotFound` on mismatch (R3.11); composite FKs back this up.
- `voidRecord` does `INSERT INTO voids … ON CONFLICT DO NOTHING RETURNING id`; no row → throw `AlreadyVoided`, which rolls back the transaction (and its idempotency key) and maps to 409 (R10.5). No pre-check and no unique-violation handling, so the transaction is never left aborted.
- `getGroupView(groupId)` → members, expenses (with shares + voided flag), settlements (+ voided flag), balances, plan, activity feed (R4.16, R5, R8.3, R10.6).

### HTTP — `src/server/http/` + `src/app/api/`

`withApi(handler, opts)` applies, in order: origin check → session (401) → membership (404) → raw body read + hash → zod validation (400) → idempotency transaction (when `opts.idempotent`) → handler. It maps domain errors to statuses (see Error Handling). GET handlers never write (R2.7).

- `opts.public: true` skips the session and membership steps (origin check, body read and validation still apply); used only by `POST /api/auth/request-code` and `POST /api/auth/verify`, which must work for a visitor with no session. Every other handler keeps the session check and 401. (CR: the unconditional session step blocked sign-in)

- **Cookies in handlers**: `withApi` reads the session from `req.headers.get('cookie')` (parses `sid`); verify/sign-out set or clear the cookie with `NextResponse.cookies.set` on the returned response. `cookies()` from `next/headers` is used only in server components via `requireUser()`, so handlers stay pure `Request → Response` and are directly testable.
- **Origin check** (R2.6): `allowedOrigins = [APP_ORIGIN, VERCEL_URL && "https://" + VERCEL_URL]` (filtered); ~~reject when `Origin` is absent or not listed.~~ reject when `Origin` is present and not listed (any method), or absent on a state-changing method; an absent `Origin` on `GET`/`HEAD` passes (CR: browsers omit `Origin` on same-origin GET/HEAD; R2.6 covers state-changing requests and GET never writes, R2.7). Tests send `Origin: APP_ORIGIN`.
- **Idempotency** (`idempotency.ts`): key must be a UUID (400, R7.2); `endpoint` = method + concrete path, e.g. `POST /api/groups/<uuid>/expenses`, so a key can't replay across groups (R7.3); flow as in the sequence diagram (R7.5–R7.8).

| Method & path | Purpose | Idempotent | Req |
|---|---|---|---|
| `POST /api/auth/request-code` | send code | no (rate-limited) | R1 |
| `POST /api/auth/verify` | verify, set cookie | no | R1, R2 |
| `POST /api/auth/sign-out` | revoke session | no | R2.5 |
| `POST /api/me/display-name` | set display name | no | R1.15 |
| `POST /api/groups` | create group | no | R3.1 |
| `POST /api/groups/:id/invites` | create invite link | no | R3.4 |
| `POST /api/invites/:token/join` | join group → `{groupId}` | no (naturally idempotent) | R3.7, R3.8 |
| `POST /api/groups/:id/expenses` | add expense | **yes** | R4, R7 |
| `POST /api/groups/:id/settlements` | record settlement | **yes** | R6, R7 |
| `POST /api/groups/:id/voids` | void `{type, id}` | **yes** | R10, R7 |

### UI — `src/app/`

Pages: `/sign-in` (email → code steps), `/welcome` (display name), `/` dashboard (R3.9), `/groups/[id]` (balances, settlement plan with "Record this payment" buttons that prefill the settlement form (R6.4), expenses, settlements, activity feed, add/void actions, invite-link button), `/invite/[token]` (read-only GET: group name + "Join" button doing a client `fetch` then `router.push`; members are redirected straight to the group, R3.8).

`useIdempotentSubmit()` creates `crypto.randomUUID()` when a form mounts (R7.9) and keeps it until a 2xx response; on network error/5xx it shows a "Retry" button that resends the same key (R7.10). Styling: Tailwind, no component library.

### Compliance tooling — `scripts/`

- `fp.sh <path>` — prints the expected `nexxo-fp` hash for a path (agents use it while writing files).
- `check-fingerprints.mjs` — `git ls-files`; skip `*.json`, lockfiles, images/binaries and `LICENSE` (plain text with no comment syntax; listed in AGENTS.md); the first line (after a shebang) must contain `nexxo-fp: <expected>`; prints each offender with its expected value; exit 1 on any (R9.1).
- After `drizzle-kit generate`, prepend `-- nexxo-fp: …` to each new migration SQL before it is first applied (`drizzle/meta/*.json` is skipped as JSON).
- `check-commit-trailers.sh <range>` — every commit's last non-empty line matches `^Agent: .+ / .+$` (R9.2).

### Local setup & CI

- `pnpm dev:local` (R9.5): `docker compose up -d --wait db` → `drizzle-kit migrate` → `next dev`. `.env.example` holds dev defaults (`EMAIL_TRANSPORT=console`).
- Shared composite action `.github/actions/setup-node-pnpm/action.yml` (copied from the `open-monorepo` reference): `pnpm/action-setup@v4` → `actions/setup-node@v4` (Node 22, pnpm cache) → `pnpm install --frozen-lockfile`.
- ~~Both workflows: `runs-on: [self-hosted, linux]` (R11.6). Runner prerequisites: runs directly on a Linux host (not inside a container) as a dedicated unprivileged user in the `docker` group, registered `--ephemeral` where possible; Playwright Chromium system libraries pre-installed once.~~ (CR: GitHub-hosted runners — free for public repos, ephemeral VMs)
- Both workflows: `runs-on: ubuntu-latest` (R11.8). No runner setup or prerequisites.
- ~~**Fork protection** (R11.7). *Primary control:* repo setting Actions → Fork pull request workflows = "Require approval for all external contributors"; a maintainer approves only after reviewing any `.github/` diff (a fork PR supplies its own workflow file, so an `if:` alone can be deleted by the attacker). *Defence in depth:* each job's `if:` (below). `pull_request_target` and `workflow_run` are never used. Workflows use no repository secrets (test env values are dummies). Third-party actions are pinned to full commit SHAs with the tag in a comment.~~ (CR: removed with R11.7)
- **Workflow hardening** (kept): `pull_request_target` and `workflow_run` are never used; workflows use no repository secrets (test env values are dummies); third-party actions pinned to full commit SHAs with the tag in a comment.
- Both workflows: `concurrency` block from the reference, `timeout-minutes: 20`, and job guard ~~`if: ${{ !startsWith(github.head_ref || github.ref_name, 'dependabot/') && (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository) }}`~~ ~~`if: ${{ !startsWith(github.head_ref || github.ref_name, 'dependabot/') }}` (CR: fork guard dropped; fork PRs are safe on hosted runners).~~ (CR: a skipped job reports success to required checks, so Dependabot PRs could merge without R9.4/R11.1–R11.2 checks) no job guard — every PR, including `dependabot/` branches, runs both workflows (CR: Dependabot guard dropped). `package.json` pins `"packageManager": "pnpm@10.x.y"` (required by `pnpm/action-setup`).
- `.github/workflows/ci.yml` (R9.4) — `permissions: {contents: read}`; triggers `push`/`pull_request` on `master`; job "Lint, Typecheck, Build & Test" with service `postgres:16` (`POSTGRES_DB: app_test`, `pg_isready` health check, `ports: ['5432']` → random host port ~~to avoid clashes on a shared box~~, harmless on hosted runners), `DATABASE_URL_TEST: postgres://postgres:postgres@localhost:${{ job.services.postgres.ports['5432'] }}/app_test`. Steps: checkout (`fetch-depth: 0`) → setup action → `pnpm lint` → `pnpm typecheck` → `pnpm build` → `pnpm test` (unit + integration) → ~~`pnpm exec playwright install chromium`~~ `pnpm exec playwright install --with-deps chromium` (CR: hosted runner has sudo) → `pnpm e2e` (Playwright `webServer` runs `next start` on the existing build with `EMAIL_TRANSPORT=file`, `APP_ORIGIN=http://localhost:3000`) → upload Playwright report on failure → `pnpm check:fp` → on PRs `scripts/check-commit-trailers.sh origin/${{ github.base_ref }}..HEAD`.
- `.github/workflows/security.yml` (R11.1–R11.5) — `permissions: {contents: read, pull-requests: write}`; triggers `push`/`pull_request` on `master` + weekly cron `0 0 * * 0`; setup = `pnpm/action-setup` + `actions/setup-node` only (no install needed). Steps:
  - *Report* (continue-on-error): `pnpm audit --audit-level=high | tee audit.txt`; Trivy `scan-type: fs`, `scanners: vuln,secret`, `severity: CRITICAL,HIGH`, `exit-code: 0`, `skip-dirs: node_modules,.next,.tmp`, table output → `$GITHUB_STEP_SUMMARY` + one PR comment marked `<!-- security-scan-comment -->` (`peter-evans/find-comment@v3` + `create-or-update-comment@v4`, ~~`if: always()`~~ `if: always() && github.event.pull_request.head.repo.full_name == github.repository` — skipped for fork PRs, whose token is read-only, R11.9). The comment steps are `continue-on-error: true`, so a Dependabot PR (same repo, but its token is read-only) still passes when the comment write is refused. (CR: Dependabot guard dropped)
  - *Gate* (exit codes, no text parsing; R11.4): `pnpm audit --audit-level=critical`; Trivy `scanners: vuln`, `severity: CRITICAL`, `exit-code: 1`; Trivy `scanners: secret`, all severities, `exit-code: 1`. Any failing gate fails the job.
  - HIGH findings are reported, not blocking, so a transitive advisory with no fix can't halt delivery under the time budget; documented in README.

## Data Models

Ids are `uuid default gen_random_uuid()` except `audit_events.id` (`bigserial`, gives feed order). Money columns use the `money` custom type over `bigint` (R4.14). Timestamps are `timestamptz default now()`.

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ members : joins
  groups ||--o{ members : has
  groups ||--o{ invites : has
  groups ||--o{ expenses : has
  expenses ||--|{ expense_shares : splits
  members ||--o{ expense_shares : owes
  groups ||--o{ settlements : has
  expenses ||--o| voids : voided_by
  settlements ||--o| voids : voided_by
  groups ||--o{ audit_events : logs
  users ||--o{ idempotency_keys : owns
```

| Table | Columns and constraints |
|---|---|
| `users` | id, email `UNIQUE` (normalized), display_name null, created_at |
| `login_requests` | id, email, ip, code_hmac, attempts int default 0, created_at, consumed_at null, invalidated_at null; indexes (email, created_at), (ip, created_at) |
| `login_failures` | id, email (normalized), created_at; index (email, created_at) — one row per wrong code submitted, counted for R1.10 (CR: count by submission time) |
| `sessions` | id, user_id → users, token_hash `UNIQUE`, created_at, revoked_at null |
| `groups` | id, name, currency `CHECK IN ('USD','EUR','GBP','JPY','VND')`, created_by, created_at |
| `members` | group_id, user_id, joined_at; PK (group_id, user_id) |
| `invites` | id, group_id, token_hash `UNIQUE`, created_by, created_at |
| `expenses` | id, group_id, payer_id, description, amount `CHECK > 0`, spent_on date, split_type `CHECK IN ('equal','exact')`, created_by, created_at; `UNIQUE (group_id, id)`; FK (group_id, payer_id) → members |
| `expense_shares` | expense_id, group_id, user_id, amount `CHECK >= 0`; PK (expense_id, user_id); FK (group_id, expense_id) → expenses(group_id, id); FK (group_id, user_id) → members |
| `settlements` | id, group_id, from_user, to_user, amount `CHECK > 0`, `CHECK (from_user <> to_user)`, created_by, created_at; `UNIQUE (group_id, id)`; FKs (group_id, from_user) and (group_id, to_user) → members |
| `voids` | id, group_id, expense_id null, settlement_id null, voided_by, created_at; `CHECK (num_nonnulls(expense_id, settlement_id) = 1)`; `UNIQUE (expense_id)`, `UNIQUE (settlement_id)` (R10.4); FK (group_id, expense_id) → expenses(group_id, id); FK (group_id, settlement_id) → settlements(group_id, id) |
| `audit_events` | id bigserial, group_id, actor_id, type, payload jsonb, created_at; index (group_id, id DESC) |
| `idempotency_keys` | user_id, endpoint, key uuid, request_hash, response_status null, response_body jsonb null, created_at; PK (user_id, endpoint, key) |

Notes:

- `expense_shares.amount >= 0` because an equal split of 1 minor unit across 3 people legitimately yields 1, 0, 0; the exact-split "every share positive" rule (R4.11) lives in the domain layer.
- Composite FKs make "payer/participant/settler is a member of this group" (R4.6, R6.2) and "void targets a record of the same group" (R3.11) database guarantees.
- **Append-only** (R8.2): one plpgsql function `forbid_mutation()` that raises, attached `BEFORE UPDATE OR DELETE … FOR EACH ROW` and `BEFORE TRUNCATE … FOR EACH STATEMENT` on `expenses`, `expense_shares`, `settlements`, `voids`, `audit_events`, plus `UPDATE`/`DELETE` on `groups`. Hand-written SQL migration after the drizzle-generated one.
- Balance query: non-voided rows via `LEFT JOIN voids … WHERE voids.id IS NULL`, fed to `computeBalances`; never stored.
- Audit event types: `group.created`, `member.joined`, `expense.created`, `settlement.created`, `expense.voided`, `settlement.voided`. Payload = the created row (amounts as integers).

## Error Handling

| Class | Source | HTTP | Client behaviour |
|---|---|---|---|
| `ValidationError` | zod / domain (amount, split, self-settlement) | 400 | inline field errors |
| Missing/invalid `Idempotency-Key` | idempotency guard | 400 | bug; should not happen from the UI |
| Invalid/expired/used code | auth | 400 `{error:"invalid_code"}` | one message for all three cases |
| `Unauthenticated` | no/expired/revoked session | 401 | redirect to `/sign-in` |
| `ForbiddenOrigin` | origin check | 403 | generic error |
| `NotFound` | non-member, wrong group, unknown/expired invite | 404 | "not found" state |
| `AlreadyVoided` | void insert returned no row | 409 | refresh view; shows as voided |
| `IdempotencyMismatch` | same key, different body hash | 422 | generic error; a new key on next form open |
| `RateLimited` | auth limits | 429 | "try again later", no enumeration |
| Unexpected (incl. `fromDbInt` overflow, append-only trigger) | anywhere | 500 | generic error; logged server-side with a request id, never the body or a code |

Network failure or 5xx on an idempotent form: the key is kept and the user can retry safely. Errors never include stack traces or reveal whether an email exists.

## Testing Strategy

| Level | Tool | Covers |
|---|---|---|
| Unit | Vitest | `parseAmount` edge table (`"0"`, `"0.00"`, `"1.234"` for USD, `"1."`, `".5"`, `"-1"`, `"1e3"`, `" 1"`, full-width digits, 1e9 boundary, JPY with decimals); `formatAmount`; `allocateEqual`; `validateExact`; `settlementPlan` tie-breaks; `fromDbInt` overflow; code HMAC + session token helpers; `next` redirect validation (CR: incl. `/\evil.example`, `//evil.example`, `https://evil.example` → `/`) |
| Property | fast-check | balances of any generated group (members, expenses, both split types, settlements, voids) sum to 0 (R5.2); `allocateEqual` sums to total with shares differing by ≤ 1; applying `settlementPlan` zeroes all balances in ~~≤ n−1 transfers~~ ≤ max(0, n−1) transfers, n = members with a non-zero balance (CR: all-zero balances → empty plan) |
| Integration | Vitest + real Postgres (`app_test`) | parallel voids of one expense with different keys → one 201, one 409, one void row; auth (rate limits, lockout, invalidation of earlier codes, identical responses for known/unknown email, **20 parallel wrong codes leave attempts ≤ 5**, session expiry/revocation); idempotency (replay returns identical body, mismatch → 422, **10 parallel identical requests → exactly 1 expense**, parallel same-key void → identical 201s); void with new key → 409; append-only triggers reject UPDATE/DELETE/TRUNCATE; cross-group id → 404; non-member → 404; missing Origin → 403 |
| E2E smoke | Playwright against `next build && next start`, `EMAIL_TRANSPORT=file` | two users: sign up, create group, invite + join, add expense, see balances, record the suggested settlement, balances reach zero, void shows in activity |
| Compliance | scripts | fingerprints + commit trailers in CI |
| Security | `pnpm audit`, Trivy (vuln + secret) | dependency advisories and committed secrets on every PR/push + weekly |

**Integration isolation:** Vitest `globalSetup` connects to `DATABASE_URL_TEST` (Docker database `app_test`, created by a compose init script), refuses to run unless the database name ends in `_test`, runs `DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;` and then `migrate()` from `drizzle-orm/node-postgres/migrator` (DROP is not blocked by row/TRUNCATE triggers; dropping `drizzle` resets the migration journal). Integration files run with `fileParallelism: false`; each test creates fresh random users and groups (all reads are group-scoped), so nothing is cleaned up and the append-only triggers stay on. Route handlers are tested by calling the exported handlers with `Request` objects. These suites are the "evaluations used to check the agents' code" the brief asks for; the README links to them.

## References

- Requirements: [requirements.md](./requirements.md)
- Vercel request headers (X-Forwarded-For overwritten to prevent spoofing): https://vercel.com/docs/headers/request-headers
- Resend sending restrictions (a verified domain is required to email arbitrary recipients): https://resend.com/docs/knowledge-base/403-error-resend-dev-domain
- Deployment prerequisites (not code tasks): a domain verified in Resend, a Neon database, Vercel env vars `DATABASE_URL` (pooled), `DATABASE_URL_UNPOOLED`, `AUTH_SECRET` (32 random bytes), `APP_ORIGIN`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_TRANSPORT=resend`.
