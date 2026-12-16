// nexxo-fp: ebc19cf7
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const fpCheck = join(scriptsDir, 'check-fingerprints.mjs');
const trailerCheck = join(scriptsDir, 'check-commit-trailers.sh');
const fpSh = join(scriptsDir, 'fp.sh');

let repo;
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
const hash = (path) => execFileSync(fpSh, [path], { encoding: 'utf8' }).trim();
const write = (path, content) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
  git('add', path);
};
const commit = (message) => git('commit', '--allow-empty', '-m', message);
const run = (cmd, args) => spawnSync(cmd, args, { cwd: repo, encoding: 'utf8' });

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'fp-test-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('fp.sh', () => {
  it('prints 8 hex chars', () => {
    expect(hash('src/a.ts')).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('check-fingerprints', () => {
  it('passes with correct fingerprints', () => {
    write('src/a.ts', `// nexxo-fp: ${hash('src/a.ts')}\nexport {};\n`);
    expect(run('node', [fpCheck]).status).toBe(0);
  });

  it('fails on a missing fingerprint and prints the expected value', () => {
    write('src/a.ts', 'export {};\n');
    const res = run('node', [fpCheck]);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('src/a.ts');
    expect(res.stdout).toContain(hash('src/a.ts'));
  });

  it('fails on a wrong hash', () => {
    write('src/a.ts', '// nexxo-fp: 00000000\nexport {};\n');
    const res = run('node', [fpCheck]);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain(hash('src/a.ts'));
  });

  it('reads the fingerprint from line 2 after a shebang', () => {
    write('bin/run.sh', `#!/usr/bin/env bash\n# nexxo-fp: ${hash('bin/run.sh')}\n`);
    expect(run('node', [fpCheck]).status).toBe(0);
    write('bin/bad.sh', `#!/usr/bin/env bash\necho hi\n# nexxo-fp: ${hash('bin/bad.sh')}\n`);
    expect(run('node', [fpCheck]).status).toBe(1);
  });

  it('skips json, lockfiles, images and LICENSE', () => {
    write('package.json', '{}\n');
    write('pnpm-lock.yaml', 'lockfileVersion: 9\n');
    write('package-lock.json', '{}\n');
    write('logo.png', 'not really a png\n');
    write('LICENSE', 'MIT\n');
    expect(run('node', [fpCheck]).status).toBe(0);
  });
});

describe('check-commit-trailers', () => {
  beforeEach(() => {
    write('README.md', 'x\n');
    commit('base');
    git('tag', 'base');
  });

  it('passes when the last line is an Agent trailer', () => {
    commit('feat: a\n\nbody\n\nAgent: Claude Code / claude-sonnet-5-5\n');
    expect(run(trailerCheck, ['base..HEAD']).status).toBe(0);
  });

  it('fails when the trailer is missing and names the commit', () => {
    commit('feat: no trailer');
    const res = run(trailerCheck, ['base..HEAD']);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('feat: no trailer');
  });

  it('fails on an invalid range', () => {
    expect(run(trailerCheck, ['origin/nonexistent..HEAD']).status).not.toBe(0);
  });

  const dependabot = '49699333+dependabot[bot]@users.noreply.github.com';
  const commitAs = (email, message) =>
    git('-c', `user.email=${email}`, 'commit', '--allow-empty', '-m', message);

  it('skips Dependabot commits without a trailer', () => {
    commitAs(dependabot, 'chore(deps): bump x');
    expect(run(trailerCheck, ['base..HEAD']).status).toBe(0);
  });

  it('still fails a non-Dependabot commit without a trailer alongside a Dependabot one', () => {
    commitAs(dependabot, 'chore(deps): bump x');
    commit('feat: no trailer');
    const res = run(trailerCheck, ['base..HEAD']);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('feat: no trailer');
    expect(res.stdout).not.toContain('bump x');
  });

  it('ignores merge commits without a trailer', () => {
    git('checkout', '-q', '-b', 'side');
    commit('feat: side\n\nAgent: Claude Code / claude-sonnet-5-5\n');
    git('checkout', '-q', 'main');
    commit('feat: main\n\nAgent: Claude Code / claude-sonnet-5-5\n');
    git('merge', '--no-ff', '-m', 'Merge branch side', 'side');
    expect(run(trailerCheck, ['base..HEAD']).status).toBe(0);
  });
});
