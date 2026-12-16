<!-- nexxo-fp: d1d4f6bc -->
# Requirements Document

## Introduction

Shared Expenses is a small fintech web app for the Nexxo Technical Lead test. People sign in with an emailed one-time code, create groups, and log what they spend. The app shows each member's net balance, works out a short list of who owes whom, and records settlements.

The focus is correct money handling: integer minor units, deterministic rounding, idempotent writes, and an append-only record of every change. Scope is v1 core: one currency per group (from a small supported list), equal and exact splits, voids, and no real payment movement (settlements are recorded, not executed). The app is a single Next.js app backed by Postgres, deployed publicly with open signup.

Moved to design (implementation detail, not behaviour): balances derived from records, never a mutated running total; idempotency record + created record + stored response share one transaction guarded by a unique (user, endpoint, key) constraint.

Decision log: magic links were dropped in favour of code-only sign-in because mail scanners prefetch links (silently consuming them) and a second secret doubles the auth surface.

## Requirements

### Requirement 1 — Passwordless sign-in (email one-time code)

**User Story**: As a visitor, I want to sign up and sign in with just my email, so that I don't have to manage a password.

#### Acceptance Criteria

1. WHEN a visitor submits a syntactically valid email THEN the system SHALL email a single-use 6-digit code.
2. The system SHALL trim and lower-case an email before any lookup, rate-limit count or account creation.
3. The database SHALL enforce a unique constraint on the normalized user email.
4. WHEN a sign-in is requested THEN the system SHALL return the same response whether or not the email belongs to an existing account.
5. The system SHALL store only an HMAC-SHA-256 digest of each code, keyed with a server secret.
6. IF a code is older than 10 minutes THEN the system SHALL reject it.
7. WHEN a code is successfully verified THEN the system SHALL mark its sign-in request as consumed.
8. WHEN a new sign-in request is created for an email THEN the system SHALL invalidate every earlier unused sign-in request for that email.
9. IF 5 incorrect codes are submitted for one sign-in request THEN the system SHALL invalidate that request.
10. IF 10 incorrect codes are submitted for one email within 1 hour THEN the system SHALL reject further code submissions for that email with HTTP 429.
11. IF more than 5 sign-in requests for one email, or more than 20 from one client IP, are recorded in the database within the last 15 minutes THEN the system SHALL reject the request with HTTP 429.
12. The system SHALL determine the client IP from the hosting platform's trusted header, not from a client-supplied `X-Forwarded-For` chain.
13. The system SHALL compare code digests in constant time.
14. WHEN an email with no account is verified THEN the system SHALL create the user account.
15. WHILE a signed-in user has no display name THE system SHALL redirect them to a display-name form.
16. WHILE running in production THE system SHALL NOT write sign-in codes to logs or responses.

### Requirement 2 — Sessions

**User Story**: As a signed-in user, I want to stay signed in safely, so that I'm not asked to log in constantly and my session can't be stolen easily.

#### Acceptance Criteria

1. WHEN verification succeeds THEN the system SHALL create a new session identified by a 256-bit random token.
2. The system SHALL store only the SHA-256 hash of the session token.
3. The system SHALL deliver the session token in a cookie marked `HttpOnly`, `Secure` (in production) and `SameSite=Lax`.
4. IF a session is older than 30 days THEN the system SHALL treat the request as unauthenticated.
5. WHEN a user signs out THEN the system SHALL revoke the session server-side.
6. IF a state-changing request has an `Origin` header that is absent or does not match the app origin THEN the system SHALL reject it with HTTP 403.
7. The system SHALL NOT change server state in response to a GET or HEAD request.

### Requirement 3 — Groups and membership

**User Story**: As a user, I want to create a group and invite people, so that we can track shared spending together.

#### Acceptance Criteria

1. WHEN a user creates a group with a name and a supported currency THEN the system SHALL create the group with that user as its first member.
2. The system SHALL support exactly these currencies with their ISO 4217 minor-unit exponents: USD (2), EUR (2), GBP (2), JPY (0), VND (0).
3. The system SHALL NOT allow a group's currency to be changed after creation.
4. WHEN a member requests an invite link THEN the system SHALL return a URL carrying a random invite token of at least 128 bits.
5. The system SHALL store only the SHA-256 hash of an invite token.
6. IF an invite token is older than 7 days THEN the system SHALL reject it.
7. WHEN a signed-in non-member submits the join form on a valid invite page THEN the system SHALL add that user to the group.
8. IF a user who is already a member opens an invite link THEN the system SHALL redirect to the group without changing membership.
9. WHEN a user views their dashboard THEN the system SHALL list every group they belong to, with their net balance in each.
10. IF a non-member requests any group resource THEN the system SHALL respond with HTTP 404.
11. IF a referenced expense or settlement does not belong to the requested group THEN the system SHALL respond with HTTP 404.

### Requirement 4 — Record an expense

**User Story**: As a group member, I want to log an expense and how it is split, so that the group knows who owes what.

#### Acceptance Criteria

1. WHEN a member submits an expense with a description, total amount, payer, date, participants and split type THEN the system SHALL record the expense together with one share per participant.
2. The system SHALL accept an amount only if it matches `^[0-9]+(\.[0-9]+)?$`.
3. The system SHALL convert amounts to integer minor units by string manipulation, without floating-point arithmetic.
4. IF an amount has more decimal places than the group currency's exponent THEN the system SHALL reject it with a validation error.
5. IF the total is zero or exceeds 1,000,000,000 minor units THEN the system SHALL reject the expense with a validation error.
6. IF the payer or any participant is not a group member THEN the system SHALL reject the expense.
7. IF an expense has no participants THEN the system SHALL reject it with a validation error.
8. IF a participant appears more than once THEN the system SHALL reject the expense.
9. WHERE the split type is `equal` THE system SHALL divide the total so that shares differ by at most one minor unit, giving the leftover units one each to participants in ascending member-ID order.
10. WHERE the split type is `exact` THE system SHALL reject the expense unless exactly one share is given for each listed participant.
11. WHERE the split type is `exact` THE system SHALL reject the expense unless every share is a positive amount.
12. WHERE the split type is `exact` THE system SHALL reject the expense unless the shares sum exactly to the total.
13. The system SHALL insert an expense and all of its shares in one database transaction.
14. The system SHALL store all money amounts in `BIGINT` columns.
15. IF a `BIGINT` value read from the database exceeds `Number.MAX_SAFE_INTEGER` THEN the system SHALL throw an error instead of losing precision.
16. WHEN an expense is recorded THEN the system SHALL show it in the group's expense list with payer, amount, date and each participant's share.

### Requirement 5 — Balances and simplified debts

**User Story**: As a group member, I want to see who owes whom, so that we can settle with as few payments as possible.

#### Acceptance Criteria

1. The system SHALL compute each member's net balance as (total paid for non-voided expenses) − (total of their shares in non-voided expenses) + (non-voided settlements they paid) − (non-voided settlements they received).
2. The repository SHALL include a property-based test asserting that member balances of any generated group sum to zero.
3. WHEN a member views the group THEN the system SHALL show a suggested settlement plan that brings every balance to zero.
4. The system SHALL build the settlement plan by repeatedly matching the largest debtor with the largest creditor, breaking ties by ascending member ID, and transferring the smaller of the two absolute balances.
5. ~~The system SHALL produce a settlement plan of at most (members with a non-zero balance − 1) transfers.~~ (CR: the bound is −1 when every balance is zero, which the empty plan cannot satisfy)
6. The system SHALL produce a settlement plan of at most max(0, members with a non-zero balance − 1) transfers. (CR: replaces R5.5)

### Requirement 6 — Settle up

**User Story**: As a group member, I want to record a payment I made to another member, so that our balances reflect it.

#### Acceptance Criteria

1. WHEN a member records a settlement with a payer, a recipient and a positive amount THEN the system SHALL store the settlement.
2. IF the payer and recipient are the same member, or either is not a group member, THEN the system SHALL reject the settlement.
3. The system SHALL validate settlement amounts with the same rules as expense totals (R4.2–R4.5).
4. WHEN a member picks a suggested transfer from the settlement plan THEN the system SHALL prefill the settlement form with its payer, recipient and amount.

### Requirement 7 — Idempotent writes

**User Story**: As a user on a flaky connection, I want retries to be safe, so that a double-tap or network retry never duplicates an expense, settlement or void.

#### Acceptance Criteria

1. The system SHALL require an `Idempotency-Key` on every request that creates an expense, a settlement or a void.
2. IF the `Idempotency-Key` is missing or not a UUID THEN the system SHALL reject the request with HTTP 400.
3. The system SHALL scope idempotency keys to (user, endpoint).
4. The system SHALL compare payloads by the SHA-256 of the raw request body bytes.
5. WHEN a request repeats an already-processed key with the same payload THEN the system SHALL return the stored response.
6. IF a request reuses a key with a different payload THEN the system SHALL reject it with HTTP 422.
7. WHEN a concurrent request loses the unique-constraint race THEN the system SHALL return the stored response of the winning request.
8. The system SHALL store responses only for successful (2xx) requests.
9. WHEN the user opens a new expense, settlement or void form THEN the client SHALL generate a new UUID `Idempotency-Key`.
10. WHEN the client retries a submit THEN the client SHALL resend the `Idempotency-Key` of the original attempt.

### Requirement 8 — Append-only audit trail

**User Story**: As a group member, I want a full history of what changed, so that I can trust the numbers.

#### Acceptance Criteria

1. WHEN an expense, settlement, group or membership is created, or an expense or settlement is voided, THEN the system SHALL append an audit event (actor, timestamp, event type, payload) in the same database transaction as the change.
2. The database SHALL reject `UPDATE`, `DELETE` and `TRUNCATE` on expense, share, settlement, void and audit tables.
3. WHEN a member opens the group activity feed THEN the system SHALL list the group's audit events newest first.

### Requirement 9 — Repository, verification and delivery

**User Story**: As the test reviewer, I want the agent rules, money logic and security choices checked and documented, so that I can trust the agent-written code.

#### Acceptance Criteria

1. The repository SHALL provide a check that fails when a non-exempt tracked file lacks a correct `nexxo-fp` fingerprint.
2. The repository SHALL provide a check that fails when a commit message does not end with an `Agent: <tool> / <model>` line.
3. The repository SHALL include automated tests for money parsing, split allocation, balance computation, debt simplification, idempotency and append-only enforcement.
4. WHEN a pull request or push to the main branch occurs THEN CI SHALL run lint, type-check, build, tests and the compliance checks.
5. The repository SHALL provide a one-command local setup that starts Postgres, applies migrations and runs the app.
6. The repository SHALL include a README that explains the auth method, every cryptographic primitive used and why, how secrets and sessions are stored, and the security/UX trade-offs, including the targeted-lockout denial-of-service accepted by R1.10/R1.11.
7. The system SHALL be deployed at a public URL where any visitor can sign up.

### Requirement 10 — Void an expense or settlement

**User Story**: As a group member, I want to void an expense or settlement entered by mistake, so that balances stay correct without erasing history.

#### Acceptance Criteria

1. WHEN a member voids an expense or settlement THEN the system SHALL append a void record that references the original and the acting member.
2. The system SHALL allow any group member to void any expense or settlement in that group.
3. The system SHALL exclude voided expenses and settlements from balance computation.
4. The database SHALL enforce at most one void record per expense or settlement via a unique constraint.
5. IF inserting a void violates that constraint THEN the system SHALL reject the void with HTTP 409.
6. WHEN a voided record is listed THEN the system SHALL display it as voided.

### Requirement 11 — CI security checks and runners

**User Story**: As the maintainer, I want automated security scanning ~~on self-hosted runners~~ on GitHub-hosted runners (CR: GitHub-hosted runners — free for public repos, ephemeral VMs), so that vulnerable dependencies or leaked secrets are caught before merge.

#### Acceptance Criteria

1. WHEN a pull request or push to the main branch occurs THEN CI SHALL run a dependency audit (`pnpm audit`).
2. WHEN a pull request or push to the main branch occurs THEN CI SHALL run a Trivy filesystem scan for vulnerabilities and committed secrets.
3. The security workflow SHALL also run on a weekly schedule.
4. IF the dependency audit or the Trivy scan reports a CRITICAL finding, or Trivy detects a secret, THEN the security workflow SHALL fail.
5. WHEN the security workflow runs on a pull request THEN CI SHALL create or update one PR comment summarising HIGH and CRITICAL findings.
6. ~~The CI and security workflows SHALL run on self-hosted runners.~~ (CR: replaced by R11.8)
7. ~~IF a pull request comes from a fork THEN the workflows SHALL NOT run its code on self-hosted runners.~~ (CR: removed — hosted runners are ephemeral VMs and fork PRs get a read-only token without secrets)
8. The CI and security workflows SHALL run on GitHub-hosted `ubuntu-latest` runners. (CR: GitHub-hosted runners — free for public repos, ephemeral VMs)
9. IF the security workflow runs on a pull request from a fork THEN the workflow SHALL skip the PR comment step. (CR: added — fork PRs get a read-only token)
