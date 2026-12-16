// nexxo-fp: 3d37a13e
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Resend } from 'resend';

export type Mailer = { sendCode(email: string, code: string): Promise<void> };

const SUBJECT = 'Your sign-in code';

const resendMailer: Mailer = {
  async sendCode(email, code) {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: process.env.EMAIL_FROM as string,
      to: email,
      subject: SUBJECT,
      text: `Your sign-in code is ${code}`,
    });
    if (error) throw new Error('Failed to send email');
  },
};

const consoleMailer: Mailer = {
  async sendCode(email, code) {
    console.info(`[mailer] code for ${email}: ${code}`);
  },
};

const fileMailer: Mailer = {
  async sendCode(to, code) {
    const dir = path.join(process.cwd(), '.tmp');
    await mkdir(dir, { recursive: true });
    const line = JSON.stringify({ to, code, sentAt: new Date().toISOString() });
    await appendFile(path.join(dir, 'outbox.jsonl'), `${line}\n`);
  },
};

const mailers: Record<string, Mailer> = {
  resend: resendMailer,
  console: consoleMailer,
  file: fileMailer,
};

export function getMailer(env: Record<string, string | undefined> = process.env): Mailer {
  const transport = env.EMAIL_TRANSPORT;
  if (env.VERCEL_ENV === 'production' && transport !== 'resend') {
    throw new Error('EMAIL_TRANSPORT must be resend in production');
  }
  if (!transport || !Object.hasOwn(mailers, transport)) {
    throw new Error('EMAIL_TRANSPORT must be one of resend|console|file');
  }
  return mailers[transport];
}

export async function sendCode(email: string, code: string): Promise<void> {
  return getMailer().sendCode(email, code);
}
