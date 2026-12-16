<!-- nexxo-fp: 9e912c29 -->
# Agent log — Task 4: Domain: balances and settlement plan

- **Tool / model**: Claude Code / claude-opus-5-5 (dev-orchestrator lane `w2-t4`)
- **Task**: Task 4 in `specs/shared-expenses/tasks.md`. `computeBalances` derives net balances from already non-voided inputs (R5.1) using its own input types. `settlementPlan` is greedy: largest debtor pays largest creditor, ties go to the lower user id (code-unit order), and each transfer is the smaller amount (R5.4). The plan has at most max(0, n−1) transfers (R5.6). Tests include worked examples, tie-breaks and fast-check properties.
- **Files changed**: src/domain/balances.ts, src/domain/plan.ts, src/domain/balances.test.ts, src/domain/plan.test.ts, specs/shared-expenses/tasks.md (task 4 checked), this log.
- **Decision**: amounts are integer minor units held as JS `number`, following design.md (`Map<userId, number>`; the DB driver boundary guards safe integers). The code uses integer add/subtract/min only.
- **Review fixes**: the review found that no test failed if the in-loop re-sort was removed. Fix: added a mid-plan reorder example, a post-transfer tie-break example, and a property that replays each transfer against the greedy rule. A mutation check confirmed the 3 new tests fail when the re-sort is removed. Two NITs were deferred: (1) a zero-sum guard in `settlementPlan`, which is not needed because the input always comes from `computeBalances`; (2) excluding voided rows, which belongs to `loadActiveLedger` (task 5).
- **Verification**:
  - `pnpm vitest run --project unit src/domain`: 18 passed, 0 failed.
  - `verify-build.sh` (full set): build, test, typecheck and lint all exit 0.
  - Fingerprints were computed with `shasum` for all 4 source/test files and this log.
