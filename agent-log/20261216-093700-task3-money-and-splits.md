<!-- nexxo-fp: 687e4e20 -->
# Agent log — Task 3: Domain: money and splits

- **Tool / model**: Claude Code / claude-opus-5-5 (dev-orchestrator lane `w2-t3`, task 3 only)
- **Task**: Task 3 in `specs/shared-expenses/tasks.md`.
  - 3.1 `src/domain/money.ts`: `CURRENCIES` (USD/EUR/GBP exponent 2, JPY/VND exponent 0), `parseAmount` (string → integer minor units by string manipulation; rejects bad format, too many decimals, zero, > 1e9), `formatAmount` (pad + insert decimal point, no division, signs negatives) and `ValidationError`.
  - 3.2 `src/domain/split.ts`: `Share` type, `allocateEqual` (ids sorted ascending, remainder one unit each in id order; rejects empty or duplicate participants) and `validateExact` (exactly one positive integer share per participant, exact sum, no duplicates; returns shares sorted by id).
- **Decisions** (spec left these open; recommended defaults applied):
  - Amounts are JS `number` integers, as design.md specifies. The bigint boundary is `src/db/money-type.ts` (task 5).
  - `formatAmount` returns a plain decimal string with no currency symbol or thousands grouping.
  - `allocateEqual` also rejects duplicate ids (R4.8).
  - Ids are sorted with plain `<` comparison (not `localeCompare`) for deterministic order.
- **Files changed**: src/domain/money.ts, src/domain/money.test.ts, src/domain/split.ts, src/domain/split.test.ts, specs/shared-expenses/tasks.md (task 3 checked), this log.
- **Verification**:
  - Unit tests: `money.test.ts` has 42 tests: the edge-case table (`"0"`, `"0.00"`, `"1.234"` USD, `"1."`, `".5"`, `"-1"`, `"1e3"`, `" 1"`, full-width digits, 1e9 boundary, JPY decimals), `formatAmount` cases and a round-trip. `split.test.ts` has 18 tests, including a fast-check property: equal allocation sums to the total, shares differ by ≤ 1, and order is ascending by id.
  - `verify-build.sh` (full set) passes: build, typecheck, lint and test all exit 0, with 60/60 tests passing.
  - Code review of both modules found 0 issues.
  - All 5 fingerprints were computed with `shasum -a 256` and match.
  - `check:fp` was not run: its script is built by sibling lane t2.
