<!-- nexxo-fp: 52f60f48 -->
# AGENTS.md

Instructions for every AI agent working in this repository.

## Candidate code

`6286432086013239`

## Mandatory rules

### 1. File fingerprint

Every file you create or edit MUST carry a fingerprint on its first line (after a shebang, if any), in the file's own comment syntax:

```
nexxo-fp: <hash>
```

`<hash>` = first 8 hex chars of `SHA-256("<candidate code>:<file path from repo root>")`.

```sh
printf '%s' "6286432086013239:src/lib/money.ts" | shasum -a 256 | cut -c1-8
```

Examples: `// nexxo-fp: 1a2b3c4d` (TS/JS), `-- nexxo-fp: …` (SQL), `# nexxo-fp: …` (YAML/sh), `<!-- nexxo-fp: … -->` (Markdown/HTML).
Skip files that cannot hold comments: JSON, lockfiles, images, and `LICENSE` (plain text, no comment syntax).
After `drizzle-kit generate`, prepend `-- nexxo-fp: …` to each new migration SQL before applying it.

### 2. Agent log

On finishing a task, create a NEW file `agent-log/<YYYYMMDD-HHMMSS UTC>-<short-task-name>.md` containing:

- Tool and model
- Task given
- Files changed
- How the work was verified (tests run, commands, results)

Never edit another agent's log file.

### 3. Commit trailer

The last line of every commit message MUST be:

```
Agent: <tool> / <model>
```

## Project conventions

- Money is stored and computed as integer minor units (`bigint`). Never use floating point for amounts.
- Every write endpoint that moves money (expenses, settlements) requires an `Idempotency-Key`.
- Financial records are append-only; corrections are new records, never updates or deletes.
- Specs live in `specs/shared-expenses/`; implement against `tasks.md`.
