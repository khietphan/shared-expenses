// nexxo-fp: f1a67e4f
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMailer, sendCode } from '@/server/mailer';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('getMailer', () => {
  it('throws in production when transport is file', () => {
    expect(() => getMailer({ VERCEL_ENV: 'production', EMAIL_TRANSPORT: 'file' })).toThrow(
      'EMAIL_TRANSPORT must be resend in production',
    );
  });

  it('throws in production when transport is missing', () => {
    expect(() => getMailer({ VERCEL_ENV: 'production' })).toThrow(
      'EMAIL_TRANSPORT must be resend in production',
    );
  });

  it('does not allow console transport in production', () => {
    expect(() => getMailer({ VERCEL_ENV: 'production', EMAIL_TRANSPORT: 'console' })).toThrow(
      'EMAIL_TRANSPORT must be resend in production',
    );
  });

  it('returns a mailer in production with resend', () => {
    const mailer = getMailer({ VERCEL_ENV: 'production', EMAIL_TRANSPORT: 'resend' });
    expect(typeof mailer.sendCode).toBe('function');
  });

  it('throws on unknown transport', () => {
    expect(() => getMailer({ EMAIL_TRANSPORT: 'smtp' })).toThrow(
      'EMAIL_TRANSPORT must be one of resend|console|file',
    );
  });

  it('throws on missing transport outside production', () => {
    expect(() => getMailer({})).toThrow('EMAIL_TRANSPORT must be one of resend|console|file');
  });

  it('rejects prototype keys as transport', () => {
    expect(() => getMailer({ EMAIL_TRANSPORT: 'toString' })).toThrow(
      'EMAIL_TRANSPORT must be one of resend|console|file',
    );
  });

  it('console transport logs the code via console.info', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await getMailer({ EMAIL_TRANSPORT: 'console' }).sendCode('a@b.co', '123456');
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0][0]).toContain('123456');
  });
});

describe('file transport', () => {
  it('appends one JSON line per sendCode to .tmp/outbox.jsonl', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'mailer-test-'));
    vi.spyOn(process, 'cwd').mockReturnValue(tmp);
    vi.stubEnv('EMAIL_TRANSPORT', 'file');
    try {
      await sendCode('a@b.co', '111111');
      await sendCode('c@d.co', '222222');

      const raw = await readFile(path.join(tmp, '.tmp', 'outbox.jsonl'), 'utf8');
      const lines = raw.trim().split('\n');
      expect(lines).toHaveLength(2);
      expect(JSON.parse(lines[0])).toMatchObject({ to: 'a@b.co', code: '111111' });
      expect(JSON.parse(lines[1])).toMatchObject({ to: 'c@d.co', code: '222222' });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
