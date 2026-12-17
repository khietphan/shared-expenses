<!-- nexxo-fp: d541c79f -->
# t2 Dependabot trailer exemption

- Tool / model: Claude Code / claude-opus-5-5 (dev-orchestrator parent, t2 follow-up)
- Task: exempt Dependabot-authored commits from the commit-trailer check (the design runs CI on Dependabot PRs, and Dependabot commits cannot carry the AGENTS.md trailer); revert this branch's README fingerprint line, because README is owned by PR #2.
- Files changed: scripts/check-commit-trailers.sh, scripts/check-fingerprints.test.mjs, README.md (reverted to ef9cb3f), specs/shared-expenses/tasks.md (CR note on 2.1), this log
- Verification: vitest scripts/ 12 passed / 0 failed (throwaway vitest outside the worktree); bash -n ok; check-commit-trailers ef9cb3f..HEAD exit 0; check-fingerprints flags only README.md, expected until PR #2 merges, and this PR merges last.
