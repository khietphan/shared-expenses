<!-- nexxo-fp: acb487e0 -->
# Agent log — Task 1: Project scaffold

- **Tool / model**: Claude Code / claude-opus-5-5 (dev-orchestrator lane `t1-3-4-5-6-7-8-9-10-12-13`, task 1 only)
- **Task**: Task 1 in `specs/shared-expenses/tasks.md`. Sets up a Next.js App Router project with strict TypeScript, Tailwind v4 and ESLint. Includes `package.json` with every script and dependency (pnpm@10.20.0), Vitest `unit` and `integration` projects, docker-compose `postgres:16` with an `app_test` init script, `.env.example`, `vercel-build`, root layout and page, an MIT LICENSE, and `.gitignore`.
- **Files changed**: package.json, pnpm-lock.yaml, tsconfig.json, next.config.ts, eslint.config.mjs, postcss.config.mjs, vitest.config.ts, docker-compose.yml, docker/init-test-db.sql, .env.example, .gitignore, LICENSE, src/app/layout.tsx, src/app/globals.css, src/app/page.tsx, specs/shared-expenses/tasks.md (task 1 checked), this log.
- **Review fixes**:
  - Postgres now publishes on `127.0.0.1:5432` only. It was on 0.0.0.0, which put the default password on the LAN.
  - `.gitignore` now covers `.env*` (except `!.env.example`) and `.vercel`.
- **Deviation**: `typescript` is pinned to `^6`. TS 7 makes `eslint-config-next` crash because typescript-eslint does not support it yet.
- **Verification**:
  - `pnpm install` is clean.
  - `verify-build.sh` (full set) passes: build, typecheck and lint all exit 0, and `test` exits 0. No tests exist yet (`--passWithNoTests`), because the scaffold has no logic to unit-test.
  - Fingerprints were recomputed for all 11 fingerprintable files, and all match.
  - `docker compose config -q` exits 0.
  - `git check-ignore .env.example` confirms the file is not ignored.
  - Code review returned 1 Low finding, which is fixed.
  - `check:fp` was not run: its script, `scripts/check-fingerprints.mjs`, is built by sibling lane t2.
