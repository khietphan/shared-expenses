<!-- nexxo-fp: c8da5a98 -->
# Agent log — CR: GitHub-hosted runners

- **Tool / model**: Claude Code / claude-opus-5-5 (specs-developer workflow)
- **Task**: Change request — switch CI/security workflows from self-hosted to GitHub-hosted `ubuntu-latest` runners (free for public repos).
- **Files changed**: specs/shared-expenses/requirements.md (R11.6/R11.7 struck, R11.8/R11.9 added), specs/shared-expenses/design.md (runner, fork guard, playwright --with-deps, comment-step guard), specs/shared-expenses/tasks.md (task 2.2/2.3, task 11), agent-log/20261216-090022-cr-github-hosted-runners.md
- **Verification**: non-destructive CR marks (strikethrough + CR notes); plan-lanes.sh reports no errors; task 2 not started, so no implementation impact.
