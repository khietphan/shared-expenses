<!-- nexxo-fp: 6ec5fe75 -->
# Agent log — spec requirements

- **Tool / model**: Claude Code / claude-opus-5-5 (specs-developer workflow)
- **Task**: Write AGENTS.md (candidate code, fingerprint/log/commit rules) and draft EARS requirements for the Shared Expenses app.
- **Files changed**: AGENTS.md, specs/shared-expenses/requirements.md, agent-log/20261216-083723-spec-requirements.md
- **Verification**:
  - Candidate code 6286432086013239 checked with a Luhn script.
  - Fingerprints computed with `printf '%s' "<code>:<path>" | shasum -a 256 | cut -c1-8`.
  - spec-reviewer-agent EARS audit: 4 compound-SHALL errors found and fixed.
  - Adversarial challenger round 1: 15 findings (6 high) — applied (code-only OTP, per-email lockout, DB-backed rate limits, fail-closed Origin, currency list, idempotency semantics, atomic audit, invite hashing/expiry, README/deploy criteria).
  - Adversarial challenger round 2: 10 findings (4 high) — applied (POST-only invite join, unique void constraint, email normalisation, cross-group 404, simplified BIGINT/share-sum rules, raw-body payload hash, EARS cleanups).
  - User replaced manual approval gates with the 2 challenger rounds.
